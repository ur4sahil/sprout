import { skillById } from '../content/catalogue';
import { LADDERS, ladderOf } from '../content/ladders';
import type { Skill } from '../content/catalogue';
import type { TodayPick } from '../engine/recommend';
import type { Attempt, Child, DayPlan, PlannedSkill, PrintedSheet, Session, SkillState } from '../storage/schema';
import { isPlacedPast } from '../engine/fastTrack';
import { offeredToChild, subjectOffered, withinGrade } from '../engine/grades';
import { localDayOf } from '../lib/clock';
import { REVIEW_QUESTIONS, lostMedal } from '../engine/review';
import type { MixShare } from './hindiMix';
import { HINDI_MIX_MOST, HINDI_MIX_QUESTIONS, byHindiOrder, hindiInProgress, isHindiSkill, mixShares, nextHindiSkill } from './hindiMix';
import { inProgress, mixedBagOrder } from './mixedBag';

// Today's plan (plan section 18): one list in order, each part ticked off when done.
// 1. Review the mastered skills that are due. 2. Practice: one skill in each subject the grown-up picked (Math,
// Language Arts, Reasoning; the owner's choice, Nov 18, 2026; and Hindi for a child with Hindi on, plan section 22). 3. A new skill. 4. The Mixed bag, open whenever there
// are two topics to mix (mixedBag.ts).
// Each part has a fixed size; a grown-up sets the parts for each child. The home screen's goal is the plan's
// questions added up (the owner's choice, Nov 18, 2026), so there is one goal for the day, not two.

// Hindi's part comes after the others, and only for a child with Hindi on (its skills are not offered otherwise).
const SUBJECTS: readonly Skill['subject'][] = ['math', 'ela', 'reasoning', 'hindi'];

export const KEEP_GOING_QUESTIONS = 10; // answers today on a Practice skill to tick it off
export const NEW_QUESTIONS = 5; // answers today on the new skill to tick it off
export const MIXED_QUESTIONS = 20; // the most a Mixed bag asks: 5 from each of up to 4 topics (the owner's choice, Nov 21, 2026)

export type PlanPart =
  | { kind: 'review'; skillIds: string[]; answered: number; done: boolean } // skillIds: the ones still due
  // Hindi's Practice part is a mix (hindiMix.ts): `mix` holds its 1 to 3 skills, each with its share of the 10 and its
  // answers today; `skillId` is the first of them and `answered` all their answers. Other subjects have no `mix`.
  // `unseen`: the child has never answered the skill, so the part opens on its lesson choice, like a new skill's.
  | { kind: 'keepGoing'; subject: Skill['subject']; skillId: string; answered: number; done: boolean; mix?: MixShare[]; unseen?: true }
  // `hindi`: today's new Hindi skill, its lesson day (one a day at most; it joins the Hindi mix tomorrow).
  | { kind: 'new'; skillId: string; answered: number; done: boolean; hindi?: boolean }
  // size: the questions this bag asks; locked: nothing to mix yet. hindiSkills: the Hindi skills the bag may ask as its
  // Hindi topic (the day's Hindi mix; the owner's choice, Dec 5, 2026), for the bag's screen and the printed sheet.
  | { kind: 'mixed'; answered: number; size: number; done: boolean; locked: boolean; hindiSkills?: string[] };

export interface PlanInput {
  child: Child;
  today: string; // the local day
  states: readonly SkillState[];
  picks: readonly TodayPick[]; // every candidate in priority order (rankCandidates)
  reviewsDue: readonly string[];
  attempts: readonly Attempt[]; // recent attempts; today's are picked out by day
  sessions: readonly Session[]; // recent sessions; tells which answers were in a Mixed bag
  remembered?: DayPlan | null; // the plan kept for this child; one for another day is not read
  sheets?: readonly PrintedSheet[]; // the child's printed sheets; today's plan sheets are picked out
  nowIso?: string; // the time a choice made now is kept with; left out, the start of time (a plan nobody keeps)
}

