import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MIME_CHOICES, MicError, browserMic, mic, pickMimeType, setMicForTests } from '../../src/audio/recordingsMic';
import { resetAudioContext } from '../../src/audio/sfx';

// The microphone (plan section 22): the format Safari can record is found by asking, the take comes back as plain
// samples of one channel, the microphone is let go after every take, and a refusal is told apart from a device
// with no microphone.

let supported: string[];
let made: FakeRecorder[];
let stopped: number;
let session: { type: string };
let grant: () => Promise<unknown>;

class FakeRecorder {
  static isTypeSupported = (type: string): boolean => supported.includes(type);
  state = 'inactive';
  mimeType: string;
  ondataavailable: ((event: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;
  onerror: (() => void) | null = null;
  constructor(
    public stream: unknown,
    options?: { mimeType?: string },
  ) {
    this.mimeType = options?.mimeType ?? '';
    made.push(this);
  }
  start(): void {
    this.state = 'recording';
  }
  stop(): void {
    this.state = 'inactive';
    setTimeout(() => {
      this.ondataavailable?.({ data: new Blob(['left-right'], { type: this.mimeType }) });
      this.onstop?.();
    }, 2);
  }
}

class FakeContext {
  state = 'running';
  async resume(): Promise<void> {
    this.state = 'running';
  }
  async decodeAudioData(bytes: ArrayBuffer) {
    if (bytes.byteLength === 0) throw new Error('empty');
    // Two channels, as an iPad may hand over.
    const channels = [Float32Array.from([1, 0.5, 0]), Float32Array.from([0, 0.5, 1])];
    return { numberOfChannels: 2, sampleRate: 48_000, getChannelData: (n: number) => channels[n] ?? new Float32Array(3) };
  }
}

const named = (name: string): Error => Object.assign(new Error(name), { name });

beforeEach(() => {
  supported = ['audio/mp4'];
  made = [];
  stopped = 0;
  session = { type: 'playback' };
  grant = async () => ({ getTracks: () => [{ stop: () => (stopped += 1) }] });
  resetAudioContext();
  vi.stubGlobal('MediaRecorder', FakeRecorder);
  vi.stubGlobal('AudioContext', FakeContext);
  Object.defineProperty(window, 'AudioContext', { configurable: true, value: FakeContext });
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: (wanted: unknown) => (asked.push(wanted), grant()) } });
  Object.defineProperty(navigator, 'audioSession', { configurable: true, value: session });
});
let asked: unknown[] = [];
afterEach(() => {
  asked = [];
  vi.unstubAllGlobals();
  Reflect.deleteProperty(window, 'AudioContext');
  Reflect.deleteProperty(navigator, 'mediaDevices');
  Reflect.deleteProperty(navigator, 'audioSession');
  resetAudioContext();
});

describe('the recording format', () => {
  it('is audio/mp4 where the browser makes it (Safari on an iPad), then audio/webm, then the browser’s own choice', () => {
    expect(MIME_CHOICES[0]).toBe('audio/mp4');
    expect(pickMimeType((type) => type === 'audio/mp4')).toBe('audio/mp4');
    expect(pickMimeType((type) => type.startsWith('audio/webm'))).toBe('audio/webm;codecs=opus');
    expect(pickMimeType((type) => type === 'audio/webm')).toBe('audio/webm');
    expect(pickMimeType(() => true)).toBe('audio/mp4');
    expect(pickMimeType(() => false)).toBe('');
  });

  it('is asked of this browser when a take starts', async () => {
    const take = await browserMic().start();
    expect(take.mimeType).toBe('audio/mp4');
    expect(made[0]?.mimeType).toBe('audio/mp4');
    take.cancel();
    supported = ['audio/webm'];
    const next = await browserMic().start();
    expect(next.mimeType).toBe('audio/webm');
    next.cancel();
    // A browser that names neither is left to choose.
    supported = [];
    const last = await browserMic().start();
    expect(made[2]?.mimeType).toBe('');
    last.cancel();
  });
});

describe('a take', () => {
  it('starts even when the iPad never answers the wake-up (a call or Siri)', async () => {
    vi.stubGlobal('AudioContext', class extends FakeContext {
      override state = 'interrupted';
      override resume(): Promise<void> {
        return new Promise(() => undefined);
      }
    });
    Object.defineProperty(window, 'AudioContext', { configurable: true, value: globalThis.AudioContext });
    const take = await browserMic().start();
    expect(made).toHaveLength(1);
    take.cancel();
  });

  it('asks for one channel, and comes back as the samples of one channel', async () => {
    const take = await browserMic().start();
    expect(asked[0]).toMatchObject({ audio: { channelCount: 1 } });
    expect(made[0]?.state).toBe('recording');
    const pcm = await take.stop();
    expect(pcm.sampleRate).toBe(48_000);
    expect([...pcm.samples]).toEqual([0.5, 0.5, 0.5]);
  });

  it('holds the iPad in play-and-record only while it runs, and lets the microphone go after', async () => {
    const take = await browserMic().start();
    expect(session.type).toBe('play-and-record');
    expect(stopped).toBe(0);
    await take.stop();
    expect(stopped).toBe(1);
    expect(session.type).toBe('playback');
    const thrown = await browserMic().start();
    thrown.cancel();
    expect(stopped).toBe(2);
    expect(session.type).toBe('playback');
    expect(made[1]?.state).toBe('inactive');
  });
});

describe('when there is no take to be had', () => {
  const problem = async (): Promise<string> => {
    try {
      (await browserMic().start()).cancel();
      return 'none';
    } catch (error) {
      return error instanceof MicError ? error.problem : 'not a MicError';
    }
  };

  it('a refusal is a refusal', async () => {
    grant = async () => {
      throw named('NotAllowedError');
    };
    expect(await problem()).toBe('refused');
    // The iPad is given back to playing sound.
    expect(session.type).toBe('playback');
    grant = async () => {
      throw named('SecurityError');
    };
    expect(await problem()).toBe('refused');
  });

  it('a device with no microphone, or a browser that cannot record, is unsupported', async () => {
    grant = async () => {
      throw named('NotFoundError');
    };
    expect(await problem()).toBe('unsupported');
    Reflect.deleteProperty(navigator, 'mediaDevices');
    expect(await problem()).toBe('unsupported');
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: grant } });
    vi.stubGlobal('MediaRecorder', undefined);
    expect(await problem()).toBe('unsupported');
  });

  it('anything else is a failure, and the microphone is still let go', async () => {
    grant = async () => {
      throw named('AbortError');
    };
    expect(await problem()).toBe('failed');
    grant = async () => ({ getTracks: () => [{ stop: () => (stopped += 1) }] });
    const take = await browserMic().start();
    const recorder = made.at(-1);
    if (recorder) {
      recorder.stop = function (this: FakeRecorder) {
        this.state = 'inactive';
        setTimeout(() => this.onstop?.(), 2); // stopped with no sound handed over
      };
    }
    await expect(take.stop()).rejects.toMatchObject({ problem: 'failed' });
    expect(stopped).toBe(1);
  });
});

describe('the microphone in use', () => {
  it('is the browser’s unless a test put its own in', () => {
    const fake = { start: async () => ({ mimeType: '', stop: async () => ({ samples: new Float32Array(1), sampleRate: 1 }), cancel: () => undefined }) };
    setMicForTests(fake);
    expect(mic()).toBe(fake);
    setMicForTests(null);
    expect(mic()).not.toBe(fake);
  });
});
