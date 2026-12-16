import { z } from 'zod';
import type { Grade } from './answer-grading.js';
import type { ValidConcept } from './generated-quiz.js';

/**
 * 독립 풀이 검증.
 * 문제를 만든 응답과 별개로, 정답을 알려주지 않은 채 같은 문제를 다시 풀게 한다.
 * 두 번 모두 같은 보기를 고른 문제만 남겨서, 정답이 틀린 문제가 오답 노트에 들어가는 일을 막는다.
 */
export const solvedAnswersSchema = z.object({
  answers: z.array(
    z.object({
      questionNumber: z.number(),
      solution: z.string(),
      answerIndex: z.number(),
    }),
  ),
});

export type SolvedAnswers = z.infer<typeof solvedAnswersSchema>;

export interface QuestionToSolve {
  questionNumber: number;
  prompt: string;
  choices: string[];
}

/** 검증용으로 보낼 문제 목록 (정답·해설은 빼고 번호를 붙인다) */
export function toQuestionsToSolve(
  concepts: ValidConcept[],
): QuestionToSolve[] {
  let n = 0;
  return concepts.flatMap((c) =>
    c.questions.map((q) => ({
      questionNumber: ++n,
      prompt: q.prompt,
      choices: q.choices,
    })),
  );
}

export interface AnswerCheckResult {
  concepts: ValidConcept[];
  disagreed: number;
}

/**
 * 독립 풀이 결과와 정답이 다른 문제, 또는 다시 풀지 못한(답이 없는) 문제를 뺀다.
 * 문제가 하나도 남지 않은 개념도 요약 카드로는 남긴다.
 */
export function keepAgreedQuestions(
  concepts: ValidConcept[],
  solved: SolvedAnswers,
): AnswerCheckResult {
  const solvedByNumber = new Map(
    solved.answers.map((a) => [a.questionNumber, a.answerIndex]),
  );
  let n = 0;
  let disagreed = 0;
  const kept = concepts.map((c) => ({
    ...c,
    questions: c.questions.filter((q) => {
      const agreed = solvedByNumber.get(++n) === q.answerIndex;
      if (!agreed) disagreed += 1;
      return agreed;
    }),
  }));
  return { concepts: kept, disagreed };
}

/**
 * 주관식 검증: 모범 답안을 학생 답안처럼 채점해서, 모범 답안조차 모든 채점 기준을 담지 못하면 버린다.
 * 문제에서 묻지 않은 내용이 채점 기준에 섞였거나, 모범 답안이 자료와 어긋난 문제를 걸러낸다.
 * (그런 문제가 남으면 맞게 쓴 학생도 부분 정답을 받는다)
 */
export function keepGradableShortAnswers(
  concepts: ValidConcept[],
  modelAnswerGrades: Grade[][],
): AnswerCheckResult {
  let disagreed = 0;
  const kept = concepts.map((c, ci) => ({
    ...c,
    shortAnswers: c.shortAnswers.filter((_, qi) => {
      const grade = modelAnswerGrades[ci]?.[qi];
      const ok = grade?.verdict === 'correct' && grade.score === 100;
      if (!ok) disagreed += 1;
      return ok;
    }),
  }));
  return { concepts: kept, disagreed };
}
