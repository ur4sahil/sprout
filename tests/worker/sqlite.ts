import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { D1Database } from '@cloudflare/workers-types';

// The Worker's real SQL, run on SQLite in memory with the real schema, behind the few D1 calls the stores use.
export function sqliteD1(): { db: D1Database; raw: DatabaseSync } {
  const raw = new DatabaseSync(':memory:');
  raw.exec(fs.readFileSync(path.join(process.cwd(), 'worker', 'schema.sql'), 'utf8'));
  type Value = string | number | null;
  const prepare = (sql: string, values: Value[] = []) => ({
    bind: (...given: Value[]) => prepare(sql, given),
    first: async () => raw.prepare(sql).get(...values) ?? null,
    all: async () => ({ results: raw.prepare(sql).all(...values) }),
    run: async () => ({ meta: { changes: Number(raw.prepare(sql).run(...values).changes) } }),
  });
  const db = {
    prepare: (sql: string) => prepare(sql),
    batch: async (all: { run(): Promise<unknown> }[]) => {
      const out: unknown[] = [];
      for (const each of all) out.push(await each.run());
      return out;
    },
  };
  return { db: db as unknown as D1Database, raw };
}
