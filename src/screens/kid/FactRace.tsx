import { useEffect, useRef, useState } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router-dom';
import { answerFact, clockText, factAskSay, factMissSay, factSay, factText, recordsOf } from '../../app/facts';
import { dropEarlyAsks, warmAll } from '../../audio/voice';
import { useAppStore } from '../../app/store';
import { useWakeLock } from '../../app/useWakeLock';
import { playSfx } from '../../audio/sfx';
import { playSound } from '../../audio/sounds';
import { speak, stop } from '../../audio/speech';
import BigButton from '../../components/BigButton';
import CouldNotOpen from '../../components/CouldNotOpen';
import FullScreenCard from '../../components/FullScreenCard';
import type { GameBeat } from '../../components/GameFriend';
import GameFriend from '../../components/GameFriend';
import HoldButton from '../../components/HoldButton';
import Icon from '../../components/Icon';
import IconButton from '../../components/IconButton';
import KidScreen from '../../components/KidScreen';
import NotQuite from '../../components/NotQuite';
import ParticleBurst from '../../components/ParticleBurst';
import { castFor, voiceFor } from '../../cast';
import type { Fact, FactRecord } from '../../engine/facts';
import { ROUND_SIZE, factSetById, openSets, pickRound } from '../../engine/facts';
import { makeRng } from '../../engine/rng';
import type { Question, Response } from '../../engine/types';
import NumberPadItem from '../../items/NumberPadItem';
import { now } from '../../lib/clock';
import { logError } from '../../lib/errorLog';
import { openRepo } from '../../storage/index';
import type { Child } from '../../storage/schema';
import Art from '../../visuals/Art';
import styles from './FastFacts.module.css';
import page from './SubjectPage.module.css';

// /facts/:setId: one round of 20 facts, always a race (the owner's choice, Nov 17, 2026). The car moves on
// with each right answer and the round's time shows: the one place a child sees time without a parent
// turning the timer on. The answer is checked as soon as it has as many digits as the right one.
export default function FactRace() {
  const child = useAppStore((s) => s.child);
  const { setId = '' } = useParams();
  if (!child) return <Navigate to="/" replace />;
  const set = factSetById(setId);
  if (!set || !openSets(child.grade, child.settings.factSets).some((each) => each.id === set.id)) return <Navigate to="/facts" replace />;
  return <Race key={`${child.id}|${set.id}`} child={child} setId={set.id} />;
}

type Phase = 'loading' | 'asking' | 'saving' | 'wrong' | 'done' | 'failed';

// The number pad reads a question; a fact is asked as a plain number question.
function padQuestion(fact: Fact, index: number): Extract<Question, { type: 'numberPad' }> {
  return { type: 'numberPad', skillId: 'fast-facts', level: 1, seed: index, key: `${fact.id}|${index}`, facts: {}, mode: 'look', prompt: { text: factText(fact), speak: factSay(fact) }, explanation: { speak: [], steps: [] }, answer: fact.answer, maxDigits: String(fact.answer).length };
}

