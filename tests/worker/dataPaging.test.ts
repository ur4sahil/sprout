// @vitest-environment node
import type { D1Database } from '@cloudflare/workers-types';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { d1DataStore } from '../../worker/store';

// The real paging query on a real SQLite database (D1 is SQLite). Written out with `or`, every page started at the
// first row of its store, so a sync read the same answers again for each page (the audit of Dec 30, 2026).

const TOTAL = 4000;

function database(): { db: D1Database; asked: { sql: string; args: (string | number)[] }[]; sqlite: DatabaseSync } {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(readFileSync('worker/schema.sql', 'utf8'));
  const add = sqlite.prepare('insert into records (family, store, key, value, updated_at) values (?, ?, ?, ?, ?)');
  for (let i = 0; i < TOTAL; i += 1) add.run('family', 'attempts', `a-${String(i).padStart(6, '0')}`, '{}', '');
  for (const store of ['children', 'skillStates']) for (const key of ['x', 'y|z']) add.run('family', store, key, '{}', '');
  add.run('other', 'attempts', 'a-000001', '{}', '');
  const asked: { sql: string; args: (string | number)[] }[] = [];
  const db = {
    prepare: (sql: string) => ({
      bind: (...args: (string | number)[]) => ({
        all: async () => {
          asked.push({ sql, args });
          return { results: sqlite.prepare(sql).all(...args) };
        },
      }),
    }),
  } as unknown as D1Database;
  return { db, asked, sqlite };
}

describe('paging through the records', () => {
  it('gives every row of the family once, in order, across stores', async () => {
    const store = d1DataStore(database().db);
    const seen: string[] = [];
    let after: { store: string; key: string } | null = null;
    for (;;) {
      const rows = await store.page('family', after, 700);
      seen.push(...rows.map((row) => `${row.store}/${row.key}`));
      const last = rows.at(-1);
      if (rows.length < 700 || !last) break;
      after = { store: last.store, key: last.key };
    }
    expect(seen).toHaveLength(TOTAL + 4);
    expect(new Set(seen).size).toBe(TOTAL + 4);
    expect(seen.slice(-4)).toEqual(['children/x', 'children/y|z', 'skillStates/x', 'skillStates/y|z']);
  });

  it('a later page starts at its cursor, not at the start of the store', async () => {
    const { db, asked, sqlite } = database();
    await d1DataStore(db).page('family', { store: 'attempts', key: 'a-003000' }, 500);
    const { sql, args } = asked[0] as { sql: string; args: (string | number)[] };
    const plan = (sqlite.prepare(`explain query plan ${sql}`).all(...args) as { detail: string }[]).map((row) => row.detail).join('\n');
    expect(plan).toContain('(store,key)>(?,?)');
    expect(plan).not.toContain('SCAN');
    expect(plan).not.toContain('TEMP B-TREE');
  });
});
