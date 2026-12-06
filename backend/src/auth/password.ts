import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scryptAsync = promisify(scrypt) as (
  password: string,
  salt: Buffer,
  keylen: number,
) => Promise<Buffer>;

const KEY_LENGTH = 64;

/** 비밀번호를 "salt:hash" 형태로 저장한다. scrypt는 일부러 느린 해시라 무차별 대입에 강하다. */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const hash = await scryptAsync(password, salt, KEY_LENGTH);
  return `${salt.toString('hex')}:${hash.toString('hex')}`;
}

// 없는 닉네임으로 로그인할 때도 같은 시간만큼 계산하게 하는 가짜 해시.
// 응답 시간 차이로 "가입된 닉네임인지" 알아낼 수 없게 한다.
const DUMMY_HASH = `${'0'.repeat(32)}:${'0'.repeat(KEY_LENGTH * 2)}`;

export async function verifyPassword(
  password: string,
  stored: string | undefined,
): Promise<boolean> {
  const [saltHex, hashHex] = (stored || DUMMY_HASH).split(':');
  if (!saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, 'hex');
  const actual = await scryptAsync(
    password,
    Buffer.from(saltHex, 'hex'),
    expected.length,
  );
  return (
    timingSafeEqual(actual, expected) && stored !== undefined && stored !== ''
  );
}
