import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { api } from '../api/index.ts';
import {
  Empty,
  ErrorState,
  Loading,
  Pages,
  StatusBadge,
} from '../components/common.tsx';
import { QuizRunner } from '../components/QuizRunner.tsx';
import { useAsync, usePolling } from '../hooks.ts';

type Tab = 'concepts' | 'quiz';

export function DocumentPage() {
  const id = Number(useParams().id);
  const doc = useAsync(() => api.getDocument(id), id);
  const [tab, setTab] = useState<Tab>('concepts');
  usePolling(doc.data?.status === 'processing', () => void doc.reload());

  if (doc.loading && !doc.data) return <Loading />;
  if (doc.error)
    return <ErrorState error={doc.error} onRetry={() => void doc.reload()} />;
  const d = doc.data!;

  return (
    <div className="stack-lg">
      <div>
        <Link to="/" className="back">
          ← 내 강의자료
        </Link>
        <div className="title-row">
          <h1>{d.title}</h1>
          <StatusBadge status={d.status} />
        </div>
        <p className="muted">
          {d.pageCount}쪽
          {d.status === 'ready' && d.droppedQuestionCount > 0 && (
            <>
              {' '}
              · 정답이 확실하지 않은 {d.droppedQuestionCount}문제는 검증에서
              제외했어요
            </>
          )}
        </p>
      </div>

      {d.status === 'processing' && (
        <Loading>
          Claude가 강의자료를 읽고 개념과 문제를 만들고 있어요. 잠시만 기다려
          주세요.
        </Loading>
      )}
      {d.status === 'failed' && (
        <ErrorState
          error={new Error(d.errorMessage ?? '문제 생성에 실패했어요.')}
        />
      )}

      {d.status === 'ready' && (
        <>
          <div className="tabs" role="tablist">
            <button
              role="tab"
              aria-selected={tab === 'concepts'}
              onClick={() => setTab('concepts')}
            >
              개념 요약
            </button>
            <button
              role="tab"
              aria-selected={tab === 'quiz'}
              onClick={() => setTab('quiz')}
            >
              문제 풀기
            </button>
          </div>
          {tab === 'concepts' ? (
            <ConceptCards documentId={id} onStart={() => setTab('quiz')} />
          ) : (
            <QuizRunner documentId={id} />
          )}
        </>
      )}
    </div>
  );
}

function ConceptCards({
  documentId,
  onStart,
}: {
  documentId: number;
  onStart: () => void;
}) {
  const cards = useAsync(() => api.listConcepts(documentId), documentId);
  if (cards.loading && !cards.data) return <Loading />;
  if (cards.error)
    return (
      <ErrorState error={cards.error} onRetry={() => void cards.reload()} />
    );
  if (cards.data!.length === 0) return <Empty title="만들어진 개념이 없어요" />;

  return (
    <div className="stack">
      <div className="grid">
        {cards.data!.map((c, i) => (
          <article key={c.id} className="card concept-card">
            <div className="concept-card-head">
              <span className="concept-index">
                {String(i + 1).padStart(2, '0')}
              </span>
              <Pages pages={c.pageNumbers} />
            </div>
            <h3>{c.name}</h3>
            <p>{c.summary}</p>
            <span className="muted small">문제 {c.questionCount}개</span>
          </article>
        ))}
      </div>
      <div>
        <button className="btn btn-primary" onClick={onStart}>
          문제 풀러 가기 →
        </button>
      </div>
    </div>
  );
}
