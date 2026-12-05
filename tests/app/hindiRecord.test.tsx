import { act, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { VOICE_NEEDED, recordingItem } from '../../src/audio/recordingList';
import { knownRecordings } from '../../src/audio/recordings';
import type { RecordingRow, RecordingsApi } from '../../src/audio/recordingsApi';
import { setRecordingsApiForTests } from '../../src/audio/recordingsApi';
import type { Mic, MicProblem } from '../../src/audio/recordingsMic';
import { MicError, setMicForTests } from '../../src/audio/recordingsMic';
import { RECORD_MAX_MS } from '../../src/screens/parent/HindiRecorder';
import { OfflineError, ServerError } from '../../src/storage/online';
import { defaultSettings, withHindi } from '../../src/storage/schema';
import { PIN, openApp, setUp } from './practiceHelpers';

// The grown-ups' recording page (plan section 22; the owner's decision, Dec 5, 2026): only the words no computer
// voice says well (VOICE_NEEDED) that are not recorded yet, each with its Hindi, how it is said and what it means,
// Record, the take played back, Keep or Again; "Nothing to record" when none is left, each recorded one playable and
// re-recordable; clear words when the microphone is refused or there is no internet. A stand-in microphone.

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

const [MOUTH, CAMEL] = VOICE_NEEDED.map((key) => {
  const item = recordingItem(key);
  if (!item) throw new Error(`not on the list: ${key}`);
  return item;
}) as [NonNullable<ReturnType<typeof recordingItem>>, NonNullable<ReturnType<typeof recordingItem>>];
const card = (item: { key: string }): HTMLElement => {
  const found = document.querySelector<HTMLElement>(`[data-recording-key="${item.key}"]`);
  if (!found) throw new Error(`no card for ${item.key}`);
  return found;
};
const shownKeys = (): string[] => [...document.querySelectorAll('[data-recording-key]')].map((each) => each.getAttribute('data-recording-key') ?? '');
const step = (item = MOUTH): string | null => card(item).getAttribute('data-recording-step');
const button = (name: string | RegExp, item = MOUTH): HTMLButtonElement => within(card(item)).getByRole('button', { name }) as HTMLButtonElement;
const left = (): string | null => document.querySelector('[data-voice-left]')?.getAttribute('data-voice-left') ?? null;
const recordedElsewhere = (item: { key: string }, wav: ArrayBuffer = new ArrayBuffer(8)): void => {
  server.set(item.key, { etag: 'v0', wav, seconds: 1 });
};

async function open(): Promise<ReturnType<typeof openApp>> {
  await setUp('K', withHindi(defaultSettings('K'), true));
  const user = openApp('/parent/hindi-record');
  await waitFor(() => expect(left()).not.toBeNull());
  await waitFor(() => expect(screen.queryByText(/Checking what has been recorded/)).toBeNull());
  return user;
}

async function recordOne(user: ReturnType<typeof openApp>, item = MOUTH): Promise<void> {
  await user.click(button(/^Record( again)?$/, item));
  await waitFor(() => expect(step(item)).toBe('recording'));
  await user.click(button('Stop', item));
  await waitFor(() => expect(step(item)).toBe('review'));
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
    expect(document.querySelector('[data-recording-key]')).toBeNull();
    for (const digit of PIN) await user.click(screen.getByRole('button', { name: digit }));
    expect(await screen.findByRole('heading', { name: 'Hindi recordings' })).toBeTruthy();
    await waitFor(() => expect(shownKeys()).toEqual([...VOICE_NEEDED]));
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
    expect(document.querySelector('[data-recording-key]')).toBeNull();
    expect(micStarts).toBe(0);
  });
});

