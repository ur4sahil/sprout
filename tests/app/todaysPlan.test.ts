// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { KEEP_GOING_QUESTIONS, MIXED_QUESTIONS, NEW_QUESTIONS, moreAfter, nextPart, partPath, partRunPath, partSize, planProgress, planToday, todaysPlan } from '../../src/app/todaysPlan';
import type { PlanPart } from '../../src/app/todaysPlan';
import { REVIEW_QUESTIONS } from '../../src/engine/review';
import type { TodayPick } from '../../src/engine/recommend';
import type { Attempt, Child, DayPlan, PrintedSheet, Session, SkillState } from '../../src/storage/schema';
import { defaultSettings, newSkillState, withHindi } from '../../src/storage/schema';

// Today's plan (plan section 18).
const TODAY = '2026-03-09';
const NOW = `${TODAY}T16:30:00.000Z`;
// Hindi is off here, as for every test child unless a test asks (its mix has its own tests: hindiMix.test.ts).
const child = (change: Partial<Child['settings']> = {}): Child => ({ id: 'kid-1', name: 'Robin', avatar: '🐢', grade: 'K', settings: { ...withHindi(defaultSettings('K'), false), ...change }, resetAt: null, levelWeeks: [], storiesRead: [], stickersPlaced: [], hindiDefaulted: true, createdAt: NOW, updatedAt: NOW, deletedAt: null });
const going = (skillId: string, at = NOW): SkillState => ({ ...newSkillState('kid-1', skillId, NOW), attempts: 4, correct: 2, score: 30, lastPracticedAt: at });
let made = 0;
const answer = (skillId: string, sessionId = 's1', day = TODAY): Attempt => ({ id: `${skillId}-${(made += 1)}`, childId: 'kid-1', skillId, sessionId, level: 1, seed: 1, itemType: 'choice', response: { index: 0 }, source: 'app', contentVersion: 1, snapshot: { prompt: '', correct: '', given: '' }, correct: true, hinted: false, ms: 3000, scoreBefore: 0, scoreAfter: 0, kind: 'practice', day, createdAt: NOW });
const session = (id: string, mixed: boolean): Session => ({ id, childId: 'kid-1', kind: 'practice', skillId: null, startedAt: NOW, endedAt: null, questions: 1, correct: 1, day: TODAY, mixed });
const next = (skillId: string): TodayPick => ({ skillId, reason: 'next' });
const base = { today: TODAY, reviewsDue: [] as string[], attempts: [] as Attempt[], sessions: [] as Session[] };

