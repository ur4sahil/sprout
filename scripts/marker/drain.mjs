// Claiming and reading jobs, with everything outside handed in (the server, the model, the clock), so
// tests/scripts/markerDrain.test.ts can run it. marker.mjs plugs in the real ones.

export const READ_TRIES = 3; // a photo the model answers badly about
export const SEND_TRIES = 3; // a reading the server could not take just then
const MAX_WAIT_MS = 60_000;

// The model's program (Ollama) is not there: not running, still starting, or without the model. Nothing is wrong
// with the photo, so the job waits for it.
export class ModelDown extends Error {}

// The server answered, with this status.
export class ServerSaid extends Error {
  constructor(path, status) {
    super(`${path} answered ${status}`);
    this.status = status;
  }
}

// next(): { job, retry?, retryInMs? } from the server. readPages(job): the readings, or throws ModelDown or any other
// error. send(id, body): posts a result. later(run, ms): runs once, later, and gives back a way to call it off.
export function makeDrainer({ next, readPages, send, wait, later, log, onServerLost }) {
  let draining = false;
  let again = false;
  let callOff = null;

  // True once the server has it, or will never want it (finished or deleted meanwhile).
  async function sendResult(id, body) {
    for (let attempt = 1; ; attempt += 1) {
      try {
        await send(id, body);
        return true;
      } catch (error) {
        if (error instanceof ServerSaid && (error.status === 404 || error.status === 409)) {
          log(`job ${id.slice(0, 6)}: the server no longer wants it`);
          return true;
        }
        log(`job ${id.slice(0, 6)}: sending failed: ${error.message}`);
        if (attempt >= SEND_TRIES) return false;
        await wait(2000 * 4 ** (attempt - 1));
      }
    }
  }

  async function readJob(job) {
    let tries = 0;
    let down = 0;
    let readings = null;
    while (readings === null) {
      try {
        readings = await readPages(job);
      } catch (error) {
        if (error instanceof ModelDown) {
          // The photo stays on the server until the model is back (or a day has passed: the server deletes it then).
          const ms = Math.min(5000 * 2 ** down, MAX_WAIT_MS);
          down += 1;
          log(`job ${job.id.slice(0, 6)}: ${error.message}; trying again in ${Math.round(ms / 1000)} s`);
          await wait(ms);
          continue;
        }
        tries += 1;
        log(`job ${job.id.slice(0, 6)}: try ${tries} failed: ${error.message}`);
        if (tries >= READ_TRIES) break;
        await wait(2000 * 4 ** (tries - 1));
      }
    }
    // Not read after every try: the app shows the grown-up that the photo could not be read.
    if (await sendResult(job.id, readings === null ? { error: 'could_not_read' } : { readings })) log(`job ${job.id.slice(0, 6)}: ${readings === null ? 'reported as not read' : `read ${Object.keys(readings).length} question(s), sent`}`);
    // Not taken: the job goes stale on the server, which says below when to ask for it again.
  }

  // Claims jobs until none are left. A ring during a run asks for one more run after it.
  return async function drain() {
    if (draining) {
      again = true;
      return;
    }
    draining = true;
    callOff?.();
    callOff = null;
    try {
      do {
        again = false;
        for (;;) {
          const { job, retry, retryInMs } = await next();
          if (!job) {
            if (retry) continue;
            // A job is marked as being read, but nobody is reading it (this Mac slept or restarted half way). It can
            // be claimed again at that time: asked for once, then. Not a poll.
            callOff?.();
            callOff = typeof retryInMs === 'number' && retryInMs >= 0 ? later(() => void drain(), retryInMs) : null;
            break;
          }
          await readJob(job);
        }
      } while (again);
    } catch (error) {
      // The server could not be reached: a fresh connection claims again once it is up.
      log(`claiming failed: ${error.message}`);
      onServerLost();
    } finally {
      draining = false;
    }
  };
}
