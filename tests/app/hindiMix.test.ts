// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { HINDI_MIX_QUESTIONS, hindiInProgress, interleave, mixShares, nextHindiSkill, runTurns } from '../../src/app/hindiMix';
import { planSheetSections } from '../../src/app/planSheet';
import type { PlanPart } from '../../src/app/todaysPlan';
import { isHindiMix, partPath, partRunPath, planProgress, planToday, todaysPlan } from '../../src/app/todaysPlan';
import type { TodayPick } from '../../src/engine/recommend';
import type { Attempt, Child, SkillState } from '../../src/storage/schema';
import { defaultSettings, newSkillState, withHindi } from '../../src/storage/schema';

// Hindi practice as a mix (the owner's choice, Dec 5, 2026): 2 or 3 Hindi skills in progress together, the part's 10
// questions shared 4/3/3 (5/5, or 10 for one) and asked in one run; each skill moves on its own score; at most one new
// Hindi lesson a day, and a skill joins the mix the day after its lesson.

const TODAY = '2026-03-09';
const YESTERDAY = '2026-03-08';
const NOW = `${TODAY}T16:30:00.000Z`;
const EARLIER = `${YESTERDAY}T16:30:00.000Z`;
const kid = (hindi = true, change: Partial<Child['settings']> = {}): Child => ({ id: 'kid-1', name: 'Robin', avatar: '🐢', grade: 'K', settings: { ...withHindi(defaultSettings('K'), hindi), planMixed: false, ...change }, resetAt: null, levelWeeks: [], storiesRead: [], stickersPlaced: [], hindiDefaulted: true, createdAt: NOW, updatedAt: NOW, deletedAt: null });
// In progress since an earlier day (score 94 is not mastered: the owner's example, H-1E1).
const going = (skillId: string, score = 40): SkillState => ({ ...newSkillState('kid-1', skillId, EARLIER), attempts: 8, correct: 6, score, bestScore: score, lastPracticedAt: EARLIER });
const mastered = (skillId: string, at = EARLIER): SkillState => ({ ...going(skillId, 100), masteredAt: at, reviewBox: 1, reviewDueAt: '2026-03-20T00:00:00.000Z' });
let made = 0;
const answer = (skillId: string, day = TODAY, sessionId = 's1'): Attempt => ({ id: `${skillId}-${(made += 1)}`, childId: 'kid-1', skillId, sessionId, level: 1, seed: made, itemType: 'choice', response: { index: 0 }, source: 'app', contentVersion: 1, snapshot: { prompt: '', correct: '', given: '' }, correct: true, hinted: false, ms: 3000, scoreBefore: 0, scoreAfter: 0, kind: 'practice', day, createdAt: `${day}T10:00:00.000Z` });
const next = (skillId: string): TodayPick => ({ skillId, reason: 'next' });
const plan = (states: SkillState[], attempts: Attempt[] = [], who: Child = kid(), picks: TodayPick[] = [next('M-K-A1')]): PlanPart[] =>
  todaysPlan({ child: who, today: TODAY, states, picks, reviewsDue: [], attempts, sessions: [], nowIso: NOW });
const hindiPart = (parts: PlanPart[]) => parts.find((part) => part.kind === 'keepGoing' && part.subject === 'hindi');
const mixOf = (parts: PlanPart[]): [string, number][] => {
  const part = hindiPart(parts);
  return part && part.kind === 'keepGoing' ? (part.mix ?? []).map((each) => [each.skillId, each.share]) : [];
};
const hindiNew = (parts: PlanPart[]): string | null => parts.flatMap((part) => (part.kind === 'new' && part.hindi === true ? [part.skillId] : []))[0] ?? null;
const isHindi = (skillId: string): boolean => skillId.startsWith('H-');

