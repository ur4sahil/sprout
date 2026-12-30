import { useCallback, useEffect, useRef, useState } from 'react';
import { playSfx } from '../audio/sfx';
import { speak, stop } from '../audio/speech';
import { openingWords } from '../audio/stepSay';
import type { Skill } from '../content/catalogue';
import { skillById } from '../content/catalogue';
import { LADDERS } from '../content/ladders';
import type { Question, Response } from '../engine/types';
import { now } from '../lib/clock';
import { logError, answerNotSaved } from '../lib/errorLog';
import { openRepo } from '../storage/index';
import type { Child, Session, SkillState } from '../storage/schema';
import { newSkillState } from '../storage/schema';
import { heardFor } from './hindiGate';
import { mixable, mixedBagOrder, mixedTurn } from './mixedBag';
import { newSession, recentKeys, recordAnswer } from './practiceRecord';
import { closeSessions, withinTime } from './saving';
import { TIMING, praiseLimitMs } from './timing';
import { warmPraise } from '../audio/warmPraise';
import { hintId } from './hints';
import type { HintAllowance } from './useHintBook';
import { useHintBook } from './useHintBook';
import { castFor, voiceFor } from '../cast';
import { praiseFor } from './usePractice';

// Runs one Mixed bag (plan section 17). Every answer is saved as ordinary practice on its skill, so its Skill Score
// moves as in practice; a miss shows the "Not quite" walk-through. A skill that reaches 100 during the bag is done:
// its later turns go to
// the bag's other skills, so the bag still asks as many as the plan's card says.

export type MixedPhase = 'loading' | 'asking' | 'saving' | 'correct' | 'wrong' | 'done' | 'none' | 'failed';

export interface MixedBag {
  phase: MixedPhase;
  question: Question | null;
  skill: Skill | null;
  asked: number;
  right: number;
  total: number;
  response: Response | null;
  lastResponse: Response | null;
  saveError: string | null;
  hints: HintAllowance; // 3 for the whole bag
  skipsLeft: number; // MIXED_SKIPS for the whole bag
  setResponse: (response: Response | null) => void;
  submit: () => void;
  gotIt: () => void;
  skip: () => void;
}

// Skips in one bag (the owner's choice, Nov 22, 2026). A skipped question is left out: nothing is saved, no score moves,
// and its turn comes again at the end of the bag with another question, so the bag still asks as many.
export const MIXED_SKIPS = 3;

// The topic a skill belongs to: its ladder.
const topicOf = (skillId: string | null): string | undefined => LADDERS.find((ladder) => skillId !== null && ladder.skillIds.includes(skillId))?.id;

const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

