import type { ReactNode } from 'react';
import type { ConceptRef, DocumentStatus } from '../api/index.ts';

export function StatusBadge({ status }: { status: DocumentStatus }) {
  const label = {
    processing: '문제 만드는 중',
    ready: '준비 완료',
    failed: '실패',
  }[status];
  return (
    <span className={`badge badge-${status}`}>
      {status === 'processing' && (
        <span className="spinner spinner-sm" aria-hidden />
      )}
      {label}
    </span>
  );
}

export function Pages({ pages }: { pages: number[] }) {
  return (
    <span className="pages">
      강의자료 {pages.map((p) => `${p}쪽`).join(', ')}
    </span>
  );
}

export function ConceptBox({
  concept,
  title = '복습할 개념',
}: {
  concept: ConceptRef;
  title?: string;
}) {
  return (
    <div className="concept-box">
      <div className="concept-box-head">
        <span className="eyebrow">{title}</span>
        <Pages pages={concept.pageNumbers} />
      </div>
      <strong>{concept.name}</strong>
      <p>{concept.summary}</p>
    </div>
  );
}

export function Loading({
  children = '불러오는 중…',
}: {
  children?: ReactNode;
}) {
  return (
    <div className="state">
      <span className="spinner" aria-hidden /> {children}
    </div>
  );
}

export function ErrorState({
  error,
  onRetry,
}: {
  error: Error;
  onRetry?: () => void;
}) {
  return (
    <div className="state state-error" role="alert">
      <p>{error.message}</p>
      {onRetry && (
        <button className="btn btn-ghost" onClick={onRetry}>
          다시 시도
        </button>
      )}
    </div>
  );
}

export function Empty({
  title,
  children,
}: {
  title: string;
  children?: ReactNode;
}) {
  return (
    <div className="empty">
      <strong>{title}</strong>
      {children && <p>{children}</p>}
    </div>
  );
}
