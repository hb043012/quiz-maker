import { Module } from '@nestjs/common';
import { AiModule } from '../ai/ai.module.js';
import { DbModule } from '../db/db.module.js';
import { UsersModule } from '../users/users.module.js';
import { DocumentsController } from './documents.controller.js';
import { DocumentsService } from './documents.service.js';

@Module({
  imports: [DbModule, AiModule, UsersModule],
  controllers: [DocumentsController],
  providers: [DocumentsService],
  exports: [DocumentsService],
})
export class DocumentsModule {}