// The plan is remembered (the owner's choice, Nov 30, 2026). The first time a day's plan is made, the new skill and
// each subject's Practice skill are kept (DayPlan), and they stay for that day: nothing is guessed again from what was
// answered, so marking a sheet or practising cannot move a part to another skill. A part is started once it has an
// answer today or is on a plan sheet printed today, and a started part never moves. One not started gives way when its
// skill can no longer be asked (retired, not offered to the child, placed past), when a grown-up changed the child's
// settings or a skill plan after it was chosen, or (a Practice part only) when the child practised another skill of
// that subject today. A subject turned on during the day gets a skill, which is kept too.
// `remember` is the plan to keep, or null when nothing changed: the one place that loads a child's day saves it.
export function planToday(input: PlanInput): { plan: PlanPart[]; remember: DayPlan | null } {
  const { child, today, states, picks, reviewsDue } = input;
  const settings = child.settings;
  const mixedSessions = new Set(input.sessions.filter((session) => session.mixed).map((session) => session.id));
  const todays = input.attempts.filter((attempt) => attempt.day === today);
  const practisedToday = (skillId: string): number => todays.filter((attempt) => attempt.skillId === skillId && attempt.kind === 'practice' && !mixedSessions.has(attempt.sessionId)).length;
  const stateOf = (skillId: string): SkillState | undefined => states.find((state) => state.skillId === skillId);
  // Mastered today, and answered today: its part is done. A medal of weeks ago is not today's, whatever was answered since.
  const masteredToday = (skillId: string): boolean => {
    const at = stateOf(skillId)?.masteredAt ?? null;
    return at !== null && localDayOf(at) === today && todays.some((attempt) => attempt.skillId === skillId);
  };
  // Nothing left to ask in practice: mastered, or placed past.
  const spent = (skillId: string): boolean => {
    const state = stateOf(skillId);
    return !!state && (state.masteredAt !== null || isPlacedPast(state) || state.score >= 100);
  };
  // Mastered on a day before today (a review may still be due; the skill is no Practice or new skill today).
  const masteredBefore = (skillId: string): boolean => {
    const at = stateOf(skillId)?.masteredAt ?? null;
    return at !== null && localDayOf(at) < today;
  };
  // A skill that can be today's new skill: never answered before today. Read from the skill's own record (its answer
  // count, mastery and placement), not only from the answers this device holds, which are the last 14 days at most,
  // so a skill started weeks ago or mastered is never taken for new. With no record at all, the answers decide.
  const newToChild = (skillId: string): boolean => {
    if (input.attempts.some((attempt) => attempt.skillId === skillId && attempt.day < today)) return false;
    const state = stateOf(skillId);
    if (!state) return true;
    if (state.placedOut || masteredBefore(skillId)) return false;
    const practiceToday = todays.filter((attempt) => attempt.skillId === skillId && attempt.kind === 'practice').length;
    return state.attempts <= practiceToday;
  };
  // A skill the plan may choose: at or below the child's grade, or the one a grown-up's plan names. One above it that
  // the child opened from its tile stays theirs to practise, but is never made a part (Dec 30, 2026).
  const plannable = (skillId: string): boolean => {
    const skill = skillById(skillId);
    return usable(skillId) && !!skill && (withinGrade(skill, child.grade) || picks.some((pick) => pick.reason === 'plan' && pick.skillId === skillId));
  };
  // Never answered at all, on any day: a skill practised before, or brought back from the old skip test, is not unseen.
  const unseen = (skillId: string): { unseen?: true } => ((stateOf(skillId)?.attempts ?? 0) === 0 && !input.attempts.some((attempt) => attempt.skillId === skillId && attempt.kind === 'practice') ? { unseen: true } : {});
  const usable = (skillId: string): boolean => {
    const skill = skillById(skillId);
    return !!skill && !skill.retired && offeredToChild(skill, child);
  };
  // Skills whose medal went in a review before today, nearest to 100 first: each is practised next in its subject (the
  // owner's choice, Dec 30, 2026; it used to wait behind every skill practised since). One lost today waits for tomorrow.
  const toRegain = states
    .filter((state) => lostMedal(state) && inProgress(state) && plannable(state.skillId) && !todays.some((attempt) => attempt.skillId === state.skillId && attempt.kind === 'review'))
    .sort((a, b) => b.score - a.score || a.skillId.localeCompare(b.skillId))
    .map((state) => state.skillId);
  const parts: PlanPart[] = [];

  // Paper (the owner's choice, Nov 30, 2026): a sheet never repeats a question, so a skill with few different
  // questions prints fewer than its part asks for. Once that sheet is marked, every question printed for the part is
  // answered, and the part is ticked. An unmarked sheet counts for nothing.
  // Today's plan sheets: printed for today, with a section for each part.
  const planSheets = (input.sheets ?? []).filter((sheet) => sheet.day === today && sheet.childId === child.id && (sheet.request.sections ?? []).length > 0);
  const markedOnPaper = (skillId: string, kind: 'practice' | 'new'): boolean =>
    planSheets.some(
      (sheet) =>
        sheet.markedAt !== null &&
        (sheet.request.sections ?? []).some((entry) => entry.skillId === skillId && entry.kind === kind) &&
        todays.some((attempt) => attempt.skillId === skillId && attempt.kind === 'practice' && attempt.source === 'paper' && !mixedSessions.has(attempt.sessionId) && attempt.id.startsWith(`paper-${sheet.id}-`)),
    );

  // What is kept for today, and whether a kept choice still stands.
  const kept = input.remembered && input.remembered.day === today && input.remembered.childId === child.id ? input.remembered : null;
  const changedAt = kept?.changedAt ?? null;
  // Started: answered today, or on a plan sheet printed today (the paper in hand must still match the plan).
  const started = (skillId: string): boolean =>
    practisedToday(skillId) > 0 || planSheets.some((sheet) => (sheet.request.sections ?? []).some((entry) => entry.skillId === skillId && (entry.kind === 'practice' || entry.kind === 'new')));
  const stands = (choice: PlannedSkill | null | undefined): choice is PlannedSkill => {
    if (!choice || !usable(choice.skillId)) return false;
    if (started(choice.skillId)) return true;
    if (!plannable(choice.skillId)) return false;
    if (isPlacedPast(stateOf(choice.skillId))) return false; // placed past since, by the check-in
    return changedAt === null || choice.at >= changedAt;
  };
  // A choice made now is kept with a time after the one it replaces and after the grown-up's change, whatever this
  // device's clock says, so it is not taken for an old one and made yet again.
  const nowIso = input.nowIso ?? EPOCH;
  const choiceAt = (replaced: { at: string } | null | undefined): string => [nowIso, justAfter(replaced?.at ?? null), justAfter(changedAt)].sort().at(-1) as string;
  const remember: DayPlan = kept ? { ...kept, practice: { ...kept.practice } } : { childId: child.id, day: today, newSkill: null, practice: {}, hindiMix: null, hindiNew: null, changedAt: null, updatedAt: nowIso };
  let changed = false;

  // 1. Review: shown while reviews are due, and ticked once today's are all done.
  const reviewAnswers = todays.filter((attempt) => attempt.kind === 'review').length;
  if (reviewsDue.length > 0 || reviewAnswers > 0) parts.push({ kind: 'review', skillIds: [...reviewsDue], answered: reviewAnswers, done: reviewsDue.length === 0 });

  // 2, the kept ones first: a subject's Practice skill that still stands is never taken for the new skill.
  const withHindi = SUBJECTS.filter((subject) => settings.planPractice.includes(subject) && subjectOffered(subject, child));
  // Hindi practice is a mix of its own (hindiMix.ts), with its own new skill: while it is in the plan, Hindi is never
  // the plan's other new skill, and the subjects below are the others.
  const hindiLane = withHindi.includes('hindi');
  const subjects = withHindi.filter((subject) => subject !== 'hindi');
  const ownLane = (skillId: string): boolean => !(hindiLane && isHindiSkill(skillId));
  // One not started yet gives way to another skill of its subject the child has practised today (the plan follows
  // the child, as it always has), but never to the kept new skill.
  // A kept new skill that turns out not to be new (a device that had not caught up chose it, Dec 5, 2026) gives way
  // even when started: it is re-chosen, and the kept choice replaced.
  const keptNew = kept?.newSkill;
  const keptNewId = settings.planNew && stands(keptNew) && ownLane(keptNew.skillId) && newToChild(keptNew.skillId) ? keptNew.skillId : null;
  const practisedInstead = (subject: Skill['subject'], skillId: string): boolean =>
    states.some((state) => state.skillId !== skillId && state.skillId !== keptNewId && skillById(state.skillId)?.subject === subject && plannable(state.skillId) && practisedToday(state.skillId) > 0 && (inProgress(state) || masteredToday(state.skillId)));
  const keptPractice = new Map<Skill['subject'], string>();
  for (const subject of subjects) {
    const choice = kept?.practice[subject];
    // A Practice skill mastered before today gives way too, started or not: it is reviewed, not practised.
    if (!stands(choice) || skillById(choice.skillId)?.subject !== subject || choice.skillId === keptNewId || masteredBefore(choice.skillId)) continue;
    // So does one mastered today without an answer dated today (yesterday's sheet marked this morning): nothing is left
    // to practise on it. One on a plan sheet printed today stays, so the plan still matches the paper.
    if ((stateOf(choice.skillId)?.masteredAt ?? null) !== null && !started(choice.skillId)) continue;
    if (!started(choice.skillId) && practisedInstead(subject, choice.skillId)) continue;
    keptPractice.set(subject, choice.skillId);
  }
  const taken = new Set(keptPractice.values());

  // 2, what is chosen for a subject with no kept skill: a skill practised today
  // first, then one whose medal went in a review, then a grown-up's plan, trouble spots and Sprout's "continue" picks, then the most recently practised skill
  // in progress, then Sprout's next pick. Today's new skill (`leaveOut`) is never also a Practice skill.
  const choosePractice = (subject: Skill['subject'], leaveOut: string | null): string | undefined => {
    const mine = (skillId: string): boolean => skillById(skillId)?.subject === subject && skillId !== leaveOut && plannable(skillId) && !masteredBefore(skillId) && !isPlacedPast(stateOf(skillId));
    const today = states
      .filter((state) => mine(state.skillId) && practisedToday(state.skillId) > 0 && (inProgress(state) || masteredToday(state.skillId)))
      .sort((a, b) => practisedToday(b.skillId) - practisedToday(a.skillId) || a.skillId.localeCompare(b.skillId))[0]?.skillId;
    const picked = picks.find((pick) => pick.reason !== 'review' && pick.reason !== 'next' && mine(pick.skillId) && (stateOf(pick.skillId)?.masteredAt ?? null) === null)?.skillId;
    const going = states
      .filter((state) => mine(state.skillId) && inProgress(state))
      .sort((a, b) => (b.lastPracticedAt ?? '').localeCompare(a.lastPracticedAt ?? '') || ladderPlace(a.skillId) - ladderPlace(b.skillId) || a.skillId.localeCompare(b.skillId))[0]?.skillId;
    const next = picks.find((pick) => pick.reason === 'next' && mine(pick.skillId))?.skillId;
    return today ?? toRegain.find(mine) ?? picked ?? going ?? next;
  };
  // The new skill takes the subjects in turn (the owner's choice, Dec 30, 2026): of each subject's next skill never
  // tried, the one whose subject last started a skill longest ago (the answer log holds 14 days; older counts as long
  // ago), then the one with the fewest skills started, then Sprout's order. Read from the synced answers of the days
  // before today, so every device gives the same turn. A subject whose only skill to practise is that one waits: its
  // Practice part takes it, on its lesson, and the day keeps all its parts.
  const newInTurn = (): string | null => {
    const firsts = new Map<Skill['subject'], string>();
    for (const pick of picks) {
      const subject = skillById(pick.skillId)?.subject;
      if (!subject || firsts.has(subject)) continue;
      if (pick.reason === 'next' && (stateOf(pick.skillId)?.attempts ?? 0) === 0 && newToChild(pick.skillId) && plannable(pick.skillId) && ownLane(pick.skillId) && !taken.has(pick.skillId)) firsts.set(subject, pick.skillId);
    }
    const practiceLeft = (subject: Skill['subject'], skillId: string): boolean => !subjects.some((each) => each === subject) || keptPractice.has(subject) || choosePractice(subject, skillId) !== undefined;
    const startedBefore = (subject: Skill['subject']): { last: string; count: number } => {
      let last = '';
      let count = 0;
      for (const state of states) {
        if (skillById(state.skillId)?.subject !== subject) continue;
        const log = input.attempts.filter((attempt) => attempt.skillId === state.skillId && attempt.kind === 'practice');
        if (state.attempts <= log.filter((attempt) => attempt.day >= today).length) continue; // not before today
        count += 1;
        // Every answer it has is in the log: it was started on the first of those days.
        const first = log.map((attempt) => attempt.day).sort()[0];
        if (first !== undefined && state.attempts <= log.length && first > last) last = first;
      }
      return { last, count };
    };
    const turns = [...firsts].map(([subject, skillId], order) => ({ skillId, order, ready: practiceLeft(subject, skillId), ...startedBefore(subject) }));
    turns.sort((a, b) => Number(b.ready) - Number(a.ready) || a.last.localeCompare(b.last) || a.count - b.count || a.order - b.order);
    return turns[0]?.skillId ?? null;
  };

  // 3, chosen before the other Practice skills so they leave it out: the new skill. The kept one stays all day. With
  // none kept (the day's first plan, or a choice that gave way): a skill started today, else the next subject's turn.
  let fresh: string | null = null;
  if (settings.planNew) {
    if (keptNewId) fresh = keptNewId;
    else {
      const startedToday = states.find((state) => state.attempts > 0 && plannable(state.skillId) && ownLane(state.skillId) && !taken.has(state.skillId) && newToChild(state.skillId) && practisedToday(state.skillId) > 0);
      fresh = startedToday?.skillId ?? newInTurn();
      if (fresh) {
        remember.newSkill = { skillId: fresh, at: choiceAt(keptNew) };
        changed = true;
      }
    }
  }

  // 2. Practice: one skill for each subject picked: the kept one, else the one chosen now.
  for (const subject of subjects) {
    const skillId = keptPractice.get(subject) ?? choosePractice(subject, fresh);
    if (!skillId) continue;
    if (!keptPractice.has(subject)) {
      remember.practice[subject] = { skillId, at: choiceAt(kept?.practice[subject]) };
      changed = true;
    }
    const answered = practisedToday(skillId);
    parts.push({ kind: 'keepGoing', subject, skillId, answered, done: answered >= KEEP_GOING_QUESTIONS || masteredToday(skillId) || markedOnPaper(skillId, 'practice'), ...unseen(skillId) });
  }

  // Hindi practice, the mix (the owner's choice, Dec 5, 2026; hindiMix.ts), and today's new Hindi skill.
  let hindiNewId: string | null = null;
  // A skill first answered today (every answer it has is today's) is new today: it joins the mix tomorrow.
  const firstToday = (skillId: string): boolean => {
    const state = stateOf(skillId);
    const answersToday = todays.filter((attempt) => attempt.skillId === skillId).length;
    return !!state && state.attempts > 0 && answersToday > 0 && state.attempts <= answersToday;
  };
  const newToday = new Set(states.filter((state) => isHindiSkill(state.skillId) && firstToday(state.skillId)).map((state) => state.skillId));
  // First a skill whose medal went in a review, then a grown-up's choice: a skill plan's next skill, a trouble spot.
  const wanted = [...toRegain.filter(isHindiSkill), ...picks.filter((pick) => (pick.reason === 'plan' || pick.reason === 'troubleSpot') && isHindiSkill(pick.skillId)).map((pick) => pick.skillId)];
  // The Hindi skills the Mixed bag may ask: the day's Hindi mix, or with no Hindi practice in the plan, the same
  // choice of skills in progress. Only for a child with Hindi on.
  let bagHindi: string[] = subjectOffered('hindi', child) ? hindiInProgress(states, child, newToday, wanted).slice(0, HINDI_MIX_MOST) : [];
  if (hindiLane) {
    const before = hindiInProgress(states, child, newToday, wanted);
    // The new Hindi skill: the kept one all day; else, while the mix has room, a Hindi skill first answered today,
    // else the next one on the Hindi ladders. One a day at most.
    // A mix already started today is not joined by a new skill during the day (one mastered today makes room tomorrow).
    const keptHindiNew = kept?.hindiNew;
    const keptMix = kept?.hindiMix;
    const mixUnderWay = !!keptMix && keptMix.skillIds.some(started);
    if (settings.planNew) {
      if (stands(keptHindiNew) && isHindiSkill(keptHindiNew.skillId) && newToChild(keptHindiNew.skillId)) hindiNewId = keptHindiNew.skillId;
      else if (before.length < HINDI_MIX_MOST && !mixUnderWay) {
        hindiNewId = [...newToday].filter((skillId) => usable(skillId)).sort(byHindiOrder)[0] ?? nextHindiSkill(states, child, before, wanted);
        if (hindiNewId) {
          remember.hindiNew = { skillId: hindiNewId, at: choiceAt(keptHindiNew) };
          changed = true;
        }
      }
    }
    const notYet = new Set([...newToday, ...(hindiNewId ? [hindiNewId] : [])]);
    // The kept mix stays all day once started; one not started gives way as a Practice skill does.
    const mixStands =
      !!keptMix &&
      keptMix.skillIds.every((skillId) => usable(skillId) && isHindiSkill(skillId) && skillId !== hindiNewId) &&
      (mixUnderWay || keptMix.skillIds.every((skillId) => !isPlacedPast(stateOf(skillId)) && (stateOf(skillId)?.score ?? 0) < 100 && (changedAt === null || keptMix.at >= changedAt)));
    let mix: string[] = mixStands && keptMix ? [...keptMix.skillIds] : before.filter((skillId) => !notYet.has(skillId)).slice(0, HINDI_MIX_MOST);
    // Nothing in progress and nothing new (new skills are off, or a lesson is not due): the next skill straight into
    // practice, as Hindi practice always was. On a lesson day with nothing in progress, the lesson is Hindi's part.
    if (mix.length === 0 && !hindiNewId) {
      const next = nextHindiSkill(states, child, [], wanted, notYet);
      if (next) mix = [next];
    }
    if (mix.length > 0) {
      if (!mixStands) {
        remember.hindiMix = { skillIds: mix, at: choiceAt(keptMix) };
        changed = true;
      }
      const shares = mixShares(mix.length);
      const share: MixShare[] = mix.map((skillId, i) => ({ skillId, share: shares[i] ?? 0, answered: practisedToday(skillId) }));
      const answered = share.reduce((sum, each) => sum + each.answered, 0);
      const done = answered >= HINDI_MIX_QUESTIONS || mix.every(spent) || mix.some((skillId) => markedOnPaper(skillId, 'practice'));
      parts.push({ kind: 'keepGoing', subject: 'hindi', skillId: mix[0] as string, answered, done, mix: share, ...(mix.length === 1 ? unseen(mix[0] as string) : {}) });
    }
    bagHindi = mix.filter((skillId) => !notYet.has(skillId));
  }

  if (fresh) {
    const answered = practisedToday(fresh);
    parts.push({ kind: 'new', skillId: fresh, answered, done: answered >= NEW_QUESTIONS || markedOnPaper(fresh, 'new') });
  }
  if (hindiNewId) {
    const answered = practisedToday(hindiNewId);
    parts.push({ kind: 'new', skillId: hindiNewId, answered, done: answered >= NEW_QUESTIONS || markedOnPaper(hindiNewId, 'new'), hindi: true });
  }

  // 4. The Mixed bag: open whenever it has two topics to mix, which takes each topic's next skill when its skills are
  // all mastered, and topics not yet practised (the owner's choice, Nov 19, 2026). Greyed out only with nothing to mix.
  if (settings.planMixed) {
    const answered = todays.filter((attempt) => mixedSessions.has(attempt.sessionId)).length;
    // Once today's plan is printed the bag stays the size it was printed at (the owner's choice, Nov 30, 2026), so a
    // marked sheet reads 10 of 10 even when the day's other answers opened new topics. The first sheet printed decides.
    const frozen = planSheets
      .filter((sheet) => sheet.mixedSize !== null)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))[0]?.mixedSize;
    // Otherwise its size is the bag's own length (10, 15 or 20 for 2, 3 or 4 topics), so the card counts what the bag
    // asks. A bag that shrank during the day (its skills mastered) still counts what was answered in it.
    const bag = Math.min(mixedBagOrder(states, LADDERS, child, bagHindi).length, MIXED_QUESTIONS);
    const size = frozen ?? Math.max(bag, Math.min(answered, MIXED_QUESTIONS));
    const locked = size === 0;
    parts.push({ kind: 'mixed', answered, size, done: !locked && answered >= size, locked, ...(bagHindi.length > 0 ? { hindiSkills: bagHindi } : {}) });
  }
  return { plan: parts, remember: changed ? { ...remember, updatedAt: [nowIso, remember.updatedAt].sort().at(-1) as string } : null };
}

