import { useCallback, useEffect, useRef, useState } from 'react';
import type { Who } from '../audio/voice';
import { PRAISE } from '../audio/say';
import { HINDI_PRAISE, isHindiQuestion } from '../audio/hindiLines';
import { TIMING, praiseLimitMs, readingMs } from './timing';
import { playSfx } from '../audio/sfx';
import { speak, stop } from '../audio/speech';
import { dropEarlyAsks, warmAll } from '../audio/voice';
import { check } from '../engine/check';
import { makeRng } from '../engine/rng';
import type { Question, Response, Say } from '../engine/types';
import { NO_CUE, partCue, whyCue } from '../lessons/actor';
import type { HostCue } from '../lessons/actor';
import type { Lesson, Moment, Turn } from '../lessons/types';

// The praise after a lesson turn answered right. A Hindi turn is praised in Hindi, as in practice: Mithu said
// "That's right." in English (Dec 12, 2026).
export function lessonPraise(question: Question, attempt: number): Say {
  const pick = makeRng(question.seed + attempt);
  return isHindiQuestion(question) ? pick.pick(HINDI_PRAISE) : pick.pick(PRAISE).say;
}

// Runs a lesson that teaches (plan section 16). Moments play one after another; a turn waits for the child.
// A miss plays the turn's why, then asks the same question once more; a second miss shows the answer.
export type TeachPhase =
  | 'showing' // a moment of the lesson
  | 'asking' // a turn, first try
  | 'why' // the turn's why, after a miss
  | 'again' // the turn, second try
  | 'shown' // the turn's answer, after a second miss: waits for Next
  | 'done';


export interface Teach {
  phase: TeachPhase;
  paused: boolean;
  moment: Moment | null; // what the stage shows now
  turn: Turn | null; // the turn being answered
  attempt: number; // changes for each try, to give the question a fresh component
  partIndex: number;
  partCount: number;
  response: Response | null;
  setResponse: (response: Response | null) => void;
  submit: () => void;
  next: () => void; // after a shown answer
  togglePause: () => void;
  restart: () => void;
  goTo: (partIndex: number) => void; // replay from this part (a chapter dot)
  cue: HostCue; // the host's look, nod or hop for the moment on show
  talking: boolean; // the lesson is saying something now (the host moves its mouth)
  cheering: boolean; // a turn was just answered right (the host hops, confetti falls)
}

