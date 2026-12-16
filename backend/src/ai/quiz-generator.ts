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
import {
  GRADE_PROMPT,
  type GradeRequest,
  type GradeResult,
  gradeInstruction,
  gradeResultSchema,
} from './answer-grading.js';
import type { PageChunk } from './chunk-pages.js';
import { type GeneratedQuiz, generatedQuizSchema } from './generated-quiz.js';

/**
 * 문제 생성기. 테스트에서는 이 클래스를 가짜로 바꿔 끼워서 실제 API를 부르지 않는다.
 */
/** 취약 개념으로 문제를 더 만들 때, 그 개념에만 집중하게 한다. */
export interface GenerateFocus {
  name: string;
  summary: string;
  /** 이미 있는 문제. 같은 문제를 또 만들지 않게 보낸다. */
  existingPrompts: string[];
}

export abstract class QuizGenerator {
  /** 강의자료 묶음에서 개념·요약·객관식·주관식 문제를 만든다. */
  abstract generate(
    chunk: PageChunk,
    focus?: GenerateFocus,
  ): Promise<GeneratedQuiz>;
  /** 주관식 답안이 채점 기준을 담았는지 판단한다. */
  abstract grade(req: GradeRequest): Promise<GradeResult>;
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
- shortAnswers: 주관식(서술형) 문제 1개. 한두 문장으로 답할 수 있게, "~을 설명하시오", "~의 차이를 쓰시오"처럼
  1. prompt: 문제 (답을 문제 안에 쓰지 말 것)
  2. modelAnswer: 2~3문장 모범 답안
  3. keyPoints: 채점 기준 2~4개. 답안에 꼭 들어가야 할 핵심 내용을 하나씩 짧게 (예: "p는 i의 주소를 저장한다")
     - 문제가 요구한 내용만 기준으로 삼으세요. 문제에서 묻지 않은 세부 내용(예: 차이를 물었는데 연산자 우선순위 규칙)은 넣지 마세요.
     - 문제가 "한 가지를 쓰시오"처럼 여러 답 중 하나를 요구하면, 그 답들을 "A, B, C 중 하나" 형태의 기준 하나로 묶으세요.
     - 모범 답안만 읽고도 모든 기준을 담았다고 판단할 수 있어야 합니다.
  4. explanation: 학생에게 보여줄 해설
  주관식도 자료에 있는 내용만 묻고, 자료에 없는 경우(예: 초기값이 배열보다 많을 때)를 묻지 마세요.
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

  generate(chunk: PageChunk, focus?: GenerateFocus): Promise<GeneratedQuiz> {
    const instruction = focus
      ? `학생이 "${focus.name}" 개념을 자주 틀립니다. 개념 요약: ${focus.summary}\n` +
        `이 개념 하나만 다루세요 (concepts에 이 개념 하나, name은 "${focus.name}" 그대로). ` +
        `객관식 2개와 주관식 1개를 새로 만들되, 아래 기존 문제와 겹치지 않게 다른 각도(예제 코드의 출력, 틀린 코드 찾기, 비교)로 내세요.\n` +
        `기존 문제:\n${focus.existingPrompts.map((p) => `- ${p}`).join('\n')}`
      : '위 강의자료로 개념과 문제를 만들어 주세요.';
    return this.ask(
      this.chunkContent(chunk, instruction),
      GENERATE_PROMPT,
      generatedQuizSchema,
      focus ? 'generate-more' : 'generate',
      chunk,
    );
  }

  grade(req: GradeRequest): Promise<GradeResult> {
    return this.ask(
      [{ type: 'text', text: gradeInstruction(req) }],
      GRADE_PROMPT,
      gradeResultSchema,
      'grade',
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
      this.chunkContent(chunk, `다음 문제를 풀어 주세요.\n\n${list}`),
      SOLVE_PROMPT,
      solvedAnswersSchema,
      'solve',
      chunk,
    );
  }

  /** 강의자료(글자 + 그림 페이지 이미지) 뒤에 요청을 붙인다. */
  private chunkContent(
    chunk: PageChunk,
    instruction: string,
  ): Anthropic.ContentBlockParam[] {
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
    return content;
  }

  /** 요청을 보내고 정해진 형식(구조화 출력)으로 응답을 받는다. */
  private async ask<T extends z.ZodType>(
    content: Anthropic.ContentBlockParam[],
    system: string,
    schema: T,
    label: string,
    chunk?: PageChunk,
  ): Promise<z.infer<T>> {
    const message = await this.client.messages.parse({
      model: this.model,
      max_tokens: 16_000,
      system,
      messages: [{ role: 'user', content }],
      output_config: { format: zodOutputFormat(schema) },
    });

    const where = chunk
      ? ` pages ${chunk.pages[0].pageNumber}-${chunk.pages.at(-1)!.pageNumber} (images ${chunk.images.length})`
      : '';
    this.logger.log(
      `${label}${where}: input ${message.usage.input_tokens} / output ${message.usage.output_tokens} tokens`,
    );

    if (!message.parsed_output) {
      throw new Error(
        `AI 응답을 해석하지 못했습니다 (stop_reason: ${message.stop_reason})`,
      );
    }
    return message.parsed_output as z.infer<T>;
  }
}
