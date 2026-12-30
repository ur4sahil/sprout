import { useEffect, useState } from 'react';
import { TIMING } from '../app/timing';
import { playSound } from '../audio/sounds';
import type { Who } from '../cast';
import type { Question, Response, Say } from '../engine/types';
import type { Grade } from '../storage/schema';
import QuestionView from '../items/QuestionView';
import type { ParticleKind } from '../worlds';
import BigButton from './BigButton';
import ExplanationPanel from './ExplanationPanel';
import FlyStar from './FlyStar';
import Icon from './Icon';
import Notice from './Notice';
import ParticleBurst from './ParticleBurst';
import PracticeFriend from './PracticeFriend';
import styles from './QuestionStage.module.css';

interface Props {
  question: Question;
  phase: 'asking' | 'saving' | 'correct' | 'wrong';
  response: Response | null; // the answer so far
  lastResponse: Response | null; // the answer just submitted
  saveError: string | null;
  // The answer was not saved and is owed another try: it stays as given (what is saved is that answer), and the button
  // says so. Left out: the answer can be changed.
  retrying?: boolean;
  ignored?: number; // goes up when a tap was ignored whole: the answer area starts fresh
  run?: number; // right answers in a row, this one included
  onChange: (response: Response | null) => void;
  onSubmit: () => void;
  onGotIt: () => void;
  onSpeak: (say: Say) => void;
  // The subject's friend, drawn beside the question line (plan section 20, phase 2), and the voice that speaks for
  // it here. Left out: no friend.
  friend?: { who: Who; voice: Who };
  // The child's grade, for the explanation after a miss: a Hindi answer's English line shows only from grade 1.
  grade?: Grade;
}

// A run's bigger moments (plan section 19, phase 2): 5 in a row throws stars, 10 throws confetti. Null: the
// world's ordinary sparkles.
function runParticles(run: number): ParticleKind | undefined {
  if (run === 10) return 'confetti';
  if (run === 5) return 'star';
  return undefined;
}

// One question from asking to feedback. A right answer pops and glows, sparkles, and sends a star to the score.
// A miss is never a loss: the child's answer wobbles in a soft amber for a moment, then the steps show.
// Practice and review both use it.
export default function QuestionStage({ question, phase, response, lastResponse, saveError, retrying = false, ignored = 0, run = 0, onChange, onSubmit, onGotIt, onSpeak, friend, grade }: Props) {
  // After a miss the answer stays up for a moment before the explanation takes its place.
  const [looked, setLooked] = useState(false);
  const missed = phase === 'wrong';
  useEffect(() => {
    if (!missed) {
      setLooked(false);
      return;
    }
    playSound('notyet');
    const timer = setTimeout(() => setLooked(true), TIMING.missLookMs);
    return () => clearTimeout(timer);
  }, [missed, question.key]);

  // The friend stays in the same place from the question to the steps after a miss, so it keeps its count of
  // answers in a row and plays each reaction through.
  const friendView = friend && (
    <div className={styles.friendSpot}>
      <PracticeFriend who={friend.who} voice={friend.voice} questionKey={`${question.key}|${question.seed}`} phase={phase} onTap={() => onSpeak(question.prompt.speak)} />
    </div>
  );
  const card =
    missed && lastResponse && (looked || TIMING.missLookMs === 0) ? (
      <div className={styles.question} data-arrive="">
        <ExplanationPanel question={question} response={lastResponse} onDone={onGotIt} onSpeak={onSpeak} grade={grade} />
      </div>
    ) : (
      <div key={question.key} className={`${styles.question} ${phase === 'correct' ? styles.correct : ''} ${missed ? styles.missed : ''}`} data-phase={phase} data-run={run} data-arrive="">
        <QuestionView question={question} ignored={ignored} disabled={phase !== 'asking' || retrying} onChange={onChange} onSpeak={onSpeak} right={phase === 'correct'} />
        {phase === 'correct' && <ParticleBurst kind={runParticles(run)} seed={question.seed} at={{ x: 0.5, y: 0.7 }} />}
        {phase === 'correct' && <FlyStar />}
        {saveError && <Notice role="alert">{saveError}</Notice>}
        {phase === 'correct' ? (
          <p className={styles.praise} role="status" data-correct="">
            <Icon name="check" />Correct!
          </p>
        ) : question.type === 'trace' && response === null ? null : (
          // A tracing has no Submit until the letter is done (plan section 22): there is nothing to hand in before.
          <BigButton size="kid" disabled={phase !== 'asking' || response === null} onClick={onSubmit}>
            <Icon name={retrying ? 'repeat' : 'check'} />{retrying ? 'Try again' : 'Submit'}
          </BigButton>
        )}
      </div>
    );
  return (
    <div className={styles.stage} data-friend-stage={friend ? '' : undefined}>
      {friendView}
      {card}
    </div>
  );
}
