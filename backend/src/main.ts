import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module.js';
import { configureApp } from './app.setup.js';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  configureApp(app);
  // Nginx·로드밸런서 뒤에서 돌릴 때 실제 접속 IP를 쓰려면 TRUST_PROXY=1 (로그인 시도 제한에 쓰인다)
  if (process.env.TRUST_PROXY)
    app.set(
      'trust proxy',
      Number(process.env.TRUST_PROXY) || process.env.TRUST_PROXY,
    );

  // 배포할 때는 프론트엔드 빌드 결과(frontend/dist)도 이 서버가 같은 주소에서 제공한다.
  // 화면과 API가 같은 출처라 CORS 설정이 필요 없다.
  const staticDir =
    process.env.STATIC_DIR ??
    fileURLToPath(new URL('../../frontend/dist', import.meta.url));
  if (existsSync(staticDir)) app.useStaticAssets(staticDir);

  await app.listen(process.env.PORT ?? 3000);
}

await bootstrap();