// Today's plan as a list of parts. With nothing remembered given, it is the plan as it is first made.
export function todaysPlan(input: PlanInput): PlanPart[] {
  return planToday(input).plan;
}

// A skill's place on its ladder, so skills the old skip test passed (no "last practised" date) come back in order.
const ladderPlace = (skillId: string): number => ladderOf(skillId)?.skillIds.indexOf(skillId) ?? 0;

const EPOCH = '1970-01-01T00:00:00.000Z';
// One millisecond after a saved time, or the start of time for none.
function justAfter(iso: string | null): string {
  return iso === null ? EPOCH : new Date(new Date(iso).getTime() + 1).toISOString();
}

// How many questions a part asks, for the day's goal. A review asks REVIEW_QUESTIONS on each skill: the ones reviewed today, and the
// ones still due (a skill half reviewed is still due, so it is not counted twice).
export function partSize(part: PlanPart): number {
  switch (part.kind) {
    case 'review': {
      const started = Math.ceil(part.answered / REVIEW_QUESTIONS);
      const halfDone = part.answered % REVIEW_QUESTIONS > 0 ? 1 : 0;
      return (started + Math.max(part.skillIds.length - halfDone, 0)) * REVIEW_QUESTIONS;
    }
    case 'keepGoing':
      return KEEP_GOING_QUESTIONS;
    case 'new':
      return NEW_QUESTIONS;
    case 'mixed':
      return 0; // extra practice: never part of the goal (the owner's choice, Nov 19, 2026)
  }
}

