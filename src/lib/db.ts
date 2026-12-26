// VIORA — PostgreSQL connection layer
//
// A single pooled connection shared across the app (Next.js can re-import
// modules during dev/HMR, so we cache the pool on globalThis to avoid
// exhausting connections). All server-side data access goes through here.

import { Pool, QueryResultRow } from 'pg';

// Reuse the pool across hot reloads / route invocations.
const globalForDb = globalThis as unknown as { __vioraPool?: Pool };

function createPool(): Pool {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error(
      'DATABASE_URL is not set. Copy .env.example to .env.local and configure it.',
    );
  }
  return new Pool({
    connectionString,
    // Keep the pool small; serverless/edge platforms prefer few connections.
    max: 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
    // Enable TLS automatically for managed providers (Neon/Supabase/RDS) that
    // require it; local dev over 127.0.0.1 does not.
    ssl: /\bsslmode=require\b/.test(connectionString)
      ? { rejectUnauthorized: false }
      : undefined,
  });
}

export function getPool(): Pool {
  if (!globalForDb.__vioraPool) {
    globalForDb.__vioraPool = createPool();
  }
  return globalForDb.__vioraPool;
}

/** Whether the app is configured to use the real database. */
export function isDatabaseEnabled(): boolean {
  return process.env.USE_DATABASE === 'true' && !!process.env.DATABASE_URL;
}

/** Run a parameterised query and return typed rows. */
export async function query<T extends QueryResultRow = QueryResultRow>(
  text: string,
  params: unknown[] = [],
): Promise<T[]> {
  const pool = getPool();
  const res = await pool.query<T>(text, params as never[]);
  return res.rows;
}

/** Run a query expecting at most one row; returns null when empty. */
export async function queryOne<T extends QueryResultRow = QueryResultRow>(
  text: string,
  params: unknown[] = [],
): Promise<T | null> {
  const rows = await query<T>(text, params);
  return rows[0] ?? null;
}

/** Quick connectivity check used by health probes / scripts. */
export async function ping(): Promise<boolean> {
  try {
    await query('SELECT 1');
    return true;
  } catch {
    return false;
  }
}