describe("today's plan", () => {
  it('one Practice skill for each subject, then one new skill, then the Mixed bag', () => {
    const plan = todaysPlan({ ...base, child: child(), states: [going('M-K-C1'), going('M-K-B1'), going('E-K-B1')], picks: [next('M-K-A1'), next('R-A1')] });
    expect(plan.map((part) => part.kind)).toEqual(['keepGoing', 'keepGoing', 'keepGoing', 'new', 'mixed']);
    // Math has two skills in progress: only one is today's Math practice. Reasoning has none, so it is Sprout's next pick.
    expect(plan.filter((part) => part.kind === 'keepGoing').map((part) => [part.subject, part.skillId])).toEqual([['math', 'M-K-C1'], ['ela', 'E-K-B1'], ['reasoning', 'R-A1']]);
    expect(plan.find((part) => part.kind === 'new')).toMatchObject({ skillId: 'M-K-A1' });
    expect(partPath(plan[3] as never)).toBe('/skill/M-K-A1/learn');
  });

  it('a skill practised today stays its subject\'s Practice skill, so the row does not change under the child', () => {
    const attempts = [answer('M-K-B1', 's0', '2026-03-08'), answer('M-K-B1')];
    const plan = todaysPlan({ ...base, child: child({ planNew: false, planMixed: false }), states: [going('M-K-C1'), going('M-K-B1', '2026-03-01T10:00:00.000Z')], picks: [], attempts });
    expect(plan.find((part) => part.kind === 'keepGoing' && part.subject === 'math')).toMatchObject({ skillId: 'M-K-B1', answered: 1 });
  });

  it('follows the settings: which subjects to practice, and whether to add something new or the Mixed bag', () => {
    const plan = todaysPlan({ ...base, child: child({ planPractice: ['ela'], planNew: false, planMixed: false }), states: [going('M-K-C1'), going('E-K-B1')], picks: [next('M-K-A1')] });
    expect(plan).toMatchObject([{ kind: 'keepGoing', subject: 'ela', skillId: 'E-K-B1' }]);
  });

  it('ticks a part off once its answers are in, and Start goes to the first one not done', () => {
    const attempts = [answer('M-K-C1', 's0', '2026-03-08'), ...Array.from({ length: KEEP_GOING_QUESTIONS }, () => answer('M-K-C1'))];
    const plan = todaysPlan({ ...base, child: child({ planPractice: ['math', 'ela'], planNew: false, planMixed: false }), states: [going('M-K-C1'), going('E-K-B1')], picks: [], attempts });
    expect(plan.map((part) => part.done)).toEqual([true, false]);
    expect(nextPart(plan)).toMatchObject({ kind: 'keepGoing', skillId: 'E-K-B1' });
  });

  it('the Mixed bag is open with one topic practised (another fills in), but it is extra practice: not in the goal, and Start skips it', () => {
    const plan = todaysPlan({ ...base, child: child({ planPractice: ['math'], planNew: false }), states: [going('M-K-C1')], picks: [] });
    expect(plan.map((part) => part.kind)).toEqual(['keepGoing', 'mixed']);
    expect(plan[1]).toMatchObject({ locked: false, done: false });
    expect(planProgress(plan).goal).toBe(KEEP_GOING_QUESTIONS);
    const finished = todaysPlan({ ...base, child: child({ planPractice: ['math'], planNew: false }), states: [going('M-K-C1')], picks: [], attempts: [answer('M-K-C1', 's0', '2026-03-08'), ...Array.from({ length: KEEP_GOING_QUESTIONS }, () => answer('M-K-C1'))] });
    expect(nextPart(finished)).toBeNull(); // the plan is done; the Mixed bag stays there as extra practice
  });

  it('the Mixed bag stays open after every practised skill reached 100 (Nov 19, 2026)', () => {
    const mastered = [{ ...going('M-K-C1'), score: 100 }, { ...going('M-K-B1'), score: 100 }];
    const plan = todaysPlan({ ...base, child: child({ planPractice: [], planNew: false }), states: mastered, picks: [] });
    expect(plan).toEqual([{ kind: 'mixed', answered: 0, size: 10, done: false, locked: false }]); // two topics: 5 each
  });

  it('the new skill stays the same all day once started, and ticks off after its answers', () => {
    const started = { ...going('M-K-A1'), attempts: NEW_QUESTIONS };
    const plan = todaysPlan({ ...base, child: child({ planPractice: [], planMixed: false }), states: [started], picks: [next('M-K-B1')], attempts: Array.from({ length: NEW_QUESTIONS }, () => answer('M-K-A1')) });
    expect(plan).toEqual([{ kind: 'new', skillId: 'M-K-A1', answered: NEW_QUESTIONS, done: true }]);
  });

  it('Mixed bag answers tick the Mixed bag, not the skills they were on', () => {
    const attempts = Array.from({ length: MIXED_QUESTIONS }, (_, i) => answer(i % 2 ? 'M-K-C1' : 'M-K-B1', 'mix'));
    const plan = todaysPlan({ ...base, child: child({ planNew: false }), states: [going('M-K-C1'), going('M-K-B1')], picks: [], attempts, sessions: [session('mix', true)] });
    expect(plan.find((part) => part.kind === 'mixed')).toMatchObject({ answered: MIXED_QUESTIONS, done: true });
    expect(plan.filter((part) => part.kind === 'keepGoing').every((part) => !part.done && part.answered === 0)).toBe(true);
  });

  it('shows Review while reviews are due, and ticks it once they are done today', () => {
    expect(todaysPlan({ ...base, child: child(), states: [], picks: [], reviewsDue: ['M-K-C4'] })[0]).toMatchObject({ kind: 'review', done: false });
    const reviewed = { ...answer('M-K-C4'), kind: 'review' as const };
    expect(todaysPlan({ ...base, child: child(), states: [], picks: [], attempts: [reviewed] })[0]).toMatchObject({ kind: 'review', done: true });
  });

  it('the goal is the plan\'s questions added up, counting only answers inside each part', () => {
    const plan = todaysPlan({ ...base, child: child(), states: [going('M-K-C1'), going('E-K-B1')], picks: [next('M-K-A1'), next('R-A1')] });
    expect(planProgress(plan)).toEqual({ done: 0, goal: KEEP_GOING_QUESTIONS * 3 + NEW_QUESTIONS }); // the Mixed bag is extra practice, not in the goal
    // 12 answers on one skill count as 10; answers on a skill outside the plan do not count.
    // (C1 was practised yesterday too, so it is a skill to practice, not today's new skill.)
    const attempts = [answer('M-K-C1', 's0', '2026-03-08'), ...Array.from({ length: 12 }, () => answer('M-K-C1')), answer('M-K-Z9')];
    const later = todaysPlan({ ...base, child: child(), states: [going('M-K-C1'), going('E-K-B1')], picks: [next('M-K-A1'), next('R-A1')], attempts });
    expect(planProgress(later).done).toBe(KEEP_GOING_QUESTIONS);
  });

  it('a part ticked off early counts in full, so a finished plan reaches its goal', () => {
    const mastered = { ...going('M-K-C1'), score: 100, masteredAt: NOW };
    const plan = todaysPlan({ ...base, child: child({ planPractice: ['math'], planNew: false, planMixed: false }), states: [mastered], picks: [], attempts: [answer('M-K-C1')] });
    expect(plan[0]).toMatchObject({ done: true, answered: 1 });
    expect(planProgress(plan)).toEqual({ done: KEEP_GOING_QUESTIONS, goal: KEEP_GOING_QUESTIONS });
  });

  it('a review asks its questions on each skill, without counting a half-reviewed skill twice', () => {
    const due = (answered: number, skillIds: string[]) => ({ kind: 'review' as const, skillIds, answered, done: skillIds.length === 0 });
    expect(partSize(due(0, ['a', 'b']))).toBe(2 * REVIEW_QUESTIONS);
    expect(partSize(due(1, ['a', 'b']))).toBe(2 * REVIEW_QUESTIONS); // "a" is under way and still due
    expect(partSize(due(REVIEW_QUESTIONS, ['b']))).toBe(2 * REVIEW_QUESTIONS);
    expect(partSize(due(2 * REVIEW_QUESTIONS, []))).toBe(2 * REVIEW_QUESTIONS);
  });

  it('the Mixed bag card counts what the bag asks: 5 for each topic, up to 20 (Nov 21, 2026)', () => {
    const four = [going('M-K-C1'), going('M-K-B1'), going('M-K-A1'), going('E-K-B1')];
    expect(todaysPlan({ ...base, child: child({ planPractice: [], planNew: false }), states: four, picks: [] })[0]).toMatchObject({ kind: 'mixed', size: MIXED_QUESTIONS });
  });

  it('a run goes into each part with the answers it still needs', () => {
    expect(partRunPath({ kind: 'keepGoing', subject: 'math', skillId: 'M-K-C1', answered: 3, done: false })).toBe('/skill/M-K-C1?run=7');
    expect(partRunPath({ kind: 'new', skillId: 'M-K-A1', answered: 0, done: false })).toBe(`/skill/M-K-A1/learn?run=${NEW_QUESTIONS}`);
    expect(partRunPath({ kind: 'review', skillIds: ['M-K-C4'], answered: 0, done: false })).toBe('/review?run=1');
  });

  it("a run goes on after a skill's part while another part is not done; the Mixed bag does not count (Nov 22, 2026)", () => {
    const keep = (skillId: string, done = false): PlanPart => ({ kind: 'keepGoing', subject: skillId.startsWith('E') ? 'ela' : 'math', skillId, answered: 0, done });
    const bag: PlanPart = { kind: 'mixed', answered: 0, size: 10, done: false, locked: false };
    expect(moreAfter([keep('M-K-C1'), keep('E-K-B1')], 'M-K-C1')).toBe(true);
    expect(moreAfter([keep('M-K-C1'), { kind: 'new', skillId: 'M-K-A1', answered: 0, done: false }], 'M-K-C1')).toBe(true);
    // A review left undone is still ahead of the run.
    expect(moreAfter([{ kind: 'review', skillIds: ['M-K-B1'], answered: 0, done: false }, keep('M-K-C1')], 'M-K-C1')).toBe(true);
    // The skill's own part, whether the medal has ticked it yet or not, is never "more".
    expect(moreAfter([keep('M-K-C1')], 'M-K-C1')).toBe(false);
    expect(moreAfter([keep('M-K-C1', true)], 'M-K-C1')).toBe(false);
    expect(moreAfter([keep('M-K-C1'), keep('E-K-B1', true)], 'M-K-C1')).toBe(false);
    // Start never goes into the Mixed bag, so the plan ends without it.
    expect(moreAfter([keep('M-K-C1'), bag], 'M-K-C1')).toBe(false);
    // Each part agrees with where /play goes next once this part is ticked off.
    const plan = [keep('M-K-C1', true), keep('E-K-B1'), bag];
    expect(moreAfter(plan, 'M-K-C1')).toBe(nextPart(plan) !== null);
  });
});


