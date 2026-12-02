import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetClips } from '../../src/audio/clips';
import { setMuted } from '../../src/audio/mute';
import { onPlayingChange, playingRecording } from '../../src/audio/playing';
import { ASK_AGAIN_MS, familyRecording, knownRecordings, loadRecordings, recordingKeyFor, recordingsLoaded, refreshRecordings, removeRecording, saveRecording, setRecordingsOn, warmRecording, withoutRecordings } from '../../src/audio/recordings';
import type { RecordingRow, RecordingsApi } from '../../src/audio/recordingsApi';
import { httpRecordingsApi, setRecordingsApiForTests } from '../../src/audio/recordingsApi';
import { resetAudioContext } from '../../src/audio/sfx';
import { resetSpeech, speak } from '../../src/audio/speech';
import { resetVoice, setVoiceOn, timingOf, warm } from '../../src/audio/voice';
import { hi } from '../../src/engine/lang';
import type { Say } from '../../src/engine/types';
import { advanceClock, freezeClock } from '../../src/lib/clock';
import { FIRST_SET, NUKTA } from '../../src/hindi/text';
import { OfflineError, ServerError } from '../../src/storage/online';

// Playback priority (plan section 22): a Hindi piece that is exactly one thing the family has recorded (a lone
// letter, a first-set akshara, a single word) is said from the family's recording; a sentence keeps the computer
// voice; anything missing or failing falls back to the Hindi speech path as it was. English is not touched.

let events: string[];
let asked: { text: string; lang?: string }[];
let server: Map<string, { etag: string; body: string }>;
let fetched: string[];
let failFetch: ((key: string) => Error | null) | null;
let listFails: Error | null;

class FakeUtterance {
  text: string;
  rate = 1;
  lang = '';
  voice: { name: string } | null = null;
  onend: (() => void) | null = null;
  onerror: (() => void) | null = null;
  constructor(text: string) {
    this.text = text;
  }
}

function installSpeech(voices: Partial<SpeechSynthesisVoice>[]): void {
  const engine = {
    getVoices: () => voices as SpeechSynthesisVoice[],
    cancel: () => undefined,
    speak: (utterance: FakeUtterance) => {
      events.push(`device:${utterance.lang}:${utterance.text}`);
      setTimeout(() => utterance.onend?.(), 5);
    },
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  };
  vi.stubGlobal('speechSynthesis', engine);
  vi.stubGlobal('SpeechSynthesisUtterance', FakeUtterance);
  Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: engine });
}

function installAudio(): void {
  class FakeContext {
    state = 'running';
    currentTime = 0;
    destination = {};
    async resume(): Promise<void> {
      this.state = 'running';
    }
    async decodeAudioData(bytes: ArrayBuffer): Promise<{ duration: number; text: string }> {
      return { duration: 0.01, text: new TextDecoder().decode(bytes) };
    }
    createBufferSource() {
      const source = {
        buffer: null as { text: string } | null,
        playbackRate: { value: 1 },
        onended: null as (() => void) | null,
        connect: () => undefined,
        stop: () => undefined,
        start: () => {
          events.push(`clip:${source.buffer?.text}`);
          setTimeout(() => source.onended?.(), 5);
        },
      };
      return source;
    }
  }
  vi.stubGlobal('AudioContext', FakeContext);
  Object.defineProperty(window, 'AudioContext', { configurable: true, value: FakeContext });
}

const text = (body: string): ArrayBuffer => new TextEncoder().encode(body).buffer as ArrayBuffer;

function fakeApi(): RecordingsApi {
  return {
    async list(): Promise<RecordingRow[]> {
      if (listFails) throw listFails;
      return [...server].map(([key, row]) => ({ key, etag: row.etag }));
    },
    async fetch(key, etag) {
      fetched.push(`${key}@${etag}`);
      const failure = failFetch?.(key) ?? null;
      if (failure) throw failure;
      const row = server.get(key);
      if (!row || row.etag !== etag) throw new ServerError(404);
      return text(row.body);
    },
    async save(key, wav) {
      const etag = `v${server.size + 10}`;
      server.set(key, { etag, body: new TextDecoder().decode(wav) });
      return etag;
    },
    async remove(key) {
      server.delete(key);
    },
  };
}

