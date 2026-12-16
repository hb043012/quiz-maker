import {
  type Api,
  ApiError,
  type AttemptResult,
  type ConceptCard,
  type Question,
  type QuizDocument,
  type WeakConcept,
  type WrongNote,
} from './types.ts';

/**
 * 백엔드 없이 화면을 둘러볼 수 있는 데모용 API.
 * 데이터는 브라우저 메모리에만 있고, 새로고침하면 처음 상태로 돌아간다.
 * 채점·오답 노트·취약 개념 계산 규칙은 백엔드(quiz.service.ts)와 같게 맞췄다.
 */

interface SeedConcept {
  name: string;
  summary: string;
  pageNumbers: number[];
  questions: {
    prompt: string;
    choices: string[];
    answerIndex: number;
    explanation: string;
  }[];
}

const SAMPLE: SeedConcept[] = [
  {
    name: '3-way handshake',
    summary:
      'TCP는 데이터를 보내기 전에 SYN → SYN-ACK → ACK 세 단계로 연결을 맺는다. 이 과정에서 양쪽이 서로의 초기 순서 번호(ISN)를 확인한다.',
    pageNumbers: [2, 3],
    questions: [
      {
        prompt: 'TCP 연결을 맺을 때 클라이언트가 가장 먼저 보내는 세그먼트는?',
        choices: ['SYN', 'ACK', 'FIN', 'RST'],
        answerIndex: 0,
        explanation:
          '클라이언트가 SYN을 보내고, 서버가 SYN-ACK, 클라이언트가 ACK로 응답한다.',
      },
      {
        prompt: '3-way handshake에서 서로 확인하는 값은?',
        choices: ['윈도우 크기만', '초기 순서 번호(ISN)', 'MAC 주소', 'TTL'],
        answerIndex: 1,
        explanation:
          '양쪽이 초기 순서 번호를 주고받아 이후 데이터의 순서를 맞출 수 있게 한다.',
      },
    ],
  },
  {
    name: '흐름 제어',
    summary:
      '수신 측 버퍼가 넘치지 않도록 수신 측이 알려 준 윈도우 크기만큼만 송신한다. 슬라이딩 윈도우 방식으로 확인 응답이 오면 창을 앞으로 민다.',
    pageNumbers: [5],
    questions: [
      {
        prompt: '흐름 제어의 목적으로 가장 알맞은 것은?',
        choices: [
          '네트워크 전체의 혼잡을 줄인다',
          '수신 측 버퍼가 넘치지 않게 한다',
          '패킷의 경로를 정한다',
          '도메인 이름을 IP로 바꾼다',
        ],
        answerIndex: 1,
        explanation:
          '흐름 제어는 송신자–수신자 사이 문제, 혼잡 제어는 네트워크 전체 문제다.',
      },
      {
        prompt: '흐름 제어에서 송신량을 정하는 기준은?',
        choices: ['혼잡 윈도우', 'RTT', '수신 윈도우(rwnd)', 'MTU'],
        answerIndex: 2,
        explanation:
          '수신 측이 ACK에 담아 보내는 수신 윈도우 크기를 넘지 않게 보낸다.',
      },
    ],
  },
  {
    name: '혼잡 제어',
    summary:
      '네트워크가 붐비지 않도록 혼잡 윈도우(cwnd)를 조절한다. slow start로 빠르게 늘리다가 임계값부터는 천천히 늘리고, 손실이 감지되면 줄인다.',
    pageNumbers: [6, 7],
    questions: [
      {
        prompt: 'slow start 단계에서 혼잡 윈도우는 어떻게 증가하는가?',
        choices: [
          '선형으로',
          '지수적으로(매 RTT마다 2배)',
          '변하지 않는다',
          '절반으로 줄어든다',
        ],
        answerIndex: 1,
        explanation:
          'ACK를 받을 때마다 1 MSS씩 늘어 결과적으로 RTT마다 두 배가 된다.',
      },
      {
        prompt: '패킷 손실이 감지되었을 때 TCP의 일반적인 반응은?',
        choices: [
          '혼잡 윈도우를 줄인다',
          '혼잡 윈도우를 두 배로',
          '연결을 끊는다',
          '포트를 바꾼다',
        ],
        answerIndex: 0,
        explanation: '손실은 혼잡 신호로 보고 송신량을 줄인다.',
      },
    ],
  },
  {
    name: 'TCP와 UDP의 차이',
    summary:
      'TCP는 연결 지향·신뢰성 보장(재전송, 순서 보장)을 제공하고, UDP는 연결 없이 빠르게 보내는 대신 신뢰성을 보장하지 않는다.',
    pageNumbers: [8],
    questions: [
      {
        prompt: '실시간 음성 통화에 UDP를 주로 쓰는 이유는?',
        choices: [
          '순서를 보장해서',
          '재전송 대기 없이 지연이 적어서',
          '암호화를 기본 제공해서',
          '연결을 꼭 맺어야 해서',
        ],
        answerIndex: 1,
        explanation:
          '조금 손실되더라도 늦게 오는 것보다 빨리 오는 게 중요한 경우 UDP가 유리하다.',
      },
    ],
  },
];

