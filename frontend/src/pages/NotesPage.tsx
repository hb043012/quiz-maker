import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import {
  api,
  type ReviewQuestion,
  type WeakConcept,
  type WrongNote,
} from '../api/index.ts';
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
              <WeakRow
                key={c.conceptId}
                concept={c}
                onAdded={() => void data.reload()}
              />
            ))}
          </div>
        )}
      </section>

      {weak.length > 0 && (
        <ReviewSection
          documentId={documentId}
          onDone={() => void data.reload()}
        />
      )}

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
          type: note.type,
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
      {note.type === 'short_answer' ? (
        <div className="stack-sm">
          <span className="eyebrow">내 답안 · {note.lastScore ?? 0}점</span>
          <p className="note-answer-text">
            {note.lastAnswerText || '(빈 답안)'}
          </p>
          {note.lastFeedback && (
            <p className="small">AI 채점 의견: {note.lastFeedback}</p>
          )}
          <div className="model-answer">
            <span className="eyebrow">모범 답안</span>
            <p>{note.modelAnswer}</p>
          </div>
          {note.keyPoints && (
            <p className="muted small">
              채점 기준: {note.keyPoints.join(' / ')}
            </p>
          )}
        </div>
      ) : (
        <ul className="note-answers">
          <li className="note-wrong">
            내 답 {CHOICE_LABELS[note.lastSelectedIndex!]}{' '}
            {note.choices[note.lastSelectedIndex!]}
          </li>
          <li className="note-right">
            정답 {CHOICE_LABELS[note.answerIndex!]}{' '}
            {note.choices[note.answerIndex!]}
          </li>
        </ul>
      )}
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

/** 취약 개념 한 줄: 틀린 비율 + AI로 문제 더 만들기 */
function WeakRow({
  concept: c,
  onAdded,
}: {
  concept: WeakConcept;
  onAdded: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string>();

  async function more() {
    setBusy(true);
    setMessage(undefined);
    try {
      const { added } = await api.moreQuestions(c.conceptId);
      setMessage(
        added > 0
          ? `새 문제 ${added}개를 만들었어요. 아래 복습에 들어가요.`
          : '검증을 통과한 새 문제가 없었어요. 다시 시도해 보세요.',
      );
      if (added > 0) onAdded();
    } catch (e) {
      setMessage(e instanceof Error ? e.message : '문제를 만들지 못했어요.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="weak-row">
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
      <div className="weak-actions">
        <button
          className="btn btn-ghost btn-sm"
          disabled={busy}
          onClick={() => void more()}
        >
          {busy ? 'AI가 만드는 중…' : '문제 더 만들기'}
        </button>
        {message && (
          <span className="muted small" role="status">
            {message}
          </span>
        )}
      </div>
    </div>
  );
}

/** 취약 개념 복습: 자주 틀리는 개념의 틀린 문제·안 푼 문제를 차례로 푼다 */
function ReviewSection({
  documentId,
  onDone,
}: {
  documentId?: number;
  onDone: () => void;
}) {
  const [list, setList] = useState<ReviewQuestion[]>();
  const [index, setIndex] = useState(0);
  const [correct, setCorrect] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string>();

  async function start() {
    setLoading(true);
    setError(undefined);
    try {
      setList(await api.reviewQuiz(documentId));
      setIndex(0);
      setCorrect(0);
    } catch (e) {
      setError(
        e instanceof Error ? e.message : '복습 문제를 불러오지 못했어요.',
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <section className="stack">
      <h2 className="section-title">취약 개념 복습</h2>
      {!list ? (
        <div className="card stack-sm">
          <p className="muted">
            틀린 비율이 높은 개념부터, 최근에 틀린 문제와 아직 안 푼 문제를 골라
            드려요.
          </p>
          {error && <p className="error-text small">{error}</p>}
          <div>
            <button
              className="btn btn-primary"
              disabled={loading}
              onClick={() => void start()}
            >
              {loading ? '불러오는 중…' : '복습 시작'}
            </button>
          </div>
        </div>
      ) : list.length === 0 ? (
        <Empty title="복습할 문제가 없어요">
          취약 개념의 문제를 모두 맞혔어요. &quot;문제 더 만들기&quot;로 새
          문제를 받아 보세요.
        </Empty>
      ) : index >= list.length ? (
        <div className="card result-summary">
          <span className="eyebrow">복습 결과</span>
          <div className="score">
            {correct} <span className="muted">/ {list.length}</span>
          </div>
          <div className="row">
            <button
              className="btn btn-primary"
              onClick={() => {
                setList(undefined);
                onDone();
              }}
            >
              오답 노트 새로고침
            </button>
          </div>
        </div>
      ) : (
        <QuestionCard
          key={list[index].id}
          question={list[index]}
          number={index + 1}
          total={list.length}
          nextLabel={index + 1 < list.length ? '다음 문제' : '결과 보기'}
          onNext={(ok) => {
            if (ok) setCorrect((c) => c + 1);
            setIndex((i) => i + 1);
          }}
        />
      )}
    </section>
  );
}
