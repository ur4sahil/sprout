import { useEffect, useState } from 'react';
import { isMuted } from '../audio/mute';
import { isSpeechAvailable } from '../audio/speech';
import type { Skill } from '../content/catalogue';
import { CATALOGUE } from '../content/catalogue';
import { canonicalJson } from '../engine/canonical';
import { LADDERS } from '../content/ladders';
import { allGenerators, generateQuestion } from '../content/registry';
import type { TodayPick } from '../engine/recommend';
import { maxLevelFor, offeredToChild } from '../engine/grades';
import { rankCandidates, recommend } from '../engine/recommend';
import { allDueForReview, reviewForToday } from '../engine/review';
import { seedFor } from '../engine/seed';
import { lastWasMiss, levelToAsk } from '../engine/skillscore';
import { addDays, localDay, now } from '../lib/clock';
import { logError } from '../lib/errorLog';
import { inStepWithServer, openRepo } from '../storage/index';
import type { Attempt, Child, DayPlan, DiagnosticResult, Plan, PrintedSheet, Session, SkillState } from '../storage/schema';
import type { BothProgress, SchoolSubject } from './checkIn';
import { checkInToday, isFirstVisit, latestPlacements } from './checkIn';
import type { PlanPart } from './todaysPlan';
import { planToday } from './todaysPlan';

// What a child's home screen needs to know about today: picks, the daily goal, reviews due and minutes used.

export interface ChildDay {
  states: SkillState[];
  picks: TodayPick[];
  answeredToday: number;
  minutesToday: number;
  limitReached: boolean; // the parent's daily minutes are used up
  reviewsDue: string[]; // skill ids: what is left of today's one review (reviewForToday)
  checkIn: SchoolSubject | null; // the check-in sitting offered today, if any
  firstVisit: boolean; // the child has never opened the check-in
  plan: PlanPart[]; // today's plan (plan section 18)
  remember: DayPlan | null; // the plan to keep for today, when it has a choice not kept yet (loadChildDay saves it)
}

const READY = (): Set<string> => new Set(allGenerators().map((generator) => generator.skillId));

// Whether the next question this child would get on a skill is a listen question.
export function isListenNext(child: Child, skill: Skill, state: SkillState | undefined): boolean {
  const level = levelToAsk(state?.score ?? 0, state ? lastWasMiss(state) : false, maxLevelFor(skill, child.grade));
  return generateQuestion(skill.id, level, seedFor(child.id, skill.id, 'practice', state?.attempts ?? 0)).mode === 'listen';
}

export function summariseDay(input: {
  child: Child;
  nowIso: string;
  states: SkillState[];
  attempts: Attempt[]; // the last 14 days
  sessions: Session[];
  plans: Plan[];
  diagnostics: DiagnosticResult[];
  progress?: BothProgress; // left out: nothing to check in on
  canListen: boolean;
  skills?: readonly Skill[];
  dayPlan?: DayPlan | null; // the plan kept for this child's day, if any
  sheets?: readonly PrintedSheet[]; // the child's printed sheets
}): ChildDay {
  const { child, nowIso, states, attempts, sessions, plans, diagnostics, canListen } = input;
  const skills = input.skills ?? CATALOGUE;
  const ready = READY();
  const today = localDay(new Date(nowIso));
  const todays = attempts.filter((attempt) => attempt.day === today);

  const placements = latestPlacements(diagnostics);

  const attemptsLast14Days: Record<string, number> = {};
  for (const attempt of attempts) attemptsLast14Days[attempt.skillId] = (attemptsLast14Days[attempt.skillId] ?? 0) + 1;

  const lastSession = sessions.filter((session) => session.kind === 'practice' && session.questions > 0).sort((a, b) => a.startedAt.localeCompare(b.startedAt)).at(-1);
  const stateOf = (skillId: string): SkillState | undefined => states.find((state) => state.skillId === skillId);

  const recommendInput = {
    childId: child.id,
    grade: child.grade,
    hindi: child.settings.hindi,
    nowIso,
    skills,
    ladders: LADDERS,
    states,
    plans,
    placements,
    attemptsLast14Days,
    lastSessionSkillId: lastSession?.skillId ?? null,
    canListen,
    isListenNext: (skillId: string) => {
      const skill = skills.find((row) => row.id === skillId);
      return skill !== undefined && ready.has(skillId) && isListenNext(child, skill, stateOf(skillId));
    },
    hasGenerator: (skillId: string) => ready.has(skillId),
  };
  const picks = recommend(recommendInput);

  // Minutes are the sum of the day's answer times. Each is already capped at two minutes.
  const minutesToday = todays.reduce((sum, attempt) => sum + attempt.ms, 0) / 60_000;
  // A skill the child is not offered (offeredToChild) is never reviewed either.
  const offered = (skillId: string): boolean => {
    const skill = skills.find((row) => row.id === skillId);
    return skill !== undefined && offeredToChild(skill, child);
  };
  // One review a day: what is left of today's session (reviewForToday), never a second session.
  const reviewedToday = new Set(todays.filter((attempt) => attempt.kind === 'review').map((attempt) => attempt.skillId));
  const reviewsDue = reviewForToday(
    allDueForReview(states, nowIso)
      .map((state) => state.skillId)
      .filter((skillId) => ready.has(skillId) && offered(skillId)),
    reviewedToday,
  );
  const planned = planToday({ child, today, states, picks: rankCandidates(recommendInput), reviewsDue, attempts, sessions, remembered: input.dayPlan ?? null, sheets: input.sheets ?? [], nowIso });
  return {
    states,
    picks,
    answeredToday: todays.length,
    minutesToday,
    // Minutes a parent added today through the gate count on top of the daily limit.
    limitReached: child.settings.dailyMinutes > 0 && minutesToday >= child.settings.dailyMinutes + (child.settings.extraMinutes.day === today ? child.settings.extraMinutes.minutes : 0),
    reviewsDue,
    checkIn: input.progress ? checkInToday(child.grade, input.progress, today) : null,
    firstVisit: input.progress ? isFirstVisit(child.grade, input.progress) : false,
    plan: planned.plan,
    remember: planned.remember,
  };
}

