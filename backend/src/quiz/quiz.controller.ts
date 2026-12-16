import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import { z } from 'zod';
import { MAX_ANSWER_LENGTH } from '../ai/answer-grading.js';
import { CHOICE_COUNT } from '../ai/generated-quiz.js';
import { DocumentsService } from '../documents/documents.service.js';
import { CurrentUser } from '../auth/auth.guard.js';
import type { AuthUser } from '../auth/auth.service.js';
import { QuizService } from './quiz.service.js';

const idSchema = z.coerce.number().int().positive();
// 객관식은 { selectedIndex }, 주관식은 { answerText }
const attemptSchema = z.union([
  z.object({
    selectedIndex: z
      .number()
      .int()
      .min(0)
      .max(CHOICE_COUNT - 1),
  }),
  z.object({ answerText: z.string().max(MAX_ANSWER_LENGTH) }),
]);
const filterSchema = z.object({ documentId: idSchema.optional() });
const reviewSchema = filterSchema.extend({
  limit: z.coerce.number().int().min(1).max(30).default(10),
});

@Controller()
export class QuizController {
  constructor(
    private readonly quiz: QuizService,
    private readonly documents: DocumentsService,
  ) {}

  @Get('documents/:id/questions')
  questions(
    @CurrentUser() user: AuthUser,
    @Param('id', { schema: idSchema }) id: number,
  ) {
    return this.quiz.listQuestions(user.id, id);
  }

  /** 답 제출 (풀이 기록이 하나 생기므로 201) */
  @Post('questions/:id/attempts')
  @HttpCode(201)
  attempt(
    @CurrentUser() user: AuthUser,
    @Param('id', { schema: idSchema }) id: number,
    @Body({ schema: attemptSchema }) body: z.infer<typeof attemptSchema>,
  ) {
    return this.quiz.submitAttempt(user.id, id, body);
  }

  /** 취약 개념 복습: 자주 틀리는 개념의 틀린 문제·안 푼 문제 */
  @Get('me/review-quiz')
  reviewQuiz(
    @CurrentUser() user: AuthUser,
    @Query({ schema: reviewSchema }) query: z.infer<typeof reviewSchema>,
  ) {
    return this.quiz.reviewQuiz(user.id, query.documentId, query.limit);
  }

  /** 취약 개념으로 AI가 새 문제(객관식 2 + 주관식 1)를 더 만든다 */
  @Post('concepts/:id/more-questions')
  @HttpCode(201)
  moreQuestions(
    @CurrentUser() user: AuthUser,
    @Param('id', { schema: idSchema }) id: number,
  ) {
    return this.documents.generateMore(user.id, id);
  }

  /** 오답 노트 (?documentId=로 자료별로 볼 수 있음) */
  @Get('me/wrong-notes')
  wrongNotes(
    @CurrentUser() user: AuthUser,
    @Query({ schema: filterSchema }) query: z.infer<typeof filterSchema>,
  ) {
    return this.quiz.wrongNotes(user.id, query.documentId);
  }

  /** 취약 개념 */
  @Get('me/weak-concepts')
  weakConcepts(
    @CurrentUser() user: AuthUser,
    @Query({ schema: filterSchema }) query: z.infer<typeof filterSchema>,
  ) {
    return this.quiz.weakConcepts(user.id, query.documentId);
  }
}
