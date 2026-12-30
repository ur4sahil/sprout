import { beforeEach, describe, expect, it } from 'vitest';
import { KEPT_ERRORS } from '../../worker/errors';
import type { Harness } from './harness';
import { makeHarness } from './harness';

// The devices' errors, kept by the server: a short list a family, never sent back to a device.

let h: Harness;
let cookie: string;
beforeEach(async () => {
  h = makeHarness();
  cookie = await h.signUp();
});
const post = (body: unknown, options: Parameters<Harness['call']>[3] = {}): Promise<Response> => h.call('POST', '/api/errors', body, { cookie, ...options });
const error = (n: number, message = `problem ${n}`): { at: string; message: string; count: number } => ({ at: new Date(Date.UTC(2026, 0, 5, 12, 0, n)).toISOString(), message, count: 1 });
const kept = (family = 'family'): { at: string; message: string; count: number; build: string }[] => {
  const row = h.data.rows(family).find((each) => each.store === 'errors');
  return row ? (JSON.parse(row.value) as { errors: { at: string; message: string; count: number; build: string }[] }).errors : [];
};

describe('POST /api/errors', () => {
  it('needs a session and the app itself', async () => {
    expect((await post({ build: 'b', errors: [error(1)] }, { cookie: null })).status).toBe(401);
    expect((await post({ build: 'b', errors: [error(1)] }, { origin: 'https://evil.example' })).status).toBe(403);
    expect(kept()).toEqual([]);
  });

  it('keeps the latest of the same message from the same build, and the last 50 in all', async () => {
    await post({ build: 'b1', errors: [error(1, 'same')] });
    await post({ build: 'b1', errors: [{ ...error(2, 'same'), count: 4 }] });
    await post({ build: 'b2', errors: [error(3, 'same')] });
    expect(kept()).toEqual([{ ...error(2, 'same'), count: 4, build: 'b1' }, { ...error(3, 'same'), build: 'b2' }]);
    for (let from = 10; from < 80; from += 10) expect((await post({ build: 'b2', errors: Array.from({ length: 10 }, (_, i) => error(from + i)) })).status).toBe(200);
    expect(kept()).toHaveLength(KEPT_ERRORS);
    expect(kept().at(-1)?.message).toBe('problem 79');
  });

  it('takes out an email, cuts a long message, and refuses what is not a short list of errors', async () => {
    await post({ build: 'b', errors: [error(1, `for parent.one@example.com ${'x'.repeat(900)}`)] });
    expect(kept()[0]?.message).not.toContain('example.com');
    expect(kept()[0]?.message).toHaveLength(300);
    for (const errors of [undefined, [], 'x', [{ at: 'never', message: 'x' }], [{ at: error(1).at, message: 7 }], Array.from({ length: 21 }, (_, i) => error(i))]) expect((await post({ build: 'b', errors })).status).toBe(400);
    expect((await post({ build: 'b', errors: [error(1, 'x'.repeat(20_000))] })).status).toBe(413);
    expect(kept()).toHaveLength(1);
  });

  it('never reaches a device, cannot be written as a record, and stays in its own family', async () => {
    await post({ build: 'b', errors: [error(1)] });
    await h.call('POST', '/api/data', { puts: [{ store: 'children', key: 'a', value: { id: 'a' } }] }, { cookie });
    const page = (await (await h.call('GET', '/api/data', undefined, { cookie })).json()) as { rows: { store: string }[] };
    expect(page.rows.map((row) => row.store)).toEqual(['children']);
    expect((await h.call('POST', '/api/data', { removes: [{ store: 'errors', key: 'errors' }] }, { cookie })).status).toBe(400);
    h.deps.familyOf = async (email) => email;
    await post({ build: 'b', errors: [error(9)] });
    expect(kept()).toHaveLength(1);
    expect(kept('parent.one@example.com').map((each) => each.message)).toEqual(['problem 9']);
  });
});
