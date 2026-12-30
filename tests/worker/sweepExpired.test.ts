// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import type { Store } from '../../worker/store';
import { d1Store, memoryStore } from '../../worker/store';
import { KEY_A, KEY_B, PARENT, STRANGER, makeHarness } from './harness';
import { sqliteD1 } from './sqlite';

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const OLD = '2026-01-01T00:00:00.000Z';
const NOW = '2026-01-10T12:00:00.000Z';
const LATER = '2026-01-20T00:00:00.000Z';

const stores: [string, () => Store][] = [
  ['in memory', memoryStore],
  ['the real SQL', () => d1Store(sqliteD1().db)],
];

describe.each(stores)('old sign-in rows, %s', (_, make) => {
  it('go once nothing can use them, and the live ones stay', async () => {
    const store = make();
    for (const [name, expiresAt] of [['old', OLD], ['live', LATER]] as const) {
      await store.createSession({ tokenHash: name, email: PARENT, createdAt: OLD, expiresAt });
      await store.saveInvite({ tokenHash: name, createdBy: PARENT, createdAt: OLD, expiresAt, usedAt: null });
      await store.saveReset({ tokenHash: name, email: STRANGER, createdBy: PARENT, createdAt: OLD, expiresAt, usedAt: null });
    }
    await store.saveAttempts({ email: 'old@example.com', windowStart: OLD, count: 5 });
    await store.saveAttempts({ email: 'live@example.com', windowStart: NOW, count: 5 });
    await store.sweepExpired(NOW, '2026-01-10T11:45:00.000Z', '2026-01-09T12:00:00.000Z');
    expect(await store.getSession('old')).toBeNull();
    expect(await store.getInvite('old')).toBeNull();
    expect(await store.getReset('old')).toBeNull();
    expect(await store.getAttempts('old@example.com')).toBeNull();
    expect(await store.getSession('live')).not.toBeNull();
    expect(await store.getInvite('live')).not.toBeNull();
    expect(await store.getReset('live')).not.toBeNull();
    expect((await store.getAttempts('live@example.com'))?.count).toBe(5);
  });
});

describe('a sign-in try', () => {
  it('cleans up the tries of made-up addresses once their 15 minutes have passed, and never a lock still on', async () => {
    const h = makeHarness();
    await h.signUp();
    await h.call('POST', '/api/auth/login', { email: STRANGER, passwordKey: KEY_B });
    h.advance(10 * MINUTE);
    for (let i = 0; i < 5; i += 1) await h.call('POST', '/api/auth/login', { email: PARENT, passwordKey: KEY_B });
    expect(await h.store.getAttempts(STRANGER)).not.toBeNull();
    h.advance(6 * MINUTE);
    // The parent's lock is 6 minutes old: still on. The stranger's window is over: its row goes.
    expect((await h.call('POST', '/api/auth/login', { email: PARENT, passwordKey: KEY_A })).status).toBe(429);
    expect(await h.store.getAttempts(STRANGER)).toBeNull();
    expect(await h.store.getAttempts(PARENT)).not.toBeNull();
  });

  it('leaves another device signed in', async () => {
    const h = makeHarness();
    const cookie = await h.signUp();
    h.advance(29 * DAY);
    expect((await h.call('POST', '/api/auth/login', { email: PARENT, passwordKey: KEY_A })).status).toBe(200);
    expect((await h.call('GET', '/api/auth/session', undefined, { cookie })).status).toBe(200);
  });

  it('still signs in when the clean-up fails', async () => {
    const h = makeHarness();
    await h.signUp();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    h.store.sweepExpired = async () => {
      throw new Error('down');
    };
    expect((await h.call('POST', '/api/auth/login', { email: PARENT, passwordKey: KEY_A })).status).toBe(200);
  });
});
