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
        z.object({
          prompt: z.string(),
          choices: z.array(z.string()),
          answerIndex: z.number(),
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

export interface ValidConcept {
  name: string;
  summary: string;
  pageNumbers: number[];
  questions: ValidQuestion[];
}

export interface ValidationResult {
  concepts: ValidConcept[];
  droppedConcepts: number;
  droppedQuestions: number;
}

export const CHOICE_COUNT = 4;

/**
 * AI가 만든 결과를 그대로 믿지 않고 걸러낸다.
 * - 개념: 이름·요약이 비었거나, 실제로 보낸 페이지가 하나도 없으면 버린다.
 * - 문제: 보기가 정확히 4개가 아니거나, 빈 보기·중복 보기가 있거나, 정답 번호가 범위를 벗어나면 버린다.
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
      result.droppedQuestions += concept.questions.length;
      continue;
    }

    const questions: ValidQuestion[] = [];
    for (const q of concept.questions) {
      const valid = toValidQuestion(q);
      if (valid) questions.push(valid);
      else result.droppedQuestions += 1;
    }

    result.concepts.push({ name, summary, pageNumbers, questions });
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

  return { prompt, choices, answerIndex: q.answerIndex, explanation };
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
      });
      continue;
    }
    existing.pageNumbers = [
      ...new Set([...existing.pageNumbers, ...concept.pageNumbers]),
    ].sort((a, b) => a - b);
    existing.questions.push(...concept.questions);
  }
  return [...byKey.values()];
}
