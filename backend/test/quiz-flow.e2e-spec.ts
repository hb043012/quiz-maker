import { readFileSync } from 'node:fs';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { eq } from 'drizzle-orm';
import request from 'supertest';
import type { QuestionToSolve, SolvedAnswers } from '../src/ai/answer-check.js';
import type { GradeRequest, GradeResult } from '../src/ai/answer-grading.js';
import type { PageChunk } from '../src/ai/chunk-pages.js';
import type { GeneratedQuiz } from '../src/ai/generated-quiz.js';
import { type GenerateFocus, QuizGenerator } from '../src/ai/quiz-generator.js';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app.setup.js';
import { DB, type Database } from '../src/db/db.module.js';
import { documentPages, documents } from '../src/db/schema.js';
import { DocumentsService } from '../src/documents/documents.service.js';

const pdf = readFileSync(
  new URL('./fixtures/tcp-lecture.pdf', import.meta.url),
);
const imagePdf = readFileSync(
  new URL('./fixtures/image-pages.pdf', import.meta.url),
);

/**
 * 실제 Claude API 대신 쓰는 가짜 생성기.
 * 다시 풀기(solve)는 항상 0번 보기를 고르므로, 정답이 0번이 아닌 문제는 독립 풀이 검증에서 빠진다.
 */
class FakeQuizGenerator extends QuizGenerator {
  fail = false;
  calls: PageChunk[] = [];
  solveCalls: QuestionToSolve[][] = [];

  async solve(
    _chunk: PageChunk,
    questions: QuestionToSolve[],
  ): Promise<SolvedAnswers> {
    this.solveCalls.push(questions);
    return {
      answers: questions.map((q) => ({
        questionNumber: q.questionNumber,
        solution: '',
        answerIndex: 0,
      })),
    };
  }

  /** 주관식 채점: 채점 기준 글자가 답안에 있으면 맞힌 것으로 본다 */
  gradeFail = false;
  gradeCalls: GradeRequest[] = [];
  async grade(req: GradeRequest): Promise<GradeResult> {
    this.gradeCalls.push(req);
    if (this.gradeFail) throw new Error('AI 채점 서버 오류');
    return {
      keyPointChecks: req.keyPoints.map((k, i) => ({
        keyPointNumber: i + 1,
        reason: '',
        met: req.answerText.includes(k),
      })),
      hasMisconception: req.answerText.includes('틀린설명'),
      feedback: '채점 의견',
    };
  }

  async generate(chunk: PageChunk): Promise<GeneratedQuiz> {
    this.calls.push(chunk);
    if (this.fail) throw new Error('AI 서버 오류');
    return {
      concepts: [
        {
          name: '3-way handshake',
          summary: 'TCP는 SYN, SYN-ACK, ACK 세 단계로 연결을 맺는다.',
          pageNumbers: [1, 99], // 99쪽은 없는 페이지 → 검증에서 지워져야 한다
          questions: [
            {
              prompt: 'TCP 연결 수립 절차는?',
              solution: 'SYN, SYN-ACK, ACK',
              answerText: '3-way handshake',
              choices: [
                '3-way handshake',
                '2-way handshake',
                'slow start',
                'sliding window',
              ],
              answerIndex: 0,
              explanation: 'SYN → SYN-ACK → ACK',
            },
            {
              prompt: '보기가 3개뿐인 잘못된 문제',
              solution: '',
              answerText: 'a',
              choices: ['a', 'b', 'c'],
              answerIndex: 0,
              explanation: '검증에서 버려져야 함',
            },
          ],
          shortAnswers: [],
        },
        {
          name: '흐름 제어',
          summary:
            '수신 버퍼가 넘치지 않도록 윈도우 크기로 송신 속도를 조절한다.',
          pageNumbers: [2],
          questions: [
            {
              prompt: '흐름 제어에 쓰이는 방식은?',
              solution: '윈도우 크기로 송신량을 조절한다.',
              choices: ['슬라이딩 윈도우', '3-way handshake', 'DNS', 'ARP'],
              answerIndex: 0,
              answerText: '슬라이딩 윈도우',
              explanation: '윈도우 크기로 송신량을 조절한다.',
            },
            {
              prompt: '다시 풀면 다른 답이 나오는 문제',
              solution: '',
              choices: ['가', '나', '다', '라'],
              answerIndex: 1, // 독립 풀이(항상 0번)와 다름 → 빠져야 한다
              answerText: '나',
              explanation: '검증에서 버려져야 함',
            },
          ],
          shortAnswers: [],
        },
      ],
    };
  }
}