interface StoredQuestion extends Omit<Question, 'type'> {
  documentId: number;
  answerIndex: number;
  explanation: string;
}
interface StoredConcept extends Omit<ConceptCard, 'questionCount'> {
  documentId: number;
}
interface Attempt {
  questionId: number;
  selectedIndex: number;
  isCorrect: boolean;
  createdAt: number;
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function createDemoApi(): Api {
  const docs: QuizDocument[] = [];
  const concepts: StoredConcept[] = [];
  const questions: StoredQuestion[] = [];
  const attempts: Attempt[] = [];
  let nextId = 1;

  function fill(documentId: number) {
    for (const seed of SAMPLE) {
      const conceptId = nextId++;
      concepts.push({
        id: conceptId,
        documentId,
        name: seed.name,
        summary: seed.summary,
        pageNumbers: seed.pageNumbers,
      });
      for (const q of seed.questions) {
        questions.push({
          id: nextId++,
          documentId,
          conceptId,
          conceptName: seed.name,
          ...q,
        });
      }
    }
  }

  function addDocument(
    title: string,
    status: QuizDocument['status'],
  ): QuizDocument {
    const doc: QuizDocument = {
      id: nextId++,
      title,
      pageCount: 9,
      status,
      errorMessage: null,
      droppedQuestionCount: status === 'ready' ? 1 : 0,
      createdAt: new Date().toISOString(),
    };
    docs.unshift(doc);
    return doc;
  }

  // 처음 들어왔을 때 보여줄 예시 자료 + 예시 풀이 기록
  const sample = addDocument('컴퓨터네트워크 7주차 - TCP', 'ready');
  fill(sample.id);
  const sampleQs = questions.filter((q) => q.documentId === sample.id);
  const t0 = Date.now() - 60_000;
  attempts.push(
    {
      questionId: sampleQs[4].id,
      selectedIndex: 0,
      isCorrect: false,
      createdAt: t0,
    },
    {
      questionId: sampleQs[4].id,
      selectedIndex: 2,
      isCorrect: false,
      createdAt: t0 + 1000,
    },
    {
      questionId: sampleQs[2].id,
      selectedIndex: 0,
      isCorrect: false,
      createdAt: t0 + 2000,
    },
    {
      questionId: sampleQs[0].id,
      selectedIndex: 0,
      isCorrect: true,
      createdAt: t0 + 3000,
    },
  );

  const findDoc = (id: number) => {
    const doc = docs.find((d) => d.id === id);
    if (!doc) throw new ApiError(404, '자료를 찾을 수 없습니다.');
    return doc;
  };
  const conceptRef = (id: number) => {
    const c = concepts.find((x) => x.id === id)!;
    return {
      id: c.id,
      name: c.name,
      summary: c.summary,
      pageNumbers: c.pageNumbers,
    };
  };

  const demoUser = { token: 'demo', user: { id: 1, nickname: '데모 사용자' } };

  return {
    async signup() {
      return demoUser;
    },
    async login() {
      return demoUser;
    },
    async logout() {},
    async listDocuments() {
      await wait(150);
      return docs.map((d) => ({ ...d }));
    },
    async getDocument(id) {
      await wait(100);
      return { ...findDoc(id) };
    },
    async uploadDocument(file) {
      await wait(400);
      if (!file.name.toLowerCase().endsWith('.pdf'))
        throw new ApiError(400, 'PDF 파일만 올릴 수 있습니다.');
      const doc = addDocument(file.name.replace(/\.pdf$/i, ''), 'processing');
      // 실제 서비스에서는 이 시간 동안 Claude가 개념과 문제를 만든다.
      setTimeout(() => {
        fill(doc.id);
        doc.status = 'ready';
        doc.droppedQuestionCount = 1;
      }, 3500);
      return { ...doc };
    },
    async listConcepts(documentId) {
      await wait(150);
      findDoc(documentId);
      return concepts
        .filter((c) => c.documentId === documentId)
        .map((c) => ({
          id: c.id,
          name: c.name,
          summary: c.summary,
          pageNumbers: c.pageNumbers,
          questionCount: questions.filter((q) => q.conceptId === c.id).length,
        }));
    },
    async listQuestions(documentId) {
      await wait(150);
      findDoc(documentId);
      return questions
        .filter((q) => q.documentId === documentId)
        .map(({ id, conceptId, conceptName, prompt, choices }) => ({
          id,
          type: 'multiple_choice' as const,
          conceptId,
          conceptName,
          prompt,
          choices,
        }));
    },
    async submitAttempt(questionId, input): Promise<AttemptResult> {
      await wait(200);
      const q = questions.find((x) => x.id === questionId);
      if (!q) throw new ApiError(404, '문제를 찾을 수 없습니다.');
      // 데모 자료에는 객관식만 있다 (주관식 AI 채점은 실제 서버에서만)
      if (!('selectedIndex' in input))
        throw new ApiError(400, '객관식은 selectedIndex로 답해 주세요.');
      const { selectedIndex } = input;
      const isCorrect = q.answerIndex === selectedIndex;
      attempts.push({
        questionId,
        selectedIndex,
        isCorrect,
        createdAt: Date.now(),
      });
      return {
        type: 'multiple_choice',
        isCorrect,
        answerIndex: q.answerIndex,
        explanation: q.explanation,
        concept: conceptRef(q.conceptId),
      };
    },
    async wrongNotes(documentId): Promise<WrongNote[]> {
      await wait(150);
      const latest = new Map<number, Attempt>();
      for (const a of attempts) latest.set(a.questionId, a); // 시간순으로 쌓여 있으므로 마지막이 최신
      return [...latest.values()]
        .filter((a) => !a.isCorrect)
        .map((a) => {
          const q = questions.find((x) => x.id === a.questionId)!;
          return { a, q };
        })
        .filter(
          ({ q }) => documentId === undefined || q.documentId === documentId,
        )
        .map(({ a, q }) => ({
          questionId: q.id,
          documentId: q.documentId,
          type: 'multiple_choice' as const,
          prompt: q.prompt,
          choices: q.choices,
          answerIndex: q.answerIndex,
          lastSelectedIndex: a.selectedIndex,
          lastAnswerText: null,
          lastScore: null,
          lastFeedback: null,
          modelAnswer: null,
          keyPoints: null,
          explanation: q.explanation,
          wrongCount: attempts.filter(
            (x) => x.questionId === q.id && !x.isCorrect,
          ).length,
          lastAttemptAt: new Date(a.createdAt).toISOString(),
          concept: conceptRef(q.conceptId),
        }))
        .sort(
          (x, y) =>
            y.wrongCount - x.wrongCount ||
            y.lastAttemptAt.localeCompare(x.lastAttemptAt),
        );
    },
    async weakConcepts(documentId): Promise<WeakConcept[]> {
      await wait(150);
      return concepts
        .filter((c) => documentId === undefined || c.documentId === documentId)
        .map((c) => {
          const qIds = new Set(
            questions.filter((q) => q.conceptId === c.id).map((q) => q.id),
          );
          const mine = attempts.filter((a) => qIds.has(a.questionId));
          const wrong = mine.filter((a) => !a.isCorrect).length;
          return {
            conceptId: c.id,
            documentId: c.documentId,
            name: c.name,
            summary: c.summary,
            pageNumbers: c.pageNumbers,
            attemptCount: mine.length,
            wrongCount: wrong,
            wrongRate: mine.length
              ? Math.round((wrong / mine.length) * 100) / 100
              : 0,
          };
        })
        .filter((c) => c.wrongCount > 0)
        .sort(
          (x, y) =>
            y.wrongRate - x.wrongRate ||
            y.wrongCount - x.wrongCount ||
            x.conceptId - y.conceptId,
        );
    },
    async reviewQuiz(documentId) {
      const weak = await this.weakConcepts(documentId);
      const latest = new Map<number, Attempt>();
      for (const a of attempts) latest.set(a.questionId, a);
      return weak
        .flatMap((c) =>
          questions
            .filter((q) => q.conceptId === c.conceptId)
            .filter((q) => latest.get(q.id)?.isCorrect !== true)
            .map((q) => ({
              id: q.id,
              type: 'multiple_choice' as const,
              conceptId: q.conceptId,
              conceptName: q.conceptName,
              prompt: q.prompt,
              choices: q.choices,
              reason: latest.has(q.id)
                ? ('wrong' as const)
                : ('unsolved' as const),
              conceptWrongRate: c.wrongRate,
            })),
        )
        .sort(
          (x, y) => Number(y.reason === 'wrong') - Number(x.reason === 'wrong'),
        )
        .slice(0, 10);
    },
    async moreQuestions() {
      await wait(300);
      throw new ApiError(
        400,
        '데모 모드에서는 AI로 문제를 더 만들 수 없어요. 실제 서버에서 써 보세요.',
      );
    },
  };
}
