import { z } from 'zod';

/**
 * Claude에게 요구하는 응답 형식.
 * 구조화 출력(structured output)이 이 "모양"은 보장하지만,
 * 보기가 4개인지·정답 번호가 맞는지 같은 "내용"은 아래 validateGeneratedQuiz에서 직접 검사한다.
 */
export const generatedQuizSchema = z.object({
  concepts: z.array(
    z.object({
      name: z.string(),
      summary: z.string(),
      pageNumbers: z.array(z.number()),
      questions: z.array(
        // 필드 순서가 곧 AI가 쓰는 순서다. 정답을 고르기 전에 풀이(solution)부터 쓰게 해서
        // 계산 문제에서 "정답을 먼저 정하고 풀이를 끼워 맞추는" 실수를 줄인다.
        z.object({
          prompt: z.string(),
          solution: z.string(),
          choices: z.array(z.string()),
          answerIndex: z.number(),
          answerText: z.string(),
          explanation: z.string(),
        }),
      ),
      // 주관식(서술형). 모범 답안과 채점 기준(핵심 내용)을 함께 만들어 AI 채점에 쓴다.
      shortAnswers: z.array(
        z.object({
          prompt: z.string(),
          modelAnswer: z.string(),
          keyPoints: z.array(z.string()),
          explanation: z.string(),
        }),
      ),
    }),
  ),
});

export type GeneratedQuiz = z.infer<typeof generatedQuizSchema>;

export interface ValidQuestion {
  prompt: string;
  choices: string[];
  answerIndex: number;
  explanation: string;
}

export interface ValidShortAnswer {
  prompt: string;
  modelAnswer: string;
  keyPoints: string[];
  explanation: string;
}

export interface ValidConcept {
  name: string;
  summary: string;
  pageNumbers: number[];
  questions: ValidQuestion[];
  shortAnswers: ValidShortAnswer[];
}

export interface ValidationResult {
  concepts: ValidConcept[];
  droppedConcepts: number;
  droppedQuestions: number;
}

export const CHOICE_COUNT = 4;
/** 주관식 채점 기준은 1~5개. 너무 많으면 답안에 다 쓰기 어렵고 채점도 흔들린다. */
export const MAX_KEY_POINTS = 5;

/**
 * AI가 만든 결과를 그대로 믿지 않고 걸러낸다.
 * - 개념: 이름·요약이 비었거나, 실제로 보낸 페이지가 하나도 없으면 버린다.
 * - 문제: 보기가 정확히 4개가 아니거나, 빈 보기·중복 보기가 있거나, 정답 번호가 범위를 벗어나면 버린다.
 * - 정답 일치: answerText(정답 보기 글자)가 answerIndex의 보기와 다르면 버린다.
 * - 풀이 일치: 풀이의 최종 숫자가 정답이 아닌 다른 보기에만 있으면 버린다 (계산 실수).
 */
export function validateGeneratedQuiz(
  quiz: GeneratedQuiz,
  allowedPages: ReadonlySet<number>,
): ValidationResult {
  const result: ValidationResult = {
    concepts: [],
    droppedConcepts: 0,
    droppedQuestions: 0,
  };

  for (const concept of quiz.concepts) {
    const name = concept.name.trim();
    const summary = concept.summary.trim();
    const pageNumbers = [...new Set(concept.pageNumbers)]
      .filter((p) => Number.isInteger(p) && allowedPages.has(p))
      .sort((a, b) => a - b);

    if (!name || !summary || pageNumbers.length === 0) {
      result.droppedConcepts += 1;
      result.droppedQuestions +=
        concept.questions.length + concept.shortAnswers.length;
      continue;
    }

    const questions: ValidQuestion[] = [];
    for (const q of concept.questions) {
      const valid = toValidQuestion(q);
      if (valid) questions.push(valid);
      else result.droppedQuestions += 1;
    }

    const shortAnswers: ValidShortAnswer[] = [];
    for (const q of concept.shortAnswers) {
      const valid = toValidShortAnswer(q);
      if (valid) shortAnswers.push(valid);
      else result.droppedQuestions += 1;
    }

    result.concepts.push({
      name,
      summary,
      pageNumbers,
      questions,
      shortAnswers,
    });
  }

  return result;
}

