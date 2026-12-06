import { defineConfig } from 'vitest/config';

const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? 'postgresql://quiz:quiz@localhost:5432/quiz_test';
// globalSetup은 test.env를 받지 못하므로 여기서 직접 넣어 준다.
process.env.TEST_DATABASE_URL = TEST_DATABASE_URL;

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['**/*.e2e-spec.ts'],
    globalSetup: ['./test/global-setup.ts'],
    // 모든 e2e 테스트가 하나의 테스트 DB를 쓰므로 파일을 순서대로 실행한다.
    fileParallelism: false,
    env: {
      DATABASE_URL: TEST_DATABASE_URL,
      ANTHROPIC_API_KEY: 'test-key-not-used',
      DAILY_UPLOAD_LIMIT: '3',
    },
  },
});
