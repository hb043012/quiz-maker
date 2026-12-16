import { useState } from 'react';
import { Link } from 'react-router';
import { api, type AttemptResult, type Question } from '../api/index.ts';
import { useAsync } from '../hooks.ts';
import { CHOICE_LABELS, MAX_ANSWER_LENGTH } from '../constants.ts';
import { ConceptBox, Empty, ErrorState, Loading } from './common.tsx';

export function QuizRunner({ documentId }: { documentId: number }) {
  const questions = useAsync(() => api.listQuestions(documentId), documentId);
  const [index, setIndex] = useState(0);
  const [correct, setCorrect] = useState(0);
  const [round, setRound] = useState(0);

  if (questions.loading && !questions.data) return <Loading />;
  if (questions.error)
    return (
      <ErrorState
        error={questions.error}
        onRetry={() => void questions.reload()}
      />
    );
  const list = questions.data!;
  if (list.length === 0) return <Empty title="문제가 없어요" />;

  if (index >= list.length) {
    return (
      <div className="card result-summary">
        <span className="eyebrow">결과</span>
        <div className="score">
          {correct} <span className="muted">/ {list.length}</span>
        </div>
        <p className="muted">
          {correct === list.length
            ? '모두 맞혔어요!'
            : '틀린 문제는 오답 노트에 모아 뒀어요.'}
        </p>
        <div className="row">
          <button
            className="btn btn-ghost"
            onClick={() => {
              setIndex(0);
              setCorrect(0);
              setRound((r) => r + 1);
            }}
          >
            다시 풀기
          </button>
          <Link
            className="btn btn-primary"
            to={`/notes?documentId=${documentId}`}
          >
            오답 노트 보기
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="stack">
      <div
        className="progress"
        aria-label={`${list.length}문제 중 ${index + 1}번째`}
      >
        <div
          className="progress-bar"
          style={{ width: `${(index / list.length) * 100}%` }}
        />
      </div>
      <QuestionCard
        key={`${round}-${list[index].id}`}
        question={list[index]}
        number={index + 1}
        total={list.length}
        onNext={(wasCorrect) => {
          if (wasCorrect) setCorrect((c) => c + 1);
          setIndex((i) => i + 1);
        }}
      />
    </div>
  );
}

/** 문제 하나: 보기 선택(객관식) 또는 답안 작성(주관식) → 제출 → 채점 결과·해설·개념 카드 */
export function QuestionCard({
  question,
  number,
  total,
  onNext,
  nextLabel = '다음 문제',
}: {
  question: Pick<Question, 'id' | 'prompt' | 'choices'> & {
    type?: Question['type'];
    conceptName?: string;
  };
  number?: number;
  total?: number;
  onNext?: (wasCorrect: boolean) => void;
  nextLabel?: string;
}) {
  const isShort = question.type === 'short_answer';
  const [selected, setSelected] = useState<number>();
  const [answerText, setAnswerText] = useState('');
  const [result, setResult] = useState<AttemptResult>();
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string>();

  const canSubmit = isShort
    ? answerText.trim().length > 0
    : selected !== undefined;

  async function submit() {
    if (!canSubmit) return;
    setSubmitting(true);
    setError(undefined);
    try {
      setResult(
        await api.submitAttempt(
          question.id,
          isShort ? { answerText } : { selectedIndex: selected! },
        ),
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : '제출에 실패했어요.');
    } finally {
      setSubmitting(false);
    }
  }

  const answerIndex =
    result?.type === 'multiple_choice' ? result.answerIndex : undefined;
  const choiceClass = (i: number) => {
    if (!result) return selected === i ? 'choice choice-selected' : 'choice';
    if (i === answerIndex) return 'choice choice-correct';
    if (i === selected) return 'choice choice-wrong';
    return 'choice choice-dim';
  };

  return (
    <article className="card question">
      <div className="question-meta">
        {number !== undefined && (
          <span className="eyebrow">
            문제 {number}
            {total ? ` / ${total}` : ''}
          </span>
        )}
        {isShort && <span className="chip chip-accent">주관식</span>}
        {question.conceptName && (
          <span className="chip">{question.conceptName}</span>
        )}
      </div>
      <h2>{question.prompt}</h2>

      {isShort ? (
        <div className="stack-sm">
          <textarea
            className="answer-input"
            rows={4}
            maxLength={MAX_ANSWER_LENGTH}
            placeholder="답안을 한두 문장으로 써 주세요. AI가 채점 기준별로 채점해요."
            value={answerText}
            disabled={!!result || submitting}
            onChange={(e) => setAnswerText(e.target.value)}
          />
          <span className="muted small answer-count">
            {answerText.length} / {MAX_ANSWER_LENGTH}
          </span>
        </div>
      ) : (
        <div className="choices" role="radiogroup">
          {question.choices.map((choice, i) => (
            <button
              key={i}
              role="radio"
              aria-checked={selected === i}
              className={choiceClass(i)}
              disabled={!!result}
              onClick={() => setSelected(i)}
            >
              <span className="choice-label">{CHOICE_LABELS[i]}</span>
              {choice}
            </button>
          ))}
        </div>
      )}

      {error && <p className="error-text small">{error}</p>}

      {!result ? (
        <button
          className="btn btn-primary"
          disabled={!canSubmit || submitting}
          onClick={() => void submit()}
        >
          {submitting ? (isShort ? 'AI가 채점 중…' : '채점 중…') : '제출'}
        </button>
      ) : (
        <div className="stack">
          {result.type === 'multiple_choice' ? (
            <div
              className={`verdict ${result.isCorrect ? 'verdict-ok' : 'verdict-no'}`}
            >
              <strong>
                {result.isCorrect
                  ? '정답이에요'
                  : `오답 · 정답은 ${CHOICE_LABELS[result.answerIndex]}`}
              </strong>
              <p>{result.explanation}</p>
            </div>
          ) : (
            <ShortAnswerResult result={result} />
          )}
          {!result.isCorrect && <ConceptBox concept={result.concept} />}
          {onNext && (
            <button
              className="btn btn-primary"
              onClick={() => onNext(result.isCorrect)}
            >
              {nextLabel} →
            </button>
          )}
        </div>
      )}
    </article>
  );
}

const VERDICT_LABEL = {
  correct: '정답이에요',
  partial: '부분 정답',
  incorrect: '오답',
} as const;

/** 주관식 채점 결과: 점수, 채점 기준별로 담았는지, AI 의견, 모범 답안 */
function ShortAnswerResult({
  result,
}: {
  result: Extract<AttemptResult, { type: 'short_answer' }>;
}) {
  const matched = new Set(result.matchedKeyPoints);
  return (
    <div
      className={`verdict ${
        result.verdict === 'correct'
          ? 'verdict-ok'
          : result.verdict === 'partial'
            ? 'verdict-partial'
            : 'verdict-no'
      }`}
    >
      <strong>
        {VERDICT_LABEL[result.verdict]} · {result.score}점
      </strong>
      <ul className="keypoints">
        {result.keyPoints.map((k, i) => (
          <li key={i} className={matched.has(i) ? 'kp-met' : 'kp-miss'}>
            <span aria-hidden>{matched.has(i) ? '✓' : '✗'}</span>
            <span className="sr-only">
              {matched.has(i) ? '담음' : '빠짐'}:
            </span>{' '}
            {k}
          </li>
        ))}
      </ul>
      {result.feedback && <p>{result.feedback}</p>}
      <div className="model-answer">
        <span className="eyebrow">모범 답안</span>
        <p>{result.modelAnswer}</p>
      </div>
      <p className="muted small">{result.explanation}</p>
    </div>
  );
}
