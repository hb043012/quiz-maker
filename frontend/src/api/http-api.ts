import { getSession, setSession } from './session.ts';
import { type Api, ApiError } from './types.ts';

/** 실제 백엔드(NestJS)를 부르는 클라이언트 */
export function createHttpApi(baseUrl: string): Api {
  async function request<T>(path: string, init?: RequestInit): Promise<T> {
    let res: Response;
    try {
      const token = getSession()?.token;
      res = await fetch(`${baseUrl}${path}`, {
        ...init,
        headers: {
          ...init?.headers,
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
      });
    } catch {
      throw new ApiError(
        0,
        '서버에 연결할 수 없습니다. 백엔드가 켜져 있는지 확인해 주세요.',
      );
    }
    const body = res.status === 204 ? null : await res.json().catch(() => null);
    if (res.status === 401 && !path.startsWith('/auth/')) {
      // 토큰이 만료됐거나 로그아웃된 경우: 로그인 화면으로 돌아간다.
      setSession(null);
    }
    if (!res.ok) {
      // Nest 에러 응답: { statusCode, message, error } — message가 배열일 수도 있다.
      const message = Array.isArray(body?.message)
        ? body.message.join(', ')
        : body?.message;
      throw new ApiError(
        res.status,
        message ?? `요청에 실패했습니다 (${res.status})`,
      );
    }
    return body as T;
  }

  const json = (data: unknown): RequestInit => ({
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  const query = (documentId?: number) =>
    documentId ? `?documentId=${documentId}` : '';

  return {
    signup: (nickname, password) =>
      request('/auth/signup', json({ nickname, password })),
    login: (nickname, password) =>
      request('/auth/login', json({ nickname, password })),
    logout: () => request('/auth/logout', { method: 'POST' }),
    listDocuments: () => request('/documents'),
    getDocument: (id) => request(`/documents/${id}`),
    uploadDocument: (file) => {
      const form = new FormData();
      form.append('file', file);
      return request('/documents', { method: 'POST', body: form });
    },
    listConcepts: (id) => request(`/documents/${id}/concepts`),
    listQuestions: (id) => request(`/documents/${id}/questions`),
    submitAttempt: (questionId, input) =>
      request(`/questions/${questionId}/attempts`, json(input)),
    wrongNotes: (documentId) => request(`/me/wrong-notes${query(documentId)}`),
    weakConcepts: (documentId) =>
      request(`/me/weak-concepts${query(documentId)}`),
    reviewQuiz: (documentId) => request(`/me/review-quiz${query(documentId)}`),
    moreQuestions: (conceptId) =>
      request(`/concepts/${conceptId}/more-questions`, { method: 'POST' }),
  };
}
