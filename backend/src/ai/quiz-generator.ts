import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { z } from 'zod';
import {
  type QuestionToSolve,
  type SolvedAnswers,
  solvedAnswersSchema,
} from './answer-check.js';
import type { PageChunk } from './chunk-pages.js';
import { type GeneratedQuiz, generatedQuizSchema } from './generated-quiz.js';

/**
 * 문제 생성기. 테스트에서는 이 클래스를 가짜로 바꿔 끼워서 실제 API를 부르지 않는다.
 */
export abstract class QuizGenerator {
  /** 강의자료 묶음에서 개념·요약·객관식 문제를 만든다. */
  abstract generate(chunk: PageChunk): Promise<GeneratedQuiz>;
  /** 정답을 모르는 상태로 문제를 다시 푼다 (검증용). */
  abstract solve(
    chunk: PageChunk,
    questions: QuestionToSolve[],
  ): Promise<SolvedAnswers>;
}

const GENERATE_PROMPT = `당신은 대학 강의자료로 시험 문제를 만드는 조교입니다.
주어진 강의자료에서 시험에 나올 만한 핵심 개념을 3~6개 고르세요.
각 개념마다:
- name: 개념 이름 (짧게)
- summary: 학생이 복습할 수 있는 2~4문장 요약 (자료에 근거)
- pageNumbers: 이 개념이 나온 페이지 번호. 자료의 [p.N] 표시에 있는 번호만 사용
- questions: 객관식 문제 2개. 각 문제는 아래 순서로 작성
  1. prompt: 문제
  2. solution: 정답을 고르기 전에 먼저 푼 과정. 계산 문제는 식과 중간값을 모두 쓰고 마지막에 최종 값을 쓸 것
  3. choices: 보기 정확히 4개. 계산 문제의 오답 보기는 학생이 흔히 하는 실수(월할 계산 누락, 잔존가치 미차감 등)로 만든 값
  4. answerIndex: 정답 보기의 위치(0~3). solution의 최종 값과 일치해야 함
  5. answerText: 정답 보기의 글자를 그대로 복사
  6. explanation: 학생에게 보여줄 해설. 계산 문제는 계산 과정을 포함하고, 오답이 왜 틀렸는지도 짧게
규칙:
- 자료에 없는 내용으로 문제를 만들지 마세요.
- 보기끼리 겹치거나 "모두 정답" 같은 보기는 쓰지 마세요.
- 정답 위치가 한쪽으로 몰리지 않게 하세요.
- 그림 페이지(이미지)에 기출문제나 예제가 있으면 그 내용도 문제로 활용하세요. 그대로 베끼지 말고 숫자나 표현을 바꾸세요.
- 자료와 같은 언어로 작성하세요.`;

const SOLVE_PROMPT = `당신은 시험을 보는 성실한 학생입니다.
강의자료를 참고해 각 객관식 문제를 풀고, 문제마다 풀이(solution)와 고른 보기 위치(answerIndex, 0~3)를 쓰세요.
계산 문제는 식을 하나씩 계산해서 확인하세요. 모든 문제에 답하고, questionNumber는 문제 번호를 그대로 쓰세요.`;

@Injectable()
export class ClaudeQuizGenerator extends QuizGenerator {
  private readonly logger = new Logger(ClaudeQuizGenerator.name);
  private readonly client: Anthropic;
  private readonly model: string;

  constructor(config: ConfigService) {
    super();
    this.client = new Anthropic({
      apiKey: config.getOrThrow<string>('ANTHROPIC_API_KEY'),
      timeout: 180_000,
      maxRetries: 2,
    });
    this.model = config.get<string>('ANTHROPIC_MODEL') ?? 'claude-haiku-5-5';
  }

  generate(chunk: PageChunk): Promise<GeneratedQuiz> {
    return this.ask(
      chunk,
      GENERATE_PROMPT,
      '위 강의자료로 개념과 문제를 만들어 주세요.',
      generatedQuizSchema,
      'generate',
    );
  }

  solve(
    chunk: PageChunk,
    questions: QuestionToSolve[],
  ): Promise<SolvedAnswers> {
    const list = questions
      .map(
        (q) =>
          `${q.questionNumber}. ${q.prompt}\n${q.choices.map((c, i) => `  (${i}) ${c}`).join('\n')}`,
      )
      .join('\n\n');
    return this.ask(
      chunk,
      SOLVE_PROMPT,
      `다음 문제를 풀어 주세요.\n\n${list}`,
      solvedAnswersSchema,
      'solve',
    );
  }

  /** 강의자료(글자 + 그림 페이지 이미지)와 요청을 보내고, 정해진 형식으로 응답을 받는다. */
  private async ask<T extends z.ZodType>(
    chunk: PageChunk,
    system: string,
    instruction: string,
    schema: T,
    label: string,
  ): Promise<z.infer<T>> {
    const content: Anthropic.ContentBlockParam[] = [
      { type: 'text', text: `강의자료:\n\n${chunk.content}` },
    ];
    for (const image of chunk.images) {
      content.push(
        { type: 'text', text: `[p.${image.pageNumber}] 그림 페이지:` },
        {
          type: 'image',
          source: {
            type: 'base64',
            media_type: 'image/png',
            data: Buffer.from(image.png).toString('base64'),
          },
        },
      );
    }
    content.push({ type: 'text', text: instruction });

    const message = await this.client.messages.parse({
      model: this.model,
      max_tokens: 16_000,
      system,
      messages: [{ role: 'user', content }],
      output_config: { format: zodOutputFormat(schema) },
    });

    this.logger.log(
      `${label} pages ${chunk.pages[0].pageNumber}-${chunk.pages.at(-1)!.pageNumber}` +
        ` (images ${chunk.images.length}): input ${message.usage.input_tokens} / output ${message.usage.output_tokens} tokens`,
    );

    if (!message.parsed_output) {
      throw new Error(
        `AI 응답을 해석하지 못했습니다 (stop_reason: ${message.stop_reason})`,
      );
    }
    return message.parsed_output as z.infer<T>;
  }
}