// The plan is remembered, a short part on paper counts as done, and the Mixed bag stays at its printed size (the
// owner's three choices, Nov 30, 2026).
const LATER = `${TODAY}T18:00:00.000Z`;
// A skill first answered today, as every skill is on a child's first day.
const startedToday = (skillId: string, answers: number): SkillState => ({ ...newSkillState('kid-1', skillId, NOW), attempts: answers, correct: answers, score: 20, lastPracticedAt: NOW });
const answers = (skillId: string, count: number, sessionId = 's1'): Attempt[] => Array.from({ length: count }, () => answer(skillId, sessionId));
const kindOf = (plan: PlanPart[], kind: 'new' | 'mixed'): PlanPart | undefined => plan.find((part) => part.kind === kind);
const practiceOf = (plan: PlanPart[], subject: string): PlanPart | undefined => plan.find((part) => part.kind === 'keepGoing' && part.subject === subject);
const kept = (made: { remember: DayPlan | null }): DayPlan => {
  if (!made.remember) throw new Error('nothing to remember');
  return made.remember;
};
// A printed plan sheet, and the paper answers a marked one turns into.
const sheet = (id: string, sections: NonNullable<PrintedSheet['request']['sections']>, change: Partial<PrintedSheet> = {}): PrintedSheet => ({
  id,
  childId: 'kid-1',
  day: TODAY,
  title: "Today's plan",
  request: { skillIds: sections.map((entry) => entry.skillId), count: 0, shift: 0, seed: 1, grade: 'K', sections },
  createdAt: NOW,
  updatedAt: NOW,
  markedAt: null,
  wrong: [],
  right: 0,
  counted: 0,
  photoJob: null,
  photoPages: [],
  pageLayout: null, paperLayout: null,
  mixedSize: null,
  round: 0,
  before: null,
  beforeAt: {},
  undo: null,
  ...change,
});
const onPaper = (sheetId: string, skillId: string, count: number, from = 1, sessionId = 'paper'): Attempt[] =>
  Array.from({ length: count }, (_, i) => ({ ...answer(skillId, sessionId), id: `paper-${sheetId}-${from + i}`, source: 'paper' as const, response: null }));