// `rate` is the speed everything here is said at: the screen's own (`useVoiceSpeed`, which follows the child's turtle
// button); left out, the child's setting.
// `run`: Hindi practice as a mix (the owner's choice, Dec 5, 2026; hindiMix.ts) runs here too, with the order the plan
// gives (its skills interleaved). Its answers are ordinary practice, not a Mixed bag's (its sessions are not `mixed`), so
// they count for the plan's Hindi part; and it has no skips. Read once, as the run opens.
// `bagHindi`: the Hindi skills the bag may ask as its Hindi topic (the plan's mixed part, `hindiSkills`).
// `left`: the most this bag asks, what is left of today's bag; null for a whole one. Read once, as the bag opens.
export function useMixedBag(child: Child, rate: number = child.settings.speechRate, run: { order: readonly string[] } | null = null, bagHindi: readonly string[] = [], left: number | null = null): MixedBag {
  const most = useRef(left);
  const runOrder = useRef(run);
  const hindiTopic = useRef(bagHindi);
  // Read when a line is said, so a tap on the turtle changes the very next thing spoken.
  const said = useRef(rate);
  useEffect(() => {
    said.current = rate;
  }, [rate]);
  const [phase, setPhase] = useState<MixedPhase>('loading');
  const [question, setQuestion] = useState<Question | null>(null);
  const [skill, setSkill] = useState<Skill | null>(null);
  const [asked, setAsked] = useState(0);
  const [right, setRight] = useState(0);
  const [total, setTotal] = useState(0);
  const [response, setResponse] = useState<Response | null>(null);
  const [lastResponse, setLastResponse] = useState<Response | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const hints = useHintBook(asked);
  const [skipsLeft, setSkipsLeft] = useState(run ? 0 : MIXED_SKIPS);
  const usedHint = hints.usedOn;

  const live = useRef<{
    order: string[];
    at: number; // the next turn in the order
    states: Map<string, SkillState>;
    keys: Map<string, string[]>; // each skill's latest question keys, so a question is not asked twice running
    sessions: Map<string, Session>;
    heard: ReadonlySet<string> | null; // the words heard by ear, for a Hindi letters skill (the listening gate)
    last: string | null; // the skill asked last
    question: Question | null;
    skill: Skill | null;
    shownAt: Date;
    pending: ReturnType<typeof recordAnswer> | null;
    inFlight: Promise<Session | null> | null; // the answer being saved now, and the session it writes (null: it failed)
    right: number; // right answers in this bag
    cheer: { index: number | null }; // the friend's last cheer, so it is not said twice running
    alive: boolean;
  }>({ order: [], at: 0, states: new Map(), keys: new Map(), sessions: new Map(), heard: null, last: null, question: null, skill: null, shownAt: now(), pending: null, inFlight: null, right: 0, cheer: { index: null }, alive: true });

  // Shows the next turn whose skill is not yet mastered; ends the bag when none is left.
  const next = useCallback((): void => {
    const self = live.current;
    const stateFor = (id: string): SkillState => self.states.get(id) ?? newSkillState(child.id, id, now().toISOString());
    while (self.at < self.order.length) {
      let id = self.order[self.at] as string;
      self.at += 1;
      // A skill mastered during the bag or the run hands its turn to another of its skills, one not asked just now where
      // there is one (in a bag, one of another topic first, so two turns in a row stay on different topics).
      if (!mixable(stateFor(id))) {
        const others = [...new Set(self.order)].filter((each) => mixable(stateFor(each)) && skillById(each));
        const swap = (runOrder.current ? undefined : others.find((each) => topicOf(each) !== topicOf(self.last))) ?? others.find((each) => each !== self.last) ?? others[0];
        if (!swap) break;
        id = swap;
      }
      const found = skillById(id);
      // A topic's next skill may not be started yet: it begins here, from a blank score.
      const state = stateFor(id);
      if (!found || !mixable(state)) continue;
      self.states.set(id, state);
      self.last = id;
      const q = mixedTurn(child, found, state, self.keys.get(id) ?? [], self.heard);
      self.question = q;
      self.skill = found;
      self.shownAt = now();
      self.pending = null;
      setSkill(found);
      setQuestion(q);
      setResponse(null);
      setLastResponse(null);
      setSaveError(null);
      setPhase('asking');
      return;
    }
    setQuestion(null);
    setPhase('done');
  }, [child]);

  useEffect(() => {
    const self = live.current;
    self.alive = true;
    void (async () => {
      try {
        const { repo } = await openRepo();
        const states = await repo.getSkillStates(child.id);
        const order = runOrder.current ? [...runOrder.current.order] : mixedBagOrder(states, LADDERS, child, hindiTopic.current).slice(0, most.current ?? undefined);
        if (!self.alive) return;
        if (order.length === 0) {
          setPhase('none');
          return;
        }
        self.order = order;
        self.at = 0;
        self.right = 0;
        self.states = new Map(states.map((state) => [state.skillId, state]));
        const attempts = await repo.listAttempts(child.id, {});
        self.heard = await heardFor(repo, child.id, [...new Set(order)].flatMap((id) => skillById(id) ?? []));
        for (const id of new Set(order)) {
          const found = skillById(id);
          if (found) self.keys.set(id, recentKeys(attempts.filter((attempt) => attempt.skillId === id), found));
        }
        if (!self.alive) return;
        setTotal(order.length);
        next();
        for (const subject of new Set(order.flatMap((id) => skillById(id)?.subject ?? []))) warmPraise(castFor(subject));
      } catch (error) {
        logError(error);
        if (self.alive) setPhase('failed');
      }
    })();
    return () => {
      self.alive = false;
      stop();
      closeSessions([...self.sessions.values()], self.inFlight);
    };
  }, [child, next]);

  const submit = useCallback((): void => {
    const self = live.current;
    const q = self.question;
    const current = self.skill;
    const state = current ? self.states.get(current.id) : undefined;
    if (phase !== 'asking' || !response || !q || !current || !state) return;
    if (now().getTime() - self.shownAt.getTime() < TIMING.tapGuardMs) return;
    setPhase('saving');
    setSaveError(null);
    // An answer owed another save is the one saved, so it stays the one shown.
    if (!self.pending) setLastResponse(response);
    void (async () => {
      const session = self.sessions.get(current.id) ?? { ...newSession(child, current.id, now()), mixed: runOrder.current === null };
      const outcome = self.pending ?? recordAnswer({ child, skill: current, state, session, question: q, response, shownAt: self.shownAt, answeredAt: now(), hinted: usedHint(hintId(q)) });
      self.pending = outcome;
      try {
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
      self.inFlight = null;
      self.sessions.set(current.id, outcome.session);
      self.states.set(current.id, outcome.state);
      self.keys.set(current.id, [...(self.keys.get(current.id) ?? []), q.key].slice(-6));
      setAsked((n) => n + 1);
      // The friend in the corner is the one for this question's subject, so it is the one who may cheer, and once the
      // server speaks with the new voices it says what follows the question too (Sprout until then).
      if (!outcome.correct) {
        setPhase('wrong');
        void speak(openingWords(q), said.current, 'normal', voiceFor(current.subject));
        return;
      }
      const praise = praiseFor(q, self.right, castFor(current.subject), self.cheer);
      self.right += 1;
      setRight((n) => n + 1);
      setPhase('correct');
      playSfx('chime');
      const spoken = speak(praise.say, said.current, 'normal', praise.who);
      await Promise.all([wait(TIMING.praiseMinMs), Promise.race([spoken, wait(praiseLimitMs(said.current))])]);
      if (self.alive) next();
    })();
  }, [child, next, phase, response, usedHint]);

  const gotIt = useCallback((): void => {
    if (phase !== 'wrong') return;
    stop();
    next();
  }, [next, phase]);

  const skip = useCallback((): void => {
    const self = live.current;
    const q = self.question;
    const current = self.skill;
    if (phase !== 'asking' || skipsLeft <= 0 || !q || !current || self.pending) return;
    stop();
    setSkipsLeft((n) => n - 1);
    // The skipped question is not asked again soon; its turn goes to the end of the bag.
    self.keys.set(current.id, [...(self.keys.get(current.id) ?? []), q.key].slice(-6));
    self.order.push(current.id);
    next();
  }, [next, phase, skipsLeft]);

  return { phase, question, skill, asked, right, total, response, lastResponse, saveError, hints, skipsLeft, setResponse, submit, gotIt, skip };
}
