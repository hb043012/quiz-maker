import {
  BadRequestException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { AiUsageService } from '../ai/ai-usage.service.js';
import {
  emptyAnswerGrade,
  type Grade,
  MAX_ANSWER_LENGTH,
  toGrade,
  type Verdict,
} from '../ai/answer-grading.js';
import { QuizGenerator } from '../ai/quiz-generator.js';
import { and, asc, eq, sql } from 'drizzle-orm';
import { DB, type Database } from '../db/db.module.js';
import { attempts, concepts, documents, questions } from '../db/schema.js';
import { DocumentsService } from '../documents/documents.service.js';

export type QuestionType = 'multiple_choice' | 'short_answer';

export interface QuestionDto {
  id: number;
  type: QuestionType;
  conceptId: number;
  conceptName: string;
  prompt: string;
  /** 객관식 보기. 주관식은 빈 배열 */
  choices: string[];
}

export interface ReviewQuestionDto extends QuestionDto {
  /** wrong: 최근에 틀린 문제, unsolved: 취약 개념인데 아직 안 푼 문제 */
  reason: 'wrong' | 'unsolved';
  conceptWrongRate: number;
}

/** 객관식은 selectedIndex, 주관식은 answerText */
export type AttemptInput = { selectedIndex: number } | { answerText: string };

type ConceptCard = {
  id: number;
  name: string;
  summary: string;
  pageNumbers: number[];
};

export type AttemptResultDto =
  | {
      type: 'multiple_choice';
      isCorrect: boolean;
      answerIndex: number;
      explanation: string;
      concept: ConceptCard;
    }
  | {
      type: 'short_answer';
      isCorrect: boolean;
      verdict: Verdict;
      score: number;
      feedback: string;
      keyPoints: string[];
      /** 답안에 담긴 채점 기준의 위치 */
      matchedKeyPoints: number[];
      modelAnswer: string;
      explanation: string;
      concept: ConceptCard;
    };

export interface WrongNoteDto {
  questionId: number;
  documentId: number;
  type: QuestionType;
  prompt: string;
  choices: string[];
  answerIndex: number | null;
  lastSelectedIndex: number | null;
  /** 주관식: 마지막 답안·점수·채점 의견, 모범 답안 */
  lastAnswerText: string | null;
  lastScore: number | null;
  lastFeedback: string | null;
  modelAnswer: string | null;
  keyPoints: string[] | null;
  explanation: string;
  wrongCount: number;
  lastAttemptAt: Date;
  concept: { id: number; name: string; summary: string; pageNumbers: number[] };
}

export interface WeakConceptDto {
  conceptId: number;
  documentId: number;
  name: string;
  summary: string;
  pageNumbers: number[];
  attemptCount: number;
  wrongCount: number;
  wrongRate: number;
}

@Injectable()
export class QuizService {
  private readonly logger = new Logger(QuizService.name);

  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly documents: DocumentsService,
    private readonly generator: QuizGenerator,
    private readonly usage: AiUsageService,
  ) {}

  /** 문제 목록. 정답과 해설은 풀기 전에 보이면 안 되므로 빼고 보낸다. */
  async listQuestions(
    userId: number,
    documentId: number,
  ): Promise<QuestionDto[]> {
    await this.documents.findOwned(userId, documentId);
    return this.db
      .select({
        id: questions.id,
        type: questions.type,
        conceptId: questions.conceptId,
        conceptName: concepts.name,
        prompt: questions.prompt,
        choices: questions.choices,
      })
      .from(questions)
      .innerJoin(concepts, eq(concepts.id, questions.conceptId))
      .where(eq(questions.documentId, documentId))
      .orderBy(asc(questions.id));
  }

  /**
   * 답 제출 → 채점 결과와, 틀렸을 때 바로 복습할 개념 카드를 함께 돌려준다.
   * 객관식은 정답 번호로 바로 채점하고, 주관식은 AI가 채점 기준별로 판단한다.
   */
  async submitAttempt(
    userId: number,
    questionId: number,
    input: AttemptInput,
  ): Promise<AttemptResultDto> {
    const [row] = await this.db
      .select({
        type: questions.type,
        prompt: questions.prompt,
        answerIndex: questions.answerIndex,
        modelAnswer: questions.modelAnswer,
        keyPoints: questions.keyPoints,
        explanation: questions.explanation,
        conceptId: concepts.id,
        conceptName: concepts.name,
        conceptSummary: concepts.summary,
        conceptPages: concepts.pageNumbers,
      })
      .from(questions)
      .innerJoin(concepts, eq(concepts.id, questions.conceptId))
      .innerJoin(documents, eq(documents.id, questions.documentId))
      .where(and(eq(questions.id, questionId), eq(documents.userId, userId)));
    if (!row) throw new NotFoundException('문제를 찾을 수 없습니다.');

    const concept = {
      id: row.conceptId,
      name: row.conceptName,
      summary: row.conceptSummary,
      pageNumbers: row.conceptPages,
    };

    if (row.type === 'multiple_choice') {
      if (!('selectedIndex' in input)) {
        throw new BadRequestException('객관식은 selectedIndex로 답해 주세요.');
      }
      const isCorrect = row.answerIndex === input.selectedIndex;
      await this.db.insert(attempts).values({
        userId,
        questionId,
        selectedIndex: input.selectedIndex,
        isCorrect,
      });
      return {
        type: 'multiple_choice',
        isCorrect,
        answerIndex: row.answerIndex!,
        explanation: row.explanation,
        concept,
      };
    }

    if (!('answerText' in input)) {
      throw new BadRequestException('주관식은 answerText로 답해 주세요.');
    }
    const answerText = input.answerText.trim();
    const keyPoints = row.keyPoints ?? [];
    const grade = await this.grade(userId, {
      prompt: row.prompt,
      modelAnswer: row.modelAnswer ?? '',
      keyPoints,
      answerText,
    });
    const isCorrect = grade.verdict === 'correct';
    await this.db.insert(attempts).values({
      userId,
      questionId,
      answerText,
      score: grade.score,
      feedback: grade.feedback,
      isCorrect,
    });
    return {
      type: 'short_answer',
      isCorrect,
      verdict: grade.verdict,
      score: grade.score,
      feedback: grade.feedback,
      keyPoints,
      matchedKeyPoints: grade.matchedKeyPoints,
      modelAnswer: row.modelAnswer ?? '',
      explanation: row.explanation,
      concept,
    };
  }

  private async grade(
    userId: number,
    req: {
      prompt: string;
      modelAnswer: string;
      keyPoints: string[];
      answerText: string;
    },
  ): Promise<Grade> {
    if (!req.answerText) return emptyAnswerGrade();
    if (req.answerText.length > MAX_ANSWER_LENGTH) {
      throw new BadRequestException(
        `답안은 ${MAX_ANSWER_LENGTH}자까지 쓸 수 있습니다.`,
      );
    }
    await this.usage.consume(userId, 'grade');
    try {
      const result = await this.generator.grade(req);
      return toGrade(result, req.keyPoints.length);
    } catch (e) {
      this.logger.error(
        `주관식 채점 실패: ${e instanceof Error ? e.message : String(e)}`,
      );
      // 채점하지 못한 답안은 기록하지 않는다 (오답으로 잘못 남지 않게).
      throw new ServiceUnavailableException(
        'AI 채점에 실패했습니다. 잠시 후 다시 제출해 주세요.',
      );
    }
  }

  /**
   * 취약 개념 복습 문제: 틀린 비율이 높은 개념의 문제 중
   * 1) 최근에 틀린 문제를 먼저, 2) 아직 안 푼 문제를 다음으로 골라 준다.
   * 최근에 맞힌 문제는 빼서, 같은 문제만 반복하지 않게 한다.
   */
  async reviewQuiz(
    userId: number,
    documentId: number | undefined,
    limit: number,
  ): Promise<ReviewQuestionDto[]> {
    if (documentId !== undefined)
      await this.documents.findOwned(userId, documentId);
    const docFilter =
      documentId === undefined ? sql`` : sql`and c.document_id = ${documentId}`;
    const result = await this.db.execute<{
      id: number;
      type: QuestionType;
      concept_id: number;
      concept_name: string;
      prompt: string;
      choices: string[];
      attempted: boolean;
      wrong_rate: number;
    }>(sql`
      with latest as (
        select distinct on (a.question_id) a.question_id, a.is_correct
        from attempts a
        where a.user_id = ${userId}
        order by a.question_id, a.created_at desc, a.id desc
      ),
      weak as (
        select c.id as concept_id,
               (count(a.id) filter (where not a.is_correct))::float / count(a.id) as wrong_rate,
               count(a.id) filter (where not a.is_correct) as wrong_count
        from concepts c
        join documents d on d.id = c.document_id and d.user_id = ${userId}
        join questions q on q.concept_id = c.id
        join attempts a on a.question_id = q.id and a.user_id = ${userId}
        where true ${docFilter}
        group by c.id
        having count(a.id) filter (where not a.is_correct) > 0
      )
      select q.id, q.type, c.id as concept_id, c.name as concept_name, q.prompt, q.choices,
             (l.question_id is not null) as attempted, w.wrong_rate
      from weak w
      join concepts c on c.id = w.concept_id
      join questions q on q.concept_id = c.id
      left join latest l on l.question_id = q.id
      where l.is_correct is distinct from true
      order by (l.question_id is not null) desc, w.wrong_rate desc, w.wrong_count desc, q.id
      limit ${limit}
    `);
    return result.rows.map((r) => ({
      id: r.id,
      type: r.type,
      conceptId: r.concept_id,
      conceptName: r.concept_name,
      prompt: r.prompt,
      choices: r.choices,
      reason: r.attempted ? 'wrong' : 'unsolved',
      conceptWrongRate: Math.round(r.wrong_rate * 100) / 100,
    }));
  }

  /**
   * 오답 노트: "가장 최근에 푼 결과가 오답"인 문제들.
   * 나중에 다시 풀어서 맞히면 오답 노트에서 빠진다.
   * DISTINCT ON으로 문제별 최신 시도 한 건만 고른다.
   */
  async wrongNotes(
    userId: number,
    documentId?: number,
  ): Promise<WrongNoteDto[]> {
    const docFilter =
      documentId === undefined ? sql`` : sql`and q.document_id = ${documentId}`;
    const result = await this.db.execute<{
      question_id: number;
      document_id: number;
      type: QuestionType;
      prompt: string;
      choices: string[];
      answer_index: number | null;
      last_selected_index: number | null;
      last_answer_text: string | null;
      last_score: number | null;
      last_feedback: string | null;
      model_answer: string | null;
      key_points: string[] | null;
      explanation: string;
      wrong_count: number;
      last_attempt_at: Date;
      concept_id: number;
      concept_name: string;
      concept_summary: string;
      concept_pages: number[];
    }>(sql`
      with latest as (
        select distinct on (a.question_id)
          a.question_id, a.selected_index, a.answer_text, a.score, a.feedback,
          a.is_correct, a.created_at
        from attempts a
        where a.user_id = ${userId}
        order by a.question_id, a.created_at desc, a.id desc
      ),
      wrong_counts as (
        select question_id, count(*)::int as wrong_count
        from attempts
        where user_id = ${userId} and not is_correct
        group by question_id
      )
      select q.id as question_id, q.document_id, q.type, q.prompt, q.choices, q.answer_index,
             l.selected_index as last_selected_index, l.answer_text as last_answer_text,
             l.score as last_score, l.feedback as last_feedback,
             q.model_answer, q.key_points, q.explanation,
             w.wrong_count, l.created_at as last_attempt_at,
             c.id as concept_id, c.name as concept_name, c.summary as concept_summary,
             c.page_numbers as concept_pages
      from latest l
      join questions q on q.id = l.question_id
      join concepts c on c.id = q.concept_id
      join wrong_counts w on w.question_id = q.id
      where not l.is_correct ${docFilter}
      order by w.wrong_count desc, l.created_at desc
    `);

    return result.rows.map((r) => ({
      questionId: r.question_id,
      documentId: r.document_id,
      type: r.type,
      prompt: r.prompt,
      choices: r.choices,
      answerIndex: r.answer_index,
      lastSelectedIndex: r.last_selected_index,
      lastAnswerText: r.last_answer_text,
      lastScore: r.last_score,
      lastFeedback: r.last_feedback,
      modelAnswer: r.model_answer,
      keyPoints: r.key_points,
      explanation: r.explanation,
      wrongCount: r.wrong_count,
      lastAttemptAt: new Date(r.last_attempt_at),
      concept: {
        id: r.concept_id,
        name: r.concept_name,
        summary: r.concept_summary,
        pageNumbers: r.concept_pages,
      },
    }));
  }

  /**
   * 취약 개념: 개념별로 푼 횟수 대비 틀린 비율이 높은 순.
   * 한 번 틀린 개념보다 여러 번 풀어서 자주 틀린 개념이 위로 오도록, 틀린 비율이 같으면 틀린 횟수로 정렬한다.
   */
  async weakConcepts(
    userId: number,
    documentId?: number,
  ): Promise<WeakConceptDto[]> {
    const docFilter =
      documentId === undefined ? sql`` : sql`and c.document_id = ${documentId}`;
    const result = await this.db.execute<{
      concept_id: number;
      document_id: number;
      name: string;
      summary: string;
      page_numbers: number[];
      attempt_count: number;
      wrong_count: number;
    }>(sql`
      select c.id as concept_id, c.document_id, c.name, c.summary, c.page_numbers,
             count(a.id)::int as attempt_count,
             count(a.id) filter (where not a.is_correct)::int as wrong_count
      from concepts c
      join questions q on q.concept_id = c.id
      join attempts a on a.question_id = q.id and a.user_id = ${userId}
      where true ${docFilter}
      group by c.id
      having count(a.id) filter (where not a.is_correct) > 0
      order by (count(a.id) filter (where not a.is_correct))::float / count(a.id) desc,
               count(a.id) filter (where not a.is_correct) desc,
               c.id
    `);

    return result.rows.map((r) => ({
      conceptId: r.concept_id,
      documentId: r.document_id,
      name: r.name,
      summary: r.summary,
      pageNumbers: r.page_numbers,
      attemptCount: r.attempt_count,
      wrongCount: r.wrong_count,
      wrongRate: Math.round((r.wrong_count / r.attempt_count) * 100) / 100,
    }));
  }
}
