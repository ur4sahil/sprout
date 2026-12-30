import { json } from './auth';
import type { DataStore } from './store';

// The errors the family's devices ran into, so they outlive a device whose storage will not write (the iPad of
// Dec 12, 2026). One record a family, the last 50, in the records table under a kind of its own: no device can save or
// remove it through /api/data, and it is never sent to one. It holds the time, the message, how often, and the build:
// the app takes out names, and an email is taken out again here.

export const ERRORS_STORE = 'errors';
export const KEPT_ERRORS = 50;
export const MAX_ERRORS_BODY = 16 * 1024;
const MAX_IN_ONE = 20;
const MAX_MESSAGE = 300;
const EMAIL = /[^\s@<>()"']+@[^\s@<>()"']+/g;

interface KeptError {
  at: string;
  message: string;
  count: number;
  build: string;
}

const isTime = (value: unknown): value is string => typeof value === 'string' && value.length <= 30 && !Number.isNaN(Date.parse(value));

function readKept(text: string | null): KeptError[] {
  try {
    const value = text === null ? null : (JSON.parse(text) as { errors?: unknown });
    return Array.isArray(value?.errors) ? (value.errors as KeptError[]) : [];
  } catch {
    return [];
  }
}

// POST /api/errors. `{ build, errors: [{ at, message, count }] }`. The same message from the same build is kept once,
// with its latest time.
export async function postErrors(store: DataStore, family: string, request: Request, now: Date): Promise<Response> {
  if (Number(request.headers.get('Content-Length') ?? '0') > MAX_ERRORS_BODY) return json(413, { error: 'too_big' });
  const text = await request.text();
  if (text.length > MAX_ERRORS_BODY) return json(413, { error: 'too_big' });
  let body: { build?: unknown; errors?: unknown } | null;
  try {
    body = JSON.parse(text) as { build?: unknown; errors?: unknown } | null;
  } catch {
    return json(400, { error: 'bad_request' });
  }
  if (typeof body !== 'object' || body === null || !Array.isArray(body.errors) || body.errors.length === 0 || body.errors.length > MAX_IN_ONE) return json(400, { error: 'bad_request' });
  const build = typeof body.build === 'string' ? body.build.slice(0, 64) : '';
  const fresh: KeptError[] = [];
  for (const each of body.errors as unknown[]) {
    const { at, message, count } = (typeof each === 'object' && each !== null ? each : {}) as { at?: unknown; message?: unknown; count?: unknown };
    if (!isTime(at) || typeof message !== 'string' || message === '') return json(400, { error: 'bad_request' });
    fresh.push({ at, message: message.replace(EMAIL, '…').slice(0, MAX_MESSAGE), count: typeof count === 'number' && Number.isInteger(count) && count > 0 ? Math.min(count, 1_000_000) : 1, build });
  }
  const kept = new Map<string, KeptError>();
  for (const each of [...readKept(await store.one(family, ERRORS_STORE, ERRORS_STORE)), ...fresh]) {
    const key = `${each.build}\n${each.message}`;
    const known = kept.get(key);
    if (!known || each.at >= known.at) kept.set(key, each);
  }
  const errors = [...kept.values()].sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0)).slice(-KEPT_ERRORS);
  await store.apply(family, [{ store: ERRORS_STORE, key: ERRORS_STORE, value: JSON.stringify({ errors }) }], [], now.toISOString());
  return json(200, { kept: errors.length });
}
