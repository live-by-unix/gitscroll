import { neon } from '@neondatabase/serverless';
import { fenv } from './env.js';

type Sql = ReturnType<typeof neon>;

let sql: Sql | null = null;

function getSql(): Sql {
  if (!sql) sql = neon(fenv().CONNECTION_URL_NEON);
  return sql;
}

/**
 * Neon serverless HTTP driver — one HTTPS request per query.
 * Same (text, params) signature as the pg-based server/db.ts.
 */
export async function query<T = Record<string, unknown>>(
  text: string,
  params: unknown[] = [],
): Promise<T[]> {
  const rows = await getSql().query(text, params as never[]);
  return rows as unknown as T[];
}

export async function queryOne<T = Record<string, unknown>>(
  text: string,
  params: unknown[] = [],
): Promise<T | null> {
  const rows = await query<T>(text, params);
  return rows[0] ?? null;
}

export async function healthCheck(): Promise<boolean> {
  const row = await queryOne<{ ok: number }>('select 1 as ok');
  return row?.ok === 1;
}