describe('the rules', () => {
  it('shares the 10: all 10 with one skill, 5 and 5 with two, 4, 3 and 3 with three', () => {
    expect(mixShares(1)).toEqual([10]);
    expect(mixShares(2)).toEqual([5, 5]);
    expect(mixShares(3)).toEqual([4, 3, 3]);
    expect(mixShares(0)).toEqual([]);
  });

  it('a run of 10 holds every chosen skill, never the same skill twice running, as often as each share says', () => {
    for (const shares of [[4, 3, 3], [5, 5], [3, 4, 3], [3, 3, 4]]) {
      const order = interleave(shares.map((turns, i) => ({ skillId: `S${i}`, turns })));
      expect(order).toHaveLength(HINDI_MIX_QUESTIONS);
      for (let i = 1; i < order.length; i += 1) expect(order[i], order.join(' ')).not.toBe(order[i - 1]);
      shares.forEach((turns, i) => expect(order.filter((id) => id === `S${i}`)).toHaveLength(turns));
    }
    // Where it cannot be avoided (one skill has most of the turns left), it comes twice running only at the end.
    expect(interleave([{ skillId: 'A', turns: 4 }, { skillId: 'B', turns: 1 }])).toEqual(['A', 'B', 'A', 'A', 'A']);
    // The skill asked just before the run does not open it.
    expect(interleave([{ skillId: 'A', turns: 2 }, { skillId: 'B', turns: 2 }], 'A')[0]).toBe('B');
  });

  it('a run asks what is left of each share; answers given elsewhere still leave the part its 10', () => {
    const mix = [
      { skillId: 'A', share: 4, answered: 2 },
      { skillId: 'B', share: 3, answered: 0 },
      { skillId: 'C', share: 3, answered: 0 },
    ];
    expect(runTurns(mix)).toEqual([{ skillId: 'A', turns: 2 }, { skillId: 'B', turns: 3 }, { skillId: 'C', turns: 3 }]);
    // B was practised on its own past its share: the part needs 2 more, from A and C.
    expect(runTurns([{ skillId: 'A', share: 5, answered: 1 }, { skillId: 'B', share: 5, answered: 7 }]).reduce((sum, each) => sum + each.turns, 0)).toBe(2);
    // A skill mastered during the day gives its turns to the others.
    expect(runTurns(mix, (id) => id !== 'A')).toEqual([{ skillId: 'B', turns: 4 }, { skillId: 'C', turns: 4 }]);
  });

  it('takes Hindi skills in ladder order, the ear track first on a level, and a grown-up\'s choice first', () => {
    const states = [going('H-2L1'), going('H-1E3'), going('H-2E1'), going('H-1E1')];
    expect(hindiInProgress(states, kid())).toEqual(['H-1E1', 'H-1E3', 'H-2E1', 'H-2L1']);
    expect(hindiInProgress(states, kid(), new Set(['H-1E1']), ['H-2L1'])).toEqual(['H-2L1', 'H-1E3', 'H-2E1']);
    expect(hindiInProgress(states, kid(false))).toEqual([]);
  });

  it('the next skill to join: the first not started on a ladder, the lowest level first, a track not in the mix first', () => {
    expect(nextHindiSkill([], kid())).toBe('H-1E1');
    expect(nextHindiSkill([going('H-1E1')], kid(), ['H-1E1'])).toBe('H-1E2');
    // Placed past by the check-in: the placement skill.
    expect(nextHindiSkill([{ ...newSkillState('kid-1', 'H-1E1', EARLIER), score: 80, placedOut: true }, { ...newSkillState('kid-1', 'H-1E2', EARLIER), score: 80, placedOut: true }], kid())).toBe('H-1E3');
    // Level 1 of the ear track all done: level 2 of both tracks is open, and a track not yet in the mix goes first.
    const level1 = ['H-1E1', 'H-1E2', 'H-1E3', ...Array.from({ length: 12 }, (_, i) => `H-1E${i + 4}`)].map((id) => mastered(id));
    expect(nextHindiSkill([...level1, going('H-2E1')], kid(), ['H-2E1'])).toBe('H-2L1');
    expect(nextHindiSkill([...level1, going('H-2L1')], kid(), ['H-2L1'])).toBe('H-2E1');
    expect(nextHindiSkill(level1, kid(), [])).toBe('H-2E1');
    // Hindi off: nothing.
    expect(nextHindiSkill([], kid(false))).toBeNull();
  });
});

