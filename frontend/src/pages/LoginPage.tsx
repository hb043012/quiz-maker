import { type FormEvent, useState } from 'react';
import { api, setSession } from '../api/index.ts';

export function LoginPage() {
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [nickname, setNickname] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string>();
  const [submitting, setSubmitting] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(undefined);
    setSubmitting(true);
    try {
      const result =
        mode === 'login'
          ? await api.login(nickname.trim(), password)
          : await api.signup(nickname.trim(), password);
      setSession(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : '요청에 실패했어요.');
    } finally {
      setSubmitting(false);
    }
  }

  const isSignup = mode === 'signup';
  return (
    <div className="auth">
      <div className="auth-intro">
        <span className="logo-mark logo-mark-lg" aria-hidden>
          Q
        </span>
        <h1>강의자료로 시험 대비</h1>
        <p className="muted">
          PDF를 올리면 개념 요약과 객관식·주관식 문제를 만들고, 틀린 개념을 오답
          노트로 모아 드려요.
        </p>
      </div>

      <form className="card auth-form" onSubmit={(e) => void submit(e)}>
        <h2>{isSignup ? '회원가입' : '로그인'}</h2>
        <label className="field">
          <span>닉네임</span>
          <input
            value={nickname}
            onChange={(e) => setNickname(e.target.value)}
            autoComplete="username"
            placeholder="한글·영문·숫자 2~20자"
            required
            minLength={2}
            maxLength={20}
          />
        </label>
        <label className="field">
          <span>비밀번호</span>
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete={isSignup ? 'new-password' : 'current-password'}
            placeholder="8자 이상"
            required
            minLength={8}
            maxLength={72}
          />
        </label>
        {error && (
          <p className="error-text small" role="alert">
            {error}
          </p>
        )}
        <button className="btn btn-primary" disabled={submitting}>
          {submitting ? '잠시만요…' : isSignup ? '가입하고 시작하기' : '로그인'}
        </button>
        <button
          type="button"
          className="link-button"
          onClick={() => {
            setMode(isSignup ? 'login' : 'signup');
            setError(undefined);
          }}
        >
          {isSignup ? '이미 계정이 있어요 → 로그인' : '처음이에요 → 회원가입'}
        </button>
      </form>
    </div>
  );
}
