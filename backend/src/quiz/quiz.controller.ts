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
import { CHOICE_COUNT } from '../ai/generated-quiz.js';
import { CurrentUser } from '../auth/auth.guard.js';
import type { AuthUser } from '../auth/auth.service.js';
import { QuizService } from './quiz.service.js';

const idSchema = z.coerce.number().int().positive();
const attemptSchema = z.object({
  selectedIndex: z
    .number()
    .int()
    .min(0)
    .max(CHOICE_COUNT - 1),
});
const filterSchema = z.object({ documentId: idSchema.optional() });

@Controller()
export class QuizController {
  constructor(private readonly quiz: QuizService) {}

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
    return this.quiz.submitAttempt(user.id, id, body.selectedIndex);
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
