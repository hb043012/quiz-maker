import {
  BadRequestException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  type OnApplicationBootstrap,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { and, asc, count, desc, eq, gte, inArray, sql } from 'drizzle-orm';
import {
  keepAgreedQuestions,
  keepGradableShortAnswers,
  toQuestionsToSolve,
} from '../ai/answer-check.js';
import { toGrade } from '../ai/answer-grading.js';
import { chunkPages, type PageChunk } from '../ai/chunk-pages.js';
import {
  mergeConcepts,
  validateGeneratedQuiz,
  type ValidConcept,
} from '../ai/generated-quiz.js';
import { AiUsageService } from '../ai/ai-usage.service.js';
import { type GenerateFocus, QuizGenerator } from '../ai/quiz-generator.js';
import { DB, type Database } from '../db/db.module.js';
import { concepts, documentPages, documents, questions } from '../db/schema.js';
import { PdfReadError, readPdfPages } from './pdf-text.js';

export const MAX_FILE_BYTES = 20 * 1024 * 1024;

export interface UploadedPdf {
  originalname: string;
  mimetype: string;
  size: number;
  buffer: Buffer;
}

export interface DocumentDto {
  id: number;
  title: string;
  pageCount: number;
  status: 'processing' | 'ready' | 'failed';
  errorMessage: string | null;
  /** AI가 만든 문제 중 검증에서 걸러진 수 */
  droppedQuestionCount: number;
  createdAt: Date;
}

export interface ConceptCardDto {
  id: number;
  name: string;
  summary: string;
  pageNumbers: number[];
  questionCount: number;
}

@Injectable()
export class DocumentsService implements OnApplicationBootstrap {
  private readonly logger = new Logger(DocumentsService.name);
  private readonly dailyUploadLimit: number;
  /** 문제를 만든 뒤 정답을 모르는 상태로 한 번 더 풀어서 정답이 맞는지 확인할지 */
  private readonly verifyAnswers: boolean;
  /** 처리 중인 작업. 테스트에서 끝날 때까지 기다리거나, 종료 시 정리하는 데 쓴다. */
  private readonly running = new Map<number, Promise<void>>();

  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly generator: QuizGenerator,
    private readonly usage: AiUsageService,
    config: ConfigService,
  ) {
    this.dailyUploadLimit = Number(config.get('DAILY_UPLOAD_LIMIT') ?? 5);
    this.verifyAnswers = config.get('QUIZ_VERIFY') !== 'false';
  }

  /**
   * 서버가 처리 도중 꺼졌다 켜지면 processing에 멈춘 자료가 남는다.
   * 페이지 원문(그림 포함)은 DB에 있으므로 시작할 때 이어서 처리한다.
   */
  async onApplicationBootstrap() {
    const stuck = await this.db
      .select({ id: documents.id })
      .from(documents)
      .where(eq(documents.status, 'processing'));
    for (const { id } of stuck) {
      this.logger.log(`document ${id}: 이전에 끝나지 않은 처리를 다시 시작`);
      this.startProcessing(id);
    }
  }

  async upload(
    userId: number,
    file: UploadedPdf | undefined,
  ): Promise<DocumentDto> {
    if (!file) throw new BadRequestException('file 필드로 PDF를 올려 주세요.');
    if (
      file.mimetype !== 'application/pdf' ||
      !file.originalname.toLowerCase().endsWith('.pdf')
    ) {
      throw new BadRequestException('PDF 파일만 올릴 수 있습니다.');
    }
    if (file.size > MAX_FILE_BYTES) {
      throw new BadRequestException('PDF는 20MB까지 올릴 수 있습니다.');
    }

    await this.assertUnderDailyLimit(userId);

    let pages;
    try {
      pages = await readPdfPages(new Uint8Array(file.buffer));
    } catch (e) {
      if (e instanceof PdfReadError) throw new BadRequestException(e.message);
      throw e;
    }

    const title = file.originalname.replace(/\.pdf$/i, '');
    const doc = await this.db.transaction(async (tx) => {
      const [created] = await tx
        .insert(documents)
        .values({ userId, title, pageCount: pages.length })
        .returning();
      await tx.insert(documentPages).values(
        pages.map((p) => ({
          documentId: created.id,
          pageNumber: p.pageNumber,
          text: p.text,
          image: p.image ?? null,
        })),
      );
      return created;
    });

    // AI 처리는 오래 걸리므로 응답을 먼저 돌려주고 뒤에서 처리한다.
    // 클라이언트는 GET /documents/:id 로 status가 ready가 될 때까지 확인한다.
    this.startProcessing(doc.id);

    return toDocumentDto(doc);
  }

  private async assertUnderDailyLimit(userId: number) {
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const [{ value }] = await this.db
      .select({ value: count() })
      .from(documents)
      .where(
        and(eq(documents.userId, userId), gte(documents.createdAt, since)),
      );
    if (value >= this.dailyUploadLimit) {
      throw new HttpException(
        `하루에 PDF는 ${this.dailyUploadLimit}개까지 올릴 수 있습니다.`,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }

  private startProcessing(documentId: number) {
    if (this.running.has(documentId)) return;
    const job = this.process(documentId).finally(() =>
      this.running.delete(documentId),
    );
    this.running.set(documentId, job);
  }

  /** 진행 중인 처리가 모두 끝날 때까지 기다린다 (테스트·종료용). */
  async whenIdle(): Promise<void> {
    await Promise.all(this.running.values());
  }

  private async process(documentId: number): Promise<void> {
    try {
      const pages = await this.db
        .select({
          pageNumber: documentPages.pageNumber,
          text: documentPages.text,
          image: documentPages.image,
        })
        .from(documentPages)
        .where(eq(documentPages.documentId, documentId))
        .orderBy(asc(documentPages.pageNumber));

      const results: ValidConcept[][] = [];
      let dropped = 0;
      // 비용과 API 요청 제한을 고려해 묶음을 하나씩 순서대로 처리한다.
      const chunks = chunkPages(
        pages.map((p) => ({ ...p, image: p.image ?? undefined })),
      );
      for (const chunk of chunks) {
        const { concepts: checked, dropped: droppedInChunk } =
          await this.generateChecked(documentId, chunk);
        results.push(checked);
        dropped += droppedInChunk;
      }

      const merged = mergeConcepts(results);
      const questionTotal = merged.reduce(
        (n, c) => n + c.questions.length + c.shortAnswers.length,
        0,
      );
      if (merged.length === 0 || questionTotal === 0) {
        throw new Error('검증을 통과한 문제가 하나도 없습니다.');
      }

      await this.db.transaction(async (tx) => {
        // 재시작으로 다시 처리하는 경우를 위해 이전에 저장된 결과를 지운다.
        await tx.delete(concepts).where(eq(concepts.documentId, documentId));
        for (const concept of merged) {
          const [savedConcept] = await tx
            .insert(concepts)
            .values({
              documentId,
              name: concept.name,
              summary: concept.summary,
              pageNumbers: concept.pageNumbers,
            })
            .returning({ id: concepts.id });
          const rows = questionRows(documentId, savedConcept.id, concept);
          if (rows.length > 0) await tx.insert(questions).values(rows);
        }
        await tx
          .update(documents)
          .set({ status: 'ready', droppedQuestionCount: dropped })
          .where(eq(documents.id, documentId));
      });
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      this.logger.error(`document ${documentId} 처리 실패: ${message}`);
      await this.db
        .update(documents)
        .set({
          status: 'failed',
          errorMessage: '문제 생성에 실패했습니다. 잠시 후 다시 시도해 주세요.',
        })
        .where(eq(documents.id, documentId));
    }
  }

  /**
   * 한 묶음에서 문제를 만들고 두 단계로 검증한다.
   * 1) 형식·정답 일치 검사 (validateGeneratedQuiz)
   * 2) 독립 풀이: 정답을 숨긴 채 다시 풀게 해서 같은 답이 나온 문제만 남긴다
   */
  private async generateChecked(
    documentId: number,
    chunk: PageChunk,
    focus?: GenerateFocus,
  ) {
    const generated = await this.generator.generate(chunk, focus);
    const allowed = new Set(chunk.pages.map((p) => p.pageNumber));
    const validated = validateGeneratedQuiz(generated, allowed);
    let result = validated.concepts;
    let disagreed = 0;

    const toSolve = toQuestionsToSolve(result);
    if (this.verifyAnswers && toSolve.length > 0) {
      const solved = await this.generator.solve(chunk, toSolve);
      ({ concepts: result, disagreed } = keepAgreedQuestions(result, solved));
    }
    if (this.verifyAnswers && result.some((c) => c.shortAnswers.length > 0)) {
      // 주관식은 모범 답안을 채점해 봐서 만점이 나오는 문제만 남긴다.
      const grades = await Promise.all(
        result.map((c) =>
          Promise.all(
            c.shortAnswers.map(async (q) =>
              toGrade(
                await this.generator.grade({
                  prompt: q.prompt,
                  modelAnswer: q.modelAnswer,
                  keyPoints: q.keyPoints,
                  answerText: q.modelAnswer,
                }),
                q.keyPoints.length,
              ),
            ),
          ),
        ),
      );
      const checked = keepGradableShortAnswers(result, grades);
      result = checked.concepts;
      disagreed += checked.disagreed;
    }

    const dropped = validated.droppedQuestions + disagreed;
    if (dropped > 0) {
      this.logger.warn(
        `document ${documentId}: 형식 검사에서 ${validated.droppedQuestions}문제, ` +
          `독립 풀이·모범 답안 채점 불일치로 ${disagreed}문제를 제외`,
      );
    }
    return { concepts: result, dropped };
  }

  /**
   * 취약 개념 추가 문제: 자주 틀리는 개념의 원본 페이지만 다시 보내서,
   * 기존 문제와 다른 각도의 문제를 더 만든다. 업로드 때와 같은 2단계 검증을 거친다.
   * AI 응답을 기다렸다가 새로 만든 문제 수를 돌려준다.
   */
  async generateMore(
    userId: number,
    conceptId: number,
  ): Promise<{ added: number; dropped: number }> {
    const [concept] = await this.db
      .select({
        id: concepts.id,
        documentId: concepts.documentId,
        name: concepts.name,
        summary: concepts.summary,
        pageNumbers: concepts.pageNumbers,
        status: documents.status,
      })
      .from(concepts)
      .innerJoin(documents, eq(documents.id, concepts.documentId))
      .where(and(eq(concepts.id, conceptId), eq(documents.userId, userId)));
    if (!concept) throw new NotFoundException('개념을 찾을 수 없습니다.');
    if (concept.status !== 'ready') {
      throw new BadRequestException('문제 생성이 끝난 자료만 가능합니다.');
    }

    await this.usage.consume(userId, 'generate_more');

    const pages = await this.db
      .select({
        pageNumber: documentPages.pageNumber,
        text: documentPages.text,
        image: documentPages.image,
      })
      .from(documentPages)
      .where(
        and(
          eq(documentPages.documentId, concept.documentId),
          inArray(documentPages.pageNumber, concept.pageNumbers),
        ),
      )
      .orderBy(asc(documentPages.pageNumber));
    // 개념 하나의 페이지는 보통 몇 쪽이라 첫 묶음이면 충분하다.
    const [chunk] = chunkPages(
      pages.map((p) => ({ ...p, image: p.image ?? undefined })),
    );
    if (!chunk) throw new BadRequestException('개념의 원본 페이지가 없습니다.');

    const existing = await this.db
      .select({ prompt: questions.prompt })
      .from(questions)
      .where(eq(questions.conceptId, conceptId));

    const { concepts: generated, dropped } = await this.generateChecked(
      concept.documentId,
      chunk,
      {
        name: concept.name,
        summary: concept.summary,
        existingPrompts: existing.map((q) => q.prompt),
      },
    );

    // AI가 개념 이름을 조금 바꿔 쓰거나 여러 개로 나눠도 모두 이 개념의 문제로 저장한다.
    // 기존 문제와 글자가 같은 문제는 뺀다.
    const seen = new Set(existing.map((q) => q.prompt.replace(/\s+/g, '')));
    const fresh = <T extends { prompt: string }>(list: T[]) =>
      list.filter((q) => {
        const key = q.prompt.replace(/\s+/g, '');
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
    const rows = questionRows(concept.documentId, conceptId, {
      questions: fresh(generated.flatMap((c) => c.questions)),
      shortAnswers: fresh(generated.flatMap((c) => c.shortAnswers)),
    });
    if (rows.length > 0) await this.db.insert(questions).values(rows);
    return { added: rows.length, dropped };
  }

  async list(userId: number): Promise<DocumentDto[]> {
    const rows = await this.db
      .select()
      .from(documents)
      .where(eq(documents.userId, userId))
      .orderBy(desc(documents.createdAt));
    return rows.map(toDocumentDto);
  }

  async get(userId: number, documentId: number): Promise<DocumentDto> {
    return toDocumentDto(await this.findOwned(userId, documentId));
  }

  /** 개념별 요약 카드 */
  async conceptCards(
    userId: number,
    documentId: number,
  ): Promise<ConceptCardDto[]> {
    await this.findOwned(userId, documentId);
    return this.db
      .select({
        id: concepts.id,
        name: concepts.name,
        summary: concepts.summary,
        pageNumbers: concepts.pageNumbers,
        questionCount: sql<number>`cast(count(${questions.id}) as int)`,
      })
      .from(concepts)
      .leftJoin(questions, eq(questions.conceptId, concepts.id))
      .where(eq(concepts.documentId, documentId))
      .groupBy(concepts.id)
      .orderBy(asc(concepts.id));
  }

  /** 다른 사람의 자료는 없는 것처럼 404로 응답한다. */
  async findOwned(userId: number, documentId: number) {
    const [doc] = await this.db
      .select()
      .from(documents)
      .where(and(eq(documents.id, documentId), eq(documents.userId, userId)));
    if (!doc) throw new NotFoundException('자료를 찾을 수 없습니다.');
    return doc;
  }
}

/** 검증을 통과한 객관식·주관식을 questions 테이블 행으로 바꾼다. */
function questionRows(
  documentId: number,
  conceptId: number,
  concept: Pick<ValidConcept, 'questions' | 'shortAnswers'>,
): (typeof questions.$inferInsert)[] {
  return [
    ...concept.questions.map((q) => ({
      documentId,
      conceptId,
      type: 'multiple_choice' as const,
      ...q,
    })),
    ...concept.shortAnswers.map((q) => ({
      documentId,
      conceptId,
      type: 'short_answer' as const,
      prompt: q.prompt,
      choices: [],
      answerIndex: null,
      modelAnswer: q.modelAnswer,
      keyPoints: q.keyPoints,
      explanation: q.explanation,
    })),
  ];
}

function toDocumentDto(row: typeof documents.$inferSelect): DocumentDto {
  return {
    id: row.id,
    title: row.title,
    pageCount: row.pageCount,
    status: row.status,
    errorMessage: row.errorMessage,
    droppedQuestionCount: row.droppedQuestionCount,
    createdAt: row.createdAt,
  };
}