function Race({ child, setId }: { child: Child; setId: string }) {
  const navigate = useNavigate();
  const set = factSetById(setId);
  const [phase, setPhase] = useState<Phase>('loading');
  const [round, setRound] = useState<Fact[]>([]);
  const [at, setAt] = useState(0);
  const [right, setRight] = useState(0);
  const [newFast, setNewFast] = useState(0);
  const [elapsed, setElapsed] = useState(0);
  const [given, setGiven] = useState<number | null>(null);
  // How the last answer went, for the friend in the corner and the climbing chime: right answers in a row, and a
  // count of answers so each one gets its own reaction.
  const [feel, setFeel] = useState<{ last: GameBeat; run: number; beat: number }>({ last: null, run: 0, beat: 0 });
  const live = useRef<{ records: Map<string, FactRecord>; startedAt: number; shownAt: number; endedAt: number | null; alive: boolean }>({ records: new Map(), startedAt: 0, shownAt: 0, endedAt: null, alive: true });
  const rate = child.settings.speechRate;
  // Fast facts are Math: Pip says them once the server speaks with the new voices, Sprout until then (plan section 20).
  const voice = voiceFor('math');
  useWakeLock();
  const goHome = (): void => {
    void navigate('/home', { replace: true });
  };

  useEffect(() => {
    const self = live.current;
    self.alive = true;
    void (async () => {
      const { repo } = await openRepo();
      const records = recordsOf(await repo.listFactStates(child.id));
      if (!self.alive || !set) return;
      self.records = records;
      const picked = pickRound(set, records, makeRng(now().getTime() % 2147483647));
      setRound(picked);
      // What the race may say about each fact is asked for now, so it is ready the moment it is wanted.
      warmAll(picked.flatMap((each) => [factAskSay(each), factMissSay(each)]), 'normal', voice);
      self.startedAt = now().getTime();
      self.shownAt = self.startedAt;
      setPhase('asking');
    })().catch((error: unknown) => {
      logError(error);
      if (self.alive) setPhase('failed');
    });
    return () => {
      self.alive = false;
      dropEarlyAsks();
      stop();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one round for each child and set
  }, []);

  // The race clock, once a second, until the round ends.
  useEffect(() => {
    if (phase === 'loading' || phase === 'done' || phase === 'failed') return;
    const tick = (): void => setElapsed(now().getTime() - live.current.startedAt);
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [phase]);

  const fact = round[at];
  // The save that failed, to try again with the same answer.
  const [retry, setRetry] = useState<(() => void) | null>(null);

  function answered(response: Response | null): void {
    const self = live.current;
    if (phase !== 'asking' || !fact || !response || !('value' in response)) return;
    if (String(response.value).length < String(fact.answer).length) return;
    const ms = now().getTime() - self.shownAt;
    const outcome = answerFact(child.id, fact, self.records.get(fact.id), response.value, ms, now().toISOString());
    setGiven(response.value);
    save(fact, outcome);
  }

  function save(fact: Fact, outcome: ReturnType<typeof answerFact>): void {
    const self = live.current;
    setPhase('saving');
    setRetry(null);
    void (async () => {
      try {
        const { repo } = await openRepo();
        await repo.saveFactStates([outcome.state]);
      } catch (error) {
        logError(error);
        if (!self.alive) return;
        setRetry(() => () => save(fact, outcome));
        setPhase('failed');
        return;
      }
      if (!self.alive) return;
      self.records.set(fact.id, { factId: fact.id, answers: outcome.state.answers, right: outcome.state.right, recent: outcome.state.recent });
      if (outcome.becameFluent) setNewFast((count) => count + 1);
      if (outcome.right) {
        setRight((count) => count + 1);
        // The same chime as practice, a step higher for each right answer in a row.
        playSfx('chime', Math.min(feel.run, 7));
        setFeel((before) => ({ last: 'right', run: before.run + 1, beat: before.beat + 1 }));
        advance();
      } else {
        setPhase('wrong');
        playSound('notyet');
        setFeel((before) => ({ last: 'miss', run: 0, beat: before.beat + 1 }));
        void speak(factMissSay(fact), rate, 'normal', voice);
      }
    })();
  }

  function advance(): void {
    const self = live.current;
    stop();
    setGiven(null);
    if (at + 1 >= round.length) {
      self.endedAt = now().getTime();
      setElapsed(self.endedAt - self.startedAt);
      setPhase('done');
      playSfx('fanfare');
      return;
    }
    setAt((index) => index + 1);
    self.shownAt = now().getTime();
    setPhase('asking');
  }

  if (!set) return <Navigate to="/facts" replace />;
  if (phase === 'done') {
    return (
      <FullScreenCard emoji="🏁" title="Finish!" line={`${right} of ${round.length} right in ${clockText(elapsed)}.${newFast > 0 ? ` ${newFast} new fast ${newFast === 1 ? 'fact' : 'facts'}!` : ''}`} name="race-done">
        <BigButton size="kid" onClick={() => void navigate(`/facts`, { replace: true })}>
          <Icon name="bolt" />
          Fast facts
        </BigButton>
        <BigButton size="kid" tone="quiet" onClick={goHome}>
          <Icon name="home" />
          Home
        </BigButton>
      </FullScreenCard>
    );
  }
  const progress = round.length === 0 ? 0 : right / ROUND_SIZE;
  return (
    <KidScreen
      bar={
        <>
          <HoldButton icon="home" label="Back to home" onHeld={goHome} />
          <h1 className={page.title}>
            <Icon name="bolt" />
            {set.name}
          </h1>
          <span className={styles.spacer} />
          <GameFriend who={castFor('math')} last={feel.last} run={feel.run} beat={feel.beat} />
        </>
      }
    >
      {phase === 'failed' && <CouldNotOpen words="The race could not go on. Try again, or go back." onHome={goHome} onRetry={retry ?? undefined} />}
      {fact && phase !== 'failed' && (
        <section className={styles.race} aria-label="Question" data-phase={phase} data-fact={fact.id}>
          {/* Sparkles for each right answer, from where the fact is written. */}
          {right > 0 && <ParticleBurst key={right} seed={right} at={{ x: 0.5, y: 0.4 }} />}
          <div className={styles.track} role="img" aria-label={`${right} of ${ROUND_SIZE} right`} data-right={right}>
            <span className={styles.car} style={{ left: `calc(${Math.round(progress * 85)}% + var(--space-6))` }} aria-hidden="true">
              <Art emoji="🏎️" />
            </span>
            <span className={styles.finish} aria-hidden="true">
              <Icon name="flag" />
            </span>
          </div>
          <span className={styles.clock} aria-label={`Time ${clockText(elapsed)}`} data-clock="">
            {clockText(elapsed)}
          </span>
          <div className={page.title}>
            <p className={styles.fact} data-fact-text="">
              {factText(fact)} = {phase === 'wrong' ? fact.answer : '?'}
            </p>
            <IconButton icon="speaker" label="Hear the fact" onClick={() => void speak(factAskSay(fact), rate, 'normal', voice)} />
          </div>
          {phase === 'wrong' ? (
            <div className={styles.miss} data-fact-miss="">
              <NotQuite />
              <p className={styles.fact}>
                {factText(fact)} = {fact.answer}
                {given !== null && <span className={page.heading}> (not {given})</span>}
              </p>
              <BigButton size="kid" onClick={advance}>
                <Icon name="next" />
                Next
              </BigButton>
            </div>
          ) : (
            <NumberPadItem key={`${fact.id}|${at}`} question={padQuestion(fact, at)} disabled={phase !== 'asking'} onChange={answered} onSpeak={() => undefined} />
          )}
        </section>
      )}
    </KidScreen>
  );
}
