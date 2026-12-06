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
import { UsersService } from '../users/users.service.js';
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
  constructor(
    private readonly quiz: QuizService,
    private readonly users: UsersService,
  ) {}

  @Get('documents/:id/questions')
  async questions(@Param('id', { schema: idSchema }) id: number) {
    return this.quiz.listQuestions(await this.users.getDemoUserId(), id);
  }

  /** 답 제출 (풀이 기록이 하나 생기므로 201) */
  @Post('questions/:id/attempts')
  @HttpCode(201)
  async attempt(
    @Param('id', { schema: idSchema }) id: number,
    @Body({ schema: attemptSchema }) body: z.infer<typeof attemptSchema>,
  ) {
    return this.quiz.submitAttempt(
      await this.users.getDemoUserId(),
      id,
      body.selectedIndex,
    );
  }

  /** 오답 노트 (?documentId=로 자료별로 볼 수 있음) */
  @Get('me/wrong-notes')
  async wrongNotes(
    @Query({ schema: filterSchema }) query: z.infer<typeof filterSchema>,
  ) {
    return this.quiz.wrongNotes(
      await this.users.getDemoUserId(),
      query.documentId,
    );
  }

  /** 취약 개념 */
  @Get('me/weak-concepts')
  async weakConcepts(
    @Query({ schema: filterSchema }) query: z.infer<typeof filterSchema>,
  ) {
    return this.quiz.weakConcepts(
      await this.users.getDemoUserId(),
      query.documentId,
    );
  }
}
