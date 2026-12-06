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
import { and, asc, count, desc, eq, gte, sql } from 'drizzle-orm';
import { keepAgreedQuestions, toQuestionsToSolve } from '../ai/answer-check.js';
import { chunkPages, type PageChunk } from '../ai/chunk-pages.js';
import {
  mergeConcepts,
  validateGeneratedQuiz,
  type ValidConcept,
} from '../ai/generated-quiz.js';
import { QuizGenerator } from '../ai/quiz-generator.js';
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
      const questionTotal = merged.reduce((n, c) => n + c.questions.length, 0);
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
          if (concept.questions.length > 0) {
            await tx.insert(questions).values(
              concept.questions.map((q) => ({
                documentId,
                conceptId: savedConcept.id,
                ...q,
              })),
            );
          }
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
  private async generateChecked(documentId: number, chunk: PageChunk) {
    const generated = await this.generator.generate(chunk);
    const allowed = new Set(chunk.pages.map((p) => p.pageNumber));
    const validated = validateGeneratedQuiz(generated, allowed);
    let result = validated.concepts;
    let disagreed = 0;

    const toSolve = toQuestionsToSolve(result);
    if (this.verifyAnswers && toSolve.length > 0) {
      const solved = await this.generator.solve(chunk, toSolve);
      ({ concepts: result, disagreed } = keepAgreedQuestions(result, solved));
    }

    const dropped = validated.droppedQuestions + disagreed;
    if (dropped > 0) {
      this.logger.warn(
        `document ${documentId}: 형식 검사에서 ${validated.droppedQuestions}문제, ` +
          `독립 풀이 불일치로 ${disagreed}문제를 제외`,
      );
    }
    return { concepts: result, dropped };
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