// The day's goal: the plan's questions added up, and how many of them are answered. Answers past a part's size, or on
// skills outside the plan, do not count; a part ticked off early (a skill mastered today, or a marked sheet that held
// fewer questions than the part asks for) counts in full.
export function planProgress(plan: readonly PlanPart[]): { done: number; goal: number } {
  let done = 0;
  let goal = 0;
  for (const part of plan) {
    const size = partSize(part);
    goal += size;
    done += part.done ? size : Math.min(part.answered, size);
  }
  return { done, goal };
}

// Where a part is done: the review, a skill's practice, the choice screen (video, lesson, example) of a skill never
// answered, whichever part it is in ("Lesson first, every subject", the owner's choice, Dec 30, 2026), or the bag.
export function partPath(part: PlanPart): string {
  if (part.kind === 'review') return '/review';
  if (isHindiMix(part)) return HINDI_PRACTICE_PATH; // one run across the mix's skills
  if (part.kind === 'mixed') return '/mixed';
  if ((part.kind === 'new' && part.answered === 0) || (part.kind === 'keepGoing' && part.unseen)) return `/skill/${part.skillId}/learn`;
  return `/skill/${part.skillId}`;
}

// Where a part is done as one step of a run through the whole plan (Start, the owner's choice, Nov 21, 2026):
// practice says how many answers are left for the part, so it hands back to /play when the part is done.
export function partRunPath(part: PlanPart): string {
  const path = partPath(part);
  const left = part.kind === 'keepGoing' ? KEEP_GOING_QUESTIONS - part.answered : part.kind === 'new' ? NEW_QUESTIONS - part.answered : 1;
  return `${path}?run=${Math.max(left, 1)}`;
}

