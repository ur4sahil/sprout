import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { playBytes, resetClips, stopClip } from '../../src/audio/clips';
import { renewAudioContext, resetAudioContext } from '../../src/audio/context';
import { playingClip, playingRecording } from '../../src/audio/playing';
import { audioContext } from '../../src/audio/sfx';
import { recentErrors } from '../../src/lib/errorLog';

// playBytes at a speed other than 1 (the owner's choice, Nov 30, 2026): the recording is stretched into a new buffer
// and played at the ordinary rate, so the voice keeps its pitch. A stand-in for WebAudio with real sample buffers:
// the test moves its clock and ends each sound itself.

const RATE = 24_000;
const SECONDS = 2;

class FakeBuffer {
  readonly channels: Float32Array[];
  constructor(
    readonly numberOfChannels: number,
    readonly length: number,
    readonly sampleRate: number,
  ) {
    this.channels = Array.from({ length: numberOfChannels }, () => new Float32Array(length));
  }
  get duration(): number {
    return this.length / this.sampleRate;
  }
  getChannelData(channel: number): Float32Array {
    const data = this.channels[channel];
    if (!data) throw new Error('no such channel');
    return data;
  }
}

interface FakeSource {
  buffer: FakeBuffer | null;
  playbackRate: { value: number };
  onended: (() => void) | null;
  connect: () => void;
  disconnect: () => void;
  stops?: number;
  stop: () => void;
  start: () => void;
}

let sources: FakeSource[];
let decodes: number;
let made: number; // buffers the app asked the context to make
let failMaking: boolean;
let channelsDecoded: number;

function tone(): Float32Array {
  const samples = new Float32Array(RATE * SECONDS);
  for (let i = 0; i < samples.length; i += 1) samples[i] = 0.5 * Math.sin((2 * Math.PI * 200 * i) / RATE);
  return samples;
}

// The pitch of what a source will play, by its zero crossings.
function pitchOf(buffer: FakeBuffer): number {
  const samples = buffer.getChannelData(0);
  let first = -1;
  let last = -1;
  let count = 0;
  for (let i = Math.floor(samples.length * 0.1) + 1; i < samples.length * 0.9; i += 1) {
    if ((samples[i - 1] ?? 0) < 0 && (samples[i] ?? 0) >= 0) {
      if (first < 0) first = i;
      else count += 1;
      last = i;
    }
  }
  return (count * buffer.sampleRate) / (last - first);
}

beforeEach(() => {
  sources = [];
  decodes = 0;
  made = 0;
  failMaking = false;
  channelsDecoded = 1;
  class FakeContext {
    state = 'running';
    currentTime = 10;
    destination = {};
    async resume(): Promise<void> {}
    async decodeAudioData(): Promise<FakeBuffer> {
      decodes += 1;
      const buffer = new FakeBuffer(channelsDecoded, RATE * SECONDS, RATE);
      for (const channel of buffer.channels) channel.set(tone());
      return buffer;
    }
    createBuffer(channels: number, length: number, sampleRate: number): FakeBuffer {
      if (failMaking) throw new Error('This device cannot make a buffer.');
      made += 1;
      return new FakeBuffer(channels, length, sampleRate);
    }
    createBufferSource(): FakeSource {
      const source: FakeSource = { buffer: null, playbackRate: { value: 1 }, onended: null, connect: () => undefined, disconnect: () => undefined, stop: () => { source.stops = (source.stops ?? 0) + 1; }, start: () => sources.push(source) };
      return source;
    }
  }
  vi.stubGlobal('AudioContext', FakeContext);
  Object.defineProperty(window, 'AudioContext', { configurable: true, value: FakeContext });
  resetAudioContext();
  resetClips();
});
afterEach(() => {
  vi.useRealTimers();
  resetClips();
  resetAudioContext();
});

const clock = (): { currentTime: number } => audioContext() as unknown as { currentTime: number };
async function started(count: number): Promise<FakeSource> {
  await vi.waitFor(() => expect(sources.length).toBe(count));
  return sources[count - 1] as FakeSource;
}

