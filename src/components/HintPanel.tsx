import Words from './Words';
import { useEffect, useMemo, useState } from 'react';
import { exampleFor, nudgeFor } from '../app/hints';
import { HINDI_HINT_EXAMPLE, HINDI_HINT_NUDGE, isHindiQuestion } from '../audio/hindiLines';
import { LINES } from '../audio/lines';
import { spokenSteps } from '../audio/stepSay';
import type { Who } from '../audio/voice';
import { warmAll } from '../audio/voice';
import { describeAnswer } from '../engine/describe';
import type { Question, Say } from '../engine/types';
import VisualView from '../visuals/VisualView';
import BigButton from './BigButton';
import CenterRow from './CenterRow';
import Icon from './Icon';
import StepWalk from './StepWalk';
import styles from './HintPanel.module.css';

interface Props {
  question: Question; // the question the child is on
  who: Who; // the friend of its subject, who says the hint (through onSpeak) and the example
  onClose: () => void;
  onSpeak: (say: Say) => void;
}

// A hint (the owner's choice, Nov 21, 2026), over the question, which waits underneath. First the opening step of
// this question's own working, when that cannot give the answer away (`nudgeFor`); then, or straight away when it
// could, a worked example of a different question of the same skill, its steps one at a time.
export default function HintPanel({ question, who, onClose, onSpeak }: Props) {
  const nudge = useMemo(() => nudgeFor(question), [question]);
  const example = useMemo(() => exampleFor(question), [question]);
  // A Hindi question's hint opens in Hindi, so the whole of it is Mithu's (plan section 22).
  const hindi = isHindiQuestion(question);
  const [stage, setStage] = useState<'nudge' | 'example'>(nudge || !example ? 'nudge' : 'example');

  // How the example opens: its question and its first step, said as one line.
  const opening = useMemo<Say | null>(() => {
    if (!example) return null;
    const first = spokenSteps(example)[0] ?? [];
    return hindi ? [...HINDI_HINT_EXAMPLE, ...example.prompt.speak, ...first] : [...LINES.hintExample, ' ', ...example.prompt.speak, ' ', ...first];
  }, [example, hindi]);

  // Exactly what the example will say is fetched early, in the voice that will say it: its opening line, then each
  // later step.
  useEffect(() => {
    if (!example || !opening) return;
    warmAll([opening, ...spokenSteps(example).slice(1).filter((step): step is Say => step !== null)], 'normal', who);
  }, [example, opening, who]);

  // Each stage is said as it opens: the nudge, or the example's question and its first step.
  useEffect(() => {
    if (stage === 'nudge') {
      if (nudge?.say) onSpeak(hindi ? [...HINDI_HINT_NUDGE, ...nudge.say] : [...LINES.hintNudge, ' ', ...nudge.say]);
      return;
    }
    if (opening) onSpeak(opening);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once as each stage opens
  }, [stage]);

  const right = example?.type === 'choice' ? example.options[example.answerIndex] : undefined;
  return (
    <div className={styles.layer} role="dialog" aria-modal="true" aria-label="Hint" data-hint={stage}>
      <div className={styles.card}>
        <span className={styles.eyebrow}>
          <Icon name="hint" />
          {stage === 'nudge' ? 'Hint' : 'Example'}
        </span>
        {stage === 'nudge' && (
          <>
            <p className={styles.nudge} data-nudge="">
              <Words text={nudge?.text ?? 'Look at the question again, one part at a time.'} />
            </p>
            <CenterRow>
              {nudge?.say && (
                <BigButton size="kid" tone="quiet" onClick={() => onSpeak(nudge.say ?? [])}>
                  <Icon name="speaker" />
                  Hear again
                </BigButton>
              )}
              {example && (
                <BigButton size="kid" tone="quiet" onClick={() => setStage('example')}>
                  <Icon name="pencil" />
                  Show me an example
                </BigButton>
              )}
            </CenterRow>
          </>
        )}
        {stage === 'example' && example && (
          <>
            <div className={styles.asked} data-example="">
              <p className={styles.prompt}>{example.prompt.text}</p>
              {example.stimulus && (
                <div className={styles.picture}>
                  <VisualView visual={example.stimulus} />
                </div>
              )}
            </div>
            <div className={styles.answer}>
              <span className={styles.label}>Answer</span>
              <div className={styles.box} data-example-answer="">
                {right ? <VisualView visual={right} /> : <span className={styles.text}><Words text={describeAnswer(example)} /></span>}
              </div>
            </div>
            {example.explanation.visual && (
              <div className={styles.picture}>
                <VisualView visual={example.explanation.visual} />
              </div>
            )}
            <StepWalk question={example} onDone={onClose} onSpeak={onSpeak} />
          </>
        )}
        <BigButton size="kid" tone={stage === 'example' ? 'quiet' : 'main'} onClick={onClose}>
          <Icon name="back" />
          Back to my question
        </BigButton>
      </div>
    </div>
  );
}
