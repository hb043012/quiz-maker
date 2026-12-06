import { Inject, Injectable } from '@nestjs/common';
import { DB, type Database } from '../db/db.module.js';
import { users } from '../db/schema.js';

/**
 * TODO(로그인): 지금은 로그인 없이 "demo" 사용자 한 명으로 동작한다.
 * 로그인 기능을 붙이면 컨트롤러에서 이 메서드 대신 로그인한 사용자 id를 쓴다.
 */
@Injectable()
export class UsersService {
  private demoUserId: number | null = null;

  constructor(@Inject(DB) private readonly db: Database) {}

  async getDemoUserId(): Promise<number> {
    if (this.demoUserId !== null) return this.demoUserId;
    const [row] = await this.db
      .insert(users)
      .values({ nickname: 'demo' })
      .onConflictDoUpdate({ target: users.nickname, set: { nickname: 'demo' } })
      .returning({ id: users.id });
    this.demoUserId = row.id;
    return row.id;
  }
}
