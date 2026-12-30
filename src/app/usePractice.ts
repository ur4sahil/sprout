import { LINES, MILESTONE_WORDS } from '../audio/lines';
import { useCallback, useEffect, useRef, useState } from 'react';
import { PRAISE } from '../audio/say';
import { castFor, pickLine, voiceFor } from '../cast';
import type { Who } from '../cast';
import { newVoicesOn } from '../audio/engine';
import { playSfx } from '../audio/sfx';
import { speak, stop } from '../audio/speech';
import { HINDI_PRAISE, isHindiQuestion, pickMithuCheer } from '../audio/hindiLines';
import { openingWords } from '../audio/stepSay';
import type { Skill } from '../content/catalogue';
import { ladderPrerequisite } from '../content/ladders';
import { nextQuestion } from '../content/registry';
import { makeRng } from '../engine/rng';
import { seedFor } from '../engine/seed';
import { SKIP_TEST_ON, SKIP_TEST_QUESTIONS, earnsSkipTest, passedByTest } from '../engine/fastTrack';
import { maxLevelFor } from '../engine/grades';
import { lastWasMiss, levelToAsk } from '../engine/skillscore';
import type { Question, Response, Say } from '../engine/types';
import { now } from '../lib/clock';
import { logError, answerNotSaved } from '../lib/errorLog';
import { openRepo } from '../storage/index';
import type { Child, Session, SkillState } from '../storage/schema';
import { newSkillState } from '../storage/schema';
import type { GrowthStage } from '../worlds';
import { growthStage } from '../worlds';
import { gateFor, heardFor } from './hindiGate';
import { HINT_REFILL_EVERY, hintId } from './hints';
import type { AnswerOutcome } from './practiceRecord';
import { newSession, recentKeys, recordAnswer } from './practiceRecord';
import { closeSessions, withinTime } from './saving';
import { TIMING, praiseLimitMs } from './timing';
import { warmPraise } from '../audio/warmPraise';
import type { HintAllowance } from './useHintBook';
import { useHintBook } from './useHintBook';

// One child practising one skill: which question is showing, and what happens after each answer.

// `skipped`: the child passed the short test on a new skill and need not practise it.
export type PracticePhase = 'loading' | 'asking' | 'saving' | 'correct' | 'wrong' | 'celebrating' | 'break' | 'skipped' | 'failed';

export interface Practice {
  phase: PracticePhase;
  question: Question | null;
  state: SkillState | null;
  answered: number; // in this sitting
  run: number; // right answers in a row, in this sitting (a miss ends it)
  right: number; // right answers in this sitting
  startStage: GrowthStage; // the skill's plant as the sitting began, for the growth show at the end
  response: Response | null; // the answer so far
  lastResponse: Response | null; // the answer just submitted
  milestone: number | null; // the one being celebrated
  again: boolean; // the milestone is the medal, won back after a review took it
  saveError: string | null;
  startedAt: string | null;
  hints: HintAllowance | null; // null during the short test on a new skill, which takes no hints
  setResponse: (response: Response | null) => void;
  submit: (response?: Response) => void;
  tooSoon: () => boolean; // the question has only just appeared: a tap now is ignored
  gotIt: () => void; // closes the explanation
  afterCelebration: () => void;
  keepGoing: () => void; // leaves the soft break
}

const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

// After this many right answers in a sitting, the subject's friend sometimes says the praise instead.
export const FRIEND_PRAISE_AFTER = 3;

