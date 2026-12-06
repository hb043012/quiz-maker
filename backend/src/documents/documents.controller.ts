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
import { CurrentUser } from '../auth/auth.guard.js';
import type { AuthUser } from '../auth/auth.service.js';
import {
  DocumentsService,
  MAX_FILE_BYTES,
  type UploadedPdf,
} from './documents.service.js';

const idSchema = z.coerce.number().int().positive();

@Controller('documents')
export class DocumentsController {
  constructor(private readonly documents: DocumentsService) {}

  /** PDF 업로드 → 202로 바로 응답하고, 문제 생성은 뒤에서 진행 (status: processing) */
  @Post()
  @HttpCode(202)
  @UseInterceptors(
    FileInterceptor('file', { limits: { fileSize: MAX_FILE_BYTES + 1 } }),
  )
  upload(
    @CurrentUser() user: AuthUser,
    @UploadedFile() file: UploadedPdf | undefined,
  ) {
    return this.documents.upload(user.id, file);
  }

  @Get()
  list(@CurrentUser() user: AuthUser) {
    return this.documents.list(user.id);
  }

  @Get(':id')
  get(
    @CurrentUser() user: AuthUser,
    @Param('id', { schema: idSchema }) id: number,
  ) {
    return this.documents.get(user.id, id);
  }

  /** 개념별 요약 카드 */
  @Get(':id/concepts')
  concepts(
    @CurrentUser() user: AuthUser,
    @Param('id', { schema: idSchema }) id: number,
  ) {
    return this.documents.conceptCards(user.id, id);
  }
}