describe('PDF 업로드 → 문제 풀기 → 오답 노트', () => {
  let app: INestApplication;
  let generator: FakeQuizGenerator;
  let http: ReturnType<typeof request>;
  let token: string;
  /** 로그인한 사용자로 요청 */
  const api = {
    get: (url: string) => http.get(url).set('Authorization', `Bearer ${token}`),
    post: (url: string) =>
      http.post(url).set('Authorization', `Bearer ${token}`),
  };

  const upload = (name = 'tcp-lecture.pdf') =>
    api
      .post('/documents')
      .attach('file', pdf, { filename: name, contentType: 'application/pdf' });

  const waitForProcessing = () => app.get(DocumentsService).whenIdle();

  beforeAll(async () => {
    generator = new FakeQuizGenerator();
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(QuizGenerator)
      .useValue(generator)
      .compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    http = request(app.getHttpServer());
  });

  afterAll(async () => {
    await app.close();
  });

  let documentId: number;
  let questionIds: number[];

  it('로그인하지 않으면 401', async () => {
    await http.get('/documents').expect(401);
    await http
      .get('/documents')
      .set('Authorization', 'Bearer wrong-token')
      .expect(401);
  });

  it('회원가입하면 토큰을 받고, 같은 닉네임은 409', async () => {
    const res = await http
      .post('/auth/signup')
      .send({ nickname: '형범', password: 'password123' })
      .expect(201);
    expect(res.body).toMatchObject({ user: { nickname: '형범' } });
    expect(res.body.token).toEqual(expect.any(String));
    token = res.body.token;

    await http
      .post('/auth/signup')
      .send({ nickname: '형범', password: 'password123' })
      .expect(409);
    await http
      .post('/auth/signup')
      .send({ nickname: 'a', password: 'short' })
      .expect(400);
  });

  it('로그인은 200, 비밀번호가 틀리거나 없는 닉네임은 같은 401', async () => {
    const ok = await http
      .post('/auth/login')
      .send({ nickname: '형범', password: 'password123' })
      .expect(200);
    expect(ok.body.user.nickname).toBe('형범');

    const wrong = await http
      .post('/auth/login')
      .send({ nickname: '형범', password: 'wrong-pass' })
      .expect(401);
    const missing = await http
      .post('/auth/login')
      .send({ nickname: '없는사람', password: 'wrong-pass' })
      .expect(401);
    expect(wrong.body.message).toBe(missing.body.message);

    const me = await api.get('/auth/me').expect(200);
    expect(me.body.nickname).toBe('형범');
  });

  it('PDF가 아닌 파일은 400', async () => {
    await api
      .post('/documents')
      .attach('file', Buffer.from('hello'), {
        filename: 'note.txt',
        contentType: 'text/plain',
      })
      .expect(400);
  });

  it('PDF를 올리면 202와 processing 상태를 받고, 처리가 끝나면 ready가 된다', async () => {
    const res = await upload().expect(202);
    expect(res.body).toMatchObject({
      title: 'tcp-lecture',
      pageCount: 3,
      status: 'processing',
    });
    documentId = res.body.id;

    await waitForProcessing();
    expect(generator.calls).toHaveLength(1);
    expect(generator.calls[0].content).toContain('[p.2]');
    expect(generator.calls[0].images).toEqual([]);
    // 형식 검사를 통과한 3문제만 정답 없이 다시 풀게 한다
    expect(generator.solveCalls[0].map((q) => q.prompt)).toEqual([
      'TCP 연결 수립 절차는?',
      '흐름 제어에 쓰이는 방식은?',
      '다시 풀면 다른 답이 나오는 문제',
    ]);
    expect(generator.solveCalls[0][0]).not.toHaveProperty('answerIndex');

    const doc = await api.get(`/documents/${documentId}`).expect(200);
    expect(doc.body).toMatchObject({
      status: 'ready',
      droppedQuestionCount: 2,
    });
  });

  it('개념 카드에는 요약과 실제로 있는 페이지 번호만 나온다', async () => {
    const res = await api.get(`/documents/${documentId}/concepts`).expect(200);
    expect(res.body).toEqual([
      expect.objectContaining({
        name: '3-way handshake',
        pageNumbers: [1],
        questionCount: 1,
      }),
      expect.objectContaining({
        name: '흐름 제어',
        pageNumbers: [2],
        questionCount: 1,
      }),
    ]);
  });

  it('문제 목록에는 정답과 해설이 없다', async () => {
    const res = await api.get(`/documents/${documentId}/questions`).expect(200);
    expect(res.body).toHaveLength(2); // 보기 3개짜리 문제는 버려졌다
    for (const q of res.body) {
      expect(q).not.toHaveProperty('answerIndex');
      expect(q).not.toHaveProperty('explanation');
      expect(q.choices).toHaveLength(4);
    }
    questionIds = res.body.map((q: { id: number }) => q.id);
  });

  it('보기 번호가 범위를 벗어나면 400', async () => {
    await api
      .post(`/questions/${questionIds[0]}/attempts`)
      .send({ selectedIndex: 4 })
      .expect(400);
    await api
      .post(`/questions/${questionIds[0]}/attempts`)
      .send({})
      .expect(400);
  });

  it('틀리면 정답·해설과 복습할 개념 카드를 함께 받는다', async () => {
    const res = await api
      .post(`/questions/${questionIds[0]}/attempts`)
      .send({ selectedIndex: 2 })
      .expect(201);
    expect(res.body).toMatchObject({
      isCorrect: false,
      answerIndex: 0,
      concept: { name: '3-way handshake', pageNumbers: [1] },
    });

    await api
      .post(`/questions/${questionIds[1]}/attempts`)
      .send({ selectedIndex: 0 })
      .expect(201);
  });

  it('오답 노트와 취약 개념에 틀린 문제가 나온다', async () => {
    const notes = await api.get('/me/wrong-notes').expect(200);
    expect(notes.body).toHaveLength(1);
    expect(notes.body[0]).toMatchObject({
      questionId: questionIds[0],
      lastSelectedIndex: 2,
      wrongCount: 1,
    });

    const weak = await api
      .get(`/me/weak-concepts?documentId=${documentId}`)
      .expect(200);
    expect(weak.body).toEqual([
      expect.objectContaining({
        name: '3-way handshake',
        attemptCount: 1,
        wrongCount: 1,
        wrongRate: 1,
      }),
    ]);
  });

  it('다시 풀어서 맞히면 오답 노트에서 빠지고, 틀린 비율은 줄어든다', async () => {
    const res = await api
      .post(`/questions/${questionIds[0]}/attempts`)
      .send({ selectedIndex: 0 })
      .expect(201);
    expect(res.body.isCorrect).toBe(true);

    expect((await api.get('/me/wrong-notes').expect(200)).body).toEqual([]);
    const weak = await api.get('/me/weak-concepts').expect(200);
    expect(weak.body[0]).toMatchObject({
      attemptCount: 2,
      wrongCount: 1,
      wrongRate: 0.5,
    });
  });

  it('AI 호출이 실패하면 failed 상태와 안내 메시지가 남는다', async () => {
    generator.fail = true;
    const res = await upload('broken.pdf').expect(202);
    await waitForProcessing();
    generator.fail = false;

    const doc = await api.get(`/documents/${res.body.id}`).expect(200);
    expect(doc.body.status).toBe('failed');
    expect(doc.body.errorMessage).toBeTruthy();
  });

  it('그림 페이지는 PNG로 저장되어 AI 요청에 이미지로 함께 간다', async () => {
    generator.calls = [];
    const res = await api
      .post('/documents')
      .attach('file', imagePdf, {
        filename: 'image-pages.pdf',
        contentType: 'application/pdf',
      })
      .expect(202); // 세 번째 업로드 (한도 3)
    await waitForProcessing();

    const [chunk] = generator.calls;
    expect(chunk.images.map((i) => i.pageNumber)).toEqual([2]);
    expect(chunk.content).toContain('[p.2] (그림 페이지');
    expect(Buffer.from(chunk.images[0].png).subarray(1, 4).toString()).toBe(
      'PNG',
    );
    expect((await api.get(`/documents/${res.body.id}`)).body.status).toBe(
      'ready',
    );
  });

  it('다른 사용자의 자료·문제·오답 노트는 보이지 않는다', async () => {
    const other = await http
      .post('/auth/signup')
      .send({ nickname: '친구', password: 'password123' })
      .expect(201);
    const as = (url: string) =>
      http.get(url).set('Authorization', `Bearer ${other.body.token}`);

    expect((await as('/documents').expect(200)).body).toEqual([]);
    await as(`/documents/${documentId}`).expect(404);
    await as(`/documents/${documentId}/questions`).expect(404);
    expect((await as('/me/wrong-notes').expect(200)).body).toEqual([]);
    await api
      .post(`/questions/${questionIds[0]}/attempts`)
      .set('Authorization', `Bearer ${other.body.token}`)
      .send({ selectedIndex: 0 })
      .expect(404);
  });

  it('하루 업로드 한도를 넘으면 429', async () => {
    await upload().expect(429);
  });

  it('로그아웃하면 그 토큰은 더 이상 쓸 수 없다', async () => {
    const res = await http
      .post('/auth/login')
      .send({ nickname: '형범', password: 'password123' })
      .expect(200);
    const temp = res.body.token;
    await http
      .post('/auth/logout')
      .set('Authorization', `Bearer ${temp}`)
      .expect(204);
    await http
      .get('/documents')
      .set('Authorization', `Bearer ${temp}`)
      .expect(401);
  });

  it('같은 닉네임으로 비밀번호를 5번 틀리면 맞는 비밀번호도 잠시 429', async () => {
    await http
      .post('/auth/signup')
      .send({ nickname: '잠금테스트', password: 'password123' })
      .expect(201);
    for (let i = 0; i < 5; i++) {
      await http
        .post('/auth/login')
        .send({ nickname: '잠금테스트', password: 'wrong-pass' })
        .expect(401);
    }
    const locked = await http
      .post('/auth/login')
      .send({ nickname: '잠금테스트', password: 'password123' })
      .expect(429);
    expect(locked.body.retryAfterSeconds).toBeGreaterThan(0);
    // 다른 계정은 영향을 받지 않는다
    await http
      .post('/auth/login')
      .send({ nickname: '형범', password: 'password123' })
      .expect(200);
  });

  it('없는 자료는 404, 잘못된 id는 400', async () => {
    await api.get('/documents/999999').expect(404);
    await api.get('/documents/abc').expect(400);
    await api
      .post('/questions/999999/attempts')
      .send({ selectedIndex: 0 })
      .expect(404);
  });
});

