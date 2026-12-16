import {
  extractNumbers,
  type GeneratedQuiz,
  mergeConcepts,
  solutionMatchesAnswer,
  validateGeneratedQuiz,
} from './generated-quiz.js';

type GenQuestion = GeneratedQuiz['concepts'][number]['questions'][number];

const goodQuestion: GenQuestion = {
  prompt: 'TCP 연결 수립 과정은?',
  solution: 'SYN, SYN-ACK, ACK 세 단계로 연결한다.',
  choices: [
    '3-way handshake',
    '2-way handshake',
    '4-way handshake',
    'slow start',
  ],
  answerIndex: 0,
  answerText: '3-way handshake',
  explanation: 'SYN, SYN-ACK, ACK 세 단계',
};

const validOf = (q: GenQuestion) => ({
  prompt: q.prompt,
  choices: q.choices,
  answerIndex: q.answerIndex,
  explanation: q.explanation,
});

function quiz(
  questions: GenQuestion[],
  pageNumbers = [1],
  shortAnswers: GeneratedQuiz['concepts'][number]['shortAnswers'] = [],
): GeneratedQuiz {
  return {
    concepts: [
      {
        name: '3-way handshake',
        summary: '연결 수립 절차',
        pageNumbers,
        questions,
        shortAnswers,
      },
    ],
  };
}