describe('the plan is remembered', () => {
  const firstDay = { ...base, child: child({ planMixed: false }), picks: [next('M-K-A1'), next('M-K-B1'), next('E-K-A1'), next('R-A1')] };

  it("the day's first plan gives what to keep: the new skill and each subject's Practice skill, with the time", () => {
    const made = planToday({ ...firstDay, states: [], nowIso: NOW });
    expect(made.remember).toEqual({
      childId: 'kid-1',
      day: TODAY,
      newSkill: { skillId: 'M-K-A1', at: NOW },
      practice: { math: { skillId: 'M-K-B1', at: NOW }, ela: { skillId: 'E-K-A1', at: NOW }, reasoning: { skillId: 'R-A1', at: NOW } },
      hindiMix: null,
      hindiNew: null,
      changedAt: null,
      updatedAt: NOW,
    });
    // Asked again with what was kept, the plan is the same and there is nothing new to keep.
    const again = planToday({ ...firstDay, states: [], remembered: made.remember, nowIso: LATER });
    expect(again.plan).toEqual(made.plan);
    expect(again.remember).toBeNull();
  });

  it('on a first day the new skill stays the new skill after app practice on a Practice skill', () => {
    const made = planToday({ ...firstDay, states: [], nowIso: NOW });
    // The child does Math practice first. Its skill was started today, as every skill is on a first day.
    const day = { ...firstDay, states: [startedToday('M-K-B1', KEEP_GOING_QUESTIONS)], attempts: answers('M-K-B1', KEEP_GOING_QUESTIONS) };
    // With nothing remembered the old guess takes it for the new skill, and Math practice starts again on another.
    const guessed = todaysPlan(day);
    expect(kindOf(guessed, 'new')).toMatchObject({ skillId: 'M-K-B1' });
    expect(practiceOf(guessed, 'math')).toMatchObject({ skillId: 'M-K-A1', answered: 0, done: false });
    // Remembered: every part is where it was.
    const after = planToday({ ...day, remembered: made.remember, nowIso: LATER });
    expect(after.remember).toBeNull();
    expect(practiceOf(after.plan, 'math')).toMatchObject({ skillId: 'M-K-B1', answered: KEEP_GOING_QUESTIONS, done: true });
    expect(kindOf(after.plan, 'new')).toMatchObject({ skillId: 'M-K-A1', answered: 0, done: false });
    expect(after.plan.map((part) => part.kind)).toEqual(made.plan.map((part) => part.kind));
  });

  it('on a first day the new skill done first never becomes its subject\'s Practice skill', () => {
    const made = planToday({ ...firstDay, states: [], nowIso: NOW });
    const after = planToday({ ...firstDay, states: [startedToday('M-K-A1', NEW_QUESTIONS)], attempts: answers('M-K-A1', NEW_QUESTIONS), remembered: made.remember, nowIso: LATER });
    expect(after.remember).toBeNull();
    expect(kindOf(after.plan, 'new')).toMatchObject({ skillId: 'M-K-A1', answered: NEW_QUESTIONS, done: true });
    expect(practiceOf(after.plan, 'math')).toMatchObject({ skillId: 'M-K-B1', answered: 0 });
  });

  it("a plan kept for another day, or another child, is not read", () => {
    const made = kept(planToday({ ...firstDay, states: [], nowIso: NOW }));
    const yesterday = { ...made, day: '2026-03-08', newSkill: { skillId: 'M-K-C1', at: NOW } };
    expect(kept(planToday({ ...firstDay, states: [], remembered: yesterday, nowIso: LATER })).newSkill).toEqual({ skillId: 'M-K-A1', at: LATER });
    expect(kept(planToday({ ...firstDay, states: [], remembered: { ...yesterday, day: TODAY, childId: 'kid-2' }, nowIso: LATER })).newSkill).toEqual({ skillId: 'M-K-A1', at: LATER });
  });

  it('a Practice part not started follows the child to another skill of its subject; a started one stays', () => {
    const made = planToday({ ...firstDay, states: [], nowIso: NOW });
    // The child opens another Math skill from the Math page: it becomes Math practice, and that is kept.
    const other = { ...firstDay, states: [startedToday('M-K-C1', 3)], attempts: answers('M-K-C1', 3) };
    const moved = planToday({ ...other, remembered: made.remember, nowIso: LATER });
    expect(practiceOf(moved.plan, 'math')).toMatchObject({ skillId: 'M-K-C1', answered: 3 });
    expect(kept(moved).practice.math).toEqual({ skillId: 'M-K-C1', at: LATER });
    expect(kindOf(moved.plan, 'new')).toMatchObject({ skillId: 'M-K-A1' });
    // Once Math practice has an answer of its own, practice elsewhere does not move it.
    const both = { ...firstDay, states: [startedToday('M-K-B1', 1), startedToday('M-K-C1', 6)], attempts: [...answers('M-K-B1', 1), ...answers('M-K-C1', 6)] };
    const stayed = planToday({ ...both, remembered: made.remember, nowIso: LATER });
    expect(stayed.remember).toBeNull();
    expect(practiceOf(stayed.plan, 'math')).toMatchObject({ skillId: 'M-K-B1', answered: 1 });
    // Nor does it move once it is on a plan sheet printed today: the paper in hand still matches the plan.
    const printed = planToday({ ...other, remembered: made.remember, sheets: [sheet('p1', [{ skillId: 'M-K-B1', count: 10, kind: 'practice', part: 'Math practice' }])], nowIso: LATER });
    expect(printed.remember).toBeNull();
    expect(practiceOf(printed.plan, 'math')).toMatchObject({ skillId: 'M-K-B1', answered: 0 });
  });

  it('a kept skill gives way when it can no longer be asked, and a subject added during the day gets a skill', () => {
    const made = kept(planToday({ ...firstDay, states: [], nowIso: NOW }));
    // Reasoning turned off in the plan settings: its part goes. Turned on again, it is back.
    const off = planToday({ ...firstDay, child: child({ planMixed: false, planPractice: ['math', 'ela'] }), states: [], remembered: made, nowIso: LATER });
    expect(off.plan.map((part) => (part.kind === 'keepGoing' ? part.subject : part.kind))).toEqual(['math', 'ela', 'new']);
    // Placed past before any answer (a skip test, the check-in): Math practice moves on, and the new choice is kept.
    const placed = planToday({ ...firstDay, picks: [next('M-K-A1'), next('M-K-C1'), next('E-K-A1'), next('R-A1')], states: [{ ...newSkillState('kid-1', 'M-K-B1', NOW), score: 80, placedOut: true }], remembered: made, nowIso: LATER });
    expect(practiceOf(placed.plan, 'math')).toMatchObject({ skillId: 'M-K-C1' });
    expect(kept(placed)).toEqual({ ...made, practice: { ...made.practice, math: { skillId: 'M-K-C1', at: LATER } }, updatedAt: LATER });
    // A skill no longer offered to the child (a word puzzle, once the child is put back in kindergarten).
    const older = { ...made, practice: { ...made.practice, reasoning: { skillId: 'R-A15', at: NOW } } };
    expect(practiceOf(planToday({ ...firstDay, child: { ...child({ planMixed: false }), grade: '1' }, states: [], remembered: older, nowIso: LATER }).plan, 'reasoning')).toMatchObject({ skillId: 'R-A15' });
    expect(practiceOf(planToday({ ...firstDay, states: [], remembered: older, nowIso: LATER }).plan, 'reasoning')).toMatchObject({ skillId: 'R-A1' });
    // A subject added during the day: it gets a skill, which is kept; the others keep theirs and their times.
    const mathOnly = kept(planToday({ ...firstDay, child: child({ planMixed: false, planPractice: ['math'] }), states: [], nowIso: NOW }));
    expect(Object.keys(mathOnly.practice)).toEqual(['math']);
    const added = planToday({ ...firstDay, child: child({ planMixed: false, planPractice: ['math', 'ela'] }), states: [], remembered: mathOnly, nowIso: LATER });
    expect(kept(added).practice).toEqual({ math: { skillId: 'M-K-B1', at: NOW }, ela: { skillId: 'E-K-A1', at: LATER } });
    expect(kept(added).newSkill).toEqual(mathOnly.newSkill);
  });

  it("a grown-up's change: parts with no answers yet are chosen again, parts already started stay", () => {
    const made = kept(planToday({ ...firstDay, states: [], nowIso: NOW }));
    // A grown-up made a skill plan at 5 pm: Sprout now offers its skills first. ELA already has an answer today.
    const changed: DayPlan = { ...made, changedAt: `${TODAY}T17:00:00.000Z` };
    const picks: TodayPick[] = [{ skillId: 'M-K-C1', reason: 'plan' }, { skillId: 'E-K-B1', reason: 'plan' }, ...firstDay.picks];
    const day = { ...firstDay, picks, states: [startedToday('E-K-A1', 2)], attempts: answers('E-K-A1', 2) };
    const after = planToday({ ...day, remembered: changed, nowIso: LATER });
    expect(practiceOf(after.plan, 'math')).toMatchObject({ skillId: 'M-K-C1', answered: 0 });
    expect(practiceOf(after.plan, 'ela')).toMatchObject({ skillId: 'E-K-A1', answered: 2 });
    expect(kept(after).practice.math).toEqual({ skillId: 'M-K-C1', at: LATER });
    expect(kept(after).practice.ela).toEqual(made.practice.ela);
    // Asked again, nothing more changes. Without the grown-up's change the kept Math skill would have stayed.
    expect(planToday({ ...day, remembered: kept(after), nowIso: LATER }).remember).toBeNull();
    expect(practiceOf(planToday({ ...day, remembered: made, nowIso: LATER }).plan, 'math')).toMatchObject({ skillId: 'M-K-B1' });
    // A device whose clock is behind still keeps its new choice with a time after the change, so it is made once.
    const slow = planToday({ ...day, remembered: changed, nowIso: NOW });
    expect(kept(slow).practice.math?.at).toBe(`${TODAY}T17:00:00.001Z`);
    expect(planToday({ ...day, remembered: kept(slow), nowIso: NOW }).remember).toBeNull();
  });
});