describe("today's plan at each Hindi stage", () => {
  it('a brand-new child: the first skill is the new Hindi skill (its lesson day), and there is no Hindi mix yet', () => {
    const parts = plan([]);
    expect(hindiNew(parts)).toBe('H-1E1');
    expect(hindiPart(parts)).toBeUndefined();
    expect(partPath(parts.find((part) => part.kind === 'new' && part.hindi) as PlanPart)).toBe('/skill/H-1E1/learn');
    // The plan's other new skill is never Hindi.
    expect(parts.filter((part) => part.kind === 'new' && !part.hindi).map((part) => part.kind === 'new' && part.skillId)).toEqual(['M-K-A1']);
  });

  it('one skill started (H-1E1 at 94, not mastered): it is all 10 of Hindi practice, and the next skill gets its lesson', () => {
    const parts = plan([going('H-1E1', 94)]);
    expect(mixOf(parts)).toEqual([['H-1E1', 10]]);
    expect(hindiNew(parts)).toBe('H-1E2');
    // One skill is ordinary practice of that skill, as Hindi practice always was.
    const part = hindiPart(parts) as PlanPart;
    expect(isHindiMix(part)).toBe(false);
    expect(partRunPath(part)).toBe('/skill/H-1E1?run=10');
    // Hindi practice comes after the other subjects' parts (none here), then the new skill, then the new Hindi skill.
    expect(parts.map((each) => (each.kind === 'new' ? `new:${each.skillId}` : each.kind))).toEqual(['keepGoing', 'new:M-K-A1', 'new:H-1E2']);
  });

  it('on the lesson day the new skill stays out of the mix, however much it was practised; it joins the next day', () => {
    // H-1E2's lesson was today: every answer it has is today's.
    const lessonDay = [going('H-1E1', 94), { ...going('H-1E2'), attempts: 5, lastPracticedAt: NOW }];
    const attempts = Array.from({ length: 5 }, () => answer('H-1E2'));
    const parts = plan(lessonDay, attempts);
    expect(mixOf(parts)).toEqual([['H-1E1', 10]]);
    expect(hindiNew(parts)).toBe('H-1E2');
    expect(parts.find((part) => part.kind === 'new' && part.hindi)).toMatchObject({ answered: 5, done: true });
    // The next day: the two are mixed 5 and 5, and the next skill has its lesson.
    const nextDay = plan([going('H-1E1', 94), going('H-1E2')]);
    expect(mixOf(nextDay)).toEqual([['H-1E1', 5], ['H-1E2', 5]]);
    expect(hindiNew(nextDay)).toBe('H-1E3');
    expect(partRunPath(hindiPart(nextDay) as PlanPart)).toBe('/hindi-practice?run=10');
  });

  it('three in progress: 4, 3 and 3, and no new Hindi lesson until one is mastered', () => {
    const parts = plan([going('H-1E3'), going('H-1E1', 94), going('H-1E2')]);
    expect(mixOf(parts)).toEqual([['H-1E1', 4], ['H-1E2', 3], ['H-1E3', 3]]);
    expect(hindiNew(parts)).toBeNull();
    // A fourth started skill waits its turn: at most 3 together.
    expect(mixOf(plan([going('H-1E4'), going('H-1E3'), going('H-1E1', 94), going('H-1E2')]))).toEqual([['H-1E1', 4], ['H-1E2', 3], ['H-1E3', 3]]);
  });

  it('one mastered: the other two go on, and the next skill of the ladder gets its lesson (then joins)', () => {
    const parts = plan([mastered('H-1E1'), going('H-1E2'), going('H-1E3')]);
    expect(mixOf(parts)).toEqual([['H-1E2', 5], ['H-1E3', 5]]);
    expect(hindiNew(parts)).toBe('H-1E4');
  });

  it('one lesson a day: a mix already under way is not joined by a new skill when one of its skills is mastered today', () => {
    const states = [going('H-1E1', 94), going('H-1E2'), going('H-1E3')];
    const morning = planToday({ child: kid(), today: TODAY, states, picks: [], reviewsDue: [], attempts: [], sessions: [], nowIso: NOW });
    expect(hindiNew(morning.plan)).toBeNull();
    // H-1E1 reaches 100 in the run.
    const afternoon = planToday({ child: kid(), today: TODAY, states: [mastered('H-1E1', NOW), going('H-1E2'), going('H-1E3')], picks: [], reviewsDue: [], attempts: [answer('H-1E1'), answer('H-1E2')], sessions: [], remembered: morning.remember, nowIso: NOW });
    expect(mixOf(afternoon.plan)).toEqual([['H-1E1', 4], ['H-1E2', 3], ['H-1E3', 3]]);
    expect(hindiNew(afternoon.plan)).toBeNull();
  });

  it('the part counts every answer of its skills up to 10, and is done at 10 or when all its skills are mastered', () => {
    const states = [going('H-1E1'), going('H-1E2')];
    const some = plan(states, [answer('H-1E1'), answer('H-1E1'), answer('H-1E2')]);
    expect(hindiPart(some)).toMatchObject({ answered: 3, done: false, mix: [{ skillId: 'H-1E1', answered: 2 }, { skillId: 'H-1E2', answered: 1 }] });
    const all = plan(states, [...Array.from({ length: 6 }, () => answer('H-1E1')), ...Array.from({ length: 4 }, () => answer('H-1E2'))]);
    expect(hindiPart(all)).toMatchObject({ answered: 10, done: true });
    expect(planProgress(all.filter((part) => part.kind === 'keepGoing' && part.subject === 'hindi')).done).toBe(10);
  });

  it('the day\'s mix is kept: asked again the plan is the same and nothing new is kept', () => {
    const states = [going('H-1E1', 94), going('H-1E2')];
    const first = planToday({ child: kid(), today: TODAY, states, picks: [], reviewsDue: [], attempts: [], sessions: [], nowIso: NOW });
    expect(first.remember).toMatchObject({ hindiMix: { skillIds: ['H-1E1', 'H-1E2'], at: NOW }, hindiNew: { skillId: 'H-1E3', at: NOW } });
    const again = planToday({ child: kid(), today: TODAY, states, picks: [], reviewsDue: [], attempts: [], sessions: [], remembered: first.remember, nowIso: NOW });
    expect(again.plan).toEqual(first.plan);
    expect(again.remember).toBeNull();
  });

  it('with new skills off, no lesson is added: the next skill goes straight into practice when nothing is in progress', () => {
    const who = kid(true, { planNew: false });
    expect(hindiNew(plan([], [], who))).toBeNull();
    expect(mixOf(plan([], [], who))).toEqual([['H-1E1', 10]]);
    expect(mixOf(plan([going('H-1E1')], [], who))).toEqual([['H-1E1', 10]]);
  });

  it('nothing changes for a child without Hindi: no Hindi part, no new Hindi skill, and the same plan as before', () => {
    // Hindi off: nothing Hindi at all. Hindi on but not a part of the plan: as before, Hindi may only be the plan's one
    // new skill when it is Sprout's next pick, and there is no mix and no second new skill.
    const picks = [next('H-1E2'), next('M-K-A1')];
    const off = plan([going('H-1E1'), going('M-K-C1')], [], kid(false), picks);
    expect(off.flatMap((part) => (part.kind === 'keepGoing' || part.kind === 'new' ? [part.skillId] : [])).filter(isHindi)).toEqual([]);
    const notPlanned = plan([going('H-1E1'), going('M-K-C1')], [], kid(true, { planPractice: ['math', 'ela', 'reasoning'] }), picks);
    expect(notPlanned.map((part) => (part.kind === 'new' ? `new:${part.skillId}:${part.hindi === true}` : part.kind))).toEqual(['keepGoing', 'new:H-1E2:false']);
    // Hindi off: the plan is just as it would be with no Hindi records at all.
    expect(plan([going('H-1E1'), going('M-K-C1')], [], kid(false))).toEqual(plan([going('M-K-C1')], [], kid(false)));
  });
});

