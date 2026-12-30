import { hindiWords } from '../engine/lang';
import type { Say } from '../engine/types';
import { playBytes, stopClip } from './clips';
import { newVoicesOn } from './engine';
import type { Pace, Who } from './voice';
import { pieceLang, readyVoice, soundClipOf, voicePieces } from './voice';
import { isMuted } from './mute';
import { loneSound, saySegments } from './say';
import { familyRecording } from './recordings';
import { soundClipBytes } from './soundClips';
import { setDeviceTalking } from './playing';
import { setSpeaking } from './speaking';
import { withinTime } from './timeLimit';

// The only way the app speaks.
// speak() cancels anything playing, waits 60 ms, then plays each Say part in turn.
// It never throws: where speech does not exist, the text on screen carries on alone.

export const DEFAULT_RATE = 0.85;
const CANCEL_WAIT_MS = 60; // speaking straight after a cancel can drop the new sentence
const VOICE_WAIT_MS = 1000;
// The recorded voice is waited for, even while the voice machine makes a new sentence (the owner's choice,
// Nov 17, 2026). This is only a safety limit, so a child is never left in silence if the machine hangs.
export const RECORDED_WAIT_MS = 20_000;
// A recorded letter sound is waited for this long; then it is said by its letters, as where it has no recording.
export const SOUND_WAIT_MS = 4000;
// In a lesson, the pause between one sentence and the next: a second, as before the switch to the new voices, and
// 0.7 s, the owner's one slow pace, once the server speaks with them (plan section 20, src/audio/engine.ts).
export const LESSON_PAUSE_MS = 1000;
export const ONE_PACE_PAUSE_MS = 700;
export function lessonPauseMs(): number {
  return newVoicesOn() ? ONE_PACE_PAUSE_MS : LESSON_PAUSE_MS;
}
const UTTERANCE_LIMIT_MS = 12_000; // long utterances cut off on some phones
const PREFERRED = ['Samantha', 'Ava', 'Allison'];

let generation = 0; // each speak() call gets a number. A newer call makes older ones stop.
let voice: SpeechSynthesisVoice | null | undefined; // undefined: not looked up yet
let hindiVoice: SpeechSynthesisVoice | null | undefined; // the device's own Hindi voice, looked up the first time Hindi is said

function synth(): SpeechSynthesis | null {
  if (typeof window === 'undefined' || !('speechSynthesis' in window) || typeof SpeechSynthesisUtterance === 'undefined') return null;
  return window.speechSynthesis;
}

export function isSpeechAvailable(): boolean {
  return synth() !== null;
}

export function pickVoice(voices: readonly SpeechSynthesisVoice[]): SpeechSynthesisVoice | null {
  const us = voices.filter((candidate) => candidate.lang.replace('_', '-').toLowerCase() === 'en-us');
  for (const name of PREFERRED) {
    const found = us.find((candidate) => candidate.name.startsWith(name));
    if (found) return found;
  }
  return us.find((candidate) => candidate.localService) ?? us[0] ?? voices.find((candidate) => candidate.lang.toLowerCase().startsWith('en')) ?? null;
}

// The device's Hindi voice (plan section 22): one whose language is Hindi, hi-IN first and one kept on the device
// first. Null when the device has none: Hindi is then not said at all, because an English voice reading Devanagari
// says nothing a child could learn from.
export function pickHindiVoice(voices: readonly SpeechSynthesisVoice[]): SpeechSynthesisVoice | null {
  const lang = (candidate: SpeechSynthesisVoice): string => candidate.lang.replace('_', '-').toLowerCase();
  const india = voices.filter((candidate) => lang(candidate) === 'hi-in');
  const hindi = voices.filter((candidate) => lang(candidate) === 'hi' || lang(candidate).startsWith('hi-'));
  return india.find((candidate) => candidate.localService) ?? india[0] ?? hindi.find((candidate) => candidate.localService) ?? hindi[0] ?? null;
}

// Waits up to one second for the voice list.
async function listVoices(engine: SpeechSynthesis): Promise<SpeechSynthesisVoice[]> {
  let voices = engine.getVoices();
  if (voices.length === 0) {
    await new Promise<void>((resolve) => {
      const done = (): void => {
        clearTimeout(timer);
        engine.removeEventListener?.('voiceschanged', done);
        resolve();
      };
      const timer = setTimeout(done, VOICE_WAIT_MS);
      engine.addEventListener?.('voiceschanged', done);
    });
    voices = engine.getVoices();
  }
  return voices;
}

async function chooseHindiVoice(engine: SpeechSynthesis): Promise<SpeechSynthesisVoice | null> {
  if (hindiVoice !== undefined) return hindiVoice;
  const voices = await listVoices(engine);
  const found = pickHindiVoice(voices);
  // Remembered once the device has said what voices it has. A list that has not arrived yet is asked for again next
  // time, so a slow start never silences Hindi for the whole visit.
  if (voices.length > 0) hindiVoice = found;
  return found;
}