describe('validateGeneratedQuiz', () => {
  const allowed = new Set([1, 2, 3]);

  it('올바른 문제는 통과하고, 저장할 필드만 남긴다', () => {
    const result = validateGeneratedQuiz(quiz([goodQuestion]), allowed);
    expect(result.droppedQuestions).toBe(0);
    expect(result.concepts[0].questions).toEqual([validOf(goodQuestion)]);
  });

  it.each([
    ['보기가 3개', { ...goodQuestion, choices: ['a', 'b', 'c'] }],
    ['빈 보기', { ...goodQuestion, choices: ['a', 'b', ' ', 'd'] }],
    ['중복 보기', { ...goodQuestion, choices: ['TCP', 'tcp', 'UDP', 'IP'] }],
    ['정답 번호 범위 밖', { ...goodQuestion, answerIndex: 4 }],
    ['정답 번호가 정수가 아님', { ...goodQuestion, answerIndex: 1.5 }],
    ['빈 해설', { ...goodQuestion, explanation: '' }],
    [
      '정답 번호와 정답 글자가 다름',
      { ...goodQuestion, answerText: '2-way handshake' },
    ],
  ])('%s인 문제는 버린다', (_, bad) => {
    const result = validateGeneratedQuiz(quiz([goodQuestion, bad]), allowed);
    expect(result.droppedQuestions).toBe(1);
    expect(result.concepts[0].questions).toHaveLength(1);
  });

  it('풀이의 최종 값이 다른 보기를 가리키는 계산 문제는 버린다', () => {
    const calc: GenQuestion = {
      prompt:
        '취득원가 ￦100,000, 누계액 ￦45,000인 자산을 ￦70,000에 처분할 때 처분손익은?',
      solution:
        '장부금액 100,000 - 45,000 = 55,000. 처분이익 = 70,000 - 55,000 = 15,000',
      choices: [
        '처분이익 ￦15,000',
        '처분손실 ￦15,000',
        '처분이익 ￦25,000',
        '처분손실 ￦30,000',
      ],
      answerIndex: 2, // 풀이는 15,000인데 25,000을 정답으로 고른 실수
      answerText: '처분이익 ￦25,000',
      explanation: '...',
    };
    expect(validateGeneratedQuiz(quiz([calc]), allowed).droppedQuestions).toBe(
      1,
    );
    expect(
      validateGeneratedQuiz(
        quiz([{ ...calc, answerIndex: 0, answerText: '처분이익 ￦15,000' }]),
        allowed,
      ).droppedQuestions,
    ).toBe(0);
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

describe('extractNumbers / solutionMatchesAnswer', () => {
  it('쉼표를 지우고 세 자리 이상 숫자만 꺼낸다 (연도 표기·작은 수 무시)', () => {
    expect(
      extractNumbers('20×1년 (2,600,000 - 200,000) / 2년 × 3/12 = ￦300,000'),
    ).toEqual(['2600000', '200000', '300000']);
    expect(extractNumbers('1,400,000.0원')).toEqual(['1400000']);
  });

  const choices = ['￦1,200,000', '￦300,000', '￦325,000', '￦400,000'];
  it('최종 값이 정답 보기에 있으면 통과', () => {
    expect(
      solutionMatchesAnswer('1,200,000 × 3/12 = 300,000', choices, 1),
    ).toBe(true);
  });
  it('최종 값이 다른 보기에만 있으면 실패', () => {
    expect(
      solutionMatchesAnswer('1,200,000 × 3/12 = 300,000', choices, 3),
    ).toBe(false);
  });
  it('계산이 없거나 최종 값이 어느 보기에도 없으면 판단하지 않는다', () => {
    expect(solutionMatchesAnswer('전진법을 적용한다', choices, 0)).toBe(true);
    expect(solutionMatchesAnswer('중간값 999,999', choices, 0)).toBe(true);
  });
});

describe('mergeConcepts', () => {
  it('이름이 같은 개념(대소문자·공백 무시)은 페이지와 문제를 합친다', () => {
    const q = validOf(goodQuestion);
    const merged = mergeConcepts([
      [
        {
          name: 'Slow Start',
          summary: 'A',
          pageNumbers: [3],
          questions: [q],
          shortAnswers: [],
        },
      ],
      [
        {
          name: 'slow start',
          summary: 'B',
          pageNumbers: [1, 3],
          questions: [q],
          shortAnswers: [sa],
        },
      ],
    ]);
    expect(merged).toHaveLength(1);
    expect(merged[0].pageNumbers).toEqual([1, 3]);
    expect(merged[0].questions).toHaveLength(2);
    expect(merged[0].summary).toBe('A');
    expect(merged[0].shortAnswers).toEqual([sa]);
  });
});

const sa = {
  prompt: 'slow start에서 혼잡 윈도우가 늘어나는 방식을 설명하시오.',
  modelAnswer: 'ACK를 받을 때마다 cwnd를 1 MSS씩 늘려 RTT마다 두 배가 된다.',
  keyPoints: ['ACK마다 1 MSS 증가', 'RTT마다 두 배(지수 증가)'],
  explanation: '임계값(ssthresh)에 닿으면 혼잡 회피로 바뀐다.',
};

describe('주관식 검증', () => {
  it('올바른 주관식은 앞뒤 공백을 정리해 남긴다', () => {
    const r = validateGeneratedQuiz(
      quiz(
        [],
        [1],
        [
          {
            ...sa,
            keyPoints: [' ACK마다 1 MSS 증가 ', 'RTT마다 두 배(지수 증가)'],
          },
        ],
      ),
      new Set([1]),
    );
    expect(r.concepts[0].shortAnswers).toEqual([sa]);
    expect(r.droppedQuestions).toBe(0);
  });

  it('채점 기준이 없거나 5개를 넘거나, 모범 답안이 비면 버린다', () => {
    const r = validateGeneratedQuiz(
      quiz(
        [],
        [1],
        [
          { ...sa, keyPoints: [] },
          { ...sa, keyPoints: ['1', '2', '3', '4', '5', '6'] },
          { ...sa, modelAnswer: '  ' },
          { ...sa, keyPoints: ['  ', ''] },
        ],
      ),
      new Set([1]),
    );
    expect(r.concepts[0].shortAnswers).toHaveLength(0);
    expect(r.droppedQuestions).toBe(4);
  });

  it('중복된 채점 기준은 하나로 합친다', () => {
    const r = validateGeneratedQuiz(
      quiz([], [1], [{ ...sa, keyPoints: ['A', 'A', 'B'] }]),
      new Set([1]),
    );
    expect(r.concepts[0].shortAnswers[0].keyPoints).toEqual(['A', 'B']);
  });

  it('모범 답안이 문제를 그대로 되풀이하면 버린다', () => {
    const r = validateGeneratedQuiz(
      quiz([], [1], [{ ...sa, modelAnswer: sa.prompt }]),
      new Set([1]),
    );
    expect(r.concepts[0].shortAnswers).toHaveLength(0);
  });

  it('개념이 버려지면 주관식도 제외 수에 센다', () => {
    const r = validateGeneratedQuiz(
      quiz([goodQuestion], [99], [sa]),
      new Set([1]),
    );
    expect(r.concepts).toHaveLength(0);
    expect(r.droppedQuestions).toBe(2);
  });
});
