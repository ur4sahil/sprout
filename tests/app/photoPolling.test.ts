import { afterEach, describe, expect, it, vi } from 'vitest';
import type { JobState } from '../../src/app/markPhotoApi';
import { nextPollMs, setMarkPhotoApiForTests } from '../../src/app/markPhotoApi';
import { printedSheetFor } from '../../src/app/planSheet';
import { follow, watchReading } from '../../src/app/sheetReading';
import { advanceClock } from '../../src/lib/clock';
import { openRepo } from '../../src/storage/index';
import type { Child } from '../../src/storage/schema';
import { NOW, setUp } from './practiceHelpers';

// How often the server is asked about photos being read (audit, Dec 30, 2026): it was every 3 seconds on every screen
// for as long as a photo waited, all day when the marking computer was asleep.

const MINUTE = 60_000;
const STEP = 10; // stands for the 3 seconds
const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
let hidden = false;

afterEach(() => {
  hidden = false;
  vi.restoreAllMocks();
});
function putAway(value: boolean): void {
  hidden = value;
  vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => (hidden ? 'hidden' : 'visible'));
  document.dispatchEvent(new Event('visibilitychange'));
}

async function followOne(): Promise<{ asked: () => number; answer: (state: JobState['status']) => void }> {
  const child: Child = await setUp('1');
  let asked = 0;
  let status: JobState['status'] = 'waiting';
  setMarkPhotoApiForTests(
    {
      shrink: async () => '',
      send: async () => '',
      check: async () => {
        asked += 1;
        return { status, created: NOW.toISOString(), result: null };
      },
    },
    STEP,
  );
  const record = printedSheetFor(child, { skillIds: ['M-1-B1'], count: 4, shift: 0, seed: 5, grade: '1' }, [], 'Worksheet');
  const waiting = { ...record, photoPages: [{ slot: 1, page: null, job: 'job-a', sentAt: NOW.toISOString(), readings: null, failed: false, whole: false }] };
  await (await openRepo()).repo.savePrintedSheet(waiting);
  follow(child, waiting);
  return { asked: () => asked, answer: (next) => void (status = next) };
}

describe('how often a photo being read is asked about', () => {
  it('often at first, less when nothing changes, and once a minute on a child’s screens', () => {
    expect(nextPollMs(0, true)).toBe(3000);
    expect(nextPollMs(MINUTE, true)).toBe(15_000);
    expect(nextPollMs(10 * MINUTE, true)).toBe(MINUTE);
    expect(nextPollMs(0, false)).toBe(MINUTE);
  });

  it('is slow with no grown-ups page open, and quick again at once when one opens', async () => {
    const { asked } = await followOne();
    await pause(STEP * 10);
    expect(asked()).toBe(1);
    const leave = watchReading();
    await vi.waitFor(() => expect(asked()).toBeGreaterThan(3));
    leave();
  });

  it('slows down while the photo only waits, and speeds up when it starts being read', async () => {
    const leave = watchReading();
    const { asked, answer } = await followOne();
    await pause(STEP * 5);
    advanceClock(20 * MINUTE);
    await pause(STEP * 3);
    const before = asked();
    await pause(STEP * 10);
    expect(asked() - before).toBeLessThanOrEqual(1);
    answer('reading');
    // The next slow look finds it, and the quick ones start.
    await vi.waitFor(() => expect(asked() - before).toBeGreaterThan(5), 3000);
    leave();
  });

  it('asks nothing while the app is off the screen, and looks at once when it is back', async () => {
    const leave = watchReading();
    const { asked } = await followOne();
    await pause(STEP * 5);
    putAway(true);
    await pause(STEP * 3);
    const before = asked();
    await pause(STEP * 10);
    expect(asked()).toBe(before);
    putAway(false);
    await vi.waitFor(() => expect(asked()).toBeGreaterThan(before));
    leave();
  });
});