describe('서버 재시작', () => {
  it('processing에 멈춘 자료를 시작할 때 이어서 처리한다', async () => {
    const build = async () => {
      const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
        .overrideProvider(QuizGenerator)
        .useValue(new FakeQuizGenerator())
        .compile();
      const app = moduleRef.createNestApplication();
      configureApp(app);
      return app;
    };

    // 처리 도중 서버가 꺼진 상황을 DB에 직접 만든다.
    const first = await build();
    await first.init();
    const db = first.get<Database>(DB);
    const [user] = await db.query.users.findMany({ limit: 1 });
    const [stuck] = await db
      .insert(documents)
      .values({
        userId: user.id,
        title: '멈춘 자료',
        pageCount: 1,
        status: 'processing',
      })
      .returning();
    await db
      .insert(documentPages)
      .values({ documentId: stuck.id, pageNumber: 1, text: 'TCP 개요' });
    await first.close();

    const second = await build();
    await second.init(); // onApplicationBootstrap에서 다시 처리 시작
    await second.get(DocumentsService).whenIdle();
    const [after] = await second
      .get<Database>(DB)
      .select({ status: documents.status })
      .from(documents)
      .where(eq(documents.id, stuck.id));
    expect(after.status).toBe('ready');
    await second.close();
  });
});

