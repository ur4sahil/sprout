// @vitest-environment node
import { describe, expect, it } from 'vitest';
import type { DrainJob } from '../../scripts/marker/drain.mjs';
import { ModelDown, READ_TRIES, ServerSaid, makeDrainer } from '../../scripts/marker/drain.mjs';

// How the marking computer claims and reads: what it does when the model is not running, when the server refuses a
// reading, and when a job was left half read.

type Asked = { job: DrainJob | null; retry?: boolean; retryInMs?: number };

function rig(answers: Asked[], readPages: (job: DrainJob) => Promise<Record<string, string>>, send: (id: string, body: object) => Promise<unknown> = async () => undefined) {
  const sent: { id: string; body: object }[] = [];
  const waits: number[] = [];
  const timers: { run: () => void; ms: number; off: boolean }[] = [];
  const seen = { lost: 0, asked: 0 };
  const drain = makeDrainer({
    next: async () => {
      seen.asked += 1;
      return answers.shift() ?? { job: null };
    },
    readPages,
    send: async (id, body) => {
      await send(id, body);
      sent.push({ id, body });
    },
    wait: async (ms) => void waits.push(ms),
    later: (run, ms) => {
      const timer = { run, ms, off: false };
      timers.push(timer);
      return () => {
        timer.off = true;
      };
    },
    log: () => undefined,
    onServerLost: () => {
      seen.lost += 1;
    },
  });
  return { drain, sent, waits, timers, seen };
}

describe('the marking computer', () => {
  it('waits for the model when it is not running, and fails no photo', async () => {
    let calls = 0;
    const { drain, sent, waits } = rig([{ job: { id: 'aaaaaa' } }, { job: { id: 'bbbbbb' } }], async () => {
      calls += 1;
      if (calls <= 10) throw new ModelDown('Ollama is not answering');
      return { '1': '7' };
    });
    await drain();
    expect(sent).toEqual([
      { id: 'aaaaaa', body: { readings: { '1': '7' } } },
      { id: 'bbbbbb', body: { readings: { '1': '7' } } },
    ]);
    // Longer and longer between tries, a minute at most.
    expect(waits.slice(0, 5)).toEqual([5000, 10_000, 20_000, 40_000, 60_000]);
    expect(Math.max(...waits)).toBe(60_000);
  });

  it('gives up on a photo only after the model has failed on it itself', async () => {
    let calls = 0;
    const { drain, sent } = rig([{ job: { id: 'aaaaaa' } }], async () => {
      calls += 1;
      throw new Error('Ollama answered 500');
    });
    await drain();
    expect(calls).toBe(READ_TRIES);
    expect(sent).toEqual([{ id: 'aaaaaa', body: { error: 'could_not_read' } }]);
  });

  it('sends a reading again without reading the photo again, and lets go of one the server no longer wants', async () => {
    let reads = 0;
    let sends = 0;
    const { drain, sent } = rig(
      [{ job: { id: 'aaaaaa' } }, { job: { id: 'bbbbbb' } }],
      async () => {
        reads += 1;
        return { '1': '7' };
      },
      async (id) => {
        sends += 1;
        if (id === 'aaaaaa' && sends === 1) throw new Error('no network');
        if (id === 'bbbbbb') throw new ServerSaid('/api/marker/result', 409);
      },
    );
    await drain();
    expect(reads).toBe(2);
    expect(sends).toBe(3);
    expect(sent.map((each) => each.id)).toEqual(['aaaaaa']);
  });

  it('comes back once for a job left half read, at the time the server gives', async () => {
    const { drain, sent, timers, seen } = rig([{ job: null, retryInMs: 180_000 }, { job: { id: 'aaaaaa' } }], async () => ({ '1': '7' }));
    await drain();
    expect(timers.map((timer) => timer.ms)).toEqual([180_000]);
    expect(seen.asked).toBe(1);
    timers[0]?.run();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(sent.map((each) => each.id)).toEqual(['aaaaaa']);
    // Nothing left: no further timer.
    expect(timers).toHaveLength(1);
  });

  it('a ring calls the timer off: there is never more than one', async () => {
    const { drain, timers } = rig([{ job: null, retryInMs: 180_000 }, { job: null, retryInMs: 100_000 }], async () => ({}));
    await drain();
    await drain();
    expect(timers.map((timer) => timer.off)).toEqual([true, false]);
  });

  it('opens a fresh connection when the server cannot be reached', async () => {
    const rigged = rig([], async () => ({}));
    const drain = makeDrainer({
      next: async () => {
        throw new Error('no network');
      },
      readPages: async () => ({}),
      send: async () => undefined,
      wait: async () => undefined,
      later: () => () => undefined,
      log: () => undefined,
      onServerLost: () => {
        rigged.seen.lost += 1;
      },
    });
    await drain();
    await drain();
    expect(rigged.seen.lost).toBe(2);
  });
});
