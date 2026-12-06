import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { PageChunk } from './chunk-pages.js';
import { type GeneratedQuiz, generatedQuizSchema } from './generated-quiz.js';

/**
 * 문제 생성기. 테스트에서는 이 클래스를 가짜로 바꿔 끼워서 실제 API를 부르지 않는다.
 */
export abstract class QuizGenerator {
  abstract generate(chunk: PageChunk): Promise<GeneratedQuiz>;
}

const SYSTEM_PROMPT = `당신은 대학 강의자료로 시험 문제를 만드는 조교입니다.
주어진 강의자료 본문에서 시험에 나올 만한 핵심 개념을 3~6개 고르세요.
각 개념마다:
- name: 개념 이름 (짧게)
- summary: 학생이 복습할 수 있는 2~4문장 요약 (본문에 근거)
- pageNumbers: 이 개념이 나온 페이지 번호. 본문의 [p.N] 표시에 있는 번호만 사용
- questions: 객관식 문제 2개. 보기는 정확히 4개, answerIndex는 정답 보기의 위치(0~3),
  explanation은 왜 정답인지와 오답이 왜 틀렸는지 짧게 설명
규칙:
- 본문에 없는 내용으로 문제를 만들지 마세요.
- 보기끼리 겹치거나 "모두 정답" 같은 보기는 쓰지 마세요.
- 정답 위치가 한쪽으로 몰리지 않게 하세요.
- 본문과 같은 언어로 작성하세요.`;

@Injectable()
export class ClaudeQuizGenerator extends QuizGenerator {
  private readonly logger = new Logger(ClaudeQuizGenerator.name);
  private readonly client: Anthropic;
  private readonly model: string;

  constructor(config: ConfigService) {
    super();
    this.client = new Anthropic({
      apiKey: config.getOrThrow<string>('ANTHROPIC_API_KEY'),
      timeout: 120_000,
      maxRetries: 2,
    });
    this.model = config.get<string>('ANTHROPIC_MODEL') ?? 'claude-haiku-5-5';
  }

  async generate(chunk: PageChunk): Promise<GeneratedQuiz> {
    const message = await this.client.messages.parse({
      model: this.model,
      max_tokens: 8_000,
      system: SYSTEM_PROMPT,
      messages: [
        { role: 'user', content: `강의자료 본문:\n\n${chunk.content}` },
      ],
      output_config: { format: zodOutputFormat(generatedQuizSchema) },
    });

    this.logger.log(
      `pages ${chunk.pages[0].pageNumber}-${chunk.pages.at(-1)!.pageNumber}: ` +
        `input ${message.usage.input_tokens} / output ${message.usage.output_tokens} tokens`,
    );

    if (!message.parsed_output) {
      throw new Error(
        `AI 응답을 해석하지 못했습니다 (stop_reason: ${message.stop_reason})`,
      );
    }
    return message.parsed_output;
  }
}