// The long-a sign, from the first set: never typed alone in a source file.
const AA = FIRST_SET[FIRST_SET.length - 1] ?? '';
const CAT: Say = [hi('बिल्ली')];
const WHERE: Say = [hi('बिल्ली कहाँ है?')];
const LEKHA = { name: 'Lekha', lang: 'hi-IN', localService: true };
const SAMANTHA = { name: 'Samantha', lang: 'en-US', localService: true };

beforeEach(() => {
  events = [];
  asked = [];
  fetched = [];
  failFetch = null;
  listFails = null;
  server = new Map([
    ['hi:word:बिल्ली', { etag: 'v1', body: 'ours:billee' }],
    ['hi:letter:क', { etag: 'v2', body: 'ours:ka' }],
    ['hi:akshara:का', { etag: 'v3', body: 'ours:kaa' }],
    [`hi:word:बड${NUKTA}${AA}`, { etag: 'v4', body: 'ours:baRaa' }],
  ]);
  resetSpeech();
  resetClips();
  resetAudioContext();
  resetVoice();
  setMuted(false);
  setRecordingsApiForTests(fakeApi());
  installAudio();
  installSpeech([SAMANTHA, LEKHA]);
  // The server's own voices: English is made, Hindi answers as a made sentence too unless a test says otherwise.
  vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body)) as { text: string; lang?: string };
    asked.push(body);
    return new Response(new TextEncoder().encode(`computer:${body.text}`), { status: 200 });
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  Reflect.deleteProperty(window, 'speechSynthesis');
  Reflect.deleteProperty(window, 'AudioContext');
  resetVoice();
});

describe('which piece of speech is a recording', () => {
  beforeEach(async () => {
    await loadRecordings();
  });

  it('a lone letter, a first-set akshara and a single word are; a sentence is not', () => {
    expect(recordingKeyFor(CAT)).toBe('hi:word:बिल्ली');
    expect(recordingKeyFor([hi('क')])).toBe('hi:letter:क');
    expect(recordingKeyFor([hi('का')])).toBe('hi:akshara:का');
    expect(recordingKeyFor(WHERE)).toBeNull();
    expect(recordingKeyFor([hi('यह बिल्ली है।')])).toBeNull();
    // Two parts are two things said, never one recording.
    expect(recordingKeyFor([hi('बिल्ली'), hi('बिल्ली')])).toBeNull();
    // A word nobody recorded, and English.
    expect(recordingKeyFor([hi('कुत्ता')])).toBeNull();
    expect(recordingKeyFor(['cat'])).toBeNull();
    expect(recordingKeyFor([])).toBeNull();
  });

  it('is found by canonical spelling, with the stop a line ends on set aside', () => {
    expect(recordingKeyFor([hi(' बिल्ली। ')])).toBe('hi:word:बिल्ली');
    expect(recordingKeyFor([hi('बिल्ली!')])).toBe('hi:word:बिल्ली');
    // The dotted letter typed whole (one code point) is the same word as letter + dot.
    expect(recordingKeyFor([hi(`ब${String.fromCodePoint(0x95c)}${AA}`)])).toBe(`hi:word:बड${NUKTA}${AA}`);
    // A joiner typed inside changes nothing.
    expect(recordingKeyFor([hi(`बि${String.fromCodePoint(0x200d)}ल्ली`)])).toBe('hi:word:बिल्ली');
    // A stop in the middle makes it more than one thing.
    expect(recordingKeyFor([hi('बिल्ली, बिल्ली')])).toBeNull();
  });

  it('one of Mithu’s lines a parent recorded is found by its words, whatever its stops; another sentence is not', async () => {
    server.set('hi:line:वाह सही जवाब', { etag: 'v5', body: 'ours:vaah' });
    await loadRecordings();
    expect(recordingKeyFor([hi('वाह! सही जवाब।')])).toBe('hi:line:वाह सही जवाब');
    expect(recordingKeyFor([hi('वाह, सही जवाब')])).toBe('hi:line:वाह सही जवाब');
    expect(recordingKeyFor([hi('वाह! सही जवाब है।')])).toBeNull();
    expect(recordingKeyFor([hi('शाबाश!')])).toBeNull(); // not recorded by this family
  });
});

