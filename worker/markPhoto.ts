import { json } from './auth';
import { readText } from './body';
import { randomToken, safeEqual, sha256Hex } from './crypto';
import type { MarkJobRow, MarkJobStore, MarkerBell, PhotoStore } from './store';
import { markPhotoKey } from './store';

// Photo marking (plan section 21, W6, the owner's choices of Nov 29, 2026). The app sends the photos of a finished
// sheet and a description of its questions (never the answers). They wait here until the marking computer at home,
// which has no public address, takes them: it keeps one WebSocket open to the doorbell (worker/markerHub.ts), is
// rung when a job arrives, and then claims jobs over plain HTTPS until none are left. What it read comes back here,
// the photos are deleted at once, and the app fetches the reading and marks the sheet itself against its key.

// Since Dec 4, 2026 (the owner's choice: up to 30 pages a sheet, each photo sent as soon as it is taken) the app sends
// one photo a job, so a page takes the marking computer 20 to 40 seconds, well inside STUCK_MS, and one upload stays
// small. MAX_PHOTOS stays 6 so a job sent by an app from before that day is still taken. What a family may have
// waiting at once is capped instead: a sheet of 30 pages, its retakes and a second sheet.
export const MAX_PHOTOS = 6; // photos in one job
export const MAX_OPEN_JOBS = 80; // a family's jobs whose photos are still here (sent, not yet read)
export const MAX_PHOTO_BYTES = 4 * 1024 * 1024; // one photo, after the app has made it smaller
export const MAX_JOB_BYTES = 64 * 1024; // the job description
export const MAX_RESULT_BYTES = 64 * 1024; // what the marking computer read
export const MAX_UPLOAD_BYTES = 36 * 1024 * 1024; // one upload, the photos written as base64
export const STUCK_MS = 5 * 60 * 1000; // a job being read for longer than this can be claimed again
export const PHOTO_LIFE_MS = 24 * 60 * 60 * 1000; // photos not read within a day are deleted
export const EXPIRED = JSON.stringify({ error: 'expired' });
export const JOB_ROUTE = /^\/api\/mark-photo\/([A-Za-z0-9_-]{16,64})$/;
export const RESULT_ROUTE = /^\/api\/marker\/result\/([A-Za-z0-9_-]{16,64})$/;

export interface MarkDeps {
  markJobs: MarkJobStore;
  markPhotos: PhotoStore;
  markerBell: MarkerBell | null;
  markerKey: string | null; // the secret MARKER_KEY setting; null when it is not set, and then no machine gets in
  now(): Date;
  defer(work: Promise<void>): void;
}

const photoKeys = (row: MarkJobRow): string[] => Array.from({ length: row.photos }, (_, n) => markPhotoKey(row.id, n));

