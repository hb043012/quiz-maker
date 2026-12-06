import { readFileSync } from 'node:fs';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { PageChunk } from '../src/ai/chunk-pages.js';
import type { GeneratedQuiz } from '../src/ai/generated-quiz.js';
import { QuizGenerator } from '../src/ai/quiz-generator.js';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app.setup.js';
import { DocumentsService } from '../src/documents/documents.service.js';

const pdf = readFileSync(
  new URL('./fixtures/tcp-lecture.pdf', import.meta.url),
);

/** 실제 Claude API 대신 쓰는 가짜 생성기. 정답은 항상 0번 보기. */
class FakeQuizGenerator extends QuizGenerator {
  fail = false;
  calls: PageChunk[] = [];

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
              choices: ['a', 'b', 'c'],
              answerIndex: 0,
              explanation: '검증에서 버려져야 함',
            },
          ],
        },
        {
          name: '흐름 제어',
          summary:
            '수신 버퍼가 넘치지 않도록 윈도우 크기로 송신 속도를 조절한다.',
          pageNumbers: [2],
          questions: [
            {
              prompt: '흐름 제어에 쓰이는 방식은?',
              choices: ['슬라이딩 윈도우', '3-way handshake', 'DNS', 'ARP'],
              answerIndex: 0,
              explanation: '윈도우 크기로 송신량을 조절한다.',
            },
          ],
        },
      ],
    };
  }
}

describe('PDF 업로드 → 문제 풀기 → 오답 노트', () => {
  let app: INestApplication;
  let generator: FakeQuizGenerator;
  let http: ReturnType<typeof request>;

  const upload = (name = 'tcp-lecture.pdf') =>
    http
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

  it('PDF가 아닌 파일은 400', async () => {
    await http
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

    const doc = await http.get(`/documents/${documentId}`).expect(200);
    expect(doc.body.status).toBe('ready');
  });

  it('개념 카드에는 요약과 실제로 있는 페이지 번호만 나온다', async () => {
    const res = await http.get(`/documents/${documentId}/concepts`).expect(200);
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
    const res = await http
      .get(`/documents/${documentId}/questions`)
      .expect(200);
    expect(res.body).toHaveLength(2); // 보기 3개짜리 문제는 버려졌다
    for (const q of res.body) {
      expect(q).not.toHaveProperty('answerIndex');
      expect(q).not.toHaveProperty('explanation');
      expect(q.choices).toHaveLength(4);
    }
    questionIds = res.body.map((q: { id: number }) => q.id);
  });

  it('보기 번호가 범위를 벗어나면 400', async () => {
    await http
      .post(`/questions/${questionIds[0]}/attempts`)
      .send({ selectedIndex: 4 })
      .expect(400);
    await http
      .post(`/questions/${questionIds[0]}/attempts`)
      .send({})
      .expect(400);
  });

  it('틀리면 정답·해설과 복습할 개념 카드를 함께 받는다', async () => {
    const res = await http
      .post(`/questions/${questionIds[0]}/attempts`)
      .send({ selectedIndex: 2 })
      .expect(201);
    expect(res.body).toMatchObject({
      isCorrect: false,
      answerIndex: 0,
      concept: { name: '3-way handshake', pageNumbers: [1] },
    });

    await http
      .post(`/questions/${questionIds[1]}/attempts`)
      .send({ selectedIndex: 0 })
      .expect(201);
  });

  it('오답 노트와 취약 개념에 틀린 문제가 나온다', async () => {
    const notes = await http.get('/me/wrong-notes').expect(200);
    expect(notes.body).toHaveLength(1);
    expect(notes.body[0]).toMatchObject({
      questionId: questionIds[0],
      lastSelectedIndex: 2,
      wrongCount: 1,
    });

    const weak = await http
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
    const res = await http
      .post(`/questions/${questionIds[0]}/attempts`)
      .send({ selectedIndex: 0 })
      .expect(201);
    expect(res.body.isCorrect).toBe(true);

    expect((await http.get('/me/wrong-notes').expect(200)).body).toEqual([]);
    const weak = await http.get('/me/weak-concepts').expect(200);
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

    const doc = await http.get(`/documents/${res.body.id}`).expect(200);
    expect(doc.body.status).toBe('failed');
    expect(doc.body.errorMessage).toBeTruthy();
  });

  it('하루 업로드 한도를 넘으면 429', async () => {
    await upload().expect(202); // 세 번째 업로드 (한도 3)
    await waitForProcessing();
    await upload().expect(429);
  });

  it('없는 자료는 404, 잘못된 id는 400', async () => {
    await http.get('/documents/999999').expect(404);
    await http.get('/documents/abc').expect(400);
    await http
      .post('/questions/999999/attempts')
      .send({ selectedIndex: 0 })
      .expect(404);
  });
});
