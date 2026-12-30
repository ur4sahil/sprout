import { logError } from '../lib/errorLog';
import { openRepo } from '../storage/index';
import { startPlaying, stopPlaying } from './playing';
import { audioContext } from './sfx';
import { stretchChannels } from './stretch';

// Plays the recorded voice. The old voice pack (letter names, numbers and praise made on a Mac in its
// Samantha voice) is gone (the owner's choice, Nov 17, 2026): everything is said in the recorded voice.

// A sentence said slower or faster keeps its pitch (the owner's choice, Nov 30, 2026): it is stretched (stretch.ts)
// into a new buffer that plays at the ordinary rate. The last few are remembered, in memory only, by the bytes they
// were made from and the speed, so hearing a sentence again costs nothing.
const STRETCHED_KEPT = 4;
let stretched: { bytes: ArrayBuffer; speed: number; ctx: AudioContext; buffer: AudioBuffer }[] = [];

function atSpeed(ctx: AudioContext, bytes: ArrayBuffer, buffer: AudioBuffer, speed: number): AudioBuffer {
  // Sounds made on a context that has been replaced (after a video) are of no more use.
  stretched = stretched.filter((kept) => kept.ctx === ctx);
  const found = stretched.find((kept) => kept.bytes === bytes && kept.speed === speed && kept.ctx === ctx);
  if (found) return found.buffer;
  const channels: Float32Array[] = [];
  for (let channel = 0; channel < buffer.numberOfChannels; channel += 1) channels.push(buffer.getChannelData(channel));
  const made = stretchChannels(channels, buffer.sampleRate, speed);
  const length = made[0]?.length ?? 0;
  if (length === 0) throw new Error('A recording with no sound in it cannot be stretched.');
  const out = ctx.createBuffer(made.length, length, buffer.sampleRate);
  made.forEach((samples, channel) => out.getChannelData(channel).set(samples));
  stretched = [{ bytes, speed, ctx, buffer: out }, ...stretched].slice(0, STRETCHED_KEPT);
  return out;
}

// Goes up at every stop. A recording still being decoded when the stop comes is not wanted any more: it must not
// start afterwards, over whatever is said next, where nothing could stop it.
let stops = 0;
// A recording that has not begun to move by now, because the iPad has the sound asleep, is given up.
const START_LIMIT_MS = 500;

// Plays audio the app was just handed (a recorded sentence). `speed` 1 is as recorded; any other speed is the same
// voice at the same pitch, slower or faster.
// Resolves true when it has finished, false if it could not play.
export async function playBytes(bytes: ArrayBuffer, speed = 1): Promise<boolean> {
  const ctx = audioContext();
  if (!ctx) return false;
  const wanted = stops;
  try {
    const decoded = await ctx.decodeAudioData(bytes.slice(0));
    if (wanted !== stops) return false;
    // The sound was started afresh meanwhile (renewAudioContext): this one is played on the new context.
    if (ctx !== audioContext()) return await playBytes(bytes, speed);
    // What plays, and the rate it plays at. If the stretch cannot be made, the old way still speaks: the recording
    // played faster or slower, its pitch moving with it. Never silence.
    let buffer = decoded;
    let playbackRate = speed;
    if (speed !== 1) {
      try {
        buffer = atSpeed(ctx, bytes, decoded, speed);
        playbackRate = 1;
      } catch (error) {
        logError(error);
      }
    }
    return await new Promise<boolean>((resolve) => {
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.playbackRate.value = playbackRate;
      source.connect(ctx.destination);
      // Marked as playing from the moment it starts, for the friend's mouth (playing.ts).
      let over = (): void => undefined;
      const startedAt = ctx.currentTime;
      // Given up: it is stopped too, or it would play from its beginning, over other speech, once the sound wakes.
      const abandon = (): void => {
        clearTimeout(giveUp);
        clearTimeout(asleep);
        source.onended = null;
        try {
          source.stop();
          source.disconnect();
        } catch {
          // It never started.
        }
        if (active === source) active = null;
        over();
        resolve(false);
      };
      const giveUp = setTimeout(abandon, Math.ceil((buffer.duration / playbackRate) * 1000) + 1500);
      const asleep = setTimeout(() => {
        if ((ctx.state as string) !== 'running' && ctx.currentTime === startedAt) abandon();
      }, START_LIMIT_MS);
      source.onended = () => {
        clearTimeout(giveUp);
        clearTimeout(asleep);
        over();
        resolve(true);
      };
      active = source;
      source.start();
      // `speed` is how fast the RECORDING goes by, whichever way it is played: a second of sound heard is `speed`
      // seconds of the recording, so the mouth's timing (in seconds of the recording) stays in step at every speed.
      over = startPlaying({ bytes, clock: ctx, startedAt, speed, node: source });
    });
  } catch (error) {
    logError(error);
    return false;
  }
}

let active: AudioBufferSourceNode | null = null;

export function stopClip(): void {
  stops += 1;
  try {
    active?.stop();
  } catch {
    // It had already finished.
  }
  active = null;
  stopPlaying();
}

// The old voice pack's clips are no longer used. Removes any this device still holds, to free the space.
export async function removeOldClips(): Promise<void> {
  try {
    const { repo } = await openRepo();
    for (const key of await repo.listClipKeys()) await repo.deleteClip(key);
  } catch (error) {
    logError(error);
  }
}

// For tests.
export function resetClips(): void {
  active = null;
  stretched = [];
  stopPlaying();
}
