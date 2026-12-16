import { createHash, randomBytes } from 'node:crypto';
import {
  ConflictException,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { and, eq, gt } from 'drizzle-orm';
import { DB, type Database } from '../db/db.module.js';
import { sessions, users } from '../db/schema.js';
import { LoginLimiter } from './login-limiter.js';
import { hashPassword, verifyPassword } from './password.js';

export const SESSION_DAYS = 30;

export interface AuthUser {
  id: number;
  nickname: string;
}

export interface SessionDto {
  token: string;
  user: AuthUser;
}

const sha256 = (value: string) =>
  createHash('sha256').update(value).digest('hex');

@Injectable()
export class AuthService {
  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly limiter: LoginLimiter,
  ) {}

  async signup(nickname: string, password: string): Promise<SessionDto> {
    const passwordHash = await hashPassword(password);
    const [created] = await this.db
      .insert(users)
      .values({ nickname, passwordHash })
      .onConflictDoNothing({ target: users.nickname })
      .returning({ id: users.id, nickname: users.nickname });
    if (!created) throw new ConflictException('이미 사용 중인 닉네임입니다.');
    return this.createSession(created);
  }

  async login(
    nickname: string,
    password: string,
    ip: string,
  ): Promise<SessionDto> {
    // 비밀번호를 확인하기 전에 막아야 공격자가 계속 맞춰 볼 수 없다.
    this.limiter.assertAllowed(nickname, ip);
    const [user] = await this.db
      .select()
      .from(users)
      .where(eq(users.nickname, nickname));
    // 사용자가 없어도 비밀번호 검사를 똑같이 해서 응답 시간이 같게 한다.
    const ok = await verifyPassword(password, user?.passwordHash);
    if (!user || !ok) {
      // 없는 닉네임도 똑같이 세야 잠금 여부로 가입 여부를 알 수 없다.
      this.limiter.recordFailure(nickname, ip);
      throw new UnauthorizedException('닉네임 또는 비밀번호가 맞지 않습니다.');
    }
    this.limiter.recordSuccess(nickname);
    return this.createSession({ id: user.id, nickname: user.nickname });
  }

  async logout(token: string): Promise<void> {
    await this.db.delete(sessions).where(eq(sessions.tokenHash, sha256(token)));
  }

  /** 토큰으로 로그인한 사용자를 찾는다. 만료됐거나 없으면 null. */
  async authenticate(token: string): Promise<AuthUser | null> {
    const [row] = await this.db
      .select({ id: users.id, nickname: users.nickname })
      .from(sessions)
      .innerJoin(users, eq(users.id, sessions.userId))
      .where(
        and(
          eq(sessions.tokenHash, sha256(token)),
          gt(sessions.expiresAt, new Date()),
        ),
      );
    return row ?? null;
  }

  private async createSession(user: AuthUser): Promise<SessionDto> {
    const token = randomBytes(32).toString('base64url');
    const expiresAt = new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000);
    await this.db
      .insert(sessions)
      .values({ tokenHash: sha256(token), userId: user.id, expiresAt });
    return { token, user };
  }
}