describe('what is said', () => {
  beforeEach(async () => {
    setVoiceOn(true);
    await loadRecordings();
  });

  it("a recorded single word plays the family's recording, and the computer voice is never asked", async () => {
    expect(await speak(CAT, 0.85, 'normal', 'mithu')).toBe(true);
    expect(events).toEqual(['clip:ours:billee']);
    expect(asked).toEqual([]);
    expect(fetched).toEqual(['hi:word:बिल्ली@v1']);
  });

  it('a lone letter and a first-set akshara play theirs', async () => {
    await speak([hi('क')], 0.85, 'normal', 'mithu');
    await speak([hi('का')], 0.85, 'normal', 'mithu');
    expect(events).toEqual(['clip:ours:ka', 'clip:ours:kaa']);
    expect(asked).toEqual([]);
  });

  it('a whole sentence keeps the computer voice, even when one of its words is recorded', async () => {
    expect(await speak(WHERE, 0.85, 'normal', 'mithu')).toBe(true);
    expect(events).toEqual(['clip:computer:बिल्ली कहाँ है?']);
    expect(asked).toEqual([{ text: 'बिल्ली कहाँ है?', who: 'mithu', lang: 'hi' }]);
    expect(fetched).toEqual([]);
  });

  it('in a line of several pieces, only the piece that is exactly a recording is the family’s', async () => {
    await speak(['Not quite.', hi('बिल्ली'), hi('यह बिल्ली है।')], 0.85, 'normal', 'mithu');
    expect(events).toEqual(['clip:computer:Not quite.', 'clip:ours:billee', 'clip:computer:यह बिल्ली है।']);
  });

  it('a recording plays as it was recorded, with no timing: the mouth follows its loudness', async () => {
    const heard: { bytes: ArrayBuffer; speed: number }[] = [];
    const stopWatching = onPlayingChange(() => {
      const now = playingRecording();
      if (now) heard.push({ bytes: now.bytes, speed: now.speed });
    });
    const said = speak(CAT, 0.7, 'normal', 'mithu');
    await said;
    stopWatching();
    expect(heard).toHaveLength(1);
    expect(heard[0]?.speed).toBe(1);
    expect(heard[0] && timingOf(heard[0].bytes)).toBeNull();
  });

  it('a recording that cannot be fetched falls back to the computer voice, and is asked for again next time', async () => {
    failFetch = () => new OfflineError();
    expect(await speak(CAT, 0.85, 'normal', 'mithu')).toBe(true);
    expect(events).toEqual(['clip:computer:बिल्ली']);
    failFetch = null;
    await speak(CAT, 0.85, 'normal', 'mithu');
    expect(events).toEqual(['clip:computer:बिल्ली', 'clip:ours:billee']);
  });

  it('with no recording and no server voice, the device’s own Hindi voice still speaks: never silence while a voice exists', async () => {
    failFetch = () => new ServerError(500);
    vi.stubGlobal('fetch', async () => new Response('{}', { status: 503 }));
    expect(await speak(CAT, 0.85, 'normal', 'mithu')).toBe(true);
    expect(events).toEqual(['device:hi-IN:बिल्ली']);
  });

  it('a recording the server no longer has is forgotten', async () => {
    server.delete('hi:word:बिल्ली');
    await speak(CAT, 0.85, 'normal', 'mithu');
    expect(events).toEqual(['clip:computer:बिल्ली']);
    expect(knownRecordings().has('hi:word:बिल्ली')).toBe(false);
    expect(recordingKeyFor(CAT)).toBeNull();
  });

  it('a recording that will not play falls back too', async () => {
    server.set('hi:word:बिल्ली', { etag: 'v1', body: 'ours:billee' });
    const Context = window.AudioContext as unknown as { prototype: { decodeAudioData: (bytes: ArrayBuffer) => Promise<unknown> } };
    const decode = Context.prototype.decodeAudioData;
    Context.prototype.decodeAudioData = async function (bytes: ArrayBuffer) {
      if (new TextDecoder().decode(bytes).startsWith('ours:')) throw new Error('not audio');
      return decode.call(this, bytes);
    };
    expect(await speak(CAT, 0.85, 'normal', 'mithu')).toBe(true);
    expect(events).toEqual(['clip:computer:बिल्ली']);
  });

  it('is held in memory for the visit: a second saying fetches nothing', async () => {
    await speak(CAT);
    await speak(CAT);
    expect(fetched).toHaveLength(1);
    expect(events).toEqual(['clip:ours:billee', 'clip:ours:billee']);
  });

  it('is fetched early with the question, in place of the computer voice', async () => {
    warm(CAT, 'normal', 'mithu');
    warm(WHERE, 'normal', 'mithu');
    await vi.waitFor(() => expect(asked).toHaveLength(1));
    expect(fetched).toEqual(['hi:word:बिल्ली@v1']);
    expect(asked[0]?.text).toBe('बिल्ली कहाँ है?');
    expect(warmRecording(WHERE)).toBe(false);
  });

  it('a grown-up can hear the computer voice say a recorded word', async () => {
    await withoutRecordings(() => speak(CAT, 0.85, 'normal', 'mithu'));
    expect(events).toEqual(['clip:computer:बिल्ली']);
    await speak(CAT, 0.85, 'normal', 'mithu');
    expect(events).toEqual(['clip:computer:बिल्ली', 'clip:ours:billee']);
  });

  it('English is said exactly as before', async () => {
    await speak(['The cat is here.']);
    expect(events).toEqual(['clip:computer:The cat is here.']);
    expect(fetched).toEqual([]);
  });

  it('a muted device says nothing', async () => {
    setMuted(true);
    expect(await speak(CAT)).toBe(false);
    expect(events).toEqual([]);
    setMuted(false);
  });
});

