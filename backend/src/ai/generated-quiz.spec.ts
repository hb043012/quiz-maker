import {
  type GeneratedQuiz,
  mergeConcepts,
  validateGeneratedQuiz,
} from './generated-quiz.js';

const goodQuestion = {
  prompt: 'TCP 연결 수립 과정은?',
  choices: [
    '3-way handshake',
    '2-way handshake',
    '4-way handshake',
    'slow start',
  ],
  answerIndex: 0,
  explanation: 'SYN, SYN-ACK, ACK 세 단계',
};

function quiz(
  questions: GeneratedQuiz['concepts'][number]['questions'],
  pageNumbers = [1],
): GeneratedQuiz {
  return {
    concepts: [
      {
        name: '3-way handshake',
        summary: '연결 수립 절차',
        pageNumbers,
        questions,
      },
    ],
  };
}

describe('validateGeneratedQuiz', () => {
  const allowed = new Set([1, 2, 3]);

  it('올바른 문제는 그대로 통과한다', () => {
    const result = validateGeneratedQuiz(quiz([goodQuestion]), allowed);
    expect(result.droppedQuestions).toBe(0);
    expect(result.concepts[0].questions).toEqual([goodQuestion]);
  });

  it.each([
    ['보기가 3개', { ...goodQuestion, choices: ['a', 'b', 'c'] }],
    ['빈 보기', { ...goodQuestion, choices: ['a', 'b', ' ', 'd'] }],
    ['중복 보기', { ...goodQuestion, choices: ['TCP', 'tcp', 'UDP', 'IP'] }],
    ['정답 번호 범위 밖', { ...goodQuestion, answerIndex: 4 }],
    ['정답 번호가 정수가 아님', { ...goodQuestion, answerIndex: 1.5 }],
    ['빈 해설', { ...goodQuestion, explanation: '' }],
  ])('%s인 문제는 버린다', (_, bad) => {
    const result = validateGeneratedQuiz(quiz([goodQuestion, bad]), allowed);
    expect(result.droppedQuestions).toBe(1);
    expect(result.concepts[0].questions).toHaveLength(1);
  });

  it('보내지 않은 페이지 번호는 지우고, 남는 페이지가 없으면 개념을 버린다', () => {
    expect(
      validateGeneratedQuiz(quiz([goodQuestion], [3, 9, 1, 1]), allowed)
        .concepts[0].pageNumbers,
    ).toEqual([1, 3]);

    const dropped = validateGeneratedQuiz(quiz([goodQuestion], [42]), allowed);
    expect(dropped.concepts).toEqual([]);
    expect(dropped.droppedConcepts).toBe(1);
    expect(dropped.droppedQuestions).toBe(1);
  });
});

describe('mergeConcepts', () => {
  it('이름이 같은 개념(대소문자·공백 무시)은 페이지와 문제를 합친다', () => {
    const merged = mergeConcepts([
      [
        {
          name: 'Slow Start',
          summary: 'A',
          pageNumbers: [3],
          questions: [goodQuestion],
        },
      ],
      [
        {
          name: 'slow start',
          summary: 'B',
          pageNumbers: [1, 3],
          questions: [goodQuestion],
        },
      ],
    ]);
    expect(merged).toHaveLength(1);
    expect(merged[0].pageNumbers).toEqual([1, 3]);
    expect(merged[0].questions).toHaveLength(2);
    expect(merged[0].summary).toBe('A');
  });
});
