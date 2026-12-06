import { createDemoApi } from './demo-api.ts';
import { createHttpApi } from './http-api.ts';

/** VITE_DEMO=true 로 빌드하면 백엔드 없이 동작하는 데모 모드 */
export const isDemo = import.meta.env.VITE_DEMO === 'true';

export const api = isDemo
  ? createDemoApi()
  : createHttpApi(
      // 배포 환경에서는 백엔드가 이 화면을 같은 주소에서 제공하므로 빈 문자열(같은 출처)
      import.meta.env.VITE_API_URL ??
        (import.meta.env.DEV ? 'http://localhost:3000' : ''),
    );

export * from './session.ts';
export * from './types.ts';