// The one place a child's day is loaded, and so the one place the day's plan is kept: a choice the plan made just now
// (the day's first plan, a subject added, a skill that gave way) is saved before the day is handed back, through the
// Repo, so it reaches the other devices, but only once this device is in step with the server (inStepWithServer).
// A failed save fails the load, which every screen shows.
export async function loadChildDay(child: Child): Promise<ChildDay> {
  const { repo } = await openRepo();
  // Asked before anything is read, so a merge that ends while this load is reading cannot pass for one before it.
  const inStep = await inStepWithServer();
  const nowIso = now().toISOString();
  const [states, attempts, sessions, plans, diagnostics, math, ela, dayPlan, sheets] = await Promise.all([
    repo.getSkillStates(child.id),
    repo.listAttempts(child.id, { since: addDays(nowIso, -14) }),
    repo.listSessions(child.id, addDays(nowIso, -14)),
    repo.listPlans(),
    repo.listDiagnostics(child.id),
    repo.getDiagnosticProgress(child.id, 'math'),
    repo.getDiagnosticProgress(child.id, 'ela'),
    repo.getDayPlan(child.id),
    repo.listPrintedSheets(child.id),
  ]);
  const input = { child, nowIso, states, attempts, sessions, plans, diagnostics, progress: { math, ela }, canListen: !isMuted() && isSpeechAvailable(), sheets };
  const day = summariseDay({ ...input, dayPlan });
  if (!day.remember) return day;
  // A device that has not merged the server's records since it opened chooses from an old copy: the plan is shown,
  // and chosen again (and kept) once the device has caught up.
  if (!inStep) return { ...day, remember: null };
  // Kept joined with whatever arrived from another device meanwhile; if that changed a choice, the day is worked out
  // once more from the plan as it is now kept.
  const kept = await repo.saveDayPlan(day.remember);
  return canonicalJson(kept) === canonicalJson(day.remember) ? { ...day, remember: null } : { ...summariseDay({ ...input, dayPlan: kept }), remember: null };
}

// Loads the child's day once for a screen. `failed` means saved data could not be read.
export function useChildDay(child: Child | null): { day: ChildDay | null; failed: boolean } {
  const [day, setDay] = useState<ChildDay | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!child) return;
    let alive = true;
    void loadChildDay(child)
      .then((loaded) => {
        if (alive) setDay(loaded);
      })
      .catch((error: unknown) => {
        logError(error);
        if (alive) setFailed(true);
      });
    return () => {
      alive = false;
    };
  }, [child]);
  return { day, failed };
}
