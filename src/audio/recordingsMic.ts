import { audioContext, setMicInUse, unlockAudio } from './context';
import type { Pcm } from './recordingsClean';
import { toMono } from './recordingsClean';

// The microphone (plan section 22): the grown-ups' recording page and the child's record-and-compare both take
// sound through this one door. A take comes back as plain samples; nothing here keeps or sends anything.
// Tests swap the whole microphone for a stand-in with setMicForTests.

// Why a take could not be made: the microphone was refused, this device has none the app can use, or it broke.
export type MicProblem = 'refused' | 'unsupported' | 'failed';

export class MicError extends Error {
  problem: MicProblem;
  constructor(problem: MicProblem) {
    super(`The microphone could not be used: ${problem}`);
    this.name = 'MicError';
    this.problem = problem;
  }
}

export interface LiveTake {
  mimeType: string; // what the browser is recording as ('' when it chose by itself)
  stop(): Promise<Pcm>; // ends the take and gives its sound
  cancel(): void; // ends the take and throws its sound away
}

export interface Mic {
  // Asks for the microphone and starts recording at once. Throws a MicError.
  start(): Promise<LiveTake>;
}

// The recording format this browser can make, Safari's first: audio/mp4 (AAC) on an iPad, audio/webm (Opus)
// elsewhere, and '' to let a browser that names neither choose. The app decodes the take straight away, so the
// format never leaves the device.
export const MIME_CHOICES: readonly string[] = ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm'];
export function pickMimeType(supports: (type: string) => boolean): string {
  return MIME_CHOICES.find((type) => supports(type)) ?? '';
}

// The iPad plays Sprout's sound as media ('playback', context.ts), and in that mode it hands the app no
// microphone. While a take is made the session is 'play-and-record'; afterwards it goes back.
function audioSession(type: 'playback' | 'play-and-record'): void {
  setMicInUse(type === 'play-and-record');
  const session = (navigator as unknown as { audioSession?: { type: string } }).audioSession;
  if (!session) return;
  try {
    session.type = type;
  } catch {
    // Left as the device chose.
  }
}

const REFUSED = new Set(['NotAllowedError', 'SecurityError', 'PermissionDeniedError']);
const MISSING = new Set(['NotFoundError', 'DevicesNotFoundError', 'OverconstrainedError']);

async function decode(blob: Blob): Promise<Pcm> {
  const ctx = audioContext();
  if (!ctx) throw new MicError('unsupported');
  try {
    const buffer = await ctx.decodeAudioData(await blob.arrayBuffer());
    return { samples: toMono(Array.from({ length: buffer.numberOfChannels }, (_, n) => buffer.getChannelData(n))), sampleRate: buffer.sampleRate };
  } catch {
    throw new MicError('failed');
  }
}

const WAKE_LIMIT_MS = 500;

export function browserMic(): Mic {
  return {
    async start() {
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') throw new MicError('unsupported');
      // An iPad in the middle of a call or Siri may never answer: the take does not wait for it.
      await Promise.race([unlockAudio(), new Promise<void>((resolve) => setTimeout(resolve, WAKE_LIMIT_MS))]);
      audioSession('play-and-record');
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      } catch (error) {
        audioSession('playback');
        const name = error instanceof Error ? error.name : '';
        throw new MicError(REFUSED.has(name) ? 'refused' : MISSING.has(name) ? 'unsupported' : 'failed');
      }
      // The microphone is let go as soon as the take ends, so the iPad's orange dot goes out.
      const release = (): void => {
        for (const track of stream.getTracks()) track.stop();
        audioSession('playback');
      };
      const mimeType = pickMimeType((type) => MediaRecorder.isTypeSupported(type));
      let recorder: MediaRecorder;
      try {
        recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      } catch {
        release();
        throw new MicError('unsupported');
      }
      const chunks: Blob[] = [];
      let ended = false;
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunks.push(event.data);
      };
      const finished = new Promise<void>((resolve, reject) => {
        recorder.onstop = () => resolve();
        recorder.onerror = () => reject(new MicError('failed'));
      });
      try {
        recorder.start();
      } catch {
        release();
        throw new MicError('failed');
      }
      const end = (): void => {
        if (ended) return;
        ended = true;
        try {
          if (recorder.state !== 'inactive') recorder.stop();
        } catch {
          // It had already stopped.
        }
      };
      return {
        mimeType: recorder.mimeType || mimeType,
        async stop() {
          end();
          try {
            await finished;
          } finally {
            release();
          }
          if (chunks.length === 0) throw new MicError('failed');
          return await decode(new Blob(chunks, { type: recorder.mimeType || mimeType || 'audio/mp4' }));
        },
        cancel() {
          end();
          finished.catch(() => undefined);
          release();
          chunks.length = 0;
        },
      };
    },
  };
}

let current: Mic | null = null;

// The microphone in use: the browser's, unless a test has put its own in.
export function mic(): Mic {
  current ??= browserMic();
  return current;
}

export function setMicForTests(next: Mic | null): void {
  current = next;
}