describe('a short part on paper counts as done', () => {
  // "ABC order" has too few different questions at its first level for 10 to answer: its part prints 7.
  const day = { ...base, child: child({ planPractice: ['ela'], planMixed: false }), states: [going('E-K-A1')], picks: [next('M-K-A1')] };
  const sections = [
    { skillId: 'E-K-A1', count: KEEP_GOING_QUESTIONS, kind: 'practice' as const, part: 'Language Arts practice' },
    { skillId: 'M-K-A1', count: NEW_QUESTIONS, kind: 'new' as const, part: 'New skill' },
  ];
  const paper = [answer('E-K-A1', 's0', '2026-03-08'), ...onPaper('p1', 'E-K-A1', 7), ...onPaper('p1', 'M-K-A1', 3, 8)];

  it('every question printed for a part is marked: the part is ticked and counts in full in the goal', () => {
    const plan = todaysPlan({ ...day, attempts: paper, states: [going('E-K-A1'), startedToday('M-K-A1', 3)], sheets: [sheet('p1', sections, { markedAt: LATER })] });
    expect(practiceOf(plan, 'ela')).toMatchObject({ answered: 7, done: true });
    expect(kindOf(plan, 'new')).toMatchObject({ skillId: 'M-K-A1', answered: 3, done: true });
    expect(planProgress(plan)).toEqual({ done: KEEP_GOING_QUESTIONS + NEW_QUESTIONS, goal: KEEP_GOING_QUESTIONS + NEW_QUESTIONS });
    expect(nextPart(plan)).toBeNull();
  });

  it('an unmarked sheet ticks nothing, and neither do 7 answers in the app or on another kind of sheet', () => {
    const unmarked = todaysPlan({ ...day, sheets: [sheet('p1', sections)] });
    expect(unmarked.map((part) => [part.answered, part.done])).toEqual([[0, false], [0, false]]);
    expect(planProgress(unmarked).done).toBe(0);
    // In the app the child can always keep answering: 7 of 10 is 7 of 10.
    const inApp = todaysPlan({ ...day, attempts: [answer('E-K-A1', 's0', '2026-03-08'), ...answers('E-K-A1', 7)], sheets: [sheet('p1', sections, { markedAt: LATER })] });
    expect(practiceOf(inApp, 'ela')).toMatchObject({ answered: 7, done: false });
    // A made worksheet on the same skill is not the plan's part, and a plan sheet of another day is not today's.
    const made = sheet('w1', [], { markedAt: LATER });
    const other = todaysPlan({ ...day, attempts: [answer('E-K-A1', 's0', '2026-03-08'), ...onPaper('w1', 'E-K-A1', 7)], sheets: [{ ...made, request: { ...made.request, sections: undefined } }, sheet('p0', sections, { markedAt: LATER, day: '2026-03-08' })] });
    expect(practiceOf(other, 'ela')).toMatchObject({ answered: 7, done: false });
    // Answers from the sheet's Mixed bag section on the same skill are the bag's, not the part's.
    const bagOnly = todaysPlan({ ...day, attempts: onPaper('p1', 'E-K-A1', 5, 1, 'mix'), sessions: [session('mix', true)], sheets: [sheet('p1', sections, { markedAt: LATER })] });
    expect(practiceOf(bagOnly, 'ela')).toMatchObject({ answered: 0, done: false });
  });
});

