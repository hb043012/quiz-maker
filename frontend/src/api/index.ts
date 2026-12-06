import { createDemoApi } from './demo-api.ts';
import { createHttpApi } from './http-api.ts';

/** VITE_DEMO=true 로 빌드하면 백엔드 없이 동작하는 데모 모드 */
export const isDemo = import.meta.env.VITE_DEMO === 'true';

export const api = isDemo
  ? createDemoApi()
  : createHttpApi(import.meta.env.VITE_API_URL ?? 'http://localhost:3000');

export * from './types.ts';
