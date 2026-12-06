# Quiz Maker — 나만의 시험 문제 생성 플랫폼

강의자료 PDF를 올리면 AI(Claude)가 핵심 개념을 뽑아 **개념별 요약 카드**와 **객관식 문제**를 만들고,
푼 기록을 바탕으로 **오답 노트**와 **취약 개념**을 보여주는 서비스입니다.

> ChatGPT에 PDF를 넣고 요약해 달라고 하면 한 번 쓰고 끝나지만,
> 이 서비스는 **내가 계속 틀리는 개념**을 쌓아 두고, 그 개념의 요약과 원본 페이지로 바로 이어 줍니다.

## 현재 상태 (2026.12)

| 항목 | 상태 |
| --- | --- |
| 백엔드·프론트엔드 기능 | 완료: 로그인, PDF 업로드, 개념 카드, 문제 풀기, 오답 노트, 취약 개념 |
| 테스트 | 단위 30개, e2e 18개, GitHub Actions에서 push마다 실행 |
| AI 문제 생성 | 코드 완료. 테스트는 가짜 생성기와 `QUIZ_GENERATOR=sample` 모드로 진행했고, 실제 Claude API 호출은 API 키 발급 후 확인 예정 |
| 실제 강의자료 확인 | 회계원리 강의 PDF(26쪽)로 텍스트 추출, 그림 페이지 감지(4쪽), 문제 검증 로직 확인 |
| 배포 | Dockerfile·render.yaml 준비 완료, 서비스는 아직 띄우지 않음 |

## 주요 기능

| 기능 | 설명 |
| --- | --- |
| 로그인 | 닉네임·비밀번호 회원가입, 사용자마다 자료·오답 노트 분리 |
| PDF 업로드 | 페이지별 텍스트 추출 (글꼴을 내장하지 않은 한글 PDF도 지원) |
| 개념 카드 | 개념 이름 · 2~4문장 요약 · 원본 페이지 번호 |
| 객관식 문제 | 개념마다 4지선다 문제, AI 결과를 그대로 쓰지 않고 2단계 검증 후 저장 |
| 그림 페이지 | 기출문제 캡처처럼 글자 대신 그림인 슬라이드는 이미지로 Claude에 보내 문제로 활용 |
| 채점 | 틀리면 정답·해설과 함께 복습할 개념 카드를 바로 보여 줌 |
| 오답 노트 | 문제별 **가장 최근 풀이가 오답**인 문제만 (다시 맞히면 빠짐) |
| 취약 개념 | 개념별 틀린 비율이 높은 순 |

## 처리 흐름

```
PDF 업로드 ──▶ 페이지별 텍스트 추출 + 그림 페이지 PNG 렌더링 ──▶ DB 저장 (processing) ──▶ 202 응답
                                          │
                                          ▼ (백그라운드, 서버가 재시작돼도 이어서 처리)
                     12,000자 단위로 페이지 묶기 ([p.N] 표시, 그림 페이지는 이미지로 첨부)
                                          │
                                          ▼
                     ① 문제 생성: Claude 구조화 출력 (풀이 → 보기 → 정답 순서로 쓰게 함)
                                          │
                                          ▼
                     ② 형식 검증: 보기 4개 · 중복 · 정답 번호 · 정답 글자 일치 · 풀이 최종값 일치 · 실제 페이지
                                          │
                                          ▼
                     ③ 독립 풀이: 정답을 숨기고 다시 풀게 해서 같은 답이 나온 문제만 남김
                                          │
                                          ▼
                     같은 개념 합치기 → 트랜잭션으로 저장 → ready (제외한 문제 수도 기록)
```

## 기술 스택

- **Frontend**: React 19, TypeScript, Vite, React Router
- **Backend**: NestJS 12, TypeScript, Drizzle ORM, PostgreSQL
- **AI**: Anthropic Claude API (`@anthropic-ai/sdk`, structured outputs)
- **PDF**: unpdf (pdf.js) + CMap
- **Test**: Vitest, Supertest (e2e는 실제 PostgreSQL + 가짜 AI 생성기)

### 기술을 고른 이유

- **AI 결과 검증을 코드로 분리**: 구조화 출력은 JSON의 *모양*만 보장합니다. 보기가 4개인지, 정답 번호가 맞는지,
  AI가 지어낸 페이지 번호는 없는지는 `src/ai/generated-quiz.ts`에서 직접 검사하고, 잘못된 문제만 골라 버립니다.
- **틀린 정답이 오답 노트에 들어가지 않게**: 회계처럼 계산 문제가 많은 과목은 작은 모델이 정답 금액을 틀리기 쉽습니다.
  - 응답 필드 순서를 `solution → choices → answerIndex`로 두어 정답을 고르기 전에 먼저 풀게 합니다.
  - `answerText`(정답 보기 글자)가 `answerIndex`의 보기와 다르면, 풀이의 최종 숫자가 다른 보기를 가리키면 버립니다.
  - 정답을 숨긴 채 한 번 더 풀게 해서(`QUIZ_VERIFY`), 두 번 다 같은 답이 나온 문제만 저장합니다.
- **그림 페이지**: 기출문제를 캡처해 붙인 슬라이드는 글자가 추출되지 않습니다. 글자가 거의 없고 큰 그림이 있는 페이지만
  PNG로 렌더링해(학교 로고 같은 작은 그림은 무시) Claude에 이미지로 함께 보냅니다. 비용 때문에 자료당 최대 8쪽입니다.