describe('the Mixed bag stays at its printed size', () => {
  const bagChild = child({ planPractice: [], planNew: false });
  // Two topics when the plan was printed (a bag of 10); four by the time the sheet is marked (a bag of 20).
  const two = [going('M-K-C1'), going('E-K-B1')];
  const four = [...two, going('M-K-B1'), going('R-A1')];

  it('without a printed plan the bag grows with the topics, as before', () => {
    expect(kindOf(todaysPlan({ ...base, child: bagChild, states: two, picks: [] }), 'mixed')).toMatchObject({ size: 10 });
    expect(kindOf(todaysPlan({ ...base, child: bagChild, states: four, picks: [] }), 'mixed')).toMatchObject({ size: 20 });
  });

  it('once the plan is printed the bag keeps that size, so the marked sheet reads 10 of 10', () => {
    const printed = sheet('p1', [{ skillId: 'M-K-C1', count: 5, kind: 'mixed', part: 'Mixed bag' }, { skillId: 'E-K-B1', count: 5, kind: 'mixed', part: 'Mixed bag' }], { mixedSize: 10 });
    expect(kindOf(todaysPlan({ ...base, child: bagChild, states: four, picks: [], sheets: [printed] }), 'mixed')).toEqual({ kind: 'mixed', answered: 0, size: 10, done: false, locked: false });
    const marked = todaysPlan({ ...base, child: bagChild, states: four, picks: [], sheets: [{ ...printed, markedAt: LATER }], attempts: [...onPaper('p1', 'M-K-C1', 5, 1, 'mix'), ...onPaper('p1', 'E-K-B1', 5, 6, 'mix')], sessions: [session('mix', true)] });
    expect(kindOf(marked, 'mixed')).toEqual({ kind: 'mixed', answered: 10, size: 10, done: true, locked: false });
  });

  it('bag answers given in the app before printing are part of the size; the first sheet printed decides', () => {
    // 4 answered in the app, then 6 printed: the bag is 10 for the day. A second print later does not change it.
    const first = sheet('p1', [{ skillId: 'M-K-C1', count: 3, kind: 'mixed', part: 'Mixed bag' }, { skillId: 'E-K-B1', count: 3, kind: 'mixed', part: 'Mixed bag' }], { mixedSize: 10 });
    const second = sheet('p2', [{ skillId: 'M-K-B1', count: 5, kind: 'mixed', part: 'Mixed bag' }], { mixedSize: 15, createdAt: LATER });
    const plan = todaysPlan({ ...base, child: bagChild, states: four, picks: [], sheets: [second, first], attempts: answers('M-K-C1', 4, 'mix'), sessions: [session('mix', true)] });
    expect(kindOf(plan, 'mixed')).toMatchObject({ answered: 4, size: 10, done: false });
    // A plan sheet of another day, and a sheet with no bag on it, freeze nothing.
    const others = [{ ...first, day: '2026-03-08' }, sheet('p3', [{ skillId: 'M-K-C1', count: 10, kind: 'practice', part: 'Math practice' }])];
    expect(kindOf(todaysPlan({ ...base, child: bagChild, states: four, picks: [], sheets: others }), 'mixed')).toMatchObject({ size: 20 });
  });
});