// `who`: the friend of the skill's subject, who says every moment, turn and praise (plan section 20).
// `held`: something covers the lesson (a video). It keeps its place and says nothing until that goes.
export function useTeach(lesson: Lesson, rate: number, who: Who, held = false): Teach {
  const [partIndex, setPartIndex] = useState(0);
  const [phase, setPhase] = useState<TeachPhase>(() => (lesson.parts[0]?.kind === 'turn' ? 'asking' : 'showing'));
  const [whyIndex, setWhyIndex] = useState(0);
  const [pausedByChild, setPaused] = useState(false);
  const paused = pausedByChild || held;
  const [attempt, setAttempt] = useState(0);
  const [response, setResponse] = useState<Response | null>(null);
  const [lastMoment, setLastMoment] = useState<Moment | null>(null);
  const [talking, setTalking] = useState(false);
  const [cheering, setCheering] = useState(false);
  // Says something and marks the host as talking while it is said.
  // A line cut off by the next one ends after that one has begun: only the latest line may end the talking.
  const lines = useRef(0);
  const sayNow = useCallback(async (...args: Parameters<typeof speak>): Promise<boolean> => {
    const mine = (lines.current += 1);
    setTalking(true);
    try {
      return await speak(...args);
    } finally {
      if (mine === lines.current) setTalking(false);
    }
  }, []);
  const alive = useRef(true);
  const praising = useRef(false); // a right answer is being praised: further taps wait
  const jumps = useRef(0); // goes up when the child jumps to a chapter, so a praise still running does not move on

  useEffect(() => {
    alive.current = true;
    // Each line is asked for at the pace it is said at (a turn's question at the normal one), or the early ask is wasted.
    for (const each of lesson.parts) {
      if (each.kind === 'show') warmAll([each.moment.say], 'lesson', who);
      else {
        warmAll([each.turn.question.prompt.speak], 'normal', who);
        warmAll(each.turn.why.map((why) => why.say), 'lesson', who);
      }
    }
    return () => {
      alive.current = false;
      dropEarlyAsks();
      stop();
    };
  }, [lesson, who]);

  const part = lesson.parts[partIndex];
  const turn = part?.kind === 'turn' ? part.turn : null;

  const goTo = useCallback(
    (index: number): void => {
      const next = lesson.parts[index];
      setResponse(null);
      setWhyIndex(0);
      setAttempt((n) => n + 1);
      setPartIndex(index);
      if (!next) setPhase('done');
      else setPhase(next.kind === 'turn' ? 'asking' : 'showing');
    },
    [lesson],
  );

  const current: Moment | null =
    phase === 'showing' && part?.kind === 'show' ? part.moment : phase === 'why' && turn ? (turn.why[whyIndex] ?? null) : phase === 'shown' && turn ? (turn.why.at(-1) ?? null) : null;

  useEffect(() => {
    if (current) setLastMoment(current);
  }, [current]);

  // Say a moment, wait a little, move on.
  useEffect(() => {
    if (paused || (phase !== 'showing' && phase !== 'why') || !current) return;
    let cancelled = false;
    void (async () => {
      const said = await sayNow(current.say, rate, 'lesson', who);
      if (!said && !cancelled) await new Promise((resolve) => setTimeout(resolve, readingMs(current.text, rate)));
      await new Promise((resolve) => setTimeout(resolve, TIMING.momentGapMs));
      if (cancelled || !alive.current) return;
      if (phase === 'showing') goTo(partIndex + 1);
      else if (turn && whyIndex + 1 < turn.why.length) setWhyIndex(whyIndex + 1);
      else {
        setResponse(null);
        setAttempt((n) => n + 1);
        setPhase('again');
      }
    })();
    return () => {
      cancelled = true;
      stop();
    };
    // `attempt` goes up on every jump, so choosing the chapter already on show plays it again.
  }, [paused, phase, current, partIndex, whyIndex, turn, rate, goTo, sayNow, attempt, who]);

  // A turn reads its question aloud as it appears.
  useEffect(() => {
    if (paused || !turn || (phase !== 'asking' && phase !== 'again')) return;
    void sayNow(turn.question.prompt.speak, rate, 'normal', who);
    return () => stop();
  }, [paused, phase, turn, attempt, rate, sayNow, who]);

  // The answer after a second miss is said once.
  useEffect(() => {
    if (phase !== 'shown' || !current) return;
    void sayNow(current.say, rate, 'lesson', who);
    return () => stop();
  }, [phase, current, rate, sayNow, who]);

  const submit = useCallback((): void => {
    if (!turn || !response || praising.current || (phase !== 'asking' && phase !== 'again')) return;
    if (check(turn.question, response)) {
      praising.current = true;
      playSfx('chime');
      setCheering(true);
      const praise = { say: lessonPraise(turn.question, attempt) };
      const jump = jumps.current;
      void (async () => {
        // As in practice, praise that is slow to come is not waited for: Check would be dead meanwhile.
        await Promise.race([sayNow(praise.say, rate, 'normal', who), new Promise((resolve) => setTimeout(resolve, praiseLimitMs(rate)))]);
        await new Promise((resolve) => setTimeout(resolve, TIMING.momentGapMs));
        if (jump !== jumps.current) return; // the child chose a chapter meanwhile
        praising.current = false;
        setCheering(false);
        if (alive.current) goTo(partIndex + 1);
      })();
      return;
    }
    stop();
    setResponse(null);
    if (phase === 'asking') {
      setWhyIndex(0);
      setPhase('why');
    } else {
      setPhase('shown');
    }
  }, [turn, response, phase, attempt, rate, partIndex, goTo, sayNow, who]);

  // The child picks where to play from: whatever was being said stops, and play goes on from there.
  const jumpTo = useCallback(
    (index: number): void => {
      jumps.current += 1;
      praising.current = false;
      stop();
      setCheering(false);
      setPaused(false);
      goTo(index);
    },
    [goTo],
  );

  const cue = phase === 'showing' ? partCue(lesson, partIndex) : phase === 'why' && turn ? whyCue(turn, whyIndex) : NO_CUE;

  return {
    phase,
    paused,
    moment: current ?? lastMoment,
    turn,
    attempt,
    partIndex,
    partCount: lesson.parts.length,
    response,
    setResponse,
    submit,
    next: () => goTo(partIndex + 1),
    togglePause: () => {
      if (!pausedByChild) stop();
      setPaused(!pausedByChild);
    },
    talking,
    cheering,
    cue,
    goTo: jumpTo,
    restart: () => {
      setLastMoment(null);
      jumpTo(0);
    },
  };
}