describe('the mix on paper', () => {
  it('one section for each skill under one "Hindi practice" heading, holding what the run would ask; the new Hindi skill its own', () => {
    const states = [going('H-1E1', 94), going('H-1E2'), going('H-1E3')];
    const parts = plan(states, [answer('H-1E1')], kid(true, { planPractice: ['hindi'] }), []);
    const sections = planSheetSections(kid(true, { planPractice: ['hindi'] }), parts, states).filter((entry) => isHindi(entry.skillId));
    expect(sections).toEqual([
      { skillId: 'H-1E1', count: 3, kind: 'practice', part: 'Hindi practice' },
      { skillId: 'H-1E2', count: 3, kind: 'practice', part: 'Hindi practice' },
      { skillId: 'H-1E3', count: 3, kind: 'practice', part: 'Hindi practice' },
    ]);
    const lesson = planSheetSections(kid(true, { planPractice: ['hindi'] }), plan([going('H-1E1', 94)], [], kid(true, { planPractice: ['hindi'] }), []), [going('H-1E1', 94)]);
    expect(lesson).toEqual([
      { skillId: 'H-1E1', count: 10, kind: 'practice', part: 'Hindi practice' },
      { skillId: 'H-1E2', count: 5, kind: 'new', part: 'New Hindi skill' },
    ]);
  });
});