- **AI 처리는 백그라운드**: 수십 쪽 PDF는 AI 응답에 수십 초가 걸려서, 업로드는 202로 바로 응답하고
  클라이언트는 `status`가 `ready`가 될 때까지 확인합니다.
- **비용 제한**: 기본 모델은 저렴한 `claude-haiku-5-5`, 사용자당 하루 업로드 수 제한(`DAILY_UPLOAD_LIMIT`).
- **로그인**: 비밀번호는 `scrypt` 해시(salt 포함)로 저장하고, 세션 토큰은 SHA-256 해시만 DB에 둡니다.
  없는 닉네임으로 로그인해도 가짜 해시를 계산해 응답 시간으로 가입 여부를 알 수 없게 했습니다.
  모든 API는 기본으로 로그인이 필요하고(`APP_GUARD`), 다른 사람의 자료는 있어도 404로 응답합니다.
- **Drizzle ORM**: 오답 노트(`DISTINCT ON`)·취약 개념(`FILTER` 집계)처럼 SQL이 중요한 부분을 직접 작성하기 쉬워서 선택했습니다.

## API

`/auth/signup`, `/auth/login`, `/health`를 뺀 모든 API는 `Authorization: Bearer <토큰>`이 필요합니다.

| Method | Path | 설명 |
| --- | --- | --- |
| POST | `/auth/signup` | 회원가입 `{ nickname, password }` → 201 `{ token, user }` |
| POST | `/auth/login` | 로그인 → 200 `{ token, user }` |
| POST | `/auth/logout` | 로그아웃 (토큰 폐기) → 204 |
| GET | `/auth/me` | 로그인한 사용자 |
| POST | `/documents` | PDF 업로드 (`multipart/form-data`, 필드 이름 `file`) → 202 |
| GET | `/documents` | 내 자료 목록 |
| GET | `/documents/:id` | 자료 상태 (`processing` / `ready` / `failed`) |
| GET | `/documents/:id/concepts` | 개념 요약 카드 |
| GET | `/documents/:id/questions` | 문제 목록 (정답·해설 제외) |
| POST | `/questions/:id/attempts` | 답 제출 `{ "selectedIndex": 0~3 }` → 채점 결과 + 개념 카드 |
| GET | `/me/wrong-notes?documentId=` | 오답 노트 |
| GET | `/me/weak-concepts?documentId=` | 취약 개념 |

## 실행 방법

```bash
cd backend
npm install          # npm 10에서 오류가 나면: npx npm@11 install
cp .env.example .env # DATABASE_URL, ANTHROPIC_API_KEY 입력
npm run db:migrate   # 테이블 생성
npm run start:dev    # http://localhost:3000
```

PostgreSQL은 로컬에 설치하거나 [Neon](https://neon.tech) 같은 무료 클라우드 DB를 쓰면 됩니다.

프론트엔드:

```bash
cd frontend
npm install
npm run dev          # http://localhost:5173 (백엔드 주소는 VITE_API_URL, 기본 http://localhost:3000)
npm run dev:demo     # 백엔드 없이 예시 데이터로 화면만 보기
```

Claude API 키 없이 전체 흐름을 확인하려면 백엔드 `.env`에 `QUIZ_GENERATOR=sample`을 넣으세요.
PDF 각 페이지의 제목으로 형식만 맞춘 예시 문제를 만듭니다.

### 테스트

```bash
npm test             # 단위 테스트 30개 (PDF 추출·그림 페이지, 페이지 묶기, AI 결과 검증, 비밀번호 해시)
npm run test:e2e     # e2e 18개: 로그인 → 업로드 → 풀기 → 오답 노트, 사용자 간 분리, 재시작 복구
                     # (TEST_DATABASE_URL의 DB를 비우고 사용)
```

e2e 테스트는 실제 Claude API 대신 가짜 생성기를 끼워 넣어 비용 없이, 항상 같은 결과로 돌아갑니다.
GitHub Actions가 push마다 백엔드 테스트, 프론트엔드 빌드, 배포용 Docker 이미지 빌드를 확인합니다.

## 배포

프론트엔드와 백엔드를 **컨테이너 하나**로 배포합니다. 백엔드가 API와 함께 `frontend/dist` 화면을 같은 주소에서 제공하므로
CORS 설정이 필요 없고, 서버가 켜질 때 DB 마이그레이션을 자동으로 적용합니다 (`npm run start:prod`).

1. [Neon](https://neon.tech)에서 무료 PostgreSQL을 만들고 연결 주소(`postgresql://...`)를 복사합니다.
2. [Render](https://render.com)에서 **New → Blueprint**로 이 저장소를 연결하면 `render.yaml` 설정대로 서비스가 만들어집니다.
3. 환경 변수 `DATABASE_URL`, `ANTHROPIC_API_KEY`를 입력합니다.
   API 키 없이 먼저 띄워 보려면 `QUIZ_GENERATOR`를 `sample`로 바꿉니다.

다른 곳에 배포할 때도 `Dockerfile`로 이미지를 만들고 같은 환경 변수를 주면 됩니다.

## 앞으로 할 일

- [x] React 프론트엔드: 업로드, 개념 카드, 문제 풀기, 오답 노트·취약 개념 화면
- [x] 서버 재시작 시 `processing`에 멈춘 자료 이어서 처리
- [x] 로그인, 사용자별 데이터 분리
- [x] GitHub Actions CI, Docker 배포 설정
- [ ] 로그인 시도 횟수 제한 (무차별 대입 방지)
- [ ] 주관식 문제와 AI 채점, 취약 개념 위주 재출제
