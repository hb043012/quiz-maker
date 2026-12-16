import { Injectable } from '@nestjs/common';
import type { QuestionToSolve, SolvedAnswers } from './answer-check.js';
import type { GradeRequest, GradeResult } from './answer-grading.js';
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
      concepts: chunk.pages
        .filter((page) => page.text.trim())
        .map((page) => {
          const [firstLine, ...rest] = page.text
            .split('\n')
            .filter((l) => l.trim());
          const name = firstLine.slice(0, 40);
          return {
            name,
            summary: rest.join(' ').slice(0, 200) || firstLine,
            pageNumbers: [page.pageNumber],
            questions: [
              {
                prompt: `[예시] ${page.pageNumber}쪽에서 다룬 개념은?`,
                solution: `${page.pageNumber}쪽의 제목을 확인한다.`,
                choices: [name, '해당 없음 A', '해당 없음 B', '해당 없음 C'],
                answerIndex: 0,
                answerText: name,
                explanation: `${page.pageNumber}쪽의 제목이 "${name}"입니다. (QUIZ_GENERATOR=sample 예시 문제)`,
              },
            ],
            shortAnswers: [
              {
                prompt: `[예시] ${page.pageNumber}쪽의 제목을 쓰시오.`,
                modelAnswer: `${page.pageNumber}쪽의 제목은 "${name}"이다.`,
                keyPoints: [name],
                explanation: `(QUIZ_GENERATOR=sample 예시 주관식) 답안에 "${name}"이 들어가면 정답입니다.`,
              },
            ],
          };
        }),
    };
  }

  /** 예시 채점: 채점 기준 글자가 답안에 그대로 들어 있는지만 본다. */
  async grade(req: GradeRequest): Promise<GradeResult> {
    const answer = req.answerText.replace(/\s+/g, '').toLowerCase();
    const keyPointChecks = req.keyPoints.map((k, i) => ({
      keyPointNumber: i + 1,
      reason: '',
      met: answer.includes(k.replace(/\s+/g, '').toLowerCase()),
    }));
    return {
      keyPointChecks,
      hasMisconception: false,
      feedback:
        '(QUIZ_GENERATOR=sample 예시 채점) 채점 기준 글자가 답안에 있는지만 확인했습니다.',
    };
  }

  /** 예시 문제는 항상 0번이 정답이므로 그대로 0번을 고른다. */
  async solve(
    _chunk: PageChunk,
    questions: QuestionToSolve[],
  ): Promise<SolvedAnswers> {
    return {
      answers: questions.map((q) => ({
        questionNumber: q.questionNumber,
        solution: '',
        answerIndex: 0,
      })),
    };
  }
}
