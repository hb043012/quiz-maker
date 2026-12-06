// 백엔드 응답 모양 (backend/src의 *Dto와 같게 유지)

export type DocumentStatus = 'processing' | 'ready' | 'failed';

export interface QuizDocument {
  id: number;
  title: string;
  pageCount: number;
  status: DocumentStatus;
  errorMessage: string | null;
  /** AI가 만든 문제 중 검증에서 걸러진 수 */
  droppedQuestionCount: number;
  createdAt: string;
}

export interface ConceptCard {
  id: number;
  name: string;
  summary: string;
  pageNumbers: number[];
  questionCount: number;
}

export interface Question {
  id: number;
  conceptId: number;
  conceptName: string;
  prompt: string;
  choices: string[];
}

export interface ConceptRef {
  id: number;
  name: string;
  summary: string;
  pageNumbers: number[];
}

export interface AttemptResult {
  isCorrect: boolean;
  answerIndex: number;
  explanation: string;
  concept: ConceptRef;
}

export interface WrongNote {
  questionId: number;
  documentId: number;
  prompt: string;
  choices: string[];
  answerIndex: number;
  lastSelectedIndex: number;
  explanation: string;
  wrongCount: number;
  lastAttemptAt: string;
  concept: ConceptRef;
}

export interface WeakConcept {
  conceptId: number;
  documentId: number;
  name: string;
  summary: string;
  pageNumbers: number[];
  attemptCount: number;
  wrongCount: number;
  wrongRate: number;
}

export interface AuthUser {
  id: number;
  nickname: string;
}

export interface AuthResult {
  token: string;
  user: AuthUser;
}

export interface Api {
  signup(nickname: string, password: string): Promise<AuthResult>;
  login(nickname: string, password: string): Promise<AuthResult>;
  logout(): Promise<void>;
  listDocuments(): Promise<QuizDocument[]>;
  getDocument(id: number): Promise<QuizDocument>;
  uploadDocument(file: File): Promise<QuizDocument>;
  listConcepts(documentId: number): Promise<ConceptCard[]>;
  listQuestions(documentId: number): Promise<Question[]>;
  submitAttempt(
    questionId: number,
    selectedIndex: number,
  ): Promise<AttemptResult>;
  wrongNotes(documentId?: number): Promise<WrongNote[]>;
  weakConcepts(documentId?: number): Promise<WeakConcept[]>;
}

export class ApiError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}
