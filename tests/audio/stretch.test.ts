import { describe, expect, it } from 'vitest';
import { stretch, stretchChannels } from '../../src/audio/stretch';

const RATE = 48_000; // what an iPad's audio runs at: the most samples a sentence can have

function sine(hz: number, seconds: number, rate = RATE, level = 0.5): Float32Array {
  const out = new Float32Array(Math.round(seconds * rate));
  for (let i = 0; i < out.length; i += 1) out[i] = level * Math.sin((2 * Math.PI * hz * i) / rate);
  return out;
}

// Something like a voice: a 140 Hz buzz with overtones, in bursts like syllables with silence between them.
function voiceLike(seconds: number, rate = RATE): Float32Array {
  const out = new Float32Array(Math.round(seconds * rate));
  for (let i = 0; i < out.length; i += 1) {
    const t = i / rate;
    const syllable = Math.max(0, Math.sin(2 * Math.PI * 3 * t)); // three bursts a second
    const pitch = 140 + 20 * Math.sin(2 * Math.PI * 0.7 * t);
    let value = 0;
    for (let h = 1; h <= 6; h += 1) value += Math.sin(2 * Math.PI * pitch * h * t) / h;
    out[i] = 0.3 * syllable * value;
  }
  return out;
}

// The pitch, by counting the times the wave crosses zero going up, over its middle (clear of both ends).
function frequency(samples: Float32Array, rate = RATE): number {
  const from = Math.floor(samples.length * 0.1);
  const to = Math.floor(samples.length * 0.9);
  let firstAt = -1;
  let lastAt = -1;
  let count = 0;
  for (let i = from + 1; i < to; i += 1) {
    const a = samples[i - 1] ?? 0;
    const b = samples[i] ?? 0;
    if (a < 0 && b >= 0) {
      const at = i - 1 + -a / (b - a);
      if (firstAt < 0) firstAt = at;
      else count += 1;
      lastAt = at;
    }
  }
  return (count * rate) / (lastAt - firstAt);
}

function biggestJump(samples: Float32Array): number {
  let most = 0;
  for (let i = 1; i < samples.length; i += 1) most = Math.max(most, Math.abs((samples[i] ?? 0) - (samples[i - 1] ?? 0)));
  return most;
}

function rms(samples: Float32Array, from: number, to: number): number {
  let sum = 0;
  for (let i = from; i < to; i += 1) sum += (samples[i] ?? 0) ** 2;
  return Math.sqrt(sum / Math.max(1, to - from));
}

// What changing the playback rate does: the same wave read faster or slower, so the pitch moves with the speed.
function resampled(samples: Float32Array, speed: number): Float32Array {
  const out = new Float32Array(Math.round(samples.length / speed));
  for (let i = 0; i < out.length; i += 1) out[i] = samples[Math.min(samples.length - 1, Math.round(i * speed))] ?? 0;
  return out;
}

const SPEEDS = [0.6, 0.71, 0.82, 1.18, 1.35, 1.5];

