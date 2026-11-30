// Makes speech slower or faster without changing its pitch (the owner's choice, Nov 30, 2026). Pure: samples in,
// samples out, nothing from the browser.
//
// The method is WSOLA (overlap-add with a waveform-similarity search). The output is built from short windows of the
// input laid half over each other. To play slower the windows are taken from the input more closely spaced than they
// are laid down, so some sound is used twice; to play faster, further apart. Each window is taken from the place near
// where it should come from that best carries on the wave of the window before it, so whole turns of the voice's
// wave are repeated or dropped and the pitch stays what it was.
//
// Tuned for speech from 0.6 to 1.5 times the speed: a 25 ms window, a search of 8 ms either way.

const WINDOW_S = 0.025;
const SEARCH_S = 0.008;
// The search compares the sound at about this many samples a second (each a small average of the real ones), then
// settles the exact place on the real samples. A 6-second sentence is stretched in a few milliseconds this way.
const SEARCH_RATE = 8000;

function checkSpeed(speed: number): void {
  if (!Number.isFinite(speed) || speed <= 0) throw new RangeError(`stretch: speed must be more than 0, got ${speed}`);
}

// Something shorter than a few windows has no wave to line up: it is stretched plainly. Its pitch moves, over a
// fortieth of a second, which nobody hears.
function plain(samples: Float32Array, length: number): Float32Array {
  const out = new Float32Array(length);
  if (samples.length === 0) return out;
  const step = samples.length / length;
  for (let i = 0; i < length; i += 1) {
    const at = i * step;
    const whole = Math.floor(at);
    const part = at - whole;
    const a = samples[Math.min(whole, samples.length - 1)] ?? 0;
    const b = samples[Math.min(whole + 1, samples.length - 1)] ?? 0;
    out[i] = a + (b - a) * part;
  }
  return out;
}

// Where each window of the output is taken from in the input, chosen on `guide` (one channel, or all of them mixed).
// `guide` ends in at least a window and `reach` of zeros beyond `length`, so a window may run off the end of the sound.
function windowPlaces(guide: Float32Array, length: number, hop: number, reach: number, speed: number, frames: number, every: number): Int32Array {
  const places = new Int32Array(frames);
  // The guide at the search rate, and the running sum of its squares, so a stretch's energy is one subtraction.
  const smallLength = Math.floor(guide.length / every);
  const small = new Float32Array(smallLength);
  const energy = new Float64Array(smallLength + 1);
  for (let i = 0; i < smallLength; i += 1) {
    let sum = 0;
    const from = i * every;
    for (let j = 0; j < every; j += 1) sum += guide[from + j] ?? 0;
    const value = sum / every;
    small[i] = value;
    energy[i + 1] = (energy[i] ?? 0) + value * value;
  }
  const span = Math.max(1, Math.floor(hop / every)); // the overlap, at the search rate
  const last = length - 1; // a window never starts past the sound's last sample
  let before = 0;
  for (let k = 1; k < frames; k += 1) {
    const wanted = Math.min(Math.round(k * hop * speed), last);
    // The place that carries straight on from the window before: the one the new window should sound like.
    const carry = before + hop;
    const low = Math.max(0, wanted - reach);
    const high = Math.min(last, wanted + reach);
    const carryAt = Math.floor(carry / every);
    const offset = carry - carryAt * every; // keeps the search on the carry-on place's own grid, so it can be found exactly
    let best = Math.min(Math.max(wanted, low), high);
    const first = Math.ceil((low - offset) / every);
    const end = Math.floor((high - offset) / every);
    if (carryAt + span <= smallLength && end >= first) {
      let bestScore = -Infinity;
      // From the middle outwards, so in silence, where every place is as good, the wanted place is kept.
      const middle = Math.min(Math.max(Math.round((wanted - offset) / every), first), end);
      const steps = 2 * Math.max(middle - first, end - middle);
      for (let step = 0; step <= steps; step += 1) {
        const at = step % 2 === 1 ? middle + (step + 1) / 2 : middle - step / 2;
        // Where one side has run out, the other carries on.
        if (at < first || at > end) continue;
        if (at < 0 || at + span > smallLength) continue;
        let match = 0;
        for (let i = 0; i < span; i += 1) match += (small[carryAt + i] ?? 0) * (small[at + i] ?? 0);
        const power = (energy[at + span] ?? 0) - (energy[at] ?? 0);
        const score = match / Math.sqrt(power + 1e-9);
        if (score > bestScore + 1e-9) {
          bestScore = score;
          best = at * every + offset;
        }
      }
      // Settled to the sample on the real sound, a few samples either way.
      if (every > 1 && bestScore > 1e-6 && carry + hop <= guide.length) {
        const coarse = best;
        let fineScore = -Infinity;
        for (let shift = 0; shift < every; shift += 1) {
          for (const at of shift === 0 ? [coarse] : [coarse + shift, coarse - shift]) {
            if (at < low || at > high || at + hop > guide.length) continue;
            let match = 0;
            let power = 0;
            for (let i = 0; i < hop; i += 2) {
              const value = guide[at + i] ?? 0;
              match += (guide[carry + i] ?? 0) * value;
              power += value * value;
            }
            const score = match / Math.sqrt(power + 1e-9);
            if (score > fineScore + 1e-9) {
              fineScore = score;
              best = at;
            }
          }
        }
      }
    }
    places[k] = best;
    before = best;
  }
  return places;
}

