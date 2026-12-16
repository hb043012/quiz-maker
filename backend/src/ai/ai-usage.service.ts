import { HttpException, HttpStatus, Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { and, count, eq, gte } from 'drizzle-orm';
import { DB, type Database } from '../db/db.module.js';
import { aiUsage } from '../db/schema.js';

export type AiUsageKind = 'grade' | 'generate_more';

const LABEL: Record<AiUsageKind, string> = {
  grade: '주관식 AI 채점',
  generate_more: '취약 개념 추가 문제 만들기',
};

/**
 * PDF 업로드 말고도 사용자가 버튼을 누를 때마다 AI를 부르는 기능(주관식 채점, 추가 문제)이 있다.
 * 한 사람이 API 비용을 다 쓰지 않게 하루 사용 횟수를 제한한다.
 */
@Injectable()
export class AiUsageService {
  private readonly limits: Record<AiUsageKind, number>;

  constructor(
    @Inject(DB) private readonly db: Database,
    config: ConfigService,
  ) {
    this.limits = {
      grade: Number(config.get('DAILY_GRADE_LIMIT') ?? 100),
      generate_more: Number(config.get('DAILY_EXTRA_QUESTION_LIMIT') ?? 10),
    };
  }

  /** 한도 안이면 사용 기록을 남기고, 넘었으면 429 */
  async consume(userId: number, kind: AiUsageKind): Promise<void> {
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const [{ value }] = await this.db
      .select({ value: count() })
      .from(aiUsage)
      .where(
        and(
          eq(aiUsage.userId, userId),
          eq(aiUsage.kind, kind),
          gte(aiUsage.createdAt, since),
        ),
      );
    if (value >= this.limits[kind]) {
      throw new HttpException(
        `${LABEL[kind]}는 하루 ${this.limits[kind]}번까지 쓸 수 있습니다.`,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    await this.db.insert(aiUsage).values({ userId, kind });
  }
}
