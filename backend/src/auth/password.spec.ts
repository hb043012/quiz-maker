import { hashPassword, verifyPassword } from './password.js';

describe('password', () => {
  it('같은 비밀번호도 salt가 달라 해시가 매번 다르다', async () => {
    const a = await hashPassword('password123');
    const b = await hashPassword('password123');
    expect(a).not.toBe(b);
    expect(a).not.toContain('password123');
  });

  it('맞는 비밀번호만 통과한다', async () => {
    const stored = await hashPassword('password123');
    expect(await verifyPassword('password123', stored)).toBe(true);
    expect(await verifyPassword('password124', stored)).toBe(false);
  });

  it('사용자가 없거나(해시 없음) 비밀번호가 설정되지 않은 계정은 항상 실패한다', async () => {
    expect(await verifyPassword('anything', undefined)).toBe(false);
    expect(await verifyPassword('anything', '')).toBe(false);
  });
});