// The Hindi practice run (the owner's choice, Dec 5, 2026): a mix of 2 or 3 skills in one run. A mix of one skill is
// ordinary practice of that skill, as Hindi practice always was.
export const HINDI_PRACTICE_PATH = '/hindi-practice';
export function isHindiMix(part: PlanPart): part is Extract<PlanPart, { kind: 'keepGoing' }> & { mix: MixShare[] } {
  return part.kind === 'keepGoing' && (part.mix?.length ?? 0) > 1;
}

// The first part not yet done, or null when the plan is finished. The Mixed bag is extra practice after the plan:
// Start never goes to it, and the plan is done without it (the owner's choice, Nov 19, 2026).
export function nextPart(plan: readonly PlanPart[]): PlanPart | null {
  return plan.find((part) => !part.done && part.kind !== 'mixed') ?? null;
}

// Whether a run through the plan goes on after this skill's part: another part not yet done, the Mixed bag aside as in
// nextPart. A skill mastered on its part then says "Next one" on the medal, and "All done" on the plan's last part
// (the owner's choice, Nov 22, 2026).
export function moreAfter(plan: readonly PlanPart[], skillId: string): boolean {
  const own = (part: PlanPart): boolean => (part.kind === 'keepGoing' || part.kind === 'new') && (part.skillId === skillId || (part.kind === 'keepGoing' && (part.mix ?? []).some((each) => each.skillId === skillId)));
  return plan.some((part) => !part.done && part.kind !== 'mixed' && !own(part));
}
