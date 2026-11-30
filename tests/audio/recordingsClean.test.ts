import { describe, expect, it } from 'vitest';
import { EDGE_MS, KEPT_RATE, MAX_GAIN, PEAK, cleanTake, encodeWav, fadeEdges, normalise, resample, toBase64, toMono, trimSilence } from '../../src/audio/recordingsClean';

// A take is tidied on the device before it is kept: one channel, silence cut from both ends, one loudness, a small
// file. Pure functions over samples.

const RATE = 48_000;
const silence = (seconds: number, rate = RATE): number[] => new Array<number>(Math.round(seconds * rate)).fill(0);
const tone = (seconds: number, level: number, rate = RATE, hz = 220): number[] => Array.from({ length: Math.round(seconds * rate) }, (_, i) => Math.sin((2 * Math.PI * hz * i) / rate) * level);
const noise = (seconds: number, level: number, rate = RATE): number[] => Array.from({ length: Math.round(seconds * rate) }, (_, i) => (((i * 7919) % 200) / 100 - 1) * level);
const peak = (samples: Float32Array): number => samples.reduce((most, sample) => Math.max(most, Math.abs(sample)), 0);

describe('one channel', () => {
  it('averages the channels, and leaves a single one as it is', () => {
    expect([...toMono([Float32Array.from([1, 0, -1]), Float32Array.from([0, 0, 1])])]).toEqual([0.5, 0, 0]);
    const one = Float32Array.from([0.25, -0.5]);
    expect([...toMono([one])]).toEqual([0.25, -0.5]);
    expect(toMono([one])).not.toBe(one);
    expect(toMono([])).toHaveLength(0);
  });
});

describe('trimming silence', () => {
  it('cuts the quiet before the first sound and after the last, keeping a little at each end', () => {
    const take = Float32Array.from([...silence(0.8), ...tone(0.5, 0.4), ...silence(1.2)]);
    const trimmed = trimSilence(take, RATE);
    const seconds = trimmed.length / RATE;
    expect(seconds).toBeGreaterThanOrEqual(0.5);
    expect(seconds).toBeLessThanOrEqual(0.5 + (2 * EDGE_MS) / 1000 + 0.03);
    // The sound itself is all there.
    expect(peak(trimmed)).toBeCloseTo(0.4, 2);
  });

  it('keeps a pause inside the take: a word said in two beats stays whole', () => {
    const take = Float32Array.from([...silence(0.3), ...tone(0.2, 0.5), ...silence(0.25), ...tone(0.2, 0.5), ...silence(0.4)]);
    const seconds = trimSilence(take, RATE).length / RATE;
    expect(seconds).toBeGreaterThanOrEqual(0.65);
    expect(seconds).toBeLessThanOrEqual(0.65 + 0.16);
  });

  it('treats a steady hiss under the voice as silence', () => {
    const hiss = noise(0.4, 0.004);
    const take = Float32Array.from([...noise(0.5, 0.004), ...tone(0.4, 0.5).map((sample, i) => sample + (hiss[i] ?? 0)), ...noise(0.7, 0.004)]);
    const seconds = trimSilence(take, RATE).length / RATE;
    expect(seconds).toBeLessThan(0.6);
    expect(seconds).toBeGreaterThanOrEqual(0.4);
  });

  it('gives nothing back for a take with no sound in it', () => {
    expect(trimSilence(Float32Array.from(silence(1)), RATE)).toHaveLength(0);
    expect(trimSilence(Float32Array.from(noise(1, 0.003)), RATE)).toHaveLength(0);
    expect(trimSilence(new Float32Array(0), RATE)).toHaveLength(0);
  });

  it('leaves a take that is sound from end to end alone', () => {
    const take = Float32Array.from(tone(0.3, 0.6));
    expect(trimSilence(take, RATE)).toHaveLength(take.length);
  });
});

describe('one loudness', () => {
  it('brings a quiet take and a loud take to the same peak', () => {
    expect(peak(normalise(Float32Array.from(tone(0.2, 0.1))))).toBeCloseTo(PEAK, 2);
    expect(peak(normalise(Float32Array.from(tone(0.2, 1))))).toBeCloseTo(PEAK, 2);
  });

  it('never turns a whisper up into hiss, never clips, and leaves silence silent', () => {
    expect(peak(normalise(Float32Array.from(tone(0.2, 0.001))))).toBeCloseTo(0.001 * MAX_GAIN, 4);
    expect(peak(normalise(Float32Array.from([0, 2, -3])))).toBeLessThanOrEqual(1);
    expect([...normalise(new Float32Array(4))]).toEqual([0, 0, 0, 0]);
  });

  it('keeps the shape of the sound: every sample is scaled by the same amount', () => {
    const before = Float32Array.from([0.1, -0.2, 0.05]);
    const after = normalise(before);
    const gain = (after[0] ?? 0) / 0.1;
    expect((after[1] ?? 0) / -0.2).toBeCloseTo(gain, 5);
    expect((after[2] ?? 0) / 0.05).toBeCloseTo(gain, 5);
    expect([...before]).toEqual([Math.fround(0.1), Math.fround(-0.2), Math.fround(0.05)]);
  });
});