describe('playBytes at a speed', () => {
  it('plays the recording as it is at speed 1: the decoded buffer, the ordinary rate, nothing stretched', async () => {
    const bytes = new ArrayBuffer(8);
    const playing = playBytes(bytes);
    const source = await started(1);
    expect(source.playbackRate.value).toBe(1);
    expect(source.buffer?.length).toBe(RATE * SECONDS);
    expect(made).toBe(0);
    expect(playingRecording()?.speed).toBe(1);
    source.onended?.();
    expect(await playing).toBe(true);
  });

  it.each([0.6 / 0.85, 0.7 / 0.85, 1 / 0.85, 1.15 / 0.85])('at %s times it plays a stretched buffer at the ordinary rate, as long as the recording divided by the speed, at the same pitch', async (speed) => {
    const playing = playBytes(new ArrayBuffer(8), speed);
    const source = await started(1);
    // Not the old way: the rate is 1, so the pitch does not move.
    expect(source.playbackRate.value).toBe(1);
    const buffer = source.buffer as FakeBuffer;
    expect(buffer.sampleRate).toBe(RATE);
    expect(Math.abs(buffer.duration - SECONDS / speed) / (SECONDS / speed)).toBeLessThan(0.02);
    expect(Math.abs(pitchOf(buffer) - 200) / 200).toBeLessThan(0.02);
    expect(made).toBe(1);
    source.onended?.();
    expect(await playing).toBe(true);
    expect(recentErrors()).toEqual([]);
  });

  it('reports how far in the RECORDING the voice is, so the mouth stays in step: seconds heard times the speed', async () => {
    const bytes = new ArrayBuffer(8);
    for (const speed of [0.6 / 0.85, 1.15 / 0.85]) {
      resetClips();
      sources = [];
      clock().currentTime = 10;
      void playBytes(bytes, speed);
      const source = await started(1);
      expect(playingRecording()).toMatchObject({ bytes, speed, startedAt: 10, node: source });
      expect(playingClip()).toEqual({ bytes, at: 0 });
      // One second is heard: `speed` seconds of the recording have gone by.
      clock().currentTime = 11;
      expect(playingClip()?.at).toBeCloseTo(speed, 6);
      // When the stretched buffer ends, the whole recording has gone by (to within the stretch's 2%).
      clock().currentTime = 10 + (source.buffer as FakeBuffer).duration;
      expect(Math.abs((playingClip()?.at ?? 0) - SECONDS)).toBeLessThan(SECONDS * 0.02);
      source.onended?.();
      expect(playingClip()).toBeNull();
    }
  });

  it('keeps the last few stretched buffers, by the very bytes and the speed, and makes a new one for anything else', async () => {
    const bytes = new ArrayBuffer(8);
    const end = async (count: number): Promise<FakeBuffer> => {
      const source = await started(count);
      source.onended?.();
      return source.buffer as FakeBuffer;
    };
    void playBytes(bytes, 0.8);
    const first = await end(1);
    void playBytes(bytes, 0.8);
    expect(await end(2)).toBe(first);
    expect(made).toBe(1);
    // Another speed, and other bytes that hold the same sound: each its own.
    void playBytes(bytes, 0.7);
    expect(await end(3)).not.toBe(first);
    void playBytes(bytes.slice(0), 0.8);
    expect(await end(4)).not.toBe(first);
    expect(made).toBe(3);
    // Only a few are kept: after four others, the first is made again.
    for (const [index, speed] of [0.9, 1.1, 1.2].entries()) {
      void playBytes(bytes, speed);
      await end(5 + index);
    }
    void playBytes(bytes, 0.8);
    expect(await end(8)).not.toBe(first);
    // It is decoded afresh each time, as before: only the stretched sound is kept.
    expect(decodes).toBe(8);
  });

  it('stretches every channel, in step', async () => {
    channelsDecoded = 2;
    void playBytes(new ArrayBuffer(8), 0.8);
    const source = await started(1);
    const buffer = source.buffer as FakeBuffer;
    expect(buffer.numberOfChannels).toBe(2);
    expect(Array.from(buffer.getChannelData(1).slice(5000, 5050))).toEqual(Array.from(buffer.getChannelData(0).slice(5000, 5050)));
  });

  it('falls back to the old way, never silence, when the stretch cannot be made: the recording at a changed rate', async () => {
    failMaking = true;
    const playing = playBytes(new ArrayBuffer(8), 0.8);
    const source = await started(1);
    expect(source.playbackRate.value).toBe(0.8);
    expect(source.buffer?.length).toBe(RATE * SECONDS);
    // The mouth's place in the recording is the same either way.
    expect(playingRecording()?.speed).toBe(0.8);
    clock().currentTime = 11;
    expect(playingClip()?.at).toBeCloseTo(0.8, 6);
    source.onended?.();
    expect(await playing).toBe(true);
    expect(recentErrors().map((error) => error.message)).toEqual(['This device cannot make a buffer.']);
  });

  it('gives up after the stretched length and a little more, not the recording\'s own length', async () => {
    vi.useFakeTimers();
    const playing = playBytes(new ArrayBuffer(8), 0.5);
    await vi.advanceTimersByTimeAsync(0);
    expect(sources.length).toBe(1);
    // The recording is 2 s; at half speed it plays for 4 s. At 5 s it is still given its time.
    await vi.advanceTimersByTimeAsync(5000);
    expect(playingRecording()).not.toBeNull();
    await vi.advanceTimersByTimeAsync(600);
    expect(await playing).toBe(false);
    expect(playingRecording()).toBeNull();
  });

  it('a recording stopped while it is still being decoded never starts (two voices at once, Dec 30, 2026)', async () => {
    const first = playBytes(new ArrayBuffer(8));
    stopClip(); // the next thing said stops what came before
    const second = playBytes(new ArrayBuffer(8));
    expect(await first).toBe(false);
    const source = await started(1);
    source.onended?.();
    expect(await second).toBe(true);
    expect(sources).toHaveLength(1);
  });

  it('on a context that is asleep it gives up in half a second and is stopped, so it does not play later', async () => {
    vi.useFakeTimers();
    const ctx = audioContext() as unknown as { state: string };
    ctx.state = 'suspended';
    const playing = playBytes(new ArrayBuffer(8));
    await vi.advanceTimersByTimeAsync(501);
    expect(await playing).toBe(false);
    expect(sources[0]?.stops).toBe(1);
    expect(playingRecording()).toBeNull();
  });

  it('plays on the new context when the sound was started afresh while it was being decoded', async () => {
    const playing = playBytes(new ArrayBuffer(8));
    renewAudioContext();
    const source = await started(1);
    expect(decodes).toBe(2);
    source.onended?.();
    expect(await playing).toBe(true);
  });

  it('a sound that wakes within the half second plays on', async () => {
    vi.useFakeTimers();
    const ctx = audioContext() as unknown as { state: string; currentTime: number };
    ctx.state = 'suspended';
    const playing = playBytes(new ArrayBuffer(8));
    await vi.advanceTimersByTimeAsync(300);
    ctx.state = 'running';
    ctx.currentTime += 0.2;
    await vi.advanceTimersByTimeAsync(300);
    expect(sources[0]?.stops).toBeUndefined();
    sources[0]?.onended?.();
    expect(await playing).toBe(true);
  });

  it('one given up after its whole length is stopped too', async () => {
    vi.useFakeTimers();
    const playing = playBytes(new ArrayBuffer(8));
    await vi.advanceTimersByTimeAsync(SECONDS * 1000 + 1501);
    expect(await playing).toBe(false);
    expect(sources[0]?.stops).toBe(1);
  });

  it('a stop clears what is playing, stretched or not', async () => {
    void playBytes(new ArrayBuffer(8), 0.8);
    await started(1);
    expect(playingRecording()).not.toBeNull();
    stopClip();
    expect(playingRecording()).toBeNull();
  });
});
