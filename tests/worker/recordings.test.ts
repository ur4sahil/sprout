import { beforeEach, describe, expect, it } from 'vitest';
import { RECORDING_LIST } from '../../src/audio/recordingList';
import { encodeWav } from '../../src/audio/recordingsClean';
import { sha256Hex } from '../../worker/crypto';
import { MAX_RECORDING_BYTES, isRecordingKey, looksLike } from '../../worker/recordings';
import { recordingObject } from '../../worker/store';
import type { Harness } from './harness';
import { OTHER_PARENT, makeHarness } from './harness';

// The family's own recordings (plan section 22): every route needs a session, a family reads and writes only its
// own, only the app's kinds of key are taken, a recording has a size cap, and what exists can be listed and removed.

const KA = 'hi:letter:क';
const CAT = 'hi:word:बिल्ली';
let h: Harness;
let cookie: string;

const address = (key: string): string => `/api/recording/${encodeURIComponent(key)}`;
const base64 = (bytes: Uint8Array): string => {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
};
// A real, tiny WAV file: `samples` of one tone.
const wav = (samples = 400, level = 0.5): Uint8Array => new Uint8Array(encodeWav(Float32Array.from({ length: samples }, (_, i) => Math.sin(i / 5) * level), 22_050));
const take = (bytes: Uint8Array = wav(), change: Record<string, unknown> = {}) => ({ audio: base64(bytes), type: 'audio/wav', seconds: 0.8, ...change });
const put = (key: string, body: unknown = take(), as: string | null = cookie) => h.call('PUT', address(key), body, { cookie: as });
const get = (key: string, as: string | null = cookie, headers: Record<string, string> = {}) => h.call('GET', address(key), undefined, { cookie: as, headers });
const list = async (as: string | null = cookie): Promise<{ key: string; etag: string; seconds: number }[]> => ((await (await h.call('GET', '/api/recordings', undefined, { cookie: as })).json()) as { recordings: { key: string; etag: string; seconds: number }[] }).recordings;

beforeEach(async () => {
  h = makeHarness();
  cookie = await h.signUp();
});

describe('the recording routes', () => {
  it('need a session, and a write must come from the app itself', async () => {
    expect((await put(KA, take(), null)).status).toBe(401);
    expect((await get(KA, null)).status).toBe(401);
    expect((await h.call('GET', '/api/recordings')).status).toBe(401);
    expect((await h.call('DELETE', address(KA), {}, { cookie: null })).status).toBe(401);
    expect((await h.call('PUT', address(KA), take(), { cookie, origin: 'https://evil.example' })).status).toBe(403);
    expect((await h.call('DELETE', address(KA), {}, { cookie, origin: 'https://evil.example' })).status).toBe(403);
    expect(h.recordings.objects()).toEqual([]);
  });

  it('keep a take under the family and the hash of its key, and serve it back as it was sent', async () => {
    const bytes = wav();
    const saved = await put(KA, take(bytes));
    expect(saved.status).toBe(200);
    const { etag } = (await saved.json()) as { etag: string };
    expect(h.recordings.objects()).toEqual([recordingObject('family', await sha256Hex(KA))]);

    const served = await get(KA);
    expect(served.status).toBe(200);
    expect(served.headers.get('Content-Type')).toBe('audio/wav');
    expect(served.headers.get('ETag')).toBe(`"${etag}"`);
    // Kept for long, and only by the family's own browser: never by anything shared in between.
    expect(served.headers.get('Cache-Control')).toMatch(/^private, max-age=\d{7,}/);
    expect(new Uint8Array(await served.arrayBuffer())).toEqual(bytes);
    // Asked for again with the version it holds: nothing is sent twice.
    expect((await get(KA, cookie, { 'If-None-Match': `"${etag}"` })).status).toBe(304);
  });

  it('give a new take a new version, and list what the family has recorded', async () => {
    expect(await list()).toEqual([]);
    const first = ((await (await put(KA)).json()) as { etag: string }).etag;
    await put(CAT, take(wav(900), { seconds: 1.234 }));
    const second = ((await (await put(KA, take(wav(500)))).json()) as { etag: string }).etag;
    expect(second).not.toBe(first);
    const rows = await list();
    expect(rows.map((row) => row.key).sort()).toEqual([KA, CAT].sort());
    expect(rows.find((row) => row.key === KA)?.etag).toBe(second);
    expect(rows.find((row) => row.key === CAT)?.seconds).toBe(1.23);
    // Still one object for each key.
    expect(h.recordings.objects()).toHaveLength(2);
  });

  it('remove a recording, and say so when there is none', async () => {
    await put(KA);
    expect((await h.call('DELETE', address(KA), {}, { cookie })).status).toBe(200);
    expect(await list()).toEqual([]);
    expect((await get(KA)).status).toBe(404);
    expect(h.recordings.objects()).toEqual([]);
  });

  it("keep to the family: another family never hears, lists, replaces or removes this one's recordings", async () => {
    await put(KA, take(wav(400)));
    h.deps.familyOf = async (email) => (email === OTHER_PARENT ? 'family-two' : 'family');
    const other = await h.signUp(OTHER_PARENT);
    expect((await get(KA, other)).status).toBe(404);
    expect(await list(other)).toEqual([]);
    // The other family records the same letter: its own object, and the first family's is untouched.
    const theirs = wav(700, 0.2);
    expect((await put(KA, take(theirs), other)).status).toBe(200);
    expect(h.recordings.objects()).toHaveLength(2);
    expect(new Uint8Array(await (await get(KA, other)).arrayBuffer())).toEqual(theirs);
    expect(new Uint8Array(await (await get(KA)).arrayBuffer())).toEqual(wav(400));
    // And removing theirs removes only theirs.
    await h.call('DELETE', address(KA), {}, { cookie: other });
    expect((await get(KA)).status).toBe(200);
    expect(await list(other)).toEqual([]);
    expect((await list()).map((row) => row.key)).toEqual([KA]);
  });

  it('a parent with no family is refused', async () => {
    h.deps.familyOf = async () => null;
    expect((await put(KA)).status).toBe(403);
    expect((await get(KA)).status).toBe(403);
    expect((await h.call('GET', '/api/recordings', undefined, { cookie })).status).toBe(403);
  });
});

