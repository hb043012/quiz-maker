import {
  boolean,
  customType,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  serial,
  text,
  timestamp,
  unique,
} from 'drizzle-orm/pg-core';

const bytea = customType<{ data: Uint8Array; driverData: Buffer }>({
  dataType: () => 'bytea',
  toDriver: (value) => Buffer.from(value),
  fromDriver: (value) => new Uint8Array(value),
});

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  nickname: text('nickname').notNull().unique(),
  /** scrypt 해시 (salt 포함). 원래 비밀번호는 저장하지 않는다. */
  passwordHash: text('password_hash').notNull().default(''),
  createdAt: timestamp('created_at', { withTimezone: true })
    .notNull()
    .defaultNow(),
});

// 로그인 세션. 토큰 원문은 사용자에게만 주고, DB에는 SHA-256 해시만 저장한다
// (DB가 유출돼도 해시로는 로그인할 수 없다).
export const sessions = pgTable(
  'sessions',
  {
    tokenHash: text('token_hash').primaryKey(),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [index('sessions_user_idx').on(t.userId)],
);

// 업로드한 PDF는 AI 처리에 시간이 걸리므로 상태를 둔다.
export const documentStatus = pgEnum('document_status', [
  'processing',
  'ready',
  'failed',
]);

export const documents = pgTable(
  'documents',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    pageCount: integer('page_count').notNull(),
    status: documentStatus('status').notNull().default('processing'),
    errorMessage: text('error_message'),
    /** AI가 만든 문제 중 검증에서 걸러진 수 (화면에 "N문제 제외"로 보여준다) */
    droppedQuestionCount: integer('dropped_question_count')
      .notNull()
      .default(0),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [index('documents_user_idx').on(t.userId)],
);

// 페이지별 원문. 개념 카드에서 "강의자료 몇 쪽"을 보여주기 위해 페이지 단위로 저장한다.
export const documentPages = pgTable(
  'document_pages',
  {
    id: serial('id').primaryKey(),
    documentId: integer('document_id')
      .notNull()
      .references(() => documents.id, { onDelete: 'cascade' }),
    pageNumber: integer('page_number').notNull(),
    text: text('text').notNull(),
    /** 글자 대신 그림으로 된 페이지의 PNG. 문제 생성 때 Claude에 이미지로 보낸다. */
    image: bytea('image'),
  },
  (t) => [unique('document_pages_doc_page_uq').on(t.documentId, t.pageNumber)],
);

// 핵심 개념 + 요약 카드
export const concepts = pgTable(
  'concepts',
  {
    id: serial('id').primaryKey(),
    documentId: integer('document_id')
      .notNull()
      .references(() => documents.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    summary: text('summary').notNull(),
    pageNumbers: jsonb('page_numbers').$type<number[]>().notNull(),
  },
  (t) => [index('concepts_document_idx').on(t.documentId)],
);

export const questions = pgTable(
  'questions',
  {
    id: serial('id').primaryKey(),
    documentId: integer('document_id')
      .notNull()
      .references(() => documents.id, { onDelete: 'cascade' }),
    conceptId: integer('concept_id')
      .notNull()
      .references(() => concepts.id, { onDelete: 'cascade' }),
    prompt: text('prompt').notNull(),
    choices: jsonb('choices').$type<string[]>().notNull(),
    answerIndex: integer('answer_index').notNull(),
    explanation: text('explanation').notNull(),
  },
  (t) => [index('questions_document_idx').on(t.documentId)],
);

// 사용자가 문제를 푼 기록. 같은 문제를 여러 번 풀 수 있다.
export const attempts = pgTable(
  'attempts',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    questionId: integer('question_id')
      .notNull()
      .references(() => questions.id, { onDelete: 'cascade' }),
    selectedIndex: integer('selected_index').notNull(),
    isCorrect: boolean('is_correct').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index('attempts_user_question_idx').on(t.userId, t.questionId, t.createdAt),
  ],
);
