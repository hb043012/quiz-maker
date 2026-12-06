import {
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { z } from 'zod';
import { UsersService } from '../users/users.service.js';
import {
  DocumentsService,
  MAX_FILE_BYTES,
  type UploadedPdf,
} from './documents.service.js';

const idSchema = z.coerce.number().int().positive();

@Controller('documents')
export class DocumentsController {
  constructor(
    private readonly documents: DocumentsService,
    private readonly users: UsersService,
  ) {}

  /** PDF 업로드 → 202로 바로 응답하고, 문제 생성은 뒤에서 진행 (status: processing) */
  @Post()
  @HttpCode(202)
  @UseInterceptors(
    FileInterceptor('file', { limits: { fileSize: MAX_FILE_BYTES + 1 } }),
  )
  async upload(@UploadedFile() file: UploadedPdf | undefined) {
    return this.documents.upload(await this.users.getDemoUserId(), file);
  }

  @Get()
  async list() {
    return this.documents.list(await this.users.getDemoUserId());
  }

  @Get(':id')
  async get(@Param('id', { schema: idSchema }) id: number) {
    return this.documents.get(await this.users.getDemoUserId(), id);
  }

  /** 개념별 요약 카드 */
  @Get(':id/concepts')
  async concepts(@Param('id', { schema: idSchema }) id: number) {
    return this.documents.conceptCards(await this.users.getDemoUserId(), id);
  }
}