// Deletes the photos of every job made over a day ago, and fails a job that was never read. Run on the way into each
// photo route, so nothing waits for a timer.
export async function sweepOld(deps: MarkDeps): Promise<void> {
  const before = new Date(deps.now().getTime() - PHOTO_LIFE_MS).toISOString();
  for (const row of await deps.markJobs.stale(before)) {
    await deps.markPhotos.remove(photoKeys(row));
    await deps.markJobs.retire(row.id, EXPIRED);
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

function toBase64(body: ArrayBuffer): string {
  const bytes = new Uint8Array(body);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

const isJpeg = (bytes: Uint8Array): boolean => bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;

// POST /api/mark-photo { job, photos: [base64 JPEG, ...] }, signed in, for the parent's family. Gives { id }.
export async function createMarkJob(deps: MarkDeps, family: string, request: Request): Promise<Response> {
  const text = await readText(request, MAX_UPLOAD_BYTES);
  if (text === null) return json(413, { error: 'too_big' });
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return json(400, { error: 'bad_request' });
  }
  if (typeof body !== 'object' || body === null) return json(400, { error: 'bad_request' });
  const { job, photos } = body as { job?: unknown; photos?: unknown };
  if (typeof job !== 'object' || job === null || Array.isArray(job) || !Array.isArray((job as { questions?: unknown }).questions)) return json(400, { error: 'bad_job' });
  const jobText = JSON.stringify(job);
  if (jobText.length > MAX_JOB_BYTES) return json(413, { error: 'job_too_big' });
  if (!Array.isArray(photos) || photos.length === 0 || photos.length > MAX_PHOTOS) return json(400, { error: 'bad_photos' });
  const images: Uint8Array[] = [];
  for (const photo of photos) {
    const bytes = typeof photo === 'string' ? fromBase64(photo) : null;
    if (!bytes || !isJpeg(bytes)) return json(400, { error: 'bad_photos' });
    if (bytes.length > MAX_PHOTO_BYTES) return json(413, { error: 'photo_too_big' });
    images.push(bytes);
  }

  await sweepOld(deps);
  if ((await deps.markJobs.openCount(family)) >= MAX_OPEN_JOBS) return json(429, { error: 'too_many' });
  const id = randomToken();
  for (const [n, bytes] of images.entries()) await deps.markPhotos.put(markPhotoKey(id, n), bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);
  const row: MarkJobRow = { id, family, status: 'waiting', createdAt: deps.now().toISOString(), claimedAt: null, job: jobText, result: null, photos: images.length, photosGone: false };
  // Counted again as the job is kept: others may have been sent while these photos were on their way in.
  if (!(await deps.markJobs.create(row, MAX_OPEN_JOBS))) {
    await deps.markPhotos.remove(photoKeys(row));
    return json(429, { error: 'too_many' });
  }
  // Ring the marking computer after the reply. A computer that is asleep claims the job when it connects again.
  const bell = deps.markerBell;
  if (bell) {
    deps.defer(
      bell.ring().catch(() => {
        console.error('the marking computer could not be rung');
      }),
    );
  }
  return json(200, { id });
}

const parseJson = (text: string | null): unknown => {
  if (text === null) return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
};

// GET /api/mark-photo/:id, signed in: the job's status and, once read, what was read. Another family's job is not found.
export async function markJobStatus(deps: MarkDeps, family: string, id: string): Promise<Response> {
  await sweepOld(deps);
  const row = await deps.markJobs.get(id);
  if (!row || row.family !== family) return json(404, { error: 'not_found' });
  return json(200, { id: row.id, status: row.status, created: row.createdAt, result: parseJson(row.result) });
}

// ---- The marking computer's routes: the one exception to "every /api route checks the session" ----

// The computer's key, compared without stopping early. No key is set: no machine gets in.
export async function isMarker(deps: MarkDeps, request: Request): Promise<boolean> {
  if (!deps.markerKey) return false;
  const given = request.headers.get('X-Marker-Key');
  if (!given) return false;
  const [want, got] = await Promise.all([sha256Hex(deps.markerKey), sha256Hex(given)]);
  return safeEqual(want, got);
}

// POST /api/marker/next: claims a job and hands over its description and photos, or { job: null }. When a job is being
// read, `retryInMs` says when it could be claimed again: the one computer is asking, so nobody is reading it (it slept
// or restarted half way), and it asks once more then.
export async function claimMarkJob(deps: MarkDeps): Promise<Response> {
  await sweepOld(deps);
  const at = deps.now();
  const row = await deps.markJobs.claim(at.toISOString(), new Date(at.getTime() - STUCK_MS).toISOString());
  if (!row) {
    const taken = await deps.markJobs.oldestReading();
    return json(200, { job: null, ...(taken === null ? {} : { retryInMs: Math.max(0, new Date(taken).getTime() + STUCK_MS - at.getTime()) + 1000 }) });
  }
  const photos: string[] = [];
  for (const key of photoKeys(row)) {
    const body = await deps.markPhotos.get(key);
    if (body) photos.push(toBase64(body));
  }
  if (photos.length === 0) {
    await deps.markJobs.finish(row.id, 'failed', JSON.stringify({ error: 'no_photos' }));
    return json(200, { job: null, retry: true });
  }
  return json(200, { job: { id: row.id, description: parseJson(row.job), photos } });
}

// What the computer may send back: { readings: { "<question number>": "<what was written or circled>" } }, or
// { error } when it could not read the photos at all.
function cleanResult(body: unknown): { status: 'done' | 'failed'; text: string } | null {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return null;
  const { readings, error } = body as { readings?: unknown; error?: unknown };
  if (typeof error === 'string' && error.length > 0 && error.length <= 200) return { status: 'failed', text: JSON.stringify({ error }) };
  if (typeof readings !== 'object' || readings === null || Array.isArray(readings)) return null;
  const clean: Record<string, string> = {};
  for (const [number, value] of Object.entries(readings as Record<string, unknown>)) {
    if (!/^\d{1,3}$/.test(number) || typeof value !== 'string' || value.length > 120) return null;
    clean[number] = value;
  }
  return { status: 'done', text: JSON.stringify({ readings: clean }) };
}

// POST /api/marker/result/:id: saves what was read and deletes the job's photos straight away.
export async function saveMarkResult(deps: MarkDeps, id: string, request: Request): Promise<Response> {
  const text = await readText(request, MAX_RESULT_BYTES);
  if (text === null) return json(413, { error: 'too_big' });
  const result = cleanResult(parseJson(text));
  if (!result) return json(400, { error: 'bad_result' });
  const row = await deps.markJobs.get(id);
  if (!row) return json(404, { error: 'not_found' });
  if (!(await deps.markJobs.finish(id, result.status, result.text))) return json(409, { error: 'not_reading' });
  await deps.markPhotos.remove(photoKeys(row));
  await deps.markJobs.retire(id, EXPIRED);
  return json(200, { saved: true });
}

// The machine routes. The key is checked before anything else; there is no session and no Origin here.
export async function markerRoute(deps: MarkDeps, request: Request, path: string): Promise<Response> {
  if (!(await isMarker(deps, request))) return json(401, { error: 'not_the_marker' });
  if (path === '/api/marker/socket' && request.method === 'GET') {
    if ((request.headers.get('Upgrade') ?? '').toLowerCase() !== 'websocket') return json(426, { error: 'websocket_only' });
    if (!deps.markerBell) return json(503, { error: 'no_doorbell' });
    return await deps.markerBell.connect(request);
  }
  if (path === '/api/marker/next' && request.method === 'POST') return await claimMarkJob(deps);
  const result = request.method === 'POST' ? RESULT_ROUTE.exec(path) : null;
  if (result) {
    if (!(request.headers.get('Content-Type') ?? '').toLowerCase().startsWith('application/json')) return json(415, { error: 'json_only' });
    return await saveMarkResult(deps, result[1] ?? '', request);
  }
  return json(404, { error: 'not_found' });
}
