import Icon from './Icon';
import { useState } from 'react';
import { spokenSteps } from '../audio/stepSay';
import type { Question, Say } from '../engine/types';
import BigButton from './BigButton';
import CenterRow from './CenterRow';
import StepList from './StepList';
import styles from './StepWalk.module.css';

interface Props {
  question: Question;
  onDone: () => void;
  onSpeak: (say: Say) => void;
  note?: string | null; // one more line under the last step, shown and never said: a Hindi answer's English line
}

// The steps of a worked answer, one at a time, each said aloud as it appears.
// "Hear again" repeats the step on show. The last step's button is "Got it".
// A step that cannot be said safely is shown in silence, with no "Hear again"; the steps around it are still said.
export default function StepWalk({ question, onDone, onSpeak, note = null }: Props) {
  const [shown, setShown] = useState(1);
  const steps = question.explanation.steps;
  const spoken = spokenSteps(question);
  const last = shown >= steps.length;
  const onShow = spoken[Math.min(shown, steps.length) - 1] ?? null;
  const next = (): void => {
    const said = spoken[shown];
    if (said) onSpeak(said);
    setShown(shown + 1);
  };
  return (
    <>
      <div className={styles.walk} data-steps-shown={shown}>
        {steps.length > 1 && (
          <span className={styles.count} data-step-count="">
            Step {Math.min(shown, steps.length)} of {steps.length}
          </span>
        )}
        <StepList steps={steps.slice(0, shown)} />
        {note && last && (
          <p className={styles.note} data-step-note="">
            {note}
          </p>
        )}
      </div>
      <CenterRow>
        {onShow && (
          <BigButton size="kid" tone="quiet" onClick={() => onSpeak(onShow)}>
            <Icon name="speaker" />Hear again
          </BigButton>
        )}
        {last ? (
          <BigButton size="kid" onClick={onDone}>
            <Icon name="thumb" />Got it
          </BigButton>
        ) : (
          <BigButton size="kid" onClick={next}>
            <Icon name="next" />Next step
          </BigButton>
        )}
      </CenterRow>
    </>
  );
}
