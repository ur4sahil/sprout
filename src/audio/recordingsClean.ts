// A take, tidied on the device before it is kept (plan section 22): one channel, the silence before and after
// cut off, the loudness brought to one level, at a rate that keeps a word small. Pure functions over samples
// (-1 to 1), so they run the same in tests as on an iPad. The result is a plain WAV file, which every browser plays.

export interface Pcm {
  samples: Float32Array;
  sampleRate: number;
}

export interface CleanTake extends Pcm {
  seconds: number;
  wav: ArrayBuffer;
}

export const KEPT_RATE = 22_050; // samples a second in a kept recording: plenty for a voice
export const PEAK = 0.89; // the loudest sample of a kept recording (about -1 dB)
export const MAX_GAIN = 12; // a whisper is not turned up into hiss
export const EDGE_MS = 60; // the quiet kept before the first sound and after the last
export const FADE_MS = 8; // each end fades, so a cut never clicks
export const WINDOW_MS = 10; // loudness is judged over windows this long
export const FLOOR = 0.012; // a window quieter than this is silence whatever else is in the take
export const SHARE_OF_LOUDEST = 0.08; // and so is one below this share of the take's loudest window
export const SHORTEST_SECONDS = 0.2; // a trimmed take shorter than this (a click, a tap on the table) is not a take

// Several channels as one: their average.
export function toMono(channels: readonly Float32Array[]): Float32Array {
  const first = channels[0];
  if (!first) return new Float32Array(0);
  if (channels.length === 1) return first.slice();
  const out = new Float32Array(first.length);
  for (const channel of channels) for (let i = 0; i < out.length; i += 1) out[i] = (out[i] ?? 0) + (channel[i] ?? 0) / channels.length;
  return out;
}

// How loud each window of the take is (root mean square).
function windows(samples: Float32Array, size: number): number[] {
  const out: number[] = [];
  for (let from = 0; from < samples.length; from += size) {
    const to = Math.min(samples.length, from + size);
    let sum = 0;
    for (let i = from; i < to; i += 1) sum += (samples[i] ?? 0) ** 2;
    out.push(Math.sqrt(sum / Math.max(1, to - from)));
  }
  return out;
}

// The take without the silence before its first sound and after its last, keeping a little quiet at each end.
// A take with no sound in it comes back empty.
export function trimSilence(samples: Float32Array, sampleRate: number): Float32Array {
  const size = Math.max(1, Math.round((sampleRate * WINDOW_MS) / 1000));
  const loud = windows(samples, size);
  const threshold = Math.max(FLOOR, Math.max(0, ...loud) * SHARE_OF_LOUDEST);
  const first = loud.findIndex((level) => level > threshold);
  if (first === -1) return new Float32Array(0);
  let last = first;
  for (let i = loud.length - 1; i > first; i -= 1) {
    if ((loud[i] ?? 0) > threshold) {
      last = i;
      break;
    }
  }
  const edge = Math.round((sampleRate * EDGE_MS) / 1000);
  return samples.slice(Math.max(0, first * size - edge), Math.min(samples.length, (last + 1) * size + edge));
}

// The take with its loudest sample at PEAK, so every recording plays at about the same level. Silence is left as it is.
export function normalise(samples: Float32Array): Float32Array {
  let peak = 0;
  for (const sample of samples) peak = Math.max(peak, Math.abs(sample));
  if (peak === 0) return samples.slice();
  const gain = Math.min(MAX_GAIN, PEAK / peak);
  return samples.map((sample) => Math.max(-1, Math.min(1, sample * gain)));
}

// A short fade in and out.
export function fadeEdges(samples: Float32Array, sampleRate: number): Float32Array {
  const out = samples.slice();
  const length = Math.min(Math.floor(out.length / 2), Math.round((sampleRate * FADE_MS) / 1000));
  for (let i = 0; i < length; i += 1) {
    const share = i / length;
    out[i] = (out[i] ?? 0) * share;
    out[out.length - 1 - i] = (out[out.length - 1 - i] ?? 0) * share;
  }
  return out;
}

// The take at another rate. Going down, neighbouring samples are averaged first, so high sounds do not fold back.
export function resample(samples: Float32Array, from: number, to: number): Float32Array {
  if (from === to || samples.length === 0) return samples.slice();
  const width = Math.max(1, Math.round(from / to));
  let source = samples;
  if (width > 1) {
    source = new Float32Array(samples.length);
    let sum = 0;
    for (let i = 0; i < samples.length; i += 1) {
      sum += samples[i] ?? 0;
      if (i >= width) sum -= samples[i - width] ?? 0;
      source[i] = sum / Math.min(i + 1, width);
    }
  }
  const out = new Float32Array(Math.max(1, Math.round((samples.length * to) / from)));
  for (let i = 0; i < out.length; i += 1) {
    const at = (i * from) / to;
    const left = Math.floor(at);
    const a = source[left] ?? 0;
    const b = source[Math.min(source.length - 1, left + 1)] ?? a;
    out[i] = a + (b - a) * (at - left);
  }
  return out;
}

// One channel of 16-bit samples as a WAV file.
export function encodeWav(samples: Float32Array, sampleRate: number): ArrayBuffer {
  const bytes = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(bytes);
  const text = (at: number, value: string): void => {
    for (let i = 0; i < value.length; i += 1) view.setUint8(at + i, value.charCodeAt(i));
  };
  text(0, 'RIFF');
  view.setUint32(4, 36 + samples.length * 2, true);
  text(8, 'WAVE');
  text(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // plain samples
  view.setUint16(22, 1, true); // one channel
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  text(36, 'data');
  view.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i += 1) {
    const sample = Math.max(-1, Math.min(1, samples[i] ?? 0));
    view.setInt16(44 + i * 2, Math.round(sample < 0 ? sample * 0x8000 : sample * 0x7fff), true);
  }
  return bytes;
}

// A take made ready to keep or to play back: trimmed, at the kept rate, at one loudness, as samples and as a WAV
// file. Null when there is no sound in it worth keeping (silence, or a click).
export function cleanTake(take: Pcm): CleanTake | null {
  if (take.sampleRate <= 0) return null;
  const trimmed = trimSilence(take.samples, take.sampleRate);
  const samples = fadeEdges(normalise(resample(trimmed, take.sampleRate, KEPT_RATE)), KEPT_RATE);
  const seconds = samples.length / KEPT_RATE;
  if (seconds < SHORTEST_SECONDS) return null;
  return { samples, sampleRate: KEPT_RATE, seconds, wav: encodeWav(samples, KEPT_RATE) };
}

export function toBase64(body: ArrayBuffer): string {
  const bytes = new Uint8Array(body);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}
