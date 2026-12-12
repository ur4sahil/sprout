// iPad Safari drops the IndexedDB connection after a sleep, and every later save failed ("Your answer could not be
// saved") until the app was restarted (Dec 12, 2026). The backend now opens the database again and tries once more.
import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { idbBackend, isLostConnection, openSproutDb, refusalOf } from '../../src/storage/idbRepo';

let n = 0;
const freshName = (): string => `lost-${Date.now()}-${(n += 1)}`;
const put = (key: string) => ({ puts: [{ store: 'attempts' as const, key, value: { id: key } }] });

describe('a lost database connection', () => {
  it('is opened again and the save goes through', async () => {
    const name = freshName();
    const db = await openSproutDb(name);
    let opens = 0;
    const backend = idbBackend(db, () => {
      opens += 1;
      return openSproutDb(name);
    });
    await backend.write(put('a1'));
    db.close(); // what the iPad does to the connection
    await backend.write(put('a2'));
    expect(opens).toBe(1);
    expect(await backend.get('attempts', 'a1')).toEqual({ id: 'a1' });
    expect(await backend.get('attempts', 'a2')).toEqual({ id: 'a2' });
    expect(await backend.keys('attempts')).toEqual(['a1', 'a2']);
    expect(opens).toBe(1); // reads use the new connection, with no second reopen
  });

  it('reads come back too', async () => {
    const name = freshName();
    const db = await openSproutDb(name);
    const backend = idbBackend(db, () => openSproutDb(name));
    await backend.write(put('b1'));
    db.close();
    expect((await backend.all('attempts')).map((row) => row.key)).toEqual(['b1']);
  });

  it('without a way to reopen, the failure is reported as before', async () => {
    const db = await openSproutDb(freshName());
    const backend = idbBackend(db);
    db.close();
    await expect(backend.write(put('c1'))).rejects.toSatisfy(isLostConnection);
  });

  it('a refused value is not taken for a lost connection, and is not tried again', async () => {
    const name = freshName();
    let opens = 0;
    const backend = idbBackend(await openSproutDb(name), () => {
      opens += 1;
      return openSproutDb(name);
    });
    await expect(backend.write({ puts: [{ store: 'attempts', key: 'd1', value: { f: () => 1 } }] })).rejects.toThrow();
    expect(opens).toBe(0);
  });

  it('knows the errors Safari gives', () => {
    expect(isLostConnection(new DOMException('Connection to Indexed Database server lost. Refresh the page to try again', 'UnknownError'))).toBe(true);
    expect(isLostConnection(new DOMException('The database connection is closing.', 'InvalidStateError'))).toBe(true);
    expect(isLostConnection(new DOMException('could not be cloned', 'DataCloneError'))).toBe(false);
    expect(isLostConnection(new Error('A review has 0 to 3 right answers'))).toBe(false);
  });
});

describe('a refused write', () => {
  it('reports the reason the database gave, not the bare AbortError', () => {
    const abort = new DOMException('', 'AbortError');
    const quota = new DOMException('The quota has been exceeded.', 'QuotaExceededError');
    const out = refusalOf(abort, null, { error: quota, where: 'attempts' }) as Error;
    expect(out.name).toBe('QuotaExceededError');
    expect(out.message).toContain('quota');
    expect(out.message).toContain('attempts');
    expect((refusalOf(abort, quota, null) as Error).name).toBe('QuotaExceededError');
    expect(refusalOf(abort, null, null)).toBe(abort);
  });
});
