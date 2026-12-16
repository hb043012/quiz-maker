import { HttpException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { LoginLimiter } from './login-limiter.js';

function setup(env: Record<string, string> = {}) {
  let now = 1_000_000;
  const limiter = new LoginLimiter(
    new ConfigService({
      LOGIN_MAX_FAILURES: '3',
      LOGIN_MAX_FAILURES_PER_IP: '5',
      LOGIN_LOCK_MINUTES: '10',
      ...env,
    }),
    () => now,
  );
  return { limiter, advance: (ms: number) => (now += ms) };
}

const blocked = (fn: () => void) => {
  try {
    fn();
    return false;
  } catch (e) {
    expect(e).toBeInstanceOf(HttpException);
    expect((e as HttpException).getStatus()).toBe(429);
    return true;
  }
};

describe('LoginLimiter', () => {
  it('같은 닉네임으로 정해진 횟수만큼 틀리면 막는다', () => {
    const { limiter } = setup();
    for (let i = 0; i < 2; i++) limiter.recordFailure('kim', '1.1.1.1');
    expect(blocked(() => limiter.assertAllowed('kim', '1.1.1.1'))).toBe(false);
    limiter.recordFailure('kim', '1.1.1.1');
    expect(blocked(() => limiter.assertAllowed('kim', '1.1.1.1'))).toBe(true);
    // IP를 바꿔도 그 닉네임은 계속 막힌다
    expect(blocked(() => limiter.assertAllowed('kim', '2.2.2.2'))).toBe(true);
    // 다른 닉네임은 막지 않는다
    expect(blocked(() => limiter.assertAllowed('lee', '2.2.2.2'))).toBe(false);
  });

  it('닉네임 대소문자를 바꿔도 같은 계정으로 센다', () => {
    const { limiter } = setup();
    limiter.recordFailure('Kim', 'a');
    limiter.recordFailure('KIM', 'b');
    limiter.recordFailure('kim', 'c');
    expect(blocked(() => limiter.assertAllowed('kIm', 'd'))).toBe(true);
  });

  it('잠금 시간이 지나면 다시 시도할 수 있다', () => {
    const { limiter, advance } = setup();
    for (let i = 0; i < 3; i++) limiter.recordFailure('kim', 'ip');
    advance(9 * 60 * 1000);
    expect(blocked(() => limiter.assertAllowed('kim', 'ip'))).toBe(true);
    advance(60 * 1000 + 1);
    expect(blocked(() => limiter.assertAllowed('kim', 'ip'))).toBe(false);
  });

  it('로그인에 성공하면 닉네임의 실패 기록을 지운다', () => {
    const { limiter } = setup();
    limiter.recordFailure('kim', 'ip');
    limiter.recordFailure('kim', 'ip');
    limiter.recordSuccess('kim');
    limiter.recordFailure('kim', 'ip');
    expect(blocked(() => limiter.assertAllowed('kim', 'ip'))).toBe(false);
  });

  it('한 IP에서 여러 닉네임을 돌아가며 틀려도 막는다', () => {
    const { limiter } = setup();
    for (const nick of ['a', 'b', 'c', 'd', 'e'])
      limiter.recordFailure(nick, '9.9.9.9');
    expect(blocked(() => limiter.assertAllowed('new', '9.9.9.9'))).toBe(true);
    expect(blocked(() => limiter.assertAllowed('new', '8.8.8.8'))).toBe(false);
  });

  it('남은 시간을 응답에 담는다', () => {
    const { limiter } = setup();
    for (let i = 0; i < 3; i++) limiter.recordFailure('kim', 'ip');
    try {
      limiter.assertAllowed('kim', 'ip');
      expect.unreachable();
    } catch (e) {
      const body = (e as HttpException).getResponse() as {
        retryAfterSeconds: number;
        message: string;
      };
      expect(body.retryAfterSeconds).toBe(600);
      expect(body.message).toContain('10분');
    }
  });
});
