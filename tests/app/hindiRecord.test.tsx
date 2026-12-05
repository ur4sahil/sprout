import { act, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { RECORDING_LIST, RECORDING_SESSIONS } from '../../src/audio/recordingList';
import { knownRecordings } from '../../src/audio/recordings';
import type { RecordingRow, RecordingsApi } from '../../src/audio/recordingsApi';
import { setRecordingsApiForTests } from '../../src/audio/recordingsApi';
import type { Mic, MicProblem } from '../../src/audio/recordingsMic';
import { MicError, setMicForTests } from '../../src/audio/recordingsMic';
import { hi } from '../../src/engine/lang';
import { RECORD_MAX_MS } from '../../src/screens/parent/HindiRecorder';
import { OfflineError, ServerError } from '../../src/storage/online';
import { defaultSettings, withHindi } from '../../src/storage/schema';
import { PIN, openApp, setUp } from './practiceHelpers';

// The grown-ups' recording page (plan section 22): progress, one thing at a time with its Hindi, how it is said
// and what it means, Record, the take played back, Keep or Again, Skip, the computer voice to compare, and clear
// words when the microphone is refused or there is no internet. Driven here with a stand-in microphone.

const heard = vi.hoisted(() => ({ said: [] as { say: unknown; who: unknown }[], played: [] as ArrayBuffer[], speaks: true }));
vi.mock('../../src/audio/speech', async (original) => ({
  ...(await original<typeof import('../../src/audio/speech')>()),
  speak: async (say: unknown, _rate?: number, _pace?: string, who: unknown = 'sprout') => {
    heard.said.push({ say, who });
    return heard.speaks;
  },
  stop: () => undefined,
}));
vi.mock('../../src/audio/clips', async (original) => ({
  ...(await original<typeof import('../../src/audio/clips')>()),
  playBytes: async (bytes: ArrayBuffer) => {
    heard.played.push(bytes);
    return true;
  },
}));

const tone = (seconds: number, rate = 48_000): Float32Array => Float32Array.from({ length: Math.round(seconds * rate) }, (_, i) => Math.sin(i / 20) * 0.3);

let server: Map<string, { etag: string; wav: ArrayBuffer; seconds: number }>;
let saves: number;
let trouble: { list?: Error; save?: Error; remove?: Error };
let problem: MicProblem | null;
let sound: Float32Array;
let micStarts: number;

const api = (): RecordingsApi => ({
  async list(): Promise<RecordingRow[]> {
    if (trouble.list) throw trouble.list;
    return [...server].map(([key, row]) => ({ key, etag: row.etag }));
  },
  async fetch(key) {
    const row = server.get(key);
    if (!row) throw new ServerError(404);
    return row.wav;
  },
  async save(key, wav, seconds) {
    if (trouble.save) throw trouble.save;
    saves += 1;
    server.set(key, { etag: `v${saves}`, wav, seconds });
    return `v${saves}`;
  },
  async remove(key) {
    if (trouble.remove) throw trouble.remove;
    server.delete(key);
  },
});

const microphone = (): Mic => ({
  async start() {
    micStarts += 1;
    if (problem) throw new MicError(problem);
    return { mimeType: 'audio/mp4', stop: async () => ({ samples: sound, sampleRate: 48_000 }), cancel: () => undefined };
  },
});

const FIRST = RECORDING_LIST[0];
const SECOND = RECORDING_LIST[1];
const item = (): HTMLElement => screen.getByRole('region', { name: 'Record this one' });
const key = (): string | null => item().getAttribute('data-recording-key');
const step = (): string | null => item().getAttribute('data-recording-step');
const button = (name: string | RegExp): HTMLButtonElement => screen.getByRole('button', { name }) as HTMLButtonElement;
// The count is no longer shown (Dec 5, 2026); it is kept on the section as data-recorded.
const progress = (): string => `${document.querySelector('[data-recorded]')?.getAttribute('data-recorded') ?? ''} of ${document.querySelector('[data-recorded]')?.getAttribute('data-recording-total') ?? ''} recorded`;

async function open(): Promise<ReturnType<typeof openApp>> {
  await setUp('K', withHindi(defaultSettings('K'), true));
  const user = openApp('/parent/hindi-record');
  await screen.findByRole('region', { name: 'Record this one' });
  await waitFor(() => expect(screen.queryByText(/Checking what has been recorded/)).toBeNull());
  return user;
}

async function recordOne(user: ReturnType<typeof openApp>): Promise<void> {
  await user.click(button(/^Record( again)?$/));
  await waitFor(() => expect(step()).toBe('recording'));
  await user.click(button('Stop'));
  await waitFor(() => expect(step()).toBe('review'));
}

beforeEach(() => {
  heard.said = [];
  heard.played = [];
  heard.speaks = true;
  server = new Map();
  saves = 0;
  trouble = {};
  problem = null;
  sound = tone(0.6);
  micStarts = 0;
  setRecordingsApiForTests(api());
  setMicForTests(microphone());
});

describe('where the page is', () => {
  it('is behind the PIN, like every grown-up page', async () => {
    await setUp('K', withHindi(defaultSettings('K'), true), { gate: 'closed' });
    const user = openApp('/parent/hindi-record');
    await screen.findByText('Type the family PIN.');
    expect(screen.queryByRole('region', { name: 'Record this one' })).toBeNull();
    for (const digit of PIN) await user.click(screen.getByRole('button', { name: digit }));
    expect(await screen.findByRole('heading', { name: 'Hindi recordings' })).toBeTruthy();
    await screen.findByRole('region', { name: 'Record this one' });
  });

  it('is linked from Settings beside the Hindi switch, only once a child has Hindi on', async () => {
    await setUp('K');
    const user = openApp('/parent/settings');
    const toggle = await screen.findByRole('switch', { name: /^Hindi/ });
    expect(screen.queryByRole('button', { name: 'Record Hindi in your voice' })).toBeNull();
    await user.click(toggle);
    await user.click(await screen.findByRole('button', { name: 'Record Hindi in your voice' }));
    expect(await screen.findByRole('heading', { name: 'Hindi recordings' })).toBeTruthy();
    // It is not one of the grown-ups' tabs.
    expect(screen.queryByRole('tab', { name: /Hindi/ })).toBeNull();
  });

  it('says to turn Hindi on first when no child has it', async () => {
    await setUp('K');
    openApp('/parent/hindi-record');
    expect((await screen.findByText(/Hindi is not turned on for any child/)).getAttribute('role')).toBe('status');
    expect(screen.queryByRole('region', { name: 'Record this one' })).toBeNull();
    expect(micStarts).toBe(0);
  });
});

describe('what it shows', () => {
  it('progress, and the first thing to record with its Hindi, how it is said and what it means', async () => {
    await open();
    expect(progress()).toBe(`0 of ${RECORDING_LIST.length} recorded`);
    expect(key()).toBe(FIRST?.key);
    expect(item().querySelector('[data-hindi]')?.textContent).toBe(FIRST?.hi);
    expect(item().querySelector('[data-hindi]')?.getAttribute('lang')).toBe('hi');
    expect(item().querySelector('[data-recording-say]')?.textContent).toBe(FIRST?.say);
    expect(item().querySelector('[data-recording-means]')?.textContent).toBe(FIRST?.en);
    expect(item().querySelector('[data-recording-place]')?.textContent).toMatch(/^1 of 20 in this sitting \(0 recorded\)/);
    expect(button('Record')).toBeTruthy();
    // Every sitting can be chosen.
    expect(within(screen.getByRole('combobox', { name: 'Sitting' })).getAllByRole('option')).toHaveLength(RECORDING_SESSIONS.length);
  });

  it("carries on where the family left off: what the other parent recorded on another device counts", async () => {
    const firstSitting = RECORDING_SESSIONS[0]?.items ?? [];
    for (const each of firstSitting) server.set(each.key, { etag: 'v0', wav: new ArrayBuffer(8), seconds: 1 });
    server.set(RECORDING_SESSIONS[1]?.items[0]?.key ?? '', { etag: 'v0', wav: new ArrayBuffer(8), seconds: 1 });
    await open();
    await waitFor(() => expect(progress()).toBe(`${firstSitting.length + 1} of ${RECORDING_LIST.length} recorded`));
    expect((screen.getByRole('combobox', { name: 'Sitting' }) as HTMLSelectElement).value).toBe('2');
    expect(key()).toBe(RECORDING_SESSIONS[1]?.items[1]?.key);
  });
});

describe('recording one', () => {
  it('Record, Stop, the take played back, Keep: it is saved as a small WAV and the page moves on', async () => {
    const user = await open();
    await recordOne(user);
    expect(micStarts).toBe(1);
    // The take is played back at once, trimmed and tidied.
    expect(heard.played).toHaveLength(1);
    expect(new TextDecoder().decode((heard.played[0] ?? new ArrayBuffer(0)).slice(0, 4))).toBe('RIFF');
    expect(server.size).toBe(0);
    await user.click(button('Play the take'));
    expect(heard.played).toHaveLength(2);

    await user.click(button('Keep'));
    await waitFor(() => expect(key()).toBe(SECOND?.key));
    const saved = server.get(FIRST?.key ?? '');
    expect(saved?.wav).toBe(heard.played[0]);
    expect(saved?.seconds).toBeGreaterThan(0.5);
    expect(saved?.seconds).toBeLessThan(0.9);
    expect(saved?.wav.byteLength).toBeLessThan(300 * 1024);
    expect(progress()).toBe(`1 of ${RECORDING_LIST.length} recorded`);
    expect(knownRecordings().has(FIRST?.key ?? '')).toBe(true);
    expect(screen.getByRole('status').textContent).toBe(`Kept: ${FIRST?.say}.`);
    expect(step()).toBe('idle');
  });

  it('Again throws the take away and records a new one; nothing is saved until Keep', async () => {
    const user = await open();
    await recordOne(user);
    await user.click(button('Again'));
    await waitFor(() => expect(step()).toBe('recording'));
    expect(micStarts).toBe(2);
    await user.click(button('Stop'));
    await waitFor(() => expect(step()).toBe('review'));
    expect(server.size).toBe(0);
    expect(key()).toBe(FIRST?.key);
  });

  it('Skip moves on without recording, and Back comes back', async () => {
    const user = await open();
    await user.click(button('Skip'));
    expect(key()).toBe(SECOND?.key);
    expect(server.size).toBe(0);
    await user.click(button('Back'));
    expect(key()).toBe(FIRST?.key);
    expect(button('Back').disabled).toBe(true);
    // A take in hand is dropped by Skip.
    await recordOne(user);
    await user.click(button('Skip'));
    expect(key()).toBe(SECOND?.key);
    expect(step()).toBe('idle');
    expect(server.size).toBe(0);
  });

  it('stops by itself at the limit', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const user = await open();
      await user.click(button('Record'));
      await waitFor(() => expect(step()).toBe('recording'));
      await act(async () => {
        await vi.advanceTimersByTimeAsync(RECORD_MAX_MS + 50);
      });
      await waitFor(() => expect(step()).toBe('review'));
    } finally {
      vi.useRealTimers();
    }
  });

  it('one already recorded can be heard, recorded again or removed', async () => {
    server.set(FIRST?.key ?? '', { etag: 'v0', wav: new TextEncoder().encode('ours').buffer as ArrayBuffer, seconds: 1 });
    const user = await open();
    // The page opens on the first thing not yet recorded; Back shows the recorded one.
    expect(key()).toBe(SECOND?.key);
    await user.click(button('Back'));
    expect(item().hasAttribute('data-recorded-here')).toBe(true);
    expect(item().textContent).toMatch(/Recorded\. The app says this one in your voice\./);
    await user.click(button('Play our recording'));
    await waitFor(() => expect(heard.played).toHaveLength(1));
    expect(new TextDecoder().decode(heard.played[0])).toBe('ours');

    await recordOne(user);
    await user.click(button('Keep'));
    await waitFor(() => expect(server.get(FIRST?.key ?? '')?.etag).toBe('v1'));

    await user.click(button('Back'));
    await user.click(button('Remove our recording'));
    await waitFor(() => expect(server.has(FIRST?.key ?? '')).toBe(false));
    expect(progress()).toBe(`0 of ${RECORDING_LIST.length} recorded`);
    expect(button('Record')).toBeTruthy();
  });

  it('"Hear the computer voice" says it with the recordings set aside, even once it is recorded', async () => {
    const user = await open();
    await user.click(button('Hear the computer voice'));
    expect(heard.said).toEqual([{ say: [hi(FIRST?.hi ?? '')], who: 'mithu' }]);
    // A device with no Hindi voice at all says so, in a note, not an error.
    heard.speaks = false;
    await user.click(button('Hear the computer voice'));
    expect((await screen.findByRole('status')).textContent).toMatch(/no Hindi voice on this device/);
  });
});