describe('the kept file', () => {
  it('is at the kept rate, as long as the take was', () => {
    const down = resample(Float32Array.from(tone(1, 0.5)), RATE, KEPT_RATE);
    expect(down).toHaveLength(KEPT_RATE);
    expect(peak(down)).toBeGreaterThan(0.45);
    expect(resample(Float32Array.from([1, 2, 3]), 8000, 8000)).toEqual(Float32Array.from([1, 2, 3]));
    // A take recorded at a lower rate is brought up, not dropped.
    expect(resample(Float32Array.from(tone(1, 0.5, 16_000)), 16_000, KEPT_RATE)).toHaveLength(KEPT_RATE);
  });

  it('fades in and out, so a cut never clicks', () => {
    const faded = fadeEdges(Float32Array.from(new Array<number>(4000).fill(0.5)), KEPT_RATE);
    expect(faded[0]).toBe(0);
    expect(faded[faded.length - 1]).toBe(0);
    expect(faded[2000]).toBe(0.5);
  });

  it('is a WAV file of one channel of 16-bit samples', () => {
    const wav = new DataView(encodeWav(Float32Array.from([0, 1, -1, 0.5]), KEPT_RATE));
    const text = (at: number): string => String.fromCharCode(wav.getUint8(at), wav.getUint8(at + 1), wav.getUint8(at + 2), wav.getUint8(at + 3));
    expect([text(0), text(8), text(12), text(36)]).toEqual(['RIFF', 'WAVE', 'fmt ', 'data']);
    expect(wav.getUint32(4, true)).toBe(wav.byteLength - 8);
    expect(wav.getUint16(22, true)).toBe(1);
    expect(wav.getUint32(24, true)).toBe(KEPT_RATE);
    expect(wav.getUint16(34, true)).toBe(16);
    expect(wav.getUint32(40, true)).toBe(8);
    expect([wav.getInt16(44, true), wav.getInt16(46, true), wav.getInt16(48, true), wav.getInt16(50, true)]).toEqual([0, 32767, -32768, 16384]);
  });

  it('is written as base64 for the upload', () => {
    expect(toBase64(Uint8Array.from([72, 105]).buffer)).toBe('SGk=');
    expect(atob(toBase64(new Uint8Array(100_000).fill(65).buffer))).toHaveLength(100_000);
  });
});

describe('a whole take', () => {
  it('comes out trimmed, at one loudness and small', () => {
    const cleaned = cleanTake({ samples: Float32Array.from([...silence(1), ...tone(0.6, 0.08), ...silence(2)]), sampleRate: RATE });
    expect(cleaned).not.toBeNull();
    if (!cleaned) return;
    expect(cleaned.sampleRate).toBe(KEPT_RATE);
    expect(cleaned.seconds).toBeGreaterThan(0.55);
    expect(cleaned.seconds).toBeLessThan(0.8);
    expect(peak(cleaned.samples)).toBeGreaterThan(0.8);
    expect(cleaned.wav.byteLength).toBe(44 + cleaned.samples.length * 2);
    // A word is tens of kilobytes: far under the server's cap, even at the page's six-second limit.
    expect(cleaned.wav.byteLength).toBeLessThan(40_000);
    expect(44 + 6 * KEPT_RATE * 2 + Math.ceil((2 * EDGE_MS * KEPT_RATE) / 1000) * 2).toBeLessThan(300 * 1024);
  });

  it('is nothing at all when there was no sound, or only a click', () => {
    expect(cleanTake({ samples: Float32Array.from(silence(2)), sampleRate: RATE })).toBeNull();
    expect(cleanTake({ samples: new Float32Array(0), sampleRate: RATE })).toBeNull();
    expect(cleanTake({ samples: Float32Array.from([...silence(0.5), ...tone(0.02, 0.9, RATE, 2000), ...silence(0.5)]), sampleRate: RATE })).toBeNull();
    expect(cleanTake({ samples: Float32Array.from(tone(1, 0.5)), sampleRate: 0 })).toBeNull();
  });
});
