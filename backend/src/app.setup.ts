import {
  type INestApplication,
  StandardSchemaValidationPipe,
} from '@nestjs/common';

/** main.ts와 테스트가 같은 설정을 쓰도록 한곳에 모은다. */
export function configureApp(app: INestApplication) {
  app.useGlobalPipes(new StandardSchemaValidationPipe());
  app.enableCors({
    origin: process.env.FRONTEND_ORIGIN ?? 'http://localhost:5173',
  });
  app.enableShutdownHooks();
}
