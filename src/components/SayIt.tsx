import { useCallback, useEffect, useRef, useState } from 'react';
import type { SayItWord } from '../app/hindiSpeaking';
import { playBytes } from '../audio/clips';
import { cleanTake } from '../audio/recordingsClean';
import type { LiveTake } from '../audio/recordingsMic';
import { mic } from '../audio/recordingsMic';
import { DEFAULT_RATE, speak, stop } from '../audio/speech';
import type { Who } from '../audio/voice';
import { hi } from '../engine/lang';
import Art from '../visuals/Art';
import HindiText from './HindiText';
import Icon from './Icon';
import styles from './SayIt.module.css';

// The longest a child's take runs. No clock is shown: the microphone simply stops by itself.
export const SAY_IT_MAX_MS = 4000;

// The microphone has this long to hand over a take. A call or Siri in the middle of one can leave it unanswered.
export const TAKE_LIMIT_MS = 3000;

export interface SayItProps {
  // What to say: the Hindi (a word or a short phrase) and its picture, or null when no picture shows it.
  word: SayItWord;
  // The child is finished with this word (the tick). Nothing has been saved or sent.
  onDone: () => void;
  // The child's voice speed (settings.speechRate). Left out, the usual speed.
  rate?: number;
  // Whose voice says the model. Mithu, Hindi's friend, when left out. A word a parent has recorded is said in the
  // parent's own voice whoever is named (src/audio/recordings.ts).
  who?: Who;
}

// 'model': the word is being said. 'ready': waiting for the child. 'recording': the child is speaking.
// 'comparing': the model and then the child's take are playing. 'compared': both have been heard.
type Phase = 'model' | 'ready' | 'recording' | 'comparing' | 'compared';

// Record and compare (plan section 22): the child sees the picture, hears the word, says it into the microphone,
// and hears the model and their own voice one after the other. That is all. Nothing judges the child's speech:
// there is no right or wrong, no score and no attempt, and the take lives in memory only until Done, Again or the
// component going away. Where the microphone is not allowed, it quietly becomes listen and repeat: the word is
// said twice and the tick moves on, with no error shown to the child.
//
// Every control is a drawing (speaker, microphone, round arrows, tick) at least one tap target big; a screen
// reader hears its name. Give it a `key` per word.
export default function SayIt({ word, onDone, rate = DEFAULT_RATE, who = 'mithu' }: SayItProps) {
  const [phase, setPhase] = useState<Phase>('model');
  // 'repeat' once the microphone has been refused or is missing: listen and repeat, with no recording.
  const [mode, setMode] = useState<'record' | 'repeat'>('record');
  const live = useRef<LiveTake | null>(null);
  const take = useRef<ArrayBuffer | null>(null); // the child's own voice: memory only, dropped on Done, Again and unmount
  const limit = useRef<ReturnType<typeof setTimeout> | null>(null);
  const alive = useRef(true);
  const ending = useRef<LiveTake | null>(null); // a take that has been stopped and is being handed over
  const text = word.hi;

  const sayModel = useCallback((): Promise<boolean> => speak([hi(text)], rate, 'normal', who), [text, rate, who]);

  const drop = useCallback((): void => {
    if (limit.current !== null) clearTimeout(limit.current);
    limit.current = null;
    ending.current?.cancel();
    ending.current = null;
    live.current?.cancel();
    live.current = null;
    take.current = null;
  }, []);

  // The word is said as the card appears. The microphone waits until it has been heard.
  useEffect(() => {
    alive.current = true;
    void sayModel().then(() => {
      if (alive.current) setPhase((now) => (now === 'model' ? 'ready' : now));
    });
    return () => {
      alive.current = false;
      drop();
      stop();
    };
  }, [sayModel, drop]);

  // The model, then the child's own voice, one after the other.
  async function compare(): Promise<void> {
    setPhase('comparing');
    await sayModel();
    const mine = take.current;
    if (alive.current && mine) await playBytes(mine);
    if (alive.current) setPhase('compared');
  }

  async function finish(): Promise<void> {
    if (limit.current !== null) clearTimeout(limit.current);
    limit.current = null;
    const running = live.current;
    live.current = null;
    if (!running) return;
    ending.current = running;
    let late: ReturnType<typeof setTimeout> | undefined;
    try {
      const taken = await Promise.race([
        running.stop(),
        new Promise<null>((resolve) => {
          late = setTimeout(() => resolve(null), TAKE_LIMIT_MS);
        }),
      ]);
      if (!alive.current || ending.current !== running) return; // Done was tapped meanwhile
      ending.current = null;
      // It never came: the microphone is let go, and waits for another try.
      if (!taken) {
        running.cancel();
        setPhase('ready');
        return;
      }
      const cleaned = cleanTake(taken);
      // A take with no sound in it is simply not a take: the microphone waits again, and nothing is said about it.
      if (!cleaned) {
        setPhase('ready');
        return;
      }
      take.current = cleaned.wav;
      await compare();
    } catch {
      if (alive.current) setPhase('ready');
    } finally {
      clearTimeout(late);
    }
  }

  // No microphone: the word is heard twice, and the tick moves on.
  async function repeatOnly(): Promise<void> {
    setMode('repeat');
    setPhase('comparing');
    await sayModel();
    if (alive.current) await sayModel();
    if (alive.current) setPhase('compared');
  }

  async function record(): Promise<void> {
    if (phase === 'recording') {
      await finish();
      return;
    }
    stop();
    take.current = null;
    try {
      const started = await mic().start();
      if (!alive.current) {
        started.cancel();
        return;
      }
      live.current = started;
      setPhase('recording');
      limit.current = setTimeout(() => void finish(), SAY_IT_MAX_MS);
    } catch {
      if (alive.current) await repeatOnly();
    }
  }

  async function again(): Promise<void> {
    drop();
    setPhase('model');
    await sayModel();
    if (alive.current) setPhase('ready');
  }

  function done(): void {
    drop();
    stop();
    onDone();
  }

  const busy = phase === 'model' || phase === 'comparing';
  return (
    <section className={styles.sayIt} aria-label="Say it" data-say-it={phase} data-say-mode={mode}>
      {word.emoji !== null && (
        <span className={styles.picture} aria-hidden="true">
          <Art emoji={word.emoji} />
        </span>
      )}
      <HindiText text={text} size="xxl" block />
      <div className={styles.controls}>
        <button type="button" className={styles.round} aria-label="Hear it" data-say-hear="" disabled={phase === 'recording' || phase === 'comparing'} onClick={() => void sayModel()}>
          <Icon name="speaker" />
        </button>
        {mode === 'record' && (
          <button type="button" className={`${styles.round} ${styles.mic} ${phase === 'recording' ? styles.live : ''}`} aria-label={phase === 'recording' ? 'Stop' : 'Say it'} aria-pressed={phase === 'recording'} data-say-mic="" disabled={busy} onClick={() => void record()}>
            <Icon name={phase === 'recording' ? 'stop' : 'mic'} />
          </button>
        )}
        {mode === 'record' && phase === 'compared' && (
          <button type="button" className={styles.round} aria-label="Again" data-say-again="" onClick={() => void again()}>
            <Icon name="repeat" />
          </button>
        )}
        <button type="button" className={`${styles.round} ${phase === 'compared' ? styles.go : ''}`} aria-label="Done" data-say-done="" onClick={done}>
          <Icon name="check" />
        </button>
      </div>
    </section>
  );
}