// Dec 5, 2026: a device put away for two weeks opened, chose the day's plan from its old copy before it had caught up
// with the server, and kept it: a skill mastered three days before came back as the new skill, and mastered skills as
// Practice. The plan reads the skill's own record, not only the device's 14 days of answers, and a kept choice that
// turns out wrong is chosen again.
describe('a new skill is new, and a Practice skill is not mastered', () => {
  const DAYS_AGO = (days: number): string => new Date(Date.parse(NOW) - days * 86_400_000).toISOString();
  const mastered = (skillId: string, attempts: number, days = 3): SkillState => ({ ...newSkillState('kid-1', skillId, DAYS_AGO(days)), attempts, correct: attempts, score: 100, bestScore: 100, streak: attempts, recent: Array.from({ length: 10 }, () => true), masteredAt: DAYS_AGO(days), reviewBox: 1, reviewDueAt: DAYS_AGO(-5), lastPracticedAt: DAYS_AGO(days), updatedAt: DAYS_AGO(days) });
  const old = (skillId: string, count: number, day: string): Attempt[] => Array.from({ length: count }, () => answer(skillId, 'old', day));
  const plan = { ...base, child: child({ planMixed: false }), picks: [next('M-K-A1'), next('M-K-B1'), next('E-K-A1'), next('R-A1'), next('M-K-C1'), next('R-A2')] };
  // What a stale device kept: the mastered skill as new, mastered skills as Practice, after a grown-up's change.
  const staleKept = (at: string): DayPlan => ({ childId: 'kid-1', day: TODAY, newSkill: { skillId: 'M-K-A1', at }, practice: { math: { skillId: 'M-K-B1', at }, reasoning: { skillId: 'R-A1', at } }, hindiMix: null, hindiNew: null, changedAt: DAYS_AGO(0.2), updatedAt: at });
  const newPart = (parts: PlanPart[]) => parts.find((part) => part.kind === 'new');
  const practiceOf = (parts: PlanPart[], subject: string) => parts.find((part) => part.kind === 'keepGoing' && part.subject === subject);
  const practiceId = (parts: PlanPart[], subject: string): string | null => {
    const part = practiceOf(parts, subject);
    return part?.kind === 'keepGoing' ? part.skillId : null;
  };

  for (const [where, days] of [['inside', 3], ['outside', 20]] as const) {
    it(`a kept new skill mastered ${days} days ago (its answers ${where} the 14 days the device reads) is chosen again`, () => {
      // The device that reads the plan has the whole record: the skill has 19 answers and was mastered.
      const states = [mastered('M-K-A1', 19, days), mastered('M-K-B1', 10, days), mastered('R-A1', 10, days)];
      const attempts = days <= 14 ? old('M-K-A1', 17, '2026-03-06') : [];
      const made = planToday({ ...plan, states, attempts, remembered: staleKept(DAYS_AGO(0.1)), nowIso: NOW });
      expect(newPart(made.plan)).toMatchObject({ kind: 'new', skillId: 'E-K-A1' });
      expect(practiceId(made.plan, 'math')).not.toBe('M-K-B1');
      expect(practiceId(made.plan, 'reasoning')).toBe('R-A2');
      // The replacements are kept, after the bad choices, so every device takes them in the merge.
      expect(made.remember?.newSkill).toEqual({ skillId: 'E-K-A1', at: NOW });
      expect(made.remember?.practice.math?.skillId).not.toBe('M-K-B1');
      expect(made.remember?.practice.reasoning?.skillId).toBe('R-A2');
    });
  }

  it('the exact day: the mastered skill reviewed, then answered as the new skill, still gives way (19 answers, 2 today)', () => {
    const states = [mastered('M-K-A1', 19)];
    const attempts = [...old('M-K-A1', 17, '2026-03-06'), { ...answer('M-K-A1', 'review'), kind: 'review' as const }, answer('M-K-A1', 'new'), answer('M-K-A1', 'new')];
    const made = planToday({ ...plan, child: child({ planMixed: false, planPractice: [] }), states, attempts, remembered: staleKept(DAYS_AGO(0.1)), nowIso: NOW });
    expect(newPart(made.plan)).toMatchObject({ skillId: 'E-K-A1' }); // Math has had a skill before, so Language Arts is next in turn
    expect(made.remember?.newSkill?.skillId).toBe('E-K-A1');
  });

  it("a first plan never takes a mastered or placed-past skill for new, even with no answers on record (Sprout's next pick)", () => {
    const placed = { ...newSkillState('kid-1', 'M-K-A1', NOW), placedOut: true };
    const masteredNoAnswers = { ...mastered('M-K-B1', 0) };
    const made = planToday({ ...plan, child: child({ planMixed: false, planPractice: [] }), states: [placed, masteredNoAnswers], nowIso: NOW });
    expect(newPart(made.plan)).toMatchObject({ skillId: 'E-K-A1' });
  });

  it('a skill answered weeks ago (outside the 14 days) and practised again today is not taken for new', () => {
    const state = { ...going('M-K-A1'), attempts: 12 };
    const made = planToday({ ...plan, child: child({ planMixed: false, planPractice: [] }), states: [state], attempts: [answer('M-K-A1'), answer('M-K-A1')], nowIso: NOW });
    expect(newPart(made.plan)).toMatchObject({ skillId: 'E-K-A1' }); // Math has had a skill before, so Language Arts is next in turn
  });

  it("a Practice skill is never one mastered before today, even as Sprout's next pick", () => {
    const made = planToday({ ...plan, picks: [next('M-K-B1'), next('M-K-C1'), next('E-K-A1')], child: child({ planMixed: false, planNew: false, planPractice: ['math'] }), states: [mastered('M-K-B1', 10)], nowIso: NOW });
    expect(practiceOf(made.plan, 'math')).toMatchObject({ skillId: 'M-K-C1' });
  });

  it('a genuinely new skill started today, and a Practice skill mastered today on its part, stay as kept', () => {
    const at = DAYS_AGO(0.1);
    const kept: DayPlan = { childId: 'kid-1', day: TODAY, newSkill: { skillId: 'M-K-A1', at }, practice: { math: { skillId: 'M-K-B1', at } }, hindiMix: null, hindiNew: null, changedAt: null, updatedAt: at };
    const states = [{ ...going('M-K-A1'), attempts: 3 }, { ...mastered('M-K-B1', 10, 0), masteredAt: NOW }];
    const attempts = [...old('M-K-A1', 3, TODAY), ...old('M-K-B1', 4, '2026-03-05'), ...old('M-K-B1', 6, TODAY)];
    const made = planToday({ ...plan, child: child({ planMixed: false, planPractice: ['math'] }), states, attempts, remembered: kept, nowIso: NOW });
    expect(newPart(made.plan)).toMatchObject({ skillId: 'M-K-A1', answered: 3 });
    expect(practiceOf(made.plan, 'math')).toMatchObject({ skillId: 'M-K-B1', done: true });
    expect(made.remember).toBeNull();
  });
});