// What is said for a right answer (game feel, phase 5). Usually one of the app's praise lines; from the fourth
// right answer of a sitting, about one time in three, a cheer in the subject friend's own words instead. Never
// both. Everything is chosen from the question's seed, so the same question always gets the same words.
// `last` remembers the friend's last cheer, so it never says the same one twice running.
// The words, and whose voice says them: a friend's own cheer is in that friend's voice; the usual praise is the
// friend's too once the server speaks with the new voices (plan section 20: inside a subject its friend says
// everything), and Sprout's until then, as before the switch.
// A Hindi question is praised in Hindi, by Mithu: the usual praise and Mithu's own cheers both (plan section 22).
export function praiseFor(q: Question, rightBefore: number, who: Who, last: { index: number | null }): { say: Say; who: Who } {
  if (isHindiQuestion(q)) {
    const usual = { say: makeRng(q.seed).pick(HINDI_PRAISE), who };
    if (rightBefore < FRIEND_PRAISE_AFTER) return usual;
    const chance = makeRng((q.seed ^ 0x2f6b1d) >>> 0);
    if (chance.int(0, 2) !== 0) return usual;
    const cheer = pickMithuCheer(last.index, chance);
    last.index = cheer.index;
    return { say: cheer.say, who };
  }
  const praise = { say: makeRng(q.seed).pick(PRAISE).say, who: newVoicesOn() ? who : ('sprout' as Who) };
  if (rightBefore < FRIEND_PRAISE_AFTER) return praise;
  const roll = makeRng((q.seed ^ 0x2f6b1d) >>> 0);
  if (roll.int(0, 2) !== 0) return praise;
  const line = pickLine(who, 'cheer', last.index, roll);
  last.index = line.index;
  return { say: line.say, who };
}

// `testing`: the short test on a new skill asks at the hardest level this child is asked on it (`maxLevelFor`: a
// young child's ceiling, when the skill has one).
// `heard`: the words this child has passed by ear, for a Hindi letters skill (the listening gate, hindiGate.ts).
export function pickQuestion(child: Child, skill: Skill, state: SkillState, keys: readonly string[], testing = false, heard: ReadonlySet<string> | null = null): Question {
  const top = maxLevelFor(skill, child.grade);
  const level = testing ? top : levelToAsk(state.score, lastWasMiss(state), top);
  // n is how many answers the child has already given on this skill.
  return nextQuestion(skill.id, level, seedFor(child.id, skill.id, 'practice', state.attempts), keys, gateFor(skill, heard));
}