describe('stretch: speech slower or faster at the same pitch', () => {
  it('gives back the very samples at speed 1', () => {
    const input = sine(200, 0.5);
    expect(stretch(input, RATE, 1)).toBe(input);
    const [left, right] = stretchChannels([input, input], RATE, 1);
    expect(left).toBe(input);
    expect(right).toBe(input);
  });

  it.each(SPEEDS)('is as long as the input divided by the speed, at %s times', (speed) => {
    for (const rate of [22_050, 44_100, 48_000]) {
      const input = voiceLike(2, rate);
      const out = stretch(input, rate, speed);
      expect(Math.abs(out.length - input.length / speed) / (input.length / speed)).toBeLessThan(0.02);
    }
  });

  it.each([0.7, 1.3, 0.6, 1.5])('keeps a 200 Hz tone at 200 Hz at %s times, where a changed playback rate would not', (speed) => {
    const input = sine(200, 2);
    expect(frequency(input)).toBeCloseTo(200, 0);
    const out = stretch(input, RATE, speed);
    expect(Math.abs(frequency(out) - 200) / 200).toBeLessThan(0.02);
    // The old way moves the pitch with the speed: 140 Hz at 0.7 times, 260 Hz at 1.3 times.
    expect(Math.abs(frequency(resampled(input, speed)) - 200 * speed) / (200 * speed)).toBeLessThan(0.02);
    expect(Math.abs(frequency(resampled(input, speed)) - 200) / 200).toBeGreaterThan(0.2);
  });

  it.each([22_050, 24_000, 44_100, 48_000])('keeps the pitch at a sample rate of %s', (rate) => {
    for (const speed of [0.71, 1.35]) {
      const out = stretch(sine(200, 1.5, rate), rate, speed);
      expect(Math.abs(frequency(out, rate) - 200) / 200).toBeLessThan(0.02);
    }
  });

  it.each(SPEEDS)('makes no clicks at %s times: no jump from one sample to the next far above the smooth input\'s own', (speed) => {
    for (const hz of [110, 200, 317]) {
      const input = sine(hz, 1.5);
      const out = stretch(input, RATE, speed);
      expect(biggestJump(out)).toBeLessThan(biggestJump(input) * 1.5);
    }
    const voice = voiceLike(2);
    expect(biggestJump(stretch(voice, RATE, speed))).toBeLessThan(biggestJump(voice) * 1.5);
  });

  it.each(SPEEDS)('keeps a steady tone as loud as it was at %s times (the windows line up, they do not cancel)', (speed) => {
    const input = sine(200, 2);
    const out = stretch(input, RATE, speed);
    const whole = rms(input, 0, input.length);
    // Checked in twentieths of a second, so one badly joined window would show.
    const piece = RATE / 20;
    for (let from = 0; from + piece <= out.length - piece; from += piece) {
      const level = rms(out, from, from + piece);
      expect(level).toBeGreaterThan(whole * 0.9);
      expect(level).toBeLessThan(whole * 1.1);
    }
  });

  it('keeps silence silent, and the quiet between words quiet', () => {
    for (const speed of SPEEDS) {
      const out = stretch(new Float32Array(RATE), RATE, speed);
      expect(out.every((value) => value === 0)).toBe(true);
    }
    // Half a second of tone, a second of nothing, half a second of tone: the middle of the gap stays empty.
    const input = new Float32Array(RATE * 2);
    input.set(sine(200, 0.5), 0);
    input.set(sine(200, 0.5), RATE * 1.5);
    const out = stretch(input, RATE, 0.71);
    const middle = Math.round(out.length / 2);
    expect(rms(out, middle - RATE / 4, middle + RATE / 4)).toBe(0);
    expect(rms(out, 0, RATE / 4)).toBeGreaterThan(0.3);
  });

  it('keeps the sound in its place: what is at a moment of the output was at that moment times the speed in the input', () => {
    // A burst of tone from 1.0 s to 1.2 s of the recording.
    const input = new Float32Array(RATE * 3);
    input.set(sine(300, 0.2), RATE);
    for (const speed of [0.71, 1.35]) {
      const out = stretch(input, RATE, speed);
      let firstLoud = -1;
      let lastLoud = -1;
      for (let i = 0; i < out.length; i += 1) {
        if (Math.abs(out[i] ?? 0) > 0.25) {
          if (firstLoud < 0) firstLoud = i;
          lastLoud = i;
        }
      }
      // Within 20 ms of the recording: a mouth shape lasts longer than that.
      expect(Math.abs((firstLoud / RATE) * speed - 1.0)).toBeLessThan(0.02);
      expect(Math.abs((lastLoud / RATE) * speed - 1.2)).toBeLessThan(0.02);
    }
  });

  it('copes with nothing, one sample and anything shorter than a window', () => {
    expect(stretch(new Float32Array(0), RATE, 0.7).length).toBe(0);
    expect(Array.from(stretch(new Float32Array([0.5]), RATE, 0.5))).toEqual([0.5, 0.5]);
    for (const length of [2, 10, 100, 600, 1199, 1200, 2399, 2400, 2401, 5000]) {
      for (const speed of [0.6, 0.82, 1.18, 1.5]) {
        const input = sine(200, length / RATE);
        const out = stretch(input, RATE, speed);
        expect(out.length).toBe(Math.round(input.length / speed));
        expect(out.every((value) => Number.isFinite(value) && Math.abs(value) <= 0.6)).toBe(true);
      }
    }
  });

  it('refuses a speed that is not a speed', () => {
    const input = sine(200, 0.1);
    for (const speed of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) expect(() => stretch(input, RATE, speed)).toThrow(RangeError);
    expect(() => stretch(input, 0, 0.7)).toThrow(RangeError);
  });

  it('does not change what it was handed', () => {
    const input = voiceLike(1);
    const copy = input.slice();
    stretch(input, RATE, 0.71);
    expect(input).toEqual(copy);
  });

  it('stretches two channels in step with each other', () => {
    const left = voiceLike(1.5);
    const right = left.map((value) => value * 0.5);
    const [outLeft, outRight] = stretchChannels([left, right], RATE, 0.82);
    expect(outLeft?.length).toBe(outRight?.length);
    for (let i = 0; i < (outLeft?.length ?? 0); i += 997) expect(outRight?.[i] ?? 0).toBeCloseTo((outLeft?.[i] ?? 0) * 0.5, 5);
    expect(() => stretchChannels([left, new Float32Array(10)], RATE, 0.82)).toThrow(RangeError);
  });

  it('stretches a 6-second sentence fast enough that a child never waits for it', () => {
    const input = voiceLike(6);
    stretch(input, RATE, 0.82); // once to warm up, as the app is by its second sentence
    const times: number[] = [];
    for (const speed of [0.71, 0.82, 1.18, 1.35, 0.71]) {
      const before = performance.now();
      stretch(input, RATE, speed);
      times.push(performance.now() - before);
    }
    console.info(`stretch: a 6-second sentence at 48 kHz took ${times.map((ms) => ms.toFixed(1)).join(', ')} ms`);
    // The bound is generous because the tests share the machine; the quickest run is the fair measure.
    expect(Math.min(...times)).toBeLessThan(50);
    expect(Math.max(...times)).toBeLessThan(400);
  });
});
