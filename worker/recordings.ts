import { json } from './auth';
import { sha256Hex } from './crypto';
import type { RecordingStore } from './store';

// The family's own recordings (plan section 22): a parent records the Hindi letter sounds, the hard pairs and the
// core words on the grown-ups' recording page, and the app plays them before the computer voice. Every route is
// reached only with a session (the caller has checked it) and only for the parent's own family: a recording is a
// family's own voice and is never served to another family.
//
//   PUT    /api/recording/<key>   { audio: base64, type, seconds }   saves or replaces one
//   GET    /api/recording/<key>   the audio itself
//   DELETE /api/recording/<key>
//   GET    /api/recordings        { recordings: [{ key, etag, seconds }] }

export const MAX_RECORDING_BYTES = 300 * 1024; // one recording, as audio
export const MAX_RECORDING_UPLOAD = 420 * 1024; // the same written as base64 inside JSON
export const MAX_RECORDING_SECONDS = 10;
export const RECORDING_TYPES: readonly string[] = ['audio/wav', 'audio/mp4', 'audio/webm'];

// What can be recorded: a letter, a first-set akshara, a word or one of Mithu's lines (its words, no stops), named in
// Devanagari (the app's canonical spelling, so no joiners). The Worker imports nothing from the app, so it knows the
// forms, not the lists.
const KEY = /^hi:(?:letter:[\u0900-\u097F]{1,4}|akshara:[\u0900-\u097F]{2,4}|word:[\u0900-\u097F]{1,24}(?: [\u0900-\u097F]{1,24}){0,2}|line:[\u0900-\u097F]{1,24}(?: [\u0900-\u097F]{1,24}){0,7})$/;
export const isRecordingKey = (key: string): boolean => key.length <= 80 && KEY.test(key);

export const RECORDING_ROUTE = /^\/api\/recording\/([^/]+)$/;

// The key named in an address, or null when it is not one. The address carries it percent-encoded.
export function recordingKeyOf(path: string): string | null {
  const found = RECORDING_ROUTE.exec(path);
  if (!found) return null;
  try {
    const key = decodeURIComponent(found[1] ?? '');
    return isRecordingKey(key) ? key : null;
  } catch {
    return null;
  }
}

function fromBase64(text: string): Uint8Array | null {
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(text)) return null;
  try {
    const binary = atob(text);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return bytes;
  } catch {
    return null;
  }
}

const ascii = (bytes: Uint8Array, from: number, length: number): string => String.fromCharCode(...bytes.subarray(from, from + length));

// Whether the bytes are the kind of audio they say they are, by their first bytes.
export function looksLike(type: string, bytes: Uint8Array): boolean {
  if (bytes.length < 16) return false;
  if (type === 'audio/wav') return ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 4) === 'WAVE';
  if (type === 'audio/mp4') return ascii(bytes, 4, 4) === 'ftyp';
  if (type === 'audio/webm') return bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3;
  return false;
}

export async function putRecording(store: RecordingStore, family: string, key: string, request: Request): Promise<Response> {
  if (Number(request.headers.get('Content-Length') ?? '0') > MAX_RECORDING_UPLOAD) return json(413, { error: 'too_big' });
  const text = await request.text();
  if (text.length > MAX_RECORDING_UPLOAD) return json(413, { error: 'too_big' });
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return json(400, { error: 'bad_request' });
  }
  if (typeof body !== 'object' || body === null) return json(400, { error: 'bad_request' });
  const { audio, type, seconds } = body as { audio?: unknown; type?: unknown; seconds?: unknown };
  // The type may carry its codec ("audio/webm;codecs=opus"): only the kind is kept.
  const kind = typeof type === 'string' ? (type.split(';')[0] ?? '').trim().toLowerCase() : '';
  if (!RECORDING_TYPES.includes(kind)) return json(400, { error: 'bad_type' });
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds <= 0 || seconds > MAX_RECORDING_SECONDS) return json(400, { error: 'bad_length' });
  const bytes = typeof audio === 'string' ? fromBase64(audio) : null;
  if (!bytes) return json(400, { error: 'bad_audio' });
  if (bytes.length > MAX_RECORDING_BYTES) return json(413, { error: 'too_big' });
  if (!looksLike(kind, bytes)) return json(400, { error: 'bad_audio' });
  const etag = await store.put(family, await sha256Hex(key), bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer, { key, type: kind, seconds: Math.round(seconds * 100) / 100 });
  return json(200, { key, etag });
}

// The audio, for the same family only. The app asks for it by its version (?v=<etag>), so it may be kept for
// long: a new take has a new version and so a new address.
export async function getRecording(store: RecordingStore, family: string, key: string, request: Request): Promise<Response> {
  const found = await store.get(family, await sha256Hex(key));
  if (!found) return json(404, { error: 'no_recording' });
  const etag = `"${found.etag}"`;
  const headers = { ETag: etag, 'Cache-Control': 'private, max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff' };
  if (request.headers.get('If-None-Match') === etag) return new Response(null, { status: 304, headers });
  return new Response(found.body, { status: 200, headers: { ...headers, 'Content-Type': found.meta.type } });
}

export async function listRecordings(store: RecordingStore, family: string): Promise<Response> {
  const recordings = (await store.list(family)).filter((row) => isRecordingKey(row.key)).sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  return new Response(JSON.stringify({ recordings }), { status: 200, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
}

export async function deleteRecording(store: RecordingStore, family: string, key: string): Promise<Response> {
  await store.remove(family, await sha256Hex(key));
  return json(200, { deleted: true });
}
