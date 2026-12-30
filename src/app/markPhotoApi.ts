import { OfflineError, ServerError } from '../storage/online';
import type { PhotoJob } from './photoMarking';

// Photo marking (plan section 21, W6): the app's two calls to the server, and making a photo small enough to send.
// Tests swap the whole thing for a stand-in with setMarkPhotoApiForTests.

export type JobStatus = 'waiting' | 'reading' | 'done' | 'failed';

export interface JobState {
  status: JobStatus;
  created: string;
  result: unknown; // { readings } once done; checked by the marking page
}

export interface MarkPhotoApi {
  // A photo from the camera, made about 1600 pixels on its long side, as base64 JPEG.
  shrink(file: Blob): Promise<string>;
  // Sends the photos and the job; gives the job's id.
  send(job: PhotoJob, photos: string[]): Promise<string>;
  check(id: string): Promise<JobState>;
}

// How often the marking page asks whether the photo has been read, how long before it says the computer is asleep,
// and how long a sheet with no page layout waits for another photo before it marks itself from the photos read.
export const PHOTO_TIMING = { pollMs: 3000, asleepMs: 60_000, autoMarkMs: 30_000 };
const timing = { ...PHOTO_TIMING };
export const photoTiming = (): { pollMs: number; asleepMs: number; autoMarkMs: number } => timing;

export const LONG_SIDE = 1600;
export const JPEG_QUALITY = 0.82;

async function ask(path: string, init?: RequestInit): Promise<Response> {
  let reply: Response;
  try {
    reply = await fetch(path, { credentials: 'same-origin', cache: 'no-store', ...init });
  } catch {
    throw new OfflineError();
  }
  if (!reply.ok) throw new ServerError(reply.status);
  return reply;
}

function base64Of(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

// The size to draw a photo at: its long side at most LONG_SIDE, never made bigger.
export function shrunkSize(width: number, height: number): { width: number; height: number } {
  const scale = Math.min(1, LONG_SIDE / Math.max(width, height, 1));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

async function shrinkOnDevice(file: Blob): Promise<string> {
  const picture = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const size = shrunkSize(picture.width, picture.height);
  const canvas = document.createElement('canvas');
  canvas.width = size.width;
  canvas.height = size.height;
  const pen = canvas.getContext('2d');
  if (!pen) throw new Error('This device cannot make the photo smaller');
  pen.drawImage(picture, 0, 0, size.width, size.height);
  picture.close();
  const jpeg = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', JPEG_QUALITY));
  if (!jpeg) throw new Error('This device cannot make the photo smaller');
  return base64Of(new Uint8Array(await jpeg.arrayBuffer()));
}

export function httpMarkPhotoApi(): MarkPhotoApi {
  return {
    shrink: shrinkOnDevice,
    async send(job, photos) {
      const reply = await ask('/api/mark-photo', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ job, photos }) });
      const body = (await reply.json()) as { id?: unknown };
      if (typeof body.id !== 'string') throw new ServerError(502);
      return body.id;
    },
    async check(id) {
      const reply = await ask(`/api/mark-photo/${encodeURIComponent(id)}`);
      const body = (await reply.json()) as { status?: unknown; created?: unknown; result?: unknown };
      const status = body.status;
      if (status !== 'waiting' && status !== 'reading' && status !== 'done' && status !== 'failed') throw new ServerError(502);
      return { status, created: typeof body.created === 'string' ? body.created : '', result: body.result ?? null };
    },
  };
}

// How long to wait before asking again. Every few seconds while a grown-up is looking and photos are being read; less
// and less often when nothing has changed for a while (the marking computer is asleep or has a long queue); and once a
// minute while a child is on their own screens, so a photo that waits all day does not ask 30,000 times.
const A_MINUTE = 60_000;
export function nextPollMs(quietMs: number, watched: boolean): number {
  if (!watched || quietMs >= 10 * A_MINUTE) return timing.pollMs * 20;
  return quietMs >= A_MINUTE ? timing.pollMs * 5 : timing.pollMs;
}

let testApi: MarkPhotoApi | null = null;

export function markPhotoApi(): MarkPhotoApi {
  return testApi ?? httpMarkPhotoApi();
}

// For tests: the marking page talks to this stand-in. Pass null for the real one.
export function setMarkPhotoApiForTests(api: MarkPhotoApi | null, pollMs: number = PHOTO_TIMING.pollMs, autoMarkMs: number = PHOTO_TIMING.autoMarkMs): void {
  testApi = api;
  timing.pollMs = pollMs;
  timing.autoMarkMs = autoMarkMs;
}
