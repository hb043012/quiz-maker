import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { api, type WrongNote } from '../api/index.ts';
import { CHOICE_LABELS } from '../constants.ts';
import {
  ConceptBox,
  Empty,
  ErrorState,
  Loading,
  Pages,
} from '../components/common.tsx';
import { QuestionCard } from '../components/QuizRunner.tsx';
import { useAsync } from '../hooks.ts';

export function NotesPage() {
  const [params] = useSearchParams();
  const documentId = params.get('documentId')
    ? Number(params.get('documentId'))
    : undefined;

  const data = useAsync(async () => {
    const [weak, notes, docs] = await Promise.all([
      api.weakConcepts(documentId),
      api.wrongNotes(documentId),
      api.listDocuments(),
    ]);
    return { weak, notes, titles: new Map(docs.map((d) => [d.id, d.title])) };
  }, documentId ?? 'all');

  if (data.loading && !data.data) return <Loading />;
  if (data.error)
    return <ErrorState error={data.error} onRetry={() => void data.reload()} />;
  const { weak, notes, titles } = data.data!;

  return (
    <div className="stack-lg">
      <section>
        <h1>오답 노트</h1>
        <p className="muted">
          {documentId ? (
            <>
              <strong>{titles.get(documentId)}</strong> 자료만 보는 중 ·{' '}
              <Link to="/notes">전체 보기</Link>
            </>
          ) : (
            '마지막으로 풀었을 때 틀린 문제만 모았어요. 다시 맞히면 빠져요.'
          )}
        </p>
      </section>

      <section className="stack">
        <h2 className="section-title">취약 개념</h2>
        {weak.length === 0 ? (
          <Empty title="아직 틀린 개념이 없어요">
            문제를 풀면 자주 틀리는 개념이 여기 모여요.
          </Empty>
        ) : (
          <div className="card weak-list">
            {weak.map((c) => (
              <div key={c.conceptId} className="weak-row">
                <div className="weak-name">
                  <strong>{c.name}</strong>
                  <Pages pages={c.pageNumbers} />
                </div>
                <div
                  className="meter"
                  aria-label={`틀린 비율 ${Math.round(c.wrongRate * 100)}%`}
                >
                  <div
                    className="meter-fill"
                    style={{ width: `${c.wrongRate * 100}%` }}
                  />
                </div>
                <span className="weak-stat">
                  {Math.round(c.wrongRate * 100)}%{' '}
                  <span className="muted small">
                    ({c.wrongCount}/{c.attemptCount})
                  </span>
                </span>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="stack">
        <h2 className="section-title">
          틀린 문제{' '}
          {notes.length > 0 && <span className="muted">{notes.length}</span>}
        </h2>
        {notes.length === 0 ? (
          <Empty title="오답 노트가 비어 있어요" />
        ) : (
          notes.map((note) => (
            <WrongNoteItem
              key={note.questionId}
              note={note}
              title={titles.get(note.documentId)}
              onSolved={() => void data.reload()}
            />
          ))
        )}
      </section>
    </div>
  );
}

function WrongNoteItem({
  note,
  title,
  onSolved,
}: {
  note: WrongNote;
  title?: string;
  onSolved: () => void;
}) {
  const [retrying, setRetrying] = useState(false);

  if (retrying) {
    return (
      <QuestionCard
        question={{
          id: note.questionId,
          prompt: note.prompt,
          choices: note.choices,
          conceptName: note.concept.name,
        }}
        onNext={onSolved}
        nextLabel="오답 노트 새로고침"
      />
    );
  }

  return (
    <article className="card note">
      <div className="question-meta">
        <span className="chip">{note.concept.name}</span>
        <span className="muted small">
          {title} · {note.wrongCount}번 틀림
        </span>
      </div>
      <h3>{note.prompt}</h3>
      <ul className="note-answers">
        <li className="note-wrong">
          내 답 {CHOICE_LABELS[note.lastSelectedIndex]}{' '}
          {note.choices[note.lastSelectedIndex]}
        </li>
        <li className="note-right">
          정답 {CHOICE_LABELS[note.answerIndex]}{' '}
          {note.choices[note.answerIndex]}
        </li>
      </ul>
      <p className="muted">{note.explanation}</p>
      <ConceptBox concept={note.concept} />
      <div>
        <button className="btn btn-ghost" onClick={() => setRetrying(true)}>
          다시 풀어 보기
        </button>
      </div>
    </article>
  );
}
