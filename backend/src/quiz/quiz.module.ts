import { Module } from '@nestjs/common';
import { DbModule } from '../db/db.module.js';
import { DocumentsModule } from '../documents/documents.module.js';
import { UsersModule } from '../users/users.module.js';
import { QuizController } from './quiz.controller.js';
import { QuizService } from './quiz.service.js';

@Module({
  imports: [DbModule, DocumentsModule, UsersModule],
  controllers: [QuizController],
  providers: [QuizService],
})
export class QuizModule {}
