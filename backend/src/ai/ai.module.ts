import { Module } from '@nestjs/common';
import { ClaudeQuizGenerator, QuizGenerator } from './quiz-generator.js';

@Module({
  providers: [{ provide: QuizGenerator, useClass: ClaudeQuizGenerator }],
  exports: [QuizGenerator],
})
export class AiModule {}
