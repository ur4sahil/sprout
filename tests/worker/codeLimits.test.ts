// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Store } from '../../worker/store';
import { d1Store, memoryStore } from '../../worker/store';
import type { Harness } from './harness';
import { KEY_A, KEY_B, PARENT, STRANGER, makeHarness } from './harness';
import { sqliteD1 } from './sqlite';

// Emailed codes over a day (the owner's choice, Dec 30, 2026): asking for a new code each minute no longer gives five
// more guesses without end. Run on both stores: the one the tests use, and the live one's own SQL.

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

// A database made before the `code_limits` table.
function olderD1(): Store {
  const { db, raw } = sqliteD1();
  raw.exec('drop table code_limits');
  return d1Store(db);
}

let h: Harness;
const wrong = (right: string): string => (right === '00000000' ? '00000001' : '00000000');
const ask = (email = PARENT) => h.call('POST', '/api/auth/start', { email });
const redeem = (code: string, email = PARENT, passwordKey = KEY_A) => h.call('POST', '/api/auth/password', { email, code, passwordKey });
async function guess(times: number): Promise<void> {
  for (let i = 0; i < times; i += 1) expect((await redeem(wrong(h.lastCode()))).status).toBe(400);
}

const stores: [string, () => Store][] = [
  ['in memory', memoryStore],
  ['the real SQL', () => d1Store(sqliteD1().db)],
];

describe.each(stores)('the day’s limits on emailed codes, %s', (_, make) => {
  beforeEach(() => {
    h = makeHarness();
    h.deps.store = make();
  });

  it('after ten wrong guesses the right code is refused too, and none is sent, until the day is over', async () => {
    await ask();
    await guess(5);
    h.advance(MINUTE);
    await ask();
    await guess(4);
    // The tenth wrong guess, on a third code.
    h.advance(MINUTE);
    await ask();
    await guess(1);
    expect(h.mailer.sent).toHaveLength(3);
    const refused = await redeem(h.lastCode());
    expect(refused.status).toBe(400);
    expect(await refused.json()).toEqual({ error: 'bad_code' });
    h.advance(23 * HOUR);
    expect((await ask()).status).toBe(200);
    expect(h.mailer.sent).toHaveLength(3);
    h.advance(HOUR);
    await ask();
    expect(h.mailer.sent).toHaveLength(4);
    expect((await redeem(h.lastCode())).status).toBe(200);
  });

  it('a right code on the tenth guess works, and clears the count', async () => {
    await ask();
    await guess(5);
    h.advance(MINUTE);
    await ask();
    await guess(4);
    expect((await redeem(h.lastCode())).status).toBe(200);
    h.advance(MINUTE);
    await ask();
    await guess(4);
    expect((await redeem(h.lastCode())).status).toBe(200);
  });

  it('guesses sent side by side cannot pass the limit', async () => {
    const at = '2026-01-10T12:00:00.000Z';
    const before = '2026-01-09T12:00:00.000Z';
    const got = await Promise.all(Array.from({ length: 30 }, () => h.deps.store.claimGuess(PARENT, at, before, 10)));
    expect(got.filter(Boolean)).toHaveLength(10);
    expect(await h.deps.store.codeUse(PARENT, before)).toEqual({ wrong: 10, sent: 0 });
  });

  it('many asks at once send one email, and no more than ten go in a day', async () => {
    await Promise.all(Array.from({ length: 25 }, () => ask()));
    expect(h.mailer.sent).toHaveLength(1);
    for (let i = 0; i < 15; i += 1) {
      h.advance(MINUTE);
      await ask();
    }
    expect(h.mailer.sent).toHaveLength(10);
    // The last one sent still works while it is fresh; tomorrow there are more.
    h.advance(24 * HOUR);
    await ask();
    expect(h.mailer.sent).toHaveLength(11);
  });

  it('a password sign-in and a signed-in device are not touched by it', async () => {
    const cookie = await h.signUp();
    h.advance(MINUTE);
    await ask();
    await guess(5);
    h.advance(MINUTE);
    await ask();
    await guess(5);
    expect((await h.call('GET', '/api/auth/session', undefined, { cookie })).status).toBe(200);
    expect((await h.call('POST', '/api/auth/login', { email: PARENT, passwordKey: KEY_A })).status).toBe(200);
  });
});

describe('codes', () => {
  beforeEach(() => {
    h = makeHarness();
  });

  it('a six-digit code from before the change is refused as run out, with no try used', async () => {
    await ask();
    const old = await redeem('123456');
    expect(old.status).toBe(400);
    expect(await old.json()).toEqual({ error: 'bad_code' });
    expect((await h.store.getCode(PARENT))?.tries).toBe(0);
    expect((await redeem(h.lastCode())).status).toBe(200);
  });

  it('work without the new table, with no day’s limit, until the schema has been run', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    h.deps.store = olderD1();
    await ask();
    await guess(4);
    expect((await redeem(h.lastCode())).status).toBe(200);
    expect((await h.call('POST', '/api/auth/login', { email: PARENT, passwordKey: KEY_A })).status).toBe(200);
    vi.restoreAllMocks();
  });

  it('are the first family’s only: an invited parent gets none and can use none', async () => {
    const cookie = await h.signUp();
    const { url } = (await (await h.call('POST', '/api/invites', {}, { cookie })).json()) as { url: string };
    expect((await h.call('POST', '/api/auth/join', { token: url.split('#')[1], email: STRANGER, passwordKey: KEY_A })).status).toBe(200);
    const sent = h.mailer.sent.length;
    const reply = await ask(STRANGER);
    // The same answer as for anyone.
    expect(await reply.json()).toEqual({ ok: true });
    expect(h.mailer.sent).toHaveLength(sent);
    // Even with a code row there, as one kept before the change would be.
    await h.store.saveCode({ email: STRANGER, codeHash: 'x', sentAt: h.deps.now().toISOString(), expiresAt: new Date(h.deps.now().getTime() + MINUTE).toISOString(), tries: 0 }, '');
    expect((await redeem('12345678', STRANGER, KEY_B)).status).toBe(400);
    expect((await h.store.getCode(STRANGER))?.tries).toBe(0);
    // Their password still signs them in.
    expect((await h.call('POST', '/api/auth/login', { email: STRANGER, passwordKey: KEY_A })).status).toBe(200);
  });
});
