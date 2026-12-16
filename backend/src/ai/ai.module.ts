import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DbModule } from '../db/db.module.js';
import { AiUsageService } from './ai-usage.service.js';
import { ClaudeQuizGenerator, QuizGenerator } from './quiz-generator.js';
import { SampleQuizGenerator } from './sample-quiz-generator.js';

@Module({
  imports: [DbModule],
  providers: [
    AiUsageService,
    {
      provide: QuizGenerator,
      inject: [ConfigService],
      // QUIZ_GENERATOR=sample 이면 API 키 없이 예시 문제를 만든다 (화면 개발용).
      useFactory: (config: ConfigService): QuizGenerator =>
        config.get('QUIZ_GENERATOR') === 'sample'
          ? new SampleQuizGenerator()
          : new ClaudeQuizGenerator(config),
    },
  ],
  exports: [QuizGenerator, AiUsageService],
})
export class AiModule {}