describe('when something is in the way', () => {
  it('a refused microphone is explained, with how to allow it on an iPad', async () => {
    problem = 'refused';
    const user = await open();
    await user.click(button('Record'));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toMatch(/not allowed to use the microphone/);
    expect(alert.textContent).toMatch(/Settings app.*Apps.*Safari.*Microphone.*Allow/);
    expect(step()).toBe('idle');
    // Allowed now: the same button works and the words go away.
    problem = null;
    await user.click(button('Record'));
    await waitFor(() => expect(step()).toBe('recording'));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('a device with no microphone, and one that fails, each say so', async () => {
    problem = 'unsupported';
    const user = await open();
    await user.click(button('Record'));
    expect((await screen.findByRole('alert')).textContent).toMatch(/no microphone that Sprout can use/);
    problem = 'failed';
    await user.click(button('Record'));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(/did not work/));
  });

  it('a take with nothing in it is not offered to keep', async () => {
    sound = new Float32Array(48_000);
    const user = await open();
    await user.click(button('Record'));
    await waitFor(() => expect(step()).toBe('recording'));
    await user.click(button('Stop'));
    expect((await screen.findByRole('alert')).textContent).toMatch(/Nothing was heard/);
    expect(step()).toBe('idle');
    expect(screen.queryByRole('button', { name: 'Keep' })).toBeNull();
    expect(heard.played).toEqual([]);
  });

  it('offline at Keep: a visible error, the take stays, and Keep works once the internet is back', async () => {
    const user = await open();
    await recordOne(user);
    trouble.save = new OfflineError();
    await user.click(button('Keep'));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toMatch(/no internet/i);
    expect(alert.textContent).toMatch(/take is still here/);
    expect(step()).toBe('review');
    expect(key()).toBe(FIRST?.key);
    expect(progress()).toBe(`0 of ${RECORDING_LIST.length} recorded`);
    expect(knownRecordings().size).toBe(0);
    expect(micStarts).toBe(1);

    trouble = {};
    await user.click(button('Keep'));
    await waitFor(() => expect(server.has(FIRST?.key ?? '')).toBe(true));
    expect(micStarts).toBe(1);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('a server that refuses says why: signed out, too long, anything else', async () => {
    const user = await open();
    await recordOne(user);
    trouble.save = new ServerError(401);
    await user.click(button('Keep'));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(/signed out/));
    trouble.save = new ServerError(413);
    await user.click(button('Keep'));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(/too long/));
    trouble.save = new ServerError(500);
    await user.click(button('Keep'));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(/could not be saved/));
    expect(step()).toBe('review');
    expect(server.size).toBe(0);
  });

  it('a list that cannot be fetched is said, with Try again, and nothing is assumed recorded', async () => {
    trouble.list = new OfflineError();
    await setUp('K', withHindi(defaultSettings('K'), true));
    const user = openApp('/parent/hindi-record');
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toMatch(/no internet/i);
    expect(alert.textContent).toMatch(/cannot tell what is already recorded/);
    server.set(FIRST?.key ?? '', { etag: 'v0', wav: new ArrayBuffer(8), seconds: 1 });
    trouble = {};
    await user.click(button('Try again'));
    await waitFor(() => expect(progress()).toBe(`1 of ${RECORDING_LIST.length} recorded`));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('a recording that cannot be removed says so and stays', async () => {
    server.set(FIRST?.key ?? '', { etag: 'v0', wav: new ArrayBuffer(8), seconds: 1 });
    const user = await open();
    await user.click(button('Back'));
    trouble.remove = new OfflineError();
    await user.click(button('Remove our recording'));
    expect((await screen.findByRole('alert')).textContent).toMatch(/no internet/i);
    expect(server.has(FIRST?.key ?? '')).toBe(true);
    expect(item().hasAttribute('data-recorded-here')).toBe(true);
  });
});