// `sessions` is set for a pick in a Play run: it lasts one session length, then stops for the next pick.
// Practice opened by itself has no sessions: it carries on until the score reaches 100, or the child leaves.
// `stopAfter` is set when practice is one part of a run through today's plan: after that many answers it calls
// `onStop` (the run goes on to the next part) instead of asking another question.
// `rate` is the speed everything here is said at: the screen's own (`useVoiceSpeed`, which follows the child's turtle
// button); left out, the child's setting.
export function usePractice(child: Child, skill: Skill, options: { sessions?: boolean; stopAfter?: number; onStop?: () => void; rate?: number } = {}): Practice {
  const rate = options.rate ?? child.settings.speechRate;
  // Read when a line is said, so a tap on the turtle changes the very next thing spoken.
  const said = useRef(rate);
  useEffect(() => {
    said.current = rate;
  }, [rate]);
  // The skill's subject friend, who may cheer in its own words; and the voice that says everything else here: the
  // same friend once the server speaks with the new voices, Sprout until then (plan section 20).
  const friend = castFor(skill.subject);
  const voice = voiceFor(skill.subject);
  const sessions = options.sessions === true;
  const stopAfter = options.stopAfter;
  const onStop = options.onStop;
  const [phase, setPhase] = useState<PracticePhase>('loading');
  const [question, setQuestion] = useState<Question | null>(null);
  const [state, setState] = useState<SkillState | null>(null);
  const [answered, setAnswered] = useState(0);
  const [run, setRun] = useState(0);
  const runSoFar = useRef(0);
  const [right, setRight] = useState(0);
  const [startStage, setStartStage] = useState<GrowthStage>(0);
  const [response, setResponse] = useState<Response | null>(null);
  const [lastResponse, setLastResponse] = useState<Response | null>(null);
  const [milestone, setMilestone] = useState<number | null>(null);
  const [again, setAgain] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [startedAt, setStartedAt] = useState<string | null>(null);
  const [testing, setTesting] = useState(false);
  // 3 hints for each part: a Play pick's session, or this part of today's plan. Practice opened by itself has no
  // parts, so the 3 come back every 10 answers.
  const hintBook = useHintBook(answered, sessions ? child.settings.sessionLength : stopAfter !== undefined ? undefined : HINT_REFILL_EVERY);

  // What the answer flow needs between renders.
  const usedHint = hintBook.usedOn;
  const live = useRef<{
    state: SkillState | null;
    session: Session | null;
    keys: string[];
    heard: ReadonlySet<string> | null; // the words heard by ear, for a Hindi letters skill; null when nothing is gated
    question: Question | null;
    shownAt: Date;
    answered: number;
    pending: AnswerOutcome | null; // an answer worked out but not yet saved, kept for a retry
    inFlight: Promise<Session | null> | null; // the answer being saved now, and the session it writes (null: it failed)
    crossed: number[];
    regained: boolean; // this answer won back a medal a review had taken: no milestone is crossed a second time
    testLeft: number; // questions still to come in the short test on a new skill. 0 when there is no test
    right: number; // right answers in this sitting
    cheer: { index: number | null }; // the friend's last cheer, so it is not said twice running
    alive: boolean;
  }>({ state: null, session: null, keys: [], heard: null, question: null, shownAt: now(), answered: 0, pending: null, inFlight: null, crossed: [], regained: false, testLeft: 0, right: 0, cheer: { index: null }, alive: true });

  const show = useCallback(
    (next: SkillState, keys: string[]): void => {
      const q = pickQuestion(child, skill, next, keys, live.current.testLeft > 0, live.current.heard);
      live.current.question = q;
      live.current.shownAt = now();
      live.current.pending = null;
      setQuestion(q);
      setResponse(null);
      setLastResponse(null);
      setSaveError(null);
      setPhase('asking');
    },
    [child, skill],
  );

  // Load the child's place in this skill.
  useEffect(() => {
    const self = live.current;
    self.alive = true;
    void (async () => {
      try {
        const { repo } = await openRepo();
        const all = await repo.getSkillStates(child.id);
        const saved = all.find((s) => s.skillId === skill.id);
        const start = saved ?? newSkillState(child.id, skill.id, now().toISOString());
        // The skill before this one, mastered without a miss, earns a short test on this one, while the test is on.
        const before = ladderPrerequisite(skill.id);
        self.testLeft = SKIP_TEST_ON && earnsSkipTest(saved, all.find((s) => s.skillId === before)) ? SKIP_TEST_QUESTIONS : 0;
        setTesting(self.testLeft > 0);
        const attempts = await repo.listAttempts(child.id, { skillId: skill.id, limit: 12 });
        const heard = await heardFor(repo, child.id, [skill]);
        if (!self.alive) return;
        self.heard = heard;
        self.state = start;
        self.keys = recentKeys(attempts, skill);
        self.session = newSession(child, skill.id, now());
        self.answered = 0;
        self.right = 0;
        setState(start);
        setAnswered(0);
        setRight(0);
        setStartStage(growthStage(start.score, start.masteredAt !== null));
        setStartedAt(self.session.startedAt);
        show(start, self.keys);
        warmPraise(castFor(skill.subject));
      } catch (error) {
        logError(error);
        if (self.alive) setPhase('failed');
      }
    })();
    return () => {
      self.alive = false;
      stop();
      if (self.session) closeSessions([self.session], self.inFlight);
    };
  }, [child, skill, show]);

  const advance = useCallback((): void => {
    const self = live.current;
    if (!self.state) return;
    if (stopAfter !== undefined && onStop && self.answered >= stopAfter) {
      onStop();
      return;
    }
    if (sessions && self.answered > 0 && self.answered % child.settings.sessionLength === 0) {
      setPhase('break');
      void speak(LINES.nextOne, said.current, 'normal', voice);
      return;
    }
    show(self.state, self.keys);
  }, [child, show, sessions, stopAfter, onStop, voice]);

  const afterAnswer = useCallback((): void => {
    const self = live.current;
    const top = self.crossed.length > 0 ? Math.max(...self.crossed) : null;
    self.crossed = [];
    if (self.regained) {
      // Mastered again: the sitting ends as it did the first time, on a quieter card.
      self.regained = false;
      setAgain(true);
      setMilestone(100);
      setPhase('celebrating');
      void speak(LINES.gotItAgain, said.current, 'normal', voice);
      return;
    }
    if (top === null) {
      advance();
      return;
    }
    setMilestone(top);
    setPhase('celebrating');
    if (top === 100) playSfx('fanfare');
    const words = MILESTONE_WORDS[top];
    if (words) void speak([words.title, words.line], said.current, 'normal', voice);
  }, [advance, voice]);

  const tooSoon = useCallback((): boolean => now().getTime() - live.current.shownAt.getTime() < TIMING.tapGuardMs, []);

  const submit = useCallback(
    (given?: Response): void => {
      const self = live.current;
      const answer = given ?? response;
      const q = self.question;
      if (phase !== 'asking' || !answer || !q || !self.state || !self.session) return;
      // Taps in the first moments after a question appears are ignored.
      if (tooSoon()) return;
      setPhase('saving');
      setSaveError(null);
      // An answer owed another save is the one saved, so it stays the one shown.
      if (!self.pending) setLastResponse(answer);
      void (async () => {
        const outcome =
          self.pending ??
          recordAnswer({ child, skill, state: self.state as SkillState, session: self.session as Session, question: q, response: answer, shownAt: self.shownAt, answeredAt: now(), hinted: self.testLeft === 0 && usedHint(hintId(q)) });
        self.pending = outcome;
        try {
          // Each answer is saved before the next question renders. Leaving mid-session loses nothing.
          const save = openRepo().then(({ repo }) => repo.saveAnswer({ attempt: outcome.attempt, states: [outcome.state], session: outcome.session }));
          self.inFlight = save.then(() => outcome.session, () => null);
          await withinTime(save, TIMING.saveMaxMs);
        } catch (error) {
          logError(error);
          if (!self.alive) return;
          setSaveError(answerNotSaved(error));
          setPhase('asking');
          return;
        }
        if (!self.alive) return;
        self.pending = null;
        self.state = outcome.state;
        self.session = outcome.session;
        self.inFlight = null;
        self.keys = [...self.keys, q.key].slice(-6);
        self.answered += 1;
        self.crossed = outcome.milestones;
        self.regained = outcome.mastered && !outcome.milestones.includes(100);
        setState(outcome.state);
        setAnswered(self.answered);

        if (!outcome.correct) {
          self.testLeft = 0; // a miss ends the short test, and ordinary practice carries on
          setTesting(false);
          // No buzzer. It says "Not quite", then the explanation is read aloud, and it waits for "Got it".
          runSoFar.current = 0;
          setRun(0);
          setPhase('wrong');
          void speak(openingWords(q), said.current, 'normal', voice);
          return;
        }
        // The short test: every answer right and the skill is passed without practising it.
        if (self.testLeft > 0) {
          self.testLeft -= 1;
          if (self.testLeft === 0) setTesting(false);
          if (self.testLeft === 0) {
            const passed = passedByTest(outcome.state, now().toISOString());
            try {
              const { repo } = await openRepo();
              await repo.saveSkillState(passed);
              if (!self.alive) return;
              self.state = passed;
              self.crossed = [];
              setState(passed);
              playSfx('fanfare');
              setPhase('skipped');
              void speak(LINES.knownAlready, said.current, 'normal', voice);
              return;
            } catch (error) {
              // It could not be saved: the child simply carries on practising, with the two answers counted.
              logError(error);
            }
          }
        }
        // A run of right answers: the sound climbs a step with each one.
        playSfx('chime', runSoFar.current);
        runSoFar.current += 1;
        setRun(runSoFar.current);
        const praise = praiseFor(q, self.right, friend, self.cheer);
        self.right += 1;
        setRight(self.right);
        setPhase('correct');
        // The next question loads once the praise has finished: 1.2 seconds at the earliest, 2.5 at the latest.
        const spoken = speak(praise.say, said.current, 'normal', praise.who);
        await Promise.all([wait(TIMING.praiseMinMs), Promise.race([spoken, wait(praiseLimitMs(said.current))])]);
        if (self.alive) afterAnswer();
      })();
    },
    [afterAnswer, child, phase, response, skill, usedHint, friend, voice, tooSoon],
  );

  const gotIt = useCallback((): void => {
    if (phase !== 'wrong') return;
    stop();
    afterAnswer();
  }, [afterAnswer, phase]);

  const afterCelebration = useCallback((): void => {
    if (phase !== 'celebrating') return;
    stop();
    setMilestone(null);
    advance();
  }, [advance, phase]);

  const keepGoing = useCallback((): void => {
    const self = live.current;
    if (phase !== 'break' || !self.state) return;
    stop();
    show(self.state, self.keys);
  }, [phase, show]);

  return { phase, question, state, answered, run, right, startStage, response, lastResponse, milestone, again, saveError, startedAt, hints: testing ? null : hintBook, setResponse, submit, tooSoon, gotIt, afterCelebration, keepGoing };
}