// The audit of Dec 30, 2026: a part never points at a skill with nothing left to practise.
describe('a kept skill with nothing left to practise', () => {
  const YESTERDAY = '2026-03-08T16:30:00.000Z';
  const keptFor = (skillId: string): DayPlan => ({ childId: 'kid-1', day: TODAY, newSkill: null, practice: { math: { skillId, at: NOW } }, hindiMix: null, hindiNew: null, changedAt: null, updatedAt: NOW });
  const mastered = (skillId: string, at: string): SkillState => ({ ...going(skillId, YESTERDAY), attempts: 20, score: 100, bestScore: 100, masteredAt: at });
  const day = { ...base, child: child({ planPractice: ['math'], planNew: false, planMixed: false }), nowIso: LATER };

  it("one mastered this morning by marking yesterday's sheet gives way; on a plan sheet printed today it stays", () => {
    const states = [mastered('M-K-B1', LATER), going('M-K-C1', YESTERDAY)];
    const input = { ...day, picks: [next('M-K-A1')], states, attempts: [answer('M-K-B1', 's0', '2026-03-08')], remembered: keptFor('M-K-B1') };
    expect(practiceOf(planToday(input).plan, 'math')).toMatchObject({ skillId: 'M-K-C1', done: false });
    const printed = sheet('p1', [{ skillId: 'M-K-B1', count: 10, kind: 'practice', part: 'Math practice' }]);
    expect(practiceOf(planToday({ ...input, sheets: [printed] }).plan, 'math')).toMatchObject({ skillId: 'M-K-B1' });
  });

  it('practising a skill mastered weeks ago moves nothing, so the plan is not written again at every screen', () => {
    const states = [mastered('M-K-B1', '2026-02-01T12:00:00.000Z'), going('M-K-C1', YESTERDAY)];
    const made = planToday({ ...day, picks: [], states, attempts: [answer('M-K-B1')], remembered: keptFor('M-K-C1') });
    expect(practiceOf(made.plan, 'math')).toMatchObject({ skillId: 'M-K-C1' });
    expect(made.remember).toBeNull();
  });

  it('a Hindi mix under way whose skills can all no longer be asked is done, short of its 10', () => {
    const hindi: Child = { ...child(), settings: { ...withHindi(defaultSettings('K'), true), planPractice: ['hindi'], planNew: false, planMixed: false } };
    const states = [mastered('H-1E1', LATER), { ...newSkillState('kid-1', 'H-1E2', NOW), placedOut: true, score: 80 }];
    const remembered: DayPlan = { ...keptFor('M-K-B1'), practice: {}, hindiMix: { skillIds: ['H-1E1', 'H-1E2'], at: NOW } };
    const made = planToday({ ...day, child: hindi, picks: [], states, attempts: answers('H-1E1', 3), remembered });
    expect(practiceOf(made.plan, 'hindi')).toMatchObject({ answered: 3, done: true });
  });
});
