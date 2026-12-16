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

export type QuestionType = 'multiple_choice' | 'short_answer';

export interface Question {
  id: number;
  type: QuestionType;
  conceptId: number;
  conceptName: string;
  prompt: string;
  /** 객관식 보기. 주관식은 빈 배열 */
  choices: string[];
}

/** 취약 개념 복습 문제 */
export interface ReviewQuestion extends Question {
  /** wrong: 최근에 틀린 문제, unsolved: 아직 안 푼 문제 */
  reason: 'wrong' | 'unsolved';
  conceptWrongRate: number;
}

/** 객관식은 selectedIndex, 주관식은 answerText */
export type AttemptInput = { selectedIndex: number } | { answerText: string };

export interface ConceptRef {
  id: number;
  name: string;
  summary: string;
  pageNumbers: number[];
}

export type AttemptResult =
  | {
      type: 'multiple_choice';
      isCorrect: boolean;
      answerIndex: number;
      explanation: string;
      concept: ConceptRef;
    }
  | {
      type: 'short_answer';
      isCorrect: boolean;
      verdict: 'correct' | 'partial' | 'incorrect';
      score: number;
      feedback: string;
      keyPoints: string[];
      matchedKeyPoints: number[];
      modelAnswer: string;
      explanation: string;
      concept: ConceptRef;
    };

export interface WrongNote {
  questionId: number;
  documentId: number;
  type: QuestionType;
  prompt: string;
  choices: string[];
  answerIndex: number | null;
  lastSelectedIndex: number | null;
  lastAnswerText: string | null;
  lastScore: number | null;
  lastFeedback: string | null;
  modelAnswer: string | null;
  keyPoints: string[] | null;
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
    input: AttemptInput,
  ): Promise<AttemptResult>;
  wrongNotes(documentId?: number): Promise<WrongNote[]>;
  weakConcepts(documentId?: number): Promise<WeakConcept[]>;
  reviewQuiz(documentId?: number): Promise<ReviewQuestion[]>;
  moreQuestions(conceptId: number): Promise<{ added: number; dropped: number }>;
}

export class ApiError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}
