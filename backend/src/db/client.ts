import fs from 'node:fs';
import pg from 'pg';
import type { PGlite } from '@electric-sql/pglite';
import { env } from '../config/env.js';

// Parse PostgreSQL BIGINT (OID 20) as safe JS integer & NUMERIC (OID 1700) as float
pg.types.setTypeParser(20, (val: string) => parseInt(val, 10));
pg.types.setTypeParser(1700, (val: string) => parseFloat(val));
// Keep DATE (OID 1082) as YYYY-MM-DD string to avoid timezone shifts
pg.types.setTypeParser(1082, (val: string) => val);

export interface QueryResult<T = Record<string, unknown>> {
  rows: T[];
  rowCount: number | null;
}

export interface DbClient {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<QueryResult<T>>;
  exec(sql: string): Promise<void>;
}

export interface DbAdapter extends DbClient {
  driver: 'postgres' | 'pglite';
  withTransaction<T>(fn: (tx: DbClient) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

function normalizeValue(val: unknown): unknown {
  if (typeof val === 'bigint') {
    return Number(val);
  }
  return val;
}

function normalizeRows<T>(rows: unknown[]): T[] {
  return rows.map((row) => {
    if (!row || typeof row !== 'object') return row as T;
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(row as Record<string, unknown>)) {
      if (v instanceof Date && k.endsWith('_date')) {
        out[k] = v.toISOString().slice(0, 10);
      } else if (v instanceof Date) {
        out[k] = v.toISOString();
      } else {
        out[k] = normalizeValue(v);
      }
    }
    return out as T;
  });
}

class AsyncMutex {
  private queue: Array<() => void> = [];
  private locked = false;

  async acquire(): Promise<() => void> {
    if (!this.locked) {
      this.locked = true;
      return () => this.release();
    }
    return new Promise((resolve) => {
      this.queue.push(() => resolve(() => this.release()));
    });
  }

  private release(): void {
    const next = this.queue.shift();
    if (next) {
      next();
    } else {
      this.locked = false;
    }
  }
}

export async function createDbAdapter(options?: {
  driver?: 'postgres' | 'pglite';
  databaseUrl?: string;
  pgliteDataDir?: string;
}): Promise<DbAdapter> {
  const driver = options?.driver ?? env.dbDriver;

  if (driver === 'postgres') {
    const connectionString = options?.databaseUrl ?? env.databaseUrl;
    const needsSsl =
      process.env.PG_SSL === 'true' ||
      connectionString.includes('sslmode=require') ||
      connectionString.includes('ssl=true');

    const pool = new pg.Pool({
      connectionString,
      ...(needsSsl ? { ssl: { rejectUnauthorized: false } } : {}),
      max: 30,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 10000,
    });

    // Verify connectivity
    const testClient = await pool.connect();
    testClient.release();

    const adapter: DbAdapter = {
      driver: 'postgres',
      async query<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<QueryResult<T>> {
        const res = await pool.query(sql, params);
        return { rows: normalizeRows<T>(res.rows), rowCount: res.rowCount };
      },
      async exec(sql: string): Promise<void> {
        await pool.query(sql);
      },
      async withTransaction<T>(fn: (tx: DbClient) => Promise<T>): Promise<T> {
        const client = await pool.connect();
        try {
          await client.query('BEGIN');
          const txClient: DbClient = {
            async query<R = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<QueryResult<R>> {
              const res = await client.query(sql, params);
              return { rows: normalizeRows<R>(res.rows), rowCount: res.rowCount };
            },
            async exec(sql: string): Promise<void> {
              await client.query(sql);
            },
          };
          const result = await fn(txClient);
          await client.query('COMMIT');
          return result;
        } catch (err) {
          await client.query('ROLLBACK').catch(() => {});
          throw err;
        } finally {
          client.release();
        }
      },
      async close(): Promise<void> {
        await pool.end();
      },
    };
    return adapter;
  }

  // Embedded PostgreSQL (PGlite) for local Windows development and automated tests
  const { PGlite: PGliteClass } = await import('@electric-sql/pglite');
  const dataDir = options?.pgliteDataDir ?? env.pgliteDataDir;
  if (dataDir !== 'memory://') {
    fs.mkdirSync(dataDir, { recursive: true });
  }
  const pglite: PGlite = dataDir === 'memory://' ? new PGliteClass() : new PGliteClass(dataDir);
  await pglite.waitReady;

  const mutex = new AsyncMutex();

  const adapter: DbAdapter = {
    driver: 'pglite',
    async query<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<QueryResult<T>> {
      const res = await pglite.query<T>(sql, params);
      return { rows: normalizeRows<T>(res.rows), rowCount: res.affectedRows ?? res.rows.length };
    },
    async exec(sql: string): Promise<void> {
      await pglite.exec(sql);
    },
    async withTransaction<T>(fn: (tx: DbClient) => Promise<T>): Promise<T> {
      const release = await mutex.acquire();
      try {
        await pglite.exec('BEGIN');
        const txClient: DbClient = {
          async query<R = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<QueryResult<R>> {
            const res = await pglite.query<R>(sql, params);
            return { rows: normalizeRows<R>(res.rows), rowCount: res.affectedRows ?? res.rows.length };
          },
          async exec(sql: string): Promise<void> {
            await pglite.exec(sql);
          },
        };
        const result = await fn(txClient);
        await pglite.exec('COMMIT');
        return result;
      } catch (err) {
        await pglite.exec('ROLLBACK').catch(() => {});
        throw err;
      } finally {
        release();
      }
    },
    async close(): Promise<void> {
      await pglite.close();
    },
  };

  return adapter;
}
