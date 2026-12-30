// @vitest-environment node
import { describe, expect, it } from 'vitest';
import type { MarkJobRow, MarkJobStore } from '../../worker/store';
import { d1MarkJobStore, memoryMarkJobStore } from '../../worker/store';
import { sqliteD1 } from './sqlite';

const row = (id: string, family: string, minute: number): MarkJobRow => ({ id, family, status: 'waiting', createdAt: `2026-01-10T12:${String(minute).padStart(2, '0')}:00.000Z`, claimedAt: null, job: '{}', result: null, photos: 1, photosGone: false });
const at = (minute: number): string => `2026-01-10T13:${String(minute).padStart(2, '0')}:00.000Z`;
const NEVER = '2026-01-01T00:00:00.000Z';

const stores: [string, () => MarkJobStore][] = [
  ['in memory', memoryMarkJobStore],
  ['the real SQL', () => d1MarkJobStore(sqliteD1().db)],
];

describe.each(stores)('photo jobs, %s', (_, make) => {
  it('families take turns, each family in the order its photos were sent', async () => {
    const store = make();
    for (let i = 0; i < 4; i += 1) await store.create(row(`a${i}`, 'a', i), 80);
    for (let i = 0; i < 2; i += 1) await store.create(row(`b${i}`, 'b', 10 + i), 80);
    const taken: string[] = [];
    for (let i = 0; i < 7; i += 1) {
      const job = await store.claim(at(i), NEVER);
      if (!job) break;
      taken.push(job.id);
      await store.finish(job.id, 'done', '{}');
      await store.retire(job.id, '{}');
    }
    // Family b's first page waits for one page of a's, not for all four.
    expect(taken).toEqual(['a0', 'b0', 'a1', 'b1', 'a2', 'a3']);
  });

  it('the cap holds in the insert itself, for uploads sent side by side', async () => {
    const store = make();
    const kept = await Promise.all(Array.from({ length: 5 }, (_unused, i) => store.create(row(`a${i}`, 'a', i), 3)));
    expect(kept.filter(Boolean)).toHaveLength(3);
    expect(await store.openCount('a')).toBe(3);
    expect(await store.create(row('b', 'b', 9), 3)).toBe(true);
    // One read makes room again.
    await store.retire('a0', '{}');
    expect(await store.create(row('a9', 'a', 9), 3)).toBe(true);
  });

  it('a job stuck half way is taken again once it is stale, never before', async () => {
    const store = make();
    await store.create(row('a0', 'a', 0), 80);
    expect((await store.claim(at(0), NEVER))?.id).toBe('a0');
    expect(await store.claim(at(4), NEVER)).toBeNull();
    expect(await store.oldestReading()).toBe(at(0));
    expect((await store.claim(at(6), at(1)))?.id).toBe('a0');
    await store.finish('a0', 'done', '{}');
    expect(await store.oldestReading()).toBeNull();
  });
});