/** 개념마다 객관식 1개 + 주관식 1개를 만드는 생성기. focus가 오면 그 개념 문제만 새로 만든다. */
class ShortAnswerGenerator extends FakeQuizGenerator {
  focusCalls: GenerateFocus[] = [];

  async generate(
    chunk: PageChunk,
    focus?: GenerateFocus,
  ): Promise<GeneratedQuiz> {
    this.calls.push(chunk);
    if (focus) {
      this.focusCalls.push(focus);
      return {
        concepts: [
          {
            name: focus.name,
            summary: focus.summary,
            pageNumbers: chunk.pages.map((p) => p.pageNumber),
            questions: [
              {
                prompt: '새로 만든 객관식',
                solution: '',
                choices: ['정답', '오답1', '오답2', '오답3'],
                answerIndex: 0,
                answerText: '정답',
                explanation: '해설',
              },
              {
                // 기존 문제와 같은 문제 → 저장하지 않아야 한다
                prompt: focus.existingPrompts[0],
                solution: '',
                choices: ['정답', '오답1', '오답2', '오답3'],
                answerIndex: 0,
                answerText: '정답',
                explanation: '해설',
              },
            ],
            shortAnswers: [],
          },
        ],
      };
    }
    return {
      concepts: [
        {
          name: '포인터',
          summary: '포인터는 변수의 주소를 저장하는 변수다.',
          pageNumbers: [1],
          questions: [
            {
              prompt: '포인터가 저장하는 것은?',
              solution: '',
              choices: ['주소', '값', '타입', '크기'],
              answerIndex: 0,
              answerText: '주소',
              explanation: '포인터는 주소를 저장한다.',
            },
          ],
          shortAnswers: [
            {
              prompt: 'int *p = &i; 에서 p와 *p의 의미를 설명하시오.',
              modelAnswer:
                'p는 i의 주소를 저장하고, *p는 그 주소에 있는 i의 값을 가리킨다.',
              keyPoints: ['i의 주소', 'i의 값'],
              explanation: '&는 주소, *는 간접 참조 연산자다.',
            },
          ],
        },
        {
          name: '배열',
          summary: '같은 타입의 값을 연속된 메모리에 저장한다.',
          pageNumbers: [2],
          questions: [
            {
              prompt: '크기가 n인 배열의 마지막 인덱스는?',
              solution: '',
              choices: ['n-1', 'n', '1', '0'],
              answerIndex: 0,
              answerText: 'n-1',
              explanation: '인덱스는 0부터 시작한다.',
            },
          ],
          shortAnswers: [],
        },
      ],
    };
  }
}

