import {
  keepGradableShortAnswers,
  keepAgreedQuestions,
  toQuestionsToSolve,
} from './answer-check.js';
import type { ValidConcept } from './generated-quiz.js';

const q = (prompt: string, answerIndex: number) => ({
  prompt,
  choices: ['a', 'b', 'c', 'd'],
  answerIndex,
  explanation: '해설',
});

const concepts: ValidConcept[] = [
  {
    name: '개념 A',
    summary: '요약',
    pageNumbers: [1],
    questions: [q('A1', 0), q('A2', 1)],
    shortAnswers: [],
  },
  {
    name: '개념 B',
    summary: '요약',
    pageNumbers: [2],
    questions: [q('B1', 2)],
    shortAnswers: [],
  },
];

describe('toQuestionsToSolve', () => {
  it('정답 없이 문제에 1번부터 번호를 붙인다', () => {
    const list = toQuestionsToSolve(concepts);
    expect(list.map((x) => x.questionNumber)).toEqual([1, 2, 3]);
    expect(list[2]).toEqual({
      questionNumber: 3,
      prompt: 'B1',
      choices: ['a', 'b', 'c', 'd'],
    });
    expect(list[0]).not.toHaveProperty('answerIndex');
  });
});

describe('keepAgreedQuestions', () => {
  it('다시 풀었을 때 같은 답이 나온 문제만 남기고, 빈 개념도 카드로 남긴다', () => {
    const result = keepAgreedQuestions(concepts, {
      answers: [
        { questionNumber: 1, solution: '', answerIndex: 0 }, // 일치
        { questionNumber: 2, solution: '', answerIndex: 3 }, // 불일치
        { questionNumber: 3, solution: '', answerIndex: 1 }, // 불일치
      ],
    });
    expect(result.disagreed).toBe(2);
    expect(result.concepts[0].questions.map((x) => x.prompt)).toEqual(['A1']);
    expect(result.concepts[1].questions).toEqual([]);
  });

  it('답이 빠진 문제는 검증하지 못했으므로 뺀다', () => {
    const result = keepAgreedQuestions(concepts, {
      answers: [{ questionNumber: 1, solution: '', answerIndex: 0 }],
    });
    expect(result.disagreed).toBe(2);
  });
});

describe('keepGradableShortAnswers', () => {
  const sa = (prompt: string) => ({
    prompt,
    modelAnswer: '모범',
    keyPoints: ['k1', 'k2'],
    explanation: '해설',
  });
  const grade = (verdict: 'correct' | 'partial', score: number) => ({
    verdict,
    score,
    matchedKeyPoints: [],
    feedback: '',
  });

  it('모범 답안이 만점을 받은 주관식만 남긴다', () => {
    const input: ValidConcept[] = [
      { ...concepts[0], shortAnswers: [sa('S1'), sa('S2')] },
      { ...concepts[1], shortAnswers: [sa('S3')] },
    ];
    const r = keepGradableShortAnswers(input, [
      [grade('correct', 100), grade('partial', 67)],
      [grade('correct', 100)],
    ]);
    expect(r.concepts.map((c) => c.shortAnswers.map((q) => q.prompt))).toEqual([
      ['S1'],
      ['S3'],
    ]);
    expect(r.disagreed).toBe(1);
    // 객관식은 그대로
    expect(r.concepts[0].questions).toHaveLength(2);
  });
});
