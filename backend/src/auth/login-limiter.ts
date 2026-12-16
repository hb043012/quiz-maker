import { HttpException, HttpStatus, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

/**
 * 로그인 무차별 대입(brute force) 방지.
 *
 * - 같은 닉네임으로 비밀번호를 연속해서 틀리면 그 닉네임은 잠깐 막는다 (한 계정을 노리는 공격).
 * - 같은 IP에서 여러 닉네임을 돌아가며 틀려도 막는다 (여러 계정에 흔한 비밀번호를 넣어 보는 공격).
 * - 로그인에 성공하면 그 닉네임의 실패 기록은 지운다.
 *
 * 서버 한 대(컨테이너 하나)로 운영하므로 메모리에 기록한다. 서버가 재시작되면 기록은 초기화된다.
 * 서버를 여러 대로 늘리면 이 기록을 Redis 같은 공용 저장소로 옮겨야 한다.
 */
@Injectable()
export class LoginLimiter {
  readonly maxPerNickname: number;
  readonly maxPerIp: number;
  readonly windowMs: number;
  private readonly failures = new Map<string, number[]>();

  constructor(
    config: ConfigService,
    private readonly now: () => number = Date.now,
  ) {
    this.maxPerNickname = Number(config.get('LOGIN_MAX_FAILURES') ?? 5);
    this.maxPerIp = Number(config.get('LOGIN_MAX_FAILURES_PER_IP') ?? 20);
    this.windowMs = Number(config.get('LOGIN_LOCK_MINUTES') ?? 15) * 60 * 1000;
  }

  /** 로그인 검사 전에 부른다. 막혀 있으면 429와 다시 시도할 수 있는 시간을 알려준다. */
  assertAllowed(nickname: string, ip: string) {
    const wait = Math.max(
      this.waitMs(nicknameKey(nickname), this.maxPerNickname),
      this.waitMs(ipKey(ip), this.maxPerIp),
    );
    if (wait > 0) {
      const minutes = Math.ceil(wait / 60_000);
      throw new HttpException(
        {
          statusCode: HttpStatus.TOO_MANY_REQUESTS,
          message: `로그인 시도가 너무 많습니다. ${minutes}분 뒤에 다시 시도해 주세요.`,
          retryAfterSeconds: Math.ceil(wait / 1000),
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }

  recordFailure(nickname: string, ip: string) {
    for (const key of [nicknameKey(nickname), ipKey(ip)]) {
      const recent = this.recent(key);
      recent.push(this.now());
      this.failures.set(key, recent);
    }
    this.cleanup();
  }

  recordSuccess(nickname: string) {
    this.failures.delete(nicknameKey(nickname));
  }

  /** 기간 안의 실패 기록만 남긴다. */
  private recent(key: string): number[] {
    const since = this.now() - this.windowMs;
    return (this.failures.get(key) ?? []).filter((t) => t > since);
  }

  /** 막혀 있으면 풀릴 때까지 남은 시간(ms), 아니면 0 */
  private waitMs(key: string, max: number): number {
    const recent = this.recent(key);
    if (recent.length < max) return 0;
    // 기간 안에서 max번째로 최근의 실패가 기간 밖으로 나가면 다시 시도할 수 있다.
    const unlockAt = recent[recent.length - max] + this.windowMs;
    return Math.max(0, unlockAt - this.now());
  }

  /** 오래된 기록이 메모리에 쌓이지 않게 가끔 정리한다. */
  private cleanup() {
    if (this.failures.size < 10_000) return;
    for (const key of this.failures.keys()) {
      const recent = this.recent(key);
      if (recent.length === 0) this.failures.delete(key);
      else this.failures.set(key, recent);
    }
  }
}

const nicknameKey = (nickname: string) => `n:${nickname.toLowerCase()}`;
const ipKey = (ip: string) => `ip:${ip}`;
