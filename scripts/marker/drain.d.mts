// Types for drain.mjs, so the app's tests can import it.
export const READ_TRIES: number;
export const SEND_TRIES: number;
export class ModelDown extends Error {}
export class ServerSaid extends Error {
  constructor(path: string, status: number);
  status: number;
}
export interface DrainJob {
  id: string;
  description?: unknown;
  photos?: string[];
}
export function makeDrainer(parts: {
  next(): Promise<{ job: DrainJob | null; retry?: boolean; retryInMs?: number }>;
  readPages(job: DrainJob): Promise<Record<string, string>>;
  send(id: string, body: { readings: Record<string, string> } | { error: string }): Promise<unknown>;
  wait(ms: number): Promise<unknown>;
  later(run: () => void, ms: number): () => void;
  log(...parts: unknown[]): void;
  onServerLost(): void;
}): () => Promise<void>;
