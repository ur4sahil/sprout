import { useEffect, useState } from 'react';
import { useMixedBag } from '../../app/useMixedBag';
import { useVoiceSpeed } from '../../app/useVoiceSpeed';
import { useWakeLock } from '../../app/useWakeLock';
import { LINES } from '../../audio/lines';
import { speak, stop } from '../../audio/speech';
import { warmQuestion } from '../../audio/voice';
import BigButton from '../../components/BigButton';
import CouldNotOpen from '../../components/CouldNotOpen';
import FullScreenCard from '../../components/FullScreenCard';
import HintButton from '../../components/HintButton';
import HintPanel from '../../components/HintPanel';
import SkipButton from '../../components/SkipButton';
import SpeedButton from '../../components/SpeedButton';
import HoldButton from '../../components/HoldButton';
import Icon from '../../components/Icon';
import KidScreen from '../../components/KidScreen';
import QuestionStage from '../../components/QuestionStage';
import { castFor, voiceFor } from '../../cast';
import { PALETTE } from '../../visuals/palette';
import type { Say } from '../../engine/types';
import type { Child } from '../../storage/schema';
import bagStyles from './MixedBagSession.module.css';
import styles from './ReviewSession.module.css';

// One Mixed bag, from its first question to its last card. With `run`, the same screen runs Hindi practice as a mix
// (the owner's choice, Dec 5, 2026): its skills' questions in the plan's order, no basket and no skips, and its own
// end card ("Next one" while today's plan goes on, as a Practice part's medal says).
// `onDone` is the end card's button, `onLeave` the press and hold (always home, never on to the plan's next part).
// `left`: the questions left of today's bag, when it was left part-way. `bagHindi`: the Hindi skills a Mixed bag may ask (today's plan's), its Hindi topic.
export default function MixedBagSession({ child, onDone, onLeave, run = null, bagHindi = [], left = null }: { child: Child; onDone: () => void; onLeave: () => void; left?: number | null; run?: { order: readonly string[]; more: boolean } | null; bagHindi?: readonly string[] }) {
  // Everything here is said at the child's own speed, or slower while their turtle is on: it lasts for this bag.
  const speed = useVoiceSpeed(child);
  const rate = speed.rate;
  const bag = useMixedBag(child, rate, run, bagHindi, left);
  const hindi = run !== null;
  const { phase, question } = bag;
  // Each question, its steps and hints are said by its skill's subject friend once the server speaks with the new
  // voices, by Sprout until then (plan section 20); the end card by Sprout.
  const voice = bag.skill ? voiceFor(bag.skill.subject) : 'sprout';
  const say = (text: Say): void => void speak(text, rate, 'normal', voice);
  useWakeLock();

  const questionId = question ? `${question.key}|${question.seed}` : null;
  useEffect(() => {
    if (!question) return;
    warmQuestion(question, voice);
    if (!child.settings.autoSpeak) return;
    void speak(question.prompt.speak, rate, 'normal', voice);
    return () => stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one reading for each question shown
  }, [questionId]);

  useEffect(() => {
    if (phase === 'done' && !hindi) void speak(LINES.mixedDone, rate);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `hindi` is fixed for the screen
  }, [phase, rate]);

  // 3 hints for the whole bag, each remembered by the question it was opened on.
  const asking = phase === 'asking' || phase === 'saving' || phase === 'correct' || phase === 'wrong';
  const [hintOn, setHintOn] = useState<string | null>(null);
  const hinting = questionId !== null && hintOn === questionId && phase === 'asking';
  const openHint = (): void => {
    if (questionId !== null && bag.hints.take(questionId)) setHintOn(questionId);
  };
  const closeHint = (): void => {
    stop();
    setHintOn(null);
  };

  // The turtle says the question again at once, slower. The rabbit only goes back to the usual voice. While a hint
  // or the steps after a miss are on show, nothing is said over them: what they say next is slower.
  const changeSpeed = (): void => {
    const wasSlow = speed.slow;
    const next = speed.toggle();
    if (!wasSlow && question && phase === 'asking' && !hinting) void speak(question.prompt.speak, next, 'normal', voice);
  };

  return (
    <KidScreen
      bar={
        <>
          <HoldButton icon="home" label="Back to home" onHeld={onLeave} />
          <h1 className={styles.title}>
            <Icon name={hindi ? 'chat' : 'bag'} />
            {hindi ? 'Hindi practice' : 'Mixed bag'}
            {bag.skill ? `: ${bag.skill.name}` : ''}
          </h1>
        </>
      }
      tools={
        question && questionId !== null && asking ? (
          <>
            <SpeedButton slow={speed.slow} onToggle={changeSpeed} />
            <HintButton left={bag.hints.left} open={bag.hints.opened(questionId)} disabled={phase !== 'asking' || !bag.hints.canOpen(questionId)} onOpen={openHint} />
            {!hindi && <SkipButton left={bag.skipsLeft} disabled={phase !== 'asking'} onSkip={bag.skip} />}
          </>
        ) : undefined
      }
      side={
        <p className={styles.count} data-mixed-count="">
          {bag.asked} of {bag.total}
        </p>
      }
    >
      {phase === 'loading' && <p className={styles.wait} aria-busy="true" aria-label="Getting ready" />}
      {phase === 'failed' && <CouldNotOpen words={`${hindi ? 'Hindi practice' : 'The Mixed bag'} could not be opened. Go back and try again.`} onHome={onLeave} />}
      {question && bag.skill && asking && (
        // The bag is a basket (game feel, phase 5): each question flies out of it as a card edged in its subject's colour.
        <div className={bagStyles.bag} data-subject={bag.skill.subject}>
          {!hindi && (
          <svg key={question.key} className={bagStyles.basket} viewBox="0 0 60 40" aria-hidden="true" data-basket="">
            <path d="M18 18 C 18 2, 42 2, 42 18" stroke={PALETTE.garden.basketDark} strokeWidth="3" fill="none" />
            <path d="M10 17 L 50 17 L 45 38 L 15 38 Z" fill={PALETTE.garden.basket} stroke={PALETTE.garden.basketDark} strokeWidth="1.5" strokeLinejoin="round" />
            <path d="M12 24 L 48 24 M 13.5 31 L 46.5 31" stroke={PALETTE.garden.basketDark} strokeWidth="1.2" />
          </svg>
          )}
          <QuestionStage
            question={question}
            phase={phase}
            response={bag.response}
            lastResponse={bag.lastResponse}
            saveError={bag.saveError}
            retrying={bag.saveError !== null}
            onChange={bag.setResponse}
            onSubmit={bag.submit}
            onGotIt={bag.gotIt}
            onSpeak={say}
            // The friend beside the question is the one for this question's subject, so it changes as the subjects do.
            friend={{ who: castFor(bag.skill.subject), voice }}
          />
        </div>
      )}
      {hinting && question && <HintPanel question={question} who={voice} onClose={closeHint} onSpeak={say} />}
      {hindi && (phase === 'done' || phase === 'none') && (
        <FullScreenCard emoji="🦜" title="Hindi practice done" line={`${bag.right} of ${bag.asked} right.`} name="hindi-practice-done">
          <BigButton size="kid" onClick={onDone}>
            <Icon name="next" />
            {run?.more ? 'Next one' : 'All done'}
          </BigButton>
        </FullScreenCard>
      )}
      {!hindi && (phase === 'done' || phase === 'none') && (
        <FullScreenCard
          emoji={phase === 'done' ? '🎒' : '🌱'}
          title={phase === 'done' ? 'Mixed bag done' : 'Nothing to mix yet'}
          line={phase === 'done' ? `${bag.right} of ${bag.asked} right.` : 'Practise a few different skills first, then come back.'}
          name="mixed-done"
        >
          <BigButton size="kid" onClick={onDone}>
            <Icon name="next" />
            All done
          </BigButton>
        </FullScreenCard>
      )}
    </KidScreen>
  );
}