// Waits up to one second for the voice list, then prefers a local English (US) voice.
async function chooseVoice(engine: SpeechSynthesis): Promise<SpeechSynthesisVoice | null> {
  if (voice !== undefined) return voice;
  voice = pickVoice(await listVoices(engine));
  return voice;
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function utter(engine: SpeechSynthesis, text: string, rate: number, chosen: SpeechSynthesisVoice | null, lang: 'en-US' | 'hi-IN' = 'en-US'): Promise<void> {
  return new Promise<void>((resolve) => {
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.rate = rate;
    utterance.lang = lang;
    if (chosen) utterance.voice = chosen;
    const timer = setTimeout(resolve, UTTERANCE_LIMIT_MS);
    const done = (): void => {
      clearTimeout(timer);
      resolve();
    };
    utterance.onend = done;
    utterance.onerror = done;
    try {
      engine.speak(utterance);
    } catch {
      done();
    }
  });
}

// Speaks the parts in order. Resolves true if it played to the end, false if it was cut off,
// muted, or speech is not available.
// `pace` 'lesson' says each sentence on its own, in the slower lesson recording, with a pause between them.
// `who`: the character whose voice says it (Sprout, the teaching voice, when left out).
export async function speak(say: Say, rate: number = DEFAULT_RATE, pace: Pace = 'normal', who: Who = 'sprout'): Promise<boolean> {
  const mine = (generation += 1);
  const engine = synth();
  stopClip();
  try {
    engine?.cancel();
  } catch {
    // Nothing was playing.
  }
  // The music listens to this, and dips while the voice speaks.
  setSpeaking(false);
  if (isMuted() || say.length === 0) return false;
  setSpeaking(true, who);
  try {
    await wait(CANCEL_WAIT_MS);
    if (mine !== generation) return false;
    // The recorded voice, piece by piece (a long story is one piece for each sentence).
    // The device's own voice says a piece only when its recording cannot come.
    // A letter sound with a recording is played from it, in its place in the sentence, with no lesson pause around it.
    let spoke = false;
    let afterSound = false;
    const alone = loneSound(say) !== null;
    for (const piece of voicePieces(say, pace)) {
      if (mine !== generation) return false;
      const sound = soundClipOf(piece, alone);
      // Words after a sound go straight on, unless they start a new sentence ("Bat starts with /b/. Say it.").
      const newSentence = !afterSound || (typeof piece[0] === 'string' && /^["“]?[A-Z]/.test(piece[0]));
      if (spoke && pace === 'lesson' && sound === null && newSentence) {
        await wait(lessonPauseMs());
        if (mine !== generation) return false;
      }
      afterSound = sound !== null;
      if (sound !== null) {
        const bytes = await withinTime(SOUND_WAIT_MS, () => soundClipBytes(sound));
        if (mine !== generation) return false;
        if (bytes && (await playBytes(bytes))) {
          spoke = true;
          continue;
        }
      }
      if (mine !== generation) return false;
      if (pieceLang(piece) === 'hi') {
        // A lone letter or word a parent has recorded is said in the family's own voice (plan section 22). With no
        // recording of exactly this piece, or one that cannot be had, the Hindi path below runs as it always did.
        const own = await familyRecording(piece);
        if (mine !== generation) return false;
        if (own && (await playBytes(own))) {
          spoke = true;
          continue;
        }
        if (mine !== generation) return false;
      }
      const recorded = await readyVoice(piece, RECORDED_WAIT_MS, pace, who);
      if (mine !== generation) return false;
      if (recorded && (await playBytes(recorded, rate / DEFAULT_RATE))) {
        spoke = true;
        continue;
      }
      if (mine !== generation) return false;
      if (!engine) continue;
      if (pieceLang(piece) === 'hi') {
        // Hindi the server could not make: the device's own Hindi voice says it, as hi-IN. A device with no Hindi
        // voice stays silent for this piece; Hindi is never read out by an English voice.
        const hindi = await chooseHindiVoice(engine);
        if (mine !== generation) return false;
        if (!hindi) continue;
        setDeviceTalking(true);
        try {
          await utter(engine, hindiWords(piece), rate, hindi, 'hi-IN');
        } finally {
          setDeviceTalking(false);
        }
        spoke = true;
        continue;
      }
      const chosen = await chooseVoice(engine);
      for (const segment of saySegments(piece)) {
        if (mine !== generation) return false;
        // The device's voice cannot be measured, so the friend's mouth runs its talk loop while it speaks.
        setDeviceTalking(true);
        try {
          await utter(engine, segment.kind === 'clip' ? segment.fallback : segment.text, rate, chosen);
        } finally {
          setDeviceTalking(false);
        }
        spoke = true;
      }
    }
    return spoke && mine === generation;
  } catch {
    return false;
  } finally {
    if (mine === generation) setSpeaking(false);
  }
}

// Stops anything being said.
export function stop(): void {
  generation += 1;
  setSpeaking(false);
  setDeviceTalking(false);
  stopClip();
  try {
    synth()?.cancel();
  } catch {
    // Nothing was playing.
  }
}

// For tests.
export function resetSpeech(): void {
  generation = 0;
  voice = undefined;
  hindiVoice = undefined;
}
