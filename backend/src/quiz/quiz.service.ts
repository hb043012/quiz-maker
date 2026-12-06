import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, asc, eq, sql } from 'drizzle-orm';
import { DB, type Database } from '../db/db.module.js';
import { attempts, concepts, documents, questions } from '../db/schema.js';
import { DocumentsService } from '../documents/documents.service.js';

export interface QuestionDto {
  id: number;
  conceptId: number;
  conceptName: string;
  prompt: string;
  choices: string[];
}

export interface AttemptResultDto {
  isCorrect: boolean;
  answerIndex: number;
  explanation: string;
  concept: { id: number; name: string; summary: string; pageNumbers: number[] };
}

export interface WrongNoteDto {
  questionId: number;
  documentId: number;
  prompt: string;
  choices: string[];
  answerIndex: number;
  lastSelectedIndex: number;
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
  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly documents: DocumentsService,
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

  /** 답 제출 → 채점 결과와, 틀렸을 때 바로 복습할 개념 카드를 함께 돌려준다. */
  async submitAttempt(
    userId: number,
    questionId: number,
    selectedIndex: number,
  ): Promise<AttemptResultDto> {
    const [row] = await this.db
      .select({
        answerIndex: questions.answerIndex,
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

    const isCorrect = row.answerIndex === selectedIndex;
    await this.db
      .insert(attempts)
      .values({ userId, questionId, selectedIndex, isCorrect });

    return {
      isCorrect,
      answerIndex: row.answerIndex,
      explanation: row.explanation,
      concept: {
        id: row.conceptId,
        name: row.conceptName,
        summary: row.conceptSummary,
        pageNumbers: row.conceptPages,
      },
    };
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
      prompt: string;
      choices: string[];
      answer_index: number;
      last_selected_index: number;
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
          a.question_id, a.selected_index, a.is_correct, a.created_at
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
      select q.id as question_id, q.document_id, q.prompt, q.choices, q.answer_index,
             l.selected_index as last_selected_index, q.explanation,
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
      prompt: r.prompt,
      choices: r.choices,
      answerIndex: r.answer_index,
      lastSelectedIndex: r.last_selected_index,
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
