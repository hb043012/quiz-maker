# Quiz Maker — Frontend

React + TypeScript + Vite. 화면 구성과 실행 방법은 [루트 README](../README.md)를 보세요.

| 명령 | 설명 |
| --- | --- |
| `npm run dev` | 개발 서버 (백엔드 `VITE_API_URL`, 기본 `http://localhost:3000`) |
| `npm run dev:demo` | 백엔드 없이 예시 데이터로 실행 |
| `npm run build` | 배포용 빌드 (`dist/`) |
| `npm run build:demo` | 데모를 HTML 파일 하나로 빌드 (`dist-demo/index.html`) |

- `src/api/http-api.ts`: 실제 백엔드 클라이언트
- `src/api/demo-api.ts`: 브라우저 메모리에서 동작하는 데모용 API (채점·오답 노트 규칙은 백엔드와 동일)
