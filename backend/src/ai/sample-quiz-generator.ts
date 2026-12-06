import { Injectable } from '@nestjs/common';
import type { PageChunk } from './chunk-pages.js';
import type { GeneratedQuiz } from './generated-quiz.js';
import { QuizGenerator } from './quiz-generator.js';

/**
 * API 키 없이 화면을 개발할 때 쓰는 생성기 (QUIZ_GENERATOR=sample).
 * 각 페이지의 첫 줄을 개념 이름으로 삼아 형식만 맞춘 예시 문제를 만든다.
 */
@Injectable()
export class SampleQuizGenerator extends QuizGenerator {
  async generate(chunk: PageChunk): Promise<GeneratedQuiz> {
    await new Promise((r) => setTimeout(r, 1500)); // AI 응답 시간 흉내
    return {
      concepts: chunk.pages.map((page) => {
        const [firstLine, ...rest] = page.text
          .split('\n')
          .filter((l) => l.trim());
        const summary = rest.join(' ').slice(0, 200) || firstLine;
        return {
          name: firstLine.slice(0, 40),
          summary,
          pageNumbers: [page.pageNumber],
          questions: [
            {
              prompt: `[예시] ${page.pageNumber}쪽에서 다룬 개념은?`,
              choices: [
                firstLine.slice(0, 40),
                '해당 없음 A',
                '해당 없음 B',
                '해당 없음 C',
              ],
              answerIndex: 0,
              explanation: `${page.pageNumber}쪽의 제목이 "${firstLine.slice(0, 40)}"입니다. (QUIZ_GENERATOR=sample 예시 문제)`,
            },
          ],
        };
      }),
    };
  }
}
