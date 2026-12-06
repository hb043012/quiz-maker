import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';

/** e2e 테스트 전에 테스트 DB를 비우고 마이그레이션을 다시 적용한다. */
export default async function setup() {
  const pool = new pg.Pool({ connectionString: process.env.TEST_DATABASE_URL });
  await pool.query(
    'drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;',
  );
  await migrate(drizzle(pool), { migrationsFolder: './drizzle' });
  await pool.end();
}
