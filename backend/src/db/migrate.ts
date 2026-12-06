import { fileURLToPath } from 'node:url';
import 'dotenv/config';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';

/**
 * 배포 환경에서 서버를 켜기 전에 실행하는 마이그레이션 (npm run start:prod).
 * 이미 적용된 마이그레이션은 건너뛰므로 여러 번 실행해도 안전하다.
 */
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
await migrate(drizzle(pool), {
  migrationsFolder: fileURLToPath(new URL('../../drizzle', import.meta.url)),
});
await pool.end();
console.log('migrations applied');
