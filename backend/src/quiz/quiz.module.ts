import { Module } from '@nestjs/common';
import { AiModule } from '../ai/ai.module.js';
import { DbModule } from '../db/db.module.js';
import { DocumentsModule } from '../documents/documents.module.js';
import { QuizController } from './quiz.controller.js';
import { QuizService } from './quiz.service.js';

@Module({
  imports: [DbModule, AiModule, DocumentsModule],
  controllers: [QuizController],
  providers: [QuizService],
})
export class QuizModule {}