describe('what the device knows', () => {
  it('nothing until the server has listed the recordings, and then exactly that list', async () => {
    expect(recordingsLoaded()).toBe(false);
    expect(recordingKeyFor(CAT)).toBeNull();
    expect(await refreshRecordings()).toBe(true);
    expect(recordingsLoaded()).toBe(true);
    expect([...knownRecordings().keys()]).toHaveLength(4);
  });

  it('a list that cannot be fetched changes nothing and never throws; the page that shows it is told why', async () => {
    await loadRecordings();
    listFails = new OfflineError();
    expect(await refreshRecordings()).toBe(false);
    expect(knownRecordings().size).toBe(4);
    await expect(loadRecordings()).rejects.toBeInstanceOf(OfflineError);
  });

  it('a device that has not heard the list asks for it the first time Hindi is said, only in the real app', async () => {
    expect(await familyRecording(CAT)).toBeNull();
    await Promise.resolve();
    expect(recordingsLoaded()).toBe(false);
    setRecordingsOn(true);
    // This word is said by the computer voice; the list arrives behind it, and the next one is the family's.
    expect(await familyRecording(CAT)).toBeNull();
    await vi.waitFor(() => expect(recordingsLoaded()).toBe(true));
    expect(new TextDecoder().decode((await familyRecording(CAT)) ?? new ArrayBuffer(0))).toBe('ours:billee');
    // English never asks.
    listFails = new Error('should not be asked');
    expect(await familyRecording(['cat'])).toBeNull();
  });

  it('a new take is the one played from then on, without another fetch; a removed one goes back to the computer voice', async () => {
    setVoiceOn(true);
    await loadRecordings();
    await saveRecording('hi:word:कुत्ता', text('ours:kuttaa'), 0.7);
    expect(knownRecordings().get('hi:word:कुत्ता')).toBeDefined();
    await speak([hi('कुत्ता')], 0.85, 'normal', 'mithu');
    expect(events).toEqual(['clip:ours:kuttaa']);
    expect(fetched).toEqual([]);
    // Recorded again: the old take is not played from memory.
    await saveRecording('hi:word:बिल्ली', text('ours:billee two'), 0.7);
    await speak(CAT, 0.85, 'normal', 'mithu');
    expect(events.at(-1)).toBe('clip:ours:billee two');
    await removeRecording('hi:word:बिल्ली');
    await speak(CAT, 0.85, 'normal', 'mithu');
    expect(events.at(-1)).toBe('clip:computer:बिल्ली');
  });

  it('a device that cannot reach the server does not ask again with every word', async () => {
    freezeClock('2026-03-09T16:30:00.000Z');
    let asks = 0;
    setRecordingsApiForTests({ ...fakeApi(), list: async () => ((asks += 1), Promise.reject(new OfflineError())) });
    setRecordingsOn(true);
    for (let i = 0; i < 5; i += 1) await familyRecording(CAT);
    expect(asks).toBe(1);
    advanceClock(ASK_AGAIN_MS);
    await familyRecording(CAT);
    expect(asks).toBe(2);
  });

  it('a take replaced on another device is fetched again once the list says so', async () => {
    await loadRecordings();
    await familyRecording(CAT);
    server.set('hi:word:बिल्ली', { etag: 'v9', body: 'ours:from the other parent' });
    await refreshRecordings();
    expect(new TextDecoder().decode((await familyRecording(CAT)) ?? new ArrayBuffer(0))).toBe('ours:from the other parent');
    expect(fetched).toEqual(['hi:word:बिल्ली@v1', 'hi:word:बिल्ली@v9']);
  });
});