// Several channels of one sound, stretched together: the windows are placed once, on the channels mixed, so the
// channels stay in step with each other. Every channel must be as long as the first.
export function stretchChannels(channels: readonly Float32Array[], sampleRate: number, speed: number): Float32Array[] {
  checkSpeed(speed);
  if (!Number.isFinite(sampleRate) || sampleRate <= 0) throw new RangeError(`stretch: bad sample rate ${sampleRate}`);
  if (speed === 1) return [...channels];
  const first = channels[0];
  if (!first) return [];
  const length = first.length;
  for (const channel of channels) if (channel.length !== length) throw new RangeError('stretch: channels differ in length');
  const outLength = Math.round(length / speed);
  const hop = Math.max(8, Math.round((WINDOW_S * sampleRate) / 2));
  const size = hop * 2;
  if (length < size * 2 || outLength < size) return channels.map((channel) => plain(channel, outLength));
  const reach = Math.max(1, Math.round(SEARCH_S * sampleRate));
  const every = Math.max(1, Math.floor(sampleRate / SEARCH_RATE));
  const padded = length + size + reach + every;

  const pad = (channel: Float32Array): Float32Array => {
    const copy = new Float32Array(padded);
    copy.set(channel);
    return copy;
  };
  const sources = channels.map(pad);
  let guide = sources[0] ?? new Float32Array(padded);
  if (sources.length > 1) {
    guide = new Float32Array(padded);
    for (const source of sources) for (let i = 0; i < length; i += 1) guide[i] = (guide[i] ?? 0) + (source[i] ?? 0) / sources.length;
  }

  const frames = Math.ceil(outLength / hop);
  const places = windowPlaces(guide, length, hop, reach, speed, frames, every);

  // A window that rises over its first half and falls over its second: two laid half over each other add up to 1.
  const rise = new Float32Array(hop);
  for (let i = 0; i < hop; i += 1) rise[i] = 0.5 - 0.5 * Math.cos((Math.PI * i) / hop);

  return sources.map((source) => {
    const out = new Float32Array(outLength);
    for (let k = 0; k < frames; k += 1) {
      const from = places[k] ?? 0;
      const to = k * hop;
      // The first half. The very first window does not rise: nothing lies under it.
      const firstEnd = Math.min(hop, outLength - to);
      if (k === 0) {
        for (let i = 0; i < firstEnd; i += 1) out[to + i] = source[from + i] ?? 0;
      } else {
        for (let i = 0; i < firstEnd; i += 1) out[to + i] = (out[to + i] ?? 0) + (source[from + i] ?? 0) * (rise[i] ?? 0);
      }
      const secondEnd = Math.min(size, outLength - to);
      for (let i = hop; i < secondEnd; i += 1) out[to + i] = (source[from + i] ?? 0) * (1 - (rise[i - hop] ?? 0));
    }
    return out;
  });
}

// One channel of speech at `speed` times its speed (0.7 is slower, 1.3 faster) and the same pitch. The result is
// about `samples.length / speed` long. Speed 1 gives back the very samples it was handed.
export function stretch(samples: Float32Array, sampleRate: number, speed: number): Float32Array {
  checkSpeed(speed);
  if (speed === 1) return samples;
  return stretchChannels([samples], sampleRate, speed)[0] ?? new Float32Array(0);
}
