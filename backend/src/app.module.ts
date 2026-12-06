import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { DocumentsModule } from './documents/documents.module.js';
import { QuizModule } from './quiz/quiz.module.js';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    DocumentsModule,
    QuizModule,
  ],
})
export class AppModule {}