function toValidQuestion(
  q: GeneratedQuiz['concepts'][number]['questions'][number],
): ValidQuestion | null {
  const prompt = q.prompt.trim();
  const explanation = q.explanation.trim();
  const choices = q.choices.map((c) => c.trim());

  if (!prompt || !explanation) return null;
  if (choices.length !== CHOICE_COUNT) return null;
  if (choices.some((c) => c.length === 0)) return null;
  if (new Set(choices.map((c) => c.toLowerCase())).size !== choices.length)
    return null;
  if (
    !Number.isInteger(q.answerIndex) ||
    q.answerIndex < 0 ||
    q.answerIndex >= CHOICE_COUNT
  ) {
    return null;
  }
  if (normalize(q.answerText) !== normalize(choices[q.answerIndex]))
    return null;
  if (!solutionMatchesAnswer(q.solution, choices, q.answerIndex)) return null;

  return { prompt, choices, answerIndex: q.answerIndex, explanation };
}

/**
 * 주관식: 문제·모범 답안·해설이 있고, 채점 기준이 1~5개이며 서로 겹치지 않아야 한다.
 * 모범 답안이 문제를 그대로 되풀이하면(답을 알려주는 문제) 버린다.
 */
function toValidShortAnswer(
  q: GeneratedQuiz['concepts'][number]['shortAnswers'][number],
): ValidShortAnswer | null {
  const prompt = q.prompt.trim();
  const modelAnswer = q.modelAnswer.trim();
  const explanation = q.explanation.trim();
  const keyPoints = [...new Set(q.keyPoints.map((k) => k.trim()))].filter(
    Boolean,
  );
  if (!prompt || !modelAnswer || !explanation) return null;
  if (keyPoints.length === 0 || keyPoints.length > MAX_KEY_POINTS) return null;
  if (normalize(prompt) === normalize(modelAnswer)) return null;
  return { prompt, modelAnswer, keyPoints, explanation };
}

const normalize = (s: string) => s.replace(/\s+/g, '').toLowerCase();

/** 세 자리 이상 숫자만 본다 (20×1년, 2년 같은 작은 수는 무시). 쉼표는 지운다. */
export function extractNumbers(text: string): string[] {
  return [...text.matchAll(/\d[\d,]*(?:\.\d+)?/g)]
    .map((m) => m[0].replace(/,/g, '').replace(/\.0+$/, ''))
    .filter((n) => n.replace('.', '').length >= 3);
}

/**
 * 풀이의 마지막 숫자(최종 답)가 정답 보기에 있으면 통과.
 * 정답 보기에는 없고 다른 보기에만 있으면 계산과 정답이 어긋난 것이므로 실패.
 * 계산이 없는 문제(풀이에 큰 숫자가 없음)나, 어느 보기에도 없는 숫자는 판단하지 않고 통과시킨다.
 */
export function solutionMatchesAnswer(
  solution: string,
  choices: string[],
  answerIndex: number,
): boolean {
  const final = extractNumbers(solution).at(-1);
  if (!final) return true;
  const inChoice = choices.map((c) => extractNumbers(c).includes(final));
  if (inChoice[answerIndex]) return true;
  return !inChoice.some(Boolean);
}

/** 여러 묶음에서 같은 개념이 나오면 하나로 합친다 (이름 기준, 대소문자·공백 무시). */
export function mergeConcepts(groups: ValidConcept[][]): ValidConcept[] {
  const byKey = new Map<string, ValidConcept>();
  for (const concept of groups.flat()) {
    const key = concept.name.toLowerCase().replace(/\s+/g, '');
    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, {
        ...concept,
        pageNumbers: [...concept.pageNumbers],
        questions: [...concept.questions],
        shortAnswers: [...concept.shortAnswers],
      });
      continue;
    }
    existing.pageNumbers = [
      ...new Set([...existing.pageNumbers, ...concept.pageNumbers]),
    ].sort((a, b) => a - b);
    existing.questions.push(...concept.questions);
    existing.shortAnswers.push(...concept.shortAnswers);
  }
  return [...byKey.values()];
}
