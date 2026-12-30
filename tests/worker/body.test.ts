// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { MAX_AUTH_BYTES } from '../../worker/auth';
import { readBytes, readText } from '../../worker/body';
import { MAX_JOB_BYTES, MAX_PHOTOS, MAX_PHOTO_BYTES, MAX_UPLOAD_BYTES } from '../../worker/markPhoto';
import { MAX_VOICE_BYTES, MAX_VOICE_TEXT } from '../../worker/voice';
import { ORIGIN, makeHarness } from './harness';

const KB = 1024;

// A body that never ends, sent with no length: it says how much of it was taken.
function endless(): { body: ReadableStream<Uint8Array>; taken: () => number } {
  let taken = 0;
  const piece = new Uint8Array(4 * KB).fill(97);
  return {
    taken: () => taken,
    body: new ReadableStream({
      pull(controller) {
        taken += piece.length;
        // A reader that never stops would hang the test: this gives up at 5 MB.
        if (taken > 5 * KB * KB) controller.close();
        else controller.enqueue(piece);
      },
    }),
  };
}
const post = (body: BodyInit, headers: Record<string, string> = {}): Request => new Request(`${ORIGIN}/x`, { method: 'POST', body, headers, duplex: 'half' } as RequestInit);

describe('reading a body with a cap', () => {
  it('stops soon after the cap when no length is declared', async () => {
    const text = endless();
    expect(await readText(post(text.body), 16 * KB)).toBeNull();
    expect(text.taken()).toBeLessThan(64 * KB);
    const bytes = endless();
    expect(await readBytes(post(bytes.body), 16 * KB)).toBeNull();
    expect(bytes.taken()).toBeLessThan(64 * KB);
  });

  it('refuses a declared length over the cap without reading', async () => {
    const sent = endless();
    expect(await readText(post(sent.body, { 'Content-Length': '999999' }), 16 * KB)).toBeNull();
    expect(sent.taken()).toBeLessThan(16 * KB);
  });

  it('gives back exactly what was sent, a letter cut between two pieces included', async () => {
    const words = JSON.stringify({ text: 'नमस्ते, Pip 🐸' });
    const whole = new TextEncoder().encode(words);
    const cut = (): ReadableStream<Uint8Array> =>
      new ReadableStream({
        start(controller) {
          for (const byte of whole) controller.enqueue(new Uint8Array([byte]));
          controller.close();
        },
      });
    expect(await readText(post(cut()), KB)).toBe(words);
    expect(await readText(post(words, { 'Content-Length': String(whole.length) }), KB)).toBe(words);
    expect(new Uint8Array((await readBytes(post(cut()), KB)) ?? new ArrayBuffer(0))).toEqual(whole);
    expect(await readText(post(cut()), whole.length)).toBe(words);
    expect(await readText(post(cut()), whole.length - 1)).toBeNull();
  });

  it('takes an empty body as nothing', async () => {
    expect(await readText(new Request(`${ORIGIN}/x`, { method: 'POST' }), KB)).toBe('');
  });
});

describe('the caps on the routes', () => {
  it('a sign-in route refuses a big body from a stranger', async () => {
    const h = makeHarness();
    for (const path of ['start', 'password', 'login', 'join', 'reset-check', 'reset']) {
      const body = { email: 'parent.one@example.com', pad: 'x'.repeat(MAX_AUTH_BYTES) };
      expect((await h.call('POST', `/api/auth/${path}`, body)).status, path).toBe(400);
    }
    expect(h.mailer.sent).toHaveLength(0);
  });

  it('the voice route refuses a big body, and the caps leave room for all the app may send', async () => {
    const h = makeHarness();
    const cookie = await h.signUp();
    expect((await h.call('POST', '/api/voice', { text: 'Hello.', pad: 'x'.repeat(MAX_VOICE_BYTES) }, { cookie })).status).toBe(413);
    // The longest Hindi sentence, every letter written as an escape, twice over.
    expect(MAX_VOICE_TEXT * 6 * 2 + 200).toBeLessThan(MAX_VOICE_BYTES);
    // The biggest upload an app from before Dec 4, 2026 may send: 6 photos in one job, as base64.
    expect(Math.ceil(MAX_PHOTO_BYTES / 3) * 4 * MAX_PHOTOS + MAX_JOB_BYTES).toBeLessThan(MAX_UPLOAD_BYTES);
  });
});