describe('what may be recorded', () => {
  it('is every key on the app’s own list', () => {
    for (const item of RECORDING_LIST) expect(isRecordingKey(item.key), item.key).toBe(true);
  });

  it('is a letter, an akshara or a word in Devanagari, and nothing else', async () => {
    for (const key of ['hi:letter:k', 'hi:word:cat', 'hi:word:', 'hi:sentence:बिल्ली', 'en:word:बिल्ली', 'hi:word:बिल्ली/x', 'hi:word:../family', `hi:word:${'क'.repeat(30)}`, 'hi:letter:कखगघङ', 'hi:word:बिल्ली कहाँ है यह']) {
      expect(isRecordingKey(key), key).toBe(false);
      expect((await put(key)).status, key).toBe(400);
      expect((await get(key)).status, key).toBe(400);
    }
    expect((await h.call('PUT', '/api/recording/%E0%A4%A', take(), { cookie })).status).toBe(400);
    expect((await h.call('POST', address(KA), take(), { cookie })).status).toBe(405);
    expect(h.recordings.objects()).toEqual([]);
  });

  it('is audio of a kind the app records, and what it says it is', async () => {
    expect((await put(KA, { audio: 'not base64!', type: 'audio/wav', seconds: 1 })).status).toBe(400);
    expect((await put(KA, take(wav(), { type: 'text/html' }))).status).toBe(400);
    expect((await put(KA, take(wav(), { type: 'audio/mp4' }))).status).toBe(400); // a WAV named as something else
    expect((await put(KA, take(new TextEncoder().encode('<script>alert(1)</script> padded out')))).status).toBe(400);
    expect((await put(KA, take(wav(), { seconds: 0 }))).status).toBe(400);
    expect((await put(KA, take(wav(), { seconds: 60 }))).status).toBe(400);
    expect((await put(KA, take(wav(), { seconds: '1' }))).status).toBe(400);
    expect((await h.call('PUT', address(KA), undefined, { cookie, rawBody: '{not json' })).status).toBe(400);
    expect(h.recordings.objects()).toEqual([]);
    // Safari's and Chrome's own formats are known by their first bytes.
    const mp4 = new Uint8Array(32);
    mp4.set([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70]);
    expect(looksLike('audio/mp4', mp4)).toBe(true);
    expect(looksLike('audio/webm', Uint8Array.from([0x1a, 0x45, 0xdf, 0xa3, ...new Array<number>(20).fill(0)]))).toBe(true);
    expect((await put(KA, take(mp4, { type: 'audio/mp4;codecs=mp4a.40.2' }))).status).toBe(200);
  });

  it('is no bigger than the cap', async () => {
    const samples = (bytes: number): number => (bytes - 44) / 2;
    expect((await put(KA, take(wav(samples(MAX_RECORDING_BYTES))))).status).toBe(200);
    expect((await put(CAT, take(wav(samples(MAX_RECORDING_BYTES) + 1)))).status).toBe(413);
    expect((await put(CAT, take(wav(samples(MAX_RECORDING_BYTES * 2))))).status).toBe(413);
    expect((await list()).map((row) => row.key)).toEqual([KA]);
  });
});
