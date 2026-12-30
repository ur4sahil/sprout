import { logError } from '../lib/errorLog';
import { playingRecording } from './playing';

// The one WebAudio context every sound uses.

type AudioContextClass = typeof AudioContext;

let context: AudioContext | null = null;
let failureLogged = false; // a device that cannot make one is asked at every sound: it is logged once

function contextClass(): AudioContextClass | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as { AudioContext?: AudioContextClass; webkitAudioContext?: AudioContextClass };
  return w.AudioContext ?? w.webkitAudioContext ?? null;
}

// The shared audio context, or null where WebAudio does not exist. Never throws.
export function audioContext(): AudioContext | null {
  if (context) return context;
  const Class = contextClass();
  if (!Class) return null;
  try {
    context = new Class();
    failureLogged = false;
  } catch (error) {
    context = null;
    if (!failureLogged) logError(error);
    failureLogged = true;
  }
  return context;
}

// Must be called inside a tap, or sound stays silent on an iPad. An iPad stops the context again when the
// screen locks, the app goes to the background or a call comes in ("suspended", or Safari's own
// "interrupted"), so any state but running is resumed. `wakeAudioOnTaps` calls this on every tap.
export async function unlockAudio(): Promise<void> {
  const ctx = audioContext();
  if (!ctx || (ctx.state as string) === 'running' || ctx.state === 'closed') return;
  try {
    await ctx.resume();
  } catch {
    // Sound effects stay off. The app carries on.
  }
}

// The device's own voice (the stand-in when a recording cannot come) also needs its first word inside a tap
// on an iPad. A silent, empty word is said once, on the first tap.
let speechPrimed = false;
function primeSpeech(): void {
  if (speechPrimed || typeof window === 'undefined' || !('speechSynthesis' in window) || typeof SpeechSynthesisUtterance === 'undefined') return;
  speechPrimed = true;
  try {
    const word = new SpeechSynthesisUtterance('');
    word.volume = 0;
    window.speechSynthesis.speak(word);
  } catch {
    // The device voice stays as it is.
  }
}

// Tells the iPad that Sprout plays sound the child is meant to hear, so the silent switch and the Control
// Centre's silent mode do not mute it (Safari 17 and later; elsewhere there is no such setting).
function playAsMedia(): void {
  const session = (navigator as unknown as { audioSession?: { type: string } }).audioSession;
  if (!session) return;
  try {
    session.type = 'playback';
  } catch {
    // Left as the device chose.
  }
}

// Leaving the app, a call, Siri or the microphone can leave the iPad's sound as a video does (renewAudioContext):
// "running", and silent. Nothing says so, so after any of them the sound is started afresh at the next tap (the
// owner's choice, Dec 30, 2026). Only ever inside a tap: a context made outside one stays asleep.
let doubtful = false;
let micOn = false;

// recordingsMic.ts says when a take begins and ends.
export function setMicInUse(value: boolean): void {
  if (micOn && !value) doubtful = true;
  micOn = value;
}

function leftTheApp(): void {
  if (document.visibilityState === 'hidden' && context) doubtful = true;
}

// A finger's pointerdown is not yet a tap to Safari (its touchend is), so the new context waits for that. Never while
// a recording is playing, which it would cut off (a later tap does it), or while the microphone is in use.
function freshenIfDoubtful(event: Event): void {
  const kind = (event as { pointerType?: string }).pointerType;
  if (!doubtful || micOn || kind === 'touch' || kind === 'pen' || playingRecording() !== null) return;
  renewAudioContext();
}

const TAP_EVENTS = ['pointerdown', 'touchend', 'keydown'] as const;
let waking: ((event: Event) => void) | null = null;

// Wakes the sound on every tap anywhere in the app, so sound comes back by itself after the iPad sleeps
// or the app is left, without a trip to the start screen. Listens in the capture phase, so no screen can
// stop it. Safe to call more than once. Returns a function that stops listening (for tests).
export function wakeAudioOnTaps(): () => void {
  if (typeof document === 'undefined') return () => undefined;
  playAsMedia();
  if (!waking) {
    waking = (event) => {
      primeSpeech();
      freshenIfDoubtful(event);
      void unlockAudio();
    };
    for (const name of TAP_EVENTS) document.addEventListener(name, waking, { capture: true, passive: true });
    document.addEventListener('visibilitychange', leftTheApp);
  }
  const listener = waking;
  return () => {
    for (const name of TAP_EVENTS) document.removeEventListener(name, listener, { capture: true });
    if (waking !== listener) return;
    waking = null;
    document.removeEventListener('visibilitychange', leftTheApp);
  };
}

// After a video, the iPad hands the sound to YouTube's player, and Sprout's context still says "running" but plays
// nothing until the app is closed and opened again (Dec 29, 2026). So when a video closes the old context is closed
// and dropped, and a new one is made and woken at once: inside the Close tap it starts straight away, otherwise at the
// next tap (`wakeAudioOnTaps`). Everything else asks `audioContext()` for each sound, so it uses the new one; the
// music notices the change and starts its loop again on the new context.
export function renewAudioContext(): void {
  const old = context;
  context = null;
  doubtful = false;
  if (old && old.state !== 'closed') {
    try {
      // Safari allows only a few contexts at once, so one that will not close is worth knowing about.
      void old.close().catch(logError);
    } catch (error) {
      logError(error);
    }
  }
  playAsMedia();
  void unlockAudio();
}

// For tests.
export function resetAudioContext(): void {
  context = null;
  failureLogged = false;
  doubtful = false;
  micOn = false;
  speechPrimed = false;
}