describe('the calls to the server', () => {
  it('name the key in the address, carry the version, and send a take as JSON from the app', async () => {
    const calls: { url: string; init: RequestInit | undefined }[] = [];
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      calls.push({ url, init });
      if (url === '/api/recordings') return new Response(JSON.stringify({ recordings: [{ key: 'hi:letter:क', etag: 'e1', seconds: 0.5 }, { key: 7 }] }), { status: 200 });
      if (init?.method === 'PUT') return new Response(JSON.stringify({ key: 'hi:letter:क', etag: 'e2' }), { status: 200 });
      if (init?.method === 'DELETE') return new Response('{}', { status: 200 });
      return new Response(new Uint8Array([1, 2, 3]), { status: 200 });
    });
    const api = httpRecordingsApi();
    expect(await api.list()).toEqual([{ key: 'hi:letter:क', etag: 'e1' }]);
    expect(new Uint8Array(await api.fetch('hi:letter:क', 'e1'))).toEqual(new Uint8Array([1, 2, 3]));
    expect(await api.save('hi:letter:क', new Uint8Array([82, 73, 70, 70]).buffer, 0.5)).toBe('e2');
    await api.remove('hi:letter:क');
    const where = `/api/recording/${encodeURIComponent('hi:letter:क')}`;
    expect(calls.map((call) => call.url)).toEqual(['/api/recordings', `${where}?v=e1`, where, where]);
    expect(JSON.parse(String(calls[2]?.init?.body))).toEqual({ audio: 'UklGRg==', type: 'audio/wav', seconds: 0.5 });
    expect((calls[2]?.init?.headers as Record<string, string>)['Content-Type']).toBe('application/json');
    expect((calls[3]?.init?.headers as Record<string, string>)['Content-Type']).toBe('application/json');
  });

  it('say offline when the server cannot be reached, and the status when it refuses', async () => {
    vi.stubGlobal('fetch', async () => {
      throw new TypeError('offline');
    });
    await expect(httpRecordingsApi().list()).rejects.toBeInstanceOf(OfflineError);
    vi.stubGlobal('fetch', async () => new Response('{}', { status: 413 }));
    await expect(httpRecordingsApi().save('hi:letter:क', new ArrayBuffer(4), 1)).rejects.toMatchObject({ status: 413 });
  });
});