describe('주관식 AI 채점 · 취약 개념 복습', () => {
  let app: INestApplication;
  let generator: ShortAnswerGenerator;
  let http: ReturnType<typeof request>;
  let token: string;
  const api = {
    get: (url: string) => http.get(url).set('Authorization', `Bearer ${token}`),
    post: (url: string) =>
      http.post(url).set('Authorization', `Bearer ${token}`),
  };
  let documentId: number;
  type Q = { id: number; type: string; conceptName: string; choices: string[] };
  let list: Q[];
  const find = (type: string, concept: string) =>
    list.find((q) => q.type === type && q.conceptName === concept)!;

  beforeAll(async () => {
    generator = new ShortAnswerGenerator();
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(QuizGenerator)
      .useValue(generator)
      .compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    http = request(app.getHttpServer());

    const res = await http
      .post('/auth/signup')
      .send({ nickname: '주관식', password: 'password123' })
      .expect(201);
    token = res.body.token;
    const doc = await api
      .post('/documents')
      .attach('file', pdf, {
        filename: 'c-pointer.pdf',
        contentType: 'application/pdf',
      })
      .expect(202);
    documentId = doc.body.id;
    await app.get(DocumentsService).whenIdle();
    list = (await api.get(`/documents/${documentId}/questions`).expect(200))
      .body;
  });

  afterAll(async () => {
    await app.close();
  });

  it('주관식은 보기 없이 type만 다르게 나오고, 모범 답안·채점 기준은 숨긴다', () => {
    expect(list).toHaveLength(3);
    const sa = find('short_answer', '포인터');
    expect(sa.choices).toEqual([]);
    expect(sa).not.toHaveProperty('modelAnswer');
    expect(sa).not.toHaveProperty('keyPoints');
  });

  it('객관식·주관식에 맞지 않는 형식으로 답하면 400', async () => {
    await api
      .post(`/questions/${find('short_answer', '포인터').id}/attempts`)
      .send({ selectedIndex: 0 })
      .expect(400);
    await api
      .post(`/questions/${find('multiple_choice', '포인터').id}/attempts`)
      .send({ answerText: '주소' })
      .expect(400);
    await api
      .post(`/questions/${find('short_answer', '포인터').id}/attempts`)
      .send({ answerText: 'a'.repeat(1001) })
      .expect(400);
  });

  it('기준을 모두 담으면 정답, 맞힌 기준과 모범 답안을 함께 받는다', async () => {
    const res = await api
      .post(`/questions/${find('short_answer', '포인터').id}/attempts`)
      .send({ answerText: 'p에는 i의 주소가 들어 있고 *p는 i의 값이다.' })
      .expect(201);
    expect(res.body).toMatchObject({
      type: 'short_answer',
      isCorrect: true,
      verdict: 'correct',
      score: 100,
      matchedKeyPoints: [0, 1],
      keyPoints: ['i의 주소', 'i의 값'],
      modelAnswer: expect.stringContaining('i의 주소'),
      feedback: '채점 의견',
      concept: { name: '포인터' },
    });
  });

  it('일부만 담으면 부분 정답(오답 노트에 남음), 빈 답안은 AI를 부르지 않고 0점', async () => {
    const id = find('short_answer', '포인터').id;
    const partial = await api
      .post(`/questions/${id}/attempts`)
      .send({ answerText: 'p는 i의 주소다.' })
      .expect(201);
    expect(partial.body).toMatchObject({
      isCorrect: false,
      verdict: 'partial',
      score: 50,
      matchedKeyPoints: [0],
    });

    const before = generator.gradeCalls.length;
    const empty = await api
      .post(`/questions/${id}/attempts`)
      .send({ answerText: '   ' })
      .expect(201);
    expect(empty.body).toMatchObject({ verdict: 'incorrect', score: 0 });
    expect(generator.gradeCalls).toHaveLength(before);
  });

  it('AI 채점이 실패하면 503이고 풀이 기록은 남지 않는다', async () => {
    generator.gradeFail = true;
    await api
      .post(`/questions/${find('short_answer', '포인터').id}/attempts`)
      .send({ answerText: 'i의 주소, i의 값' })
      .expect(503);
    generator.gradeFail = false;

    const notes = await api
      .get(`/me/wrong-notes?documentId=${documentId}`)
      .expect(200);
    // 마지막으로 기록된 풀이는 빈 답안(0점)이다
    expect(notes.body).toEqual([
      expect.objectContaining({
        type: 'short_answer',
        lastAnswerText: '',
        lastScore: 0,
        modelAnswer: expect.any(String),
        keyPoints: ['i의 주소', 'i의 값'],
      }),
    ]);
  });

  it('취약 개념 복습은 틀린 문제를 먼저, 그다음 안 푼 문제를 주고 맞힌 문제는 뺀다', async () => {
    // 포인터 객관식은 맞히고, 배열 객관식은 틀린다
    await api
      .post(`/questions/${find('multiple_choice', '포인터').id}/attempts`)
      .send({ selectedIndex: 0 })
      .expect(201);
    await api
      .post(`/questions/${find('multiple_choice', '배열').id}/attempts`)
      .send({ selectedIndex: 1 })
      .expect(201);

    const res = await api
      .get(`/me/review-quiz?documentId=${documentId}`)
      .expect(200);
    // 배열(틀린 비율 1.0)의 틀린 문제 → 포인터 주관식(최근 0점)
    expect(
      res.body.map((q: Q & { reason: string }) => [
        q.conceptName,
        q.type,
        q.reason,
      ]),
    ).toEqual([
      ['배열', 'multiple_choice', 'wrong'],
      ['포인터', 'short_answer', 'wrong'],
    ]);
    for (const q of res.body) expect(q).not.toHaveProperty('answerIndex');
  });

  it('취약 개념으로 새 문제를 만들면 기존 문제와 겹치지 않는 문제만 추가된다', async () => {
    const concepts = (
      await api.get(`/documents/${documentId}/concepts`).expect(200)
    ).body;
    const array = concepts.find((c: { name: string }) => c.name === '배열');

    const res = await api
      .post(`/concepts/${array.id}/more-questions`)
      .expect(201);
    expect(res.body).toEqual({ added: 1, dropped: 0 });
    expect(generator.focusCalls.at(-1)).toMatchObject({
      name: '배열',
      existingPrompts: ['크기가 n인 배열의 마지막 인덱스는?'],
    });
    // 그 개념의 원본 페이지만 보낸다
    expect(generator.calls.at(-1)!.pages.map((p) => p.pageNumber)).toEqual([2]);

    const after = (
      await api.get(`/documents/${documentId}/questions`).expect(200)
    ).body;
    expect(after).toHaveLength(4);
    // 새 문제는 안 푼 문제로 복습 목록에 들어간다
    const review = (
      await api.get(`/me/review-quiz?documentId=${documentId}`).expect(200)
    ).body;
    expect(review.map((q: Q & { reason: string }) => q.reason)).toContain(
      'unsolved',
    );
  });

  it('다른 사람의 개념으로는 문제를 만들 수 없다', async () => {
    const other = await http
      .post('/auth/signup')
      .send({ nickname: '다른사람2', password: 'password123' })
      .expect(201);
    const concepts = (
      await api.get(`/documents/${documentId}/concepts`).expect(200)
    ).body;
    await http
      .post(`/concepts/${concepts[0].id}/more-questions`)
      .set('Authorization', `Bearer ${other.body.token}`)
      .expect(404);
    await http
      .get(`/me/review-quiz?documentId=${documentId}`)
      .set('Authorization', `Bearer ${other.body.token}`)
      .expect(404);
  });
});
