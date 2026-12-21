import { mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { drizzle as drizzlePg, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { drizzle as drizzlePglite } from 'drizzle-orm/pglite';
import pg from 'pg';
import type { Config } from '../config';
import * as schema from './schema';

export type AppDb = NodePgDatabase<typeof schema>;

export type DbHandle = {
  db: AppDb;
  driver: 'postgres' | 'pglite';
  close: () => Promise<void>;
};

const migrationsDir = join(dirname(fileURLToPath(import.meta.url)), '../../migrations');

async function applyMigrations(
  run: (sqlText: string) => Promise<void>,
  query: (sqlText: string) => Promise<Array<{ name: string }>>,
): Promise<void> {
  await run(
    'CREATE TABLE IF NOT EXISTS _migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())',
  );
  const applied = new Set((await query('SELECT name FROM _migrations')).map((r) => r.name));
  const files = readdirSync(migrationsDir)
    .filter((f) => f.endsWith('.sql'))
    .sort();
  for (const file of files) {
    if (applied.has(file)) continue;
    const sqlText = readFileSync(join(migrationsDir, file), 'utf8');
    await run('BEGIN');
    try {
      await run(sqlText);
      await run(`INSERT INTO _migrations (name) VALUES ('${file.replace(/'/g, "''")}')`);
      await run('COMMIT');
    } catch (e) {
      await run('ROLLBACK');
      throw e;
    }
  }
}

export async function createDb(config: Config, opts?: { inMemory?: boolean }): Promise<DbHandle> {
  if (config.DATABASE_URL && !opts?.inMemory) {
    const pool = new pg.Pool({ connectionString: config.DATABASE_URL, max: 10 });
    const client = await pool.connect();
    try {
      await applyMigrations(
        async (sqlText) => {
          await client.query(sqlText);
        },
        async (sqlText) => (await client.query(sqlText)).rows as Array<{ name: string }>,
      );
    } finally {
      client.release();
    }
    const db = drizzlePg(pool, { schema });
    return { db, driver: 'postgres', close: async () => void (await pool.end()) };
  }

  if (!opts?.inMemory) mkdirSync(config.PGLITE_DIR, { recursive: true });
  const pglite = opts?.inMemory ? new PGlite() : new PGlite(config.PGLITE_DIR);
  await pglite.waitReady;
  await applyMigrations(
    async (sqlText) => {
      await pglite.exec(sqlText);
    },
    async (sqlText) => (await pglite.query<{ name: string }>(sqlText)).rows,
  );
  const db = drizzlePglite(pglite, { schema }) as unknown as AppDb;
  return { db, driver: 'pglite', close: async () => void (await pglite.close()) };
}