describe('what it shows', () => {
  it('only the two words no computer voice says well, each with its Hindi, how it is said and what it means', async () => {
    await open();
    expect(screen.getByRole('heading', { name: 'Words to record (2)' })).toBeTruthy();
    expect(screen.getByText('No computer voice says these well. Record each once; Sprout then uses your voice.')).toBeTruthy();
    expect(shownKeys()).toEqual(['hi:word:मुँह', 'hi:word:ऊँट']);
    for (const item of [MOUTH, CAMEL]) {
      expect(card(item).querySelector('[data-hindi]')?.textContent).toBe(item.hi);
      expect(card(item).querySelector('[data-hindi]')?.getAttribute('lang')).toBe('hi');
      expect(card(item).querySelector('[data-recording-say]')?.textContent).toBe(item.say);
      expect(card(item).querySelector('[data-recording-means]')?.textContent).toBe(item.en);
      expect(button('Record', item)).toBeTruthy();
    }
    // Nothing else: no sitting, no counts, no browsing, no computer voice to compare.
    expect(screen.queryByRole('combobox')).toBeNull();
    expect(screen.queryByText(/sitting/i)).toBeNull();
    expect(screen.queryByText(/of \d+/)).toBeNull();
    expect(screen.queryByRole('button', { name: /Skip|Next|Back$|computer voice/ })).toBeNull();
  });

  it('what the other parent recorded on another device counts: only the word left is asked for', async () => {
    recordedElsewhere(MOUTH);
    // A recording of a word that was never asked for is kept, and changes nothing here.
    server.set('hi:letter:क', { etag: 'v0', wav: new ArrayBuffer(8), seconds: 1 });
    await open();
    expect(screen.getByRole('heading', { name: 'Words to record (1)' })).toBeTruthy();
    expect(shownKeys()).toEqual([CAMEL.key]);
  });

  it('with both recorded: nothing to record, each one playable and re-recordable', async () => {
    recordedElsewhere(MOUTH, new TextEncoder().encode('ours').buffer as ArrayBuffer);
    recordedElsewhere(CAMEL);
    const user = await open();
    expect(left()).toBe('0');
    expect(screen.getByText('Nothing to record. Sprout uses your recordings for these words.')).toBeTruthy();
    expect(screen.queryByRole('heading', { name: /Words to record/ })).toBeNull();
    expect(shownKeys()).toEqual([...VOICE_NEEDED]);
    for (const item of [MOUTH, CAMEL]) {
      expect(card(item).hasAttribute('data-recorded-here')).toBe(true);
      expect(card(item).textContent).toMatch(/Recorded\. The app says this word in your voice\./);
      expect(button('Record again', item)).toBeTruthy();
      expect(button('Play our recording', item)).toBeTruthy();
    }
    await user.click(button('Play our recording'));
    await waitFor(() => expect(heard.played).toHaveLength(1));
    expect(new TextDecoder().decode(heard.played[0])).toBe('ours');

    await recordOne(user);
    await user.click(button('Keep'));
    await waitFor(() => expect(server.get(MOUTH.key)?.etag).toBe('v1'));
    expect(screen.getByText('Nothing to record. Sprout uses your recordings for these words.')).toBeTruthy();
    expect(shownKeys()).toEqual([...VOICE_NEEDED]);
  });
});

describe('recording one', () => {
  it('Record, Stop, the take played back, Keep: it is saved as a small WAV and the word leaves the list', async () => {
    const user = await open();
    await recordOne(user);
    expect(micStarts).toBe(1);
    expect(heard.played).toHaveLength(1);
    expect(new TextDecoder().decode((heard.played[0] ?? new ArrayBuffer(0)).slice(0, 4))).toBe('RIFF');
    expect(server.size).toBe(0);
    await user.click(button('Play the take'));
    expect(heard.played).toHaveLength(2);

    await user.click(button('Keep'));
    await waitFor(() => expect(shownKeys()).toEqual([CAMEL.key]));
    const saved = server.get(MOUTH.key);
    expect(saved?.wav).toBe(heard.played[0]);
    expect(saved?.seconds).toBeGreaterThan(0.5);
    expect(saved?.seconds).toBeLessThan(0.9);
    expect(saved?.wav.byteLength).toBeLessThan(300 * 1024);
    expect(knownRecordings().has(MOUTH.key)).toBe(true);
    expect(screen.getByRole('heading', { name: 'Words to record (1)' })).toBeTruthy();
    expect(screen.getByRole('status').textContent).toBe(`Kept: ${MOUTH.say}.`);
    expect(step(CAMEL)).toBe('idle');

    // The last one: nothing is left to record.
    await recordOne(user, CAMEL);
    await user.click(button('Keep', CAMEL));
    await waitFor(() => expect(screen.getByText('Nothing to record. Sprout uses your recordings for these words.')).toBeTruthy());
    expect(server.has(CAMEL.key)).toBe(true);
    expect(shownKeys()).toEqual([...VOICE_NEEDED]);
  });

  it('one word at a time has the microphone: the other waits while a take is being made', async () => {
    const user = await open();
    await user.click(button('Record'));
    await waitFor(() => expect(step()).toBe('recording'));
    expect(button('Record', CAMEL).disabled).toBe(true);
    await user.click(button('Stop'));
    await waitFor(() => expect(step()).toBe('review'));
    // A take waiting for Keep does not hold the microphone: the other word can start, and this take is dropped.
    await user.click(button('Record', CAMEL));
    await waitFor(() => expect(step(CAMEL)).toBe('recording'));
    expect(step()).toBe('idle');
    expect(server.size).toBe(0);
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
    expect(shownKeys()).toEqual([...VOICE_NEEDED]);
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
});

describe('when something is in the way', () => {
  it('a refused microphone is explained, with how to allow it on an iPad', async () => {
    problem = 'refused';
    const user = await open();
    await user.click(button('Record'));
    const alert = await within(card(MOUTH)).findByRole('alert');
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
    expect(shownKeys()).toEqual([...VOICE_NEEDED]);
    expect(knownRecordings().size).toBe(0);
    expect(micStarts).toBe(1);

    trouble = {};
    await user.click(button('Keep'));
    await waitFor(() => expect(server.has(MOUTH.key)).toBe(true));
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
    expect(shownKeys()).toEqual([...VOICE_NEEDED]);
    recordedElsewhere(MOUTH);
    trouble = {};
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(shownKeys()).toEqual([CAMEL.key]));
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
