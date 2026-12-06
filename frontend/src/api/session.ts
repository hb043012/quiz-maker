import type { AuthUser } from './types.ts';

/**
 * 로그인 상태(토큰 + 사용자)를 브라우저에 보관한다.
 * localStorage를 못 쓰는 환경(일부 미리보기 창 등)에서는 메모리에만 둔다.
 */
export interface Session {
  token: string;
  user: AuthUser;
}

const KEY = 'quiz-maker.session';
let current: Session | null = read();
const listeners = new Set<() => void>();

function read(): Session | null {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as Session) : null;
  } catch {
    return null;
  }
}

export function getSession(): Session | null {
  return current;
}

export function setSession(session: Session | null) {
  current = session;
  try {
    if (session) localStorage.setItem(KEY, JSON.stringify(session));
    else localStorage.removeItem(KEY);
  } catch {
    // 저장할 수 없어도 이번 방문 동안은 메모리로 동작한다.
  }
  listeners.forEach((l) => l());
}

export function subscribeSession(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
