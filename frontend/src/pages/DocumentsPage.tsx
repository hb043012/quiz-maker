import { type DragEvent, useRef, useState } from 'react';
import { Link } from 'react-router';
import { api } from '../api/index.ts';
import {
  Empty,
  ErrorState,
  Loading,
  StatusBadge,
} from '../components/common.tsx';
import { useAsync, usePolling } from '../hooks.ts';

export function DocumentsPage() {
  const docs = useAsync(() => api.listDocuments());
  const hasProcessing =
    docs.data?.some((d) => d.status === 'processing') ?? false;
  usePolling(hasProcessing, () => void docs.reload());

  return (
    <div className="stack-lg">
      <section>
        <h1>내 강의자료</h1>
        <p className="muted">
          PDF를 올리면 핵심 개념 요약과 객관식·주관식 문제를 만들어 드려요.
        </p>
      </section>

      <UploadBox onUploaded={() => void docs.reload()} />

      <section className="stack">
        {docs.loading && !docs.data && <Loading />}
        {docs.error && (
          <ErrorState error={docs.error} onRetry={() => void docs.reload()} />
        )}
        {docs.data?.length === 0 && (
          <Empty title="아직 올린 자료가 없어요">
            위에서 첫 강의자료를 올려 보세요.
          </Empty>
        )}
        {docs.data?.map((doc) => (
          <Link
            key={doc.id}
            to={`/documents/${doc.id}`}
            className="card card-link doc-row"
          >
            <div>
              <strong>{doc.title}</strong>
              <div className="muted small">
                {doc.pageCount}쪽 ·{' '}
                {new Date(doc.createdAt).toLocaleDateString('ko-KR')}
              </div>
              {doc.status === 'failed' && doc.errorMessage && (
                <div className="error-text small">{doc.errorMessage}</div>
              )}
            </div>
            <StatusBadge status={doc.status} />
          </Link>
        ))}
      </section>
    </div>
  );
}

function UploadBox({ onUploaded }: { onUploaded: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string>();

  async function upload(file: File | undefined) {
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.pdf')) {
      setError('PDF 파일만 올릴 수 있어요.');
      return;
    }
    setError(undefined);
    setUploading(true);
    try {
      await api.uploadDocument(file);
      onUploaded();
    } catch (e) {
      setError(e instanceof Error ? e.message : '업로드에 실패했어요.');
    } finally {
      setUploading(false);
      if (input.current) input.current.value = '';
    }
  }

  function onDrop(e: DragEvent) {
    e.preventDefault();
    setDragging(false);
    void upload(e.dataTransfer.files[0]);
  }

  return (
    <div>
      <button
        type="button"
        className={`dropzone ${dragging ? 'dropzone-active' : ''}`}
        onClick={() => input.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
        disabled={uploading}
      >
        {uploading ? (
          <>
            <span className="spinner" aria-hidden /> 올리는 중…
          </>
        ) : (
          <>
            <span className="dropzone-icon" aria-hidden>
              ⇪
            </span>
            <strong>PDF를 끌어다 놓거나 눌러서 선택</strong>
            <span className="muted small">최대 20MB · 150쪽</span>
          </>
        )}
      </button>
      <input
        ref={input}
        type="file"
        accept="application/pdf,.pdf"
        hidden
        onChange={(e) => void upload(e.target.files?.[0])}
      />
      {error && (
        <p className="error-text small" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
