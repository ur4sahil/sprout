import { OfflineError, ServerError } from '../storage/online';
import { toBase64 } from './recordingsClean';

// The family's own recordings on the server (plan section 22, worker/recordings.ts). Tests swap the whole thing
// for a stand-in with setRecordingsApiForTests.

export interface RecordingRow {
  key: string;
  etag: string; // the recording's version: a new take has a new one
}

export interface RecordingsApi {
  list(): Promise<RecordingRow[]>;
  fetch(key: string, etag: string): Promise<ArrayBuffer>;
  // Saves (or replaces) one recording. Gives its new version.
  save(key: string, wav: ArrayBuffer, seconds: number): Promise<string>;
  remove(key: string): Promise<void>;
}

async function ask(path: string, init?: RequestInit): Promise<Response> {
  let reply: Response;
  try {
    reply = await fetch(path, { credentials: 'same-origin', ...init });
  } catch {
    throw new OfflineError();
  }
  if (!reply.ok) throw new ServerError(reply.status);
  return reply;
}

export const recordingAddress = (key: string): string => `/api/recording/${encodeURIComponent(key)}`;

export function httpRecordingsApi(): RecordingsApi {
  return {
    async list() {
      const reply = await ask('/api/recordings', { cache: 'no-store' });
      const body = (await reply.json()) as { recordings?: unknown };
      if (!Array.isArray(body.recordings)) throw new ServerError(502);
      return (body.recordings as unknown[]).flatMap((row) => {
        const { key, etag } = (row ?? {}) as { key?: unknown; etag?: unknown };
        return typeof key === 'string' && typeof etag === 'string' ? [{ key, etag }] : [];
      });
    },
    async fetch(key, etag) {
      // The version is part of the address, so a new take is never answered with an old one.
      const reply = await ask(`${recordingAddress(key)}?v=${encodeURIComponent(etag)}`);
      const bytes = await reply.arrayBuffer();
      if (bytes.byteLength === 0) throw new ServerError(502);
      return bytes;
    },
    async save(key, wav, seconds) {
      const reply = await ask(recordingAddress(key), { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ audio: toBase64(wav), type: 'audio/wav', seconds }) });
      const body = (await reply.json()) as { etag?: unknown };
      if (typeof body.etag !== 'string') throw new ServerError(502);
      return body.etag;
    },
    async remove(key) {
      await ask(recordingAddress(key), { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    },
  };
}

let api: RecordingsApi | null = null;

export function recordingsApi(): RecordingsApi {
  api ??= httpRecordingsApi();
  return api;
}

export function setRecordingsApiForTests(next: RecordingsApi | null): void {
  api = next;
}
