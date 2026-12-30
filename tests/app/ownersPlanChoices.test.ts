// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { summariseDay } from '../../src/app/childDay';
import { popSkills } from '../../src/app/games';
import { hindiInProgress } from '../../src/app/hindiMix';
import { inProgress, mixedBagOrder } from '../../src/app/mixedBag';
import type { PlanPart } from '../../src/app/todaysPlan';
import { partPath, partRunPath } from '../../src/app/todaysPlan';
import { CATALOGUE, skillById } from '../../src/content/catalogue';
import { WAITS_FOR, stillWaits } from '../../src/content/waits';
import { LADDERS } from '../../src/content/ladders';
import { mergeSkillState } from '../../src/engine/merge';
import { rankCandidates } from '../../src/engine/recommend';
import { applyReview } from '../../src/engine/review';
import { newProgress, nextStep, placementsOf, recordAnswer, resumeProgress } from '../../src/engine/diagnostic';
import { diagnosticLadders, settle } from '../../src/app/checkIn';
import { evaluateAwards } from '../../src/engine/awards';
import { awardSkills } from '../../src/app/awardsRun';
import { fastScore } from '../../src/engine/fastTrack';
import { applyPractice, stageLevel } from '../../src/engine/skillscore';
import { replay, restoredState } from '../../src/engine/undo';
import type { Attempt, Child, DayPlan, DiagnosticProgress, LadderWalk, Plan, SkillState } from '../../src/storage/schema';
import { defaultSettings, newSkillState, withHindi } from '../../src/storage/schema';

// The owner's choices of Dec 30, 2026, seen through the day a child is given.
const TODAY = '2026-03-09';
const NOW = `${TODAY}T16:30:00.000Z`;
const YESTERDAY = '2026-03-08T16:00:00.000Z';
const child = (change: Partial<Child['settings']> = {}, grade: Child['grade'] = 'K'): Child => ({ id: 'kid-1', name: 'Robin', avatar: '🐢', grade, settings: { ...withHindi(defaultSettings(grade), false), planMixed: false, ...change }, resetAt: null, levelWeeks: [], storiesRead: [], stickersPlaced: [], hindiDefaulted: true, createdAt: NOW, updatedAt: NOW, deletedAt: null });
const blank = (skillId: string): SkillState => newSkillState('kid-1', skillId, YESTERDAY);
const going = (skillId: string, at = YESTERDAY, score = 30): SkillState => ({ ...blank(skillId), attempts: 4, correct: 2, recent: [true, false, true, false], score, bestScore: score, lastPracticedAt: at });
const mastered = (skillId: string, change: Partial<SkillState> = {}): SkillState => ({ ...blank(skillId), attempts: 10, correct: 10, score: 100, bestScore: 100, masteredAt: YESTERDAY, lastPracticedAt: YESTERDAY, reviewDueAt: '2026-04-09T16:00:00.000Z', ...change });
// As the old skip test left a skill, and as the check-in leaves one.
const skipped = (skillId: string): SkillState => ({ ...blank(skillId), attempts: 5, correct: 5, recent: [true, true, true, true, true], score: 80, bestScore: 80, placedOut: true });
const placed = (skillId: string): SkillState => ({ ...blank(skillId), score: 80, bestScore: 80, placedOut: true });
let made = 0;
const answer = (skillId: string, change: Partial<Attempt> = {}): Attempt => ({ id: `a-${(made += 1)}`, childId: 'kid-1', skillId, sessionId: 's1', level: 1, seed: made, itemType: 'choice', response: { index: 0 }, source: 'app', contentVersion: 1, snapshot: { prompt: '', correct: '', given: '' }, correct: true, hinted: false, ms: 3000, scoreBefore: 0, scoreAfter: 0, kind: 'practice', day: TODAY, createdAt: NOW, ...change });
const plan = (skillIds: string[]): Plan => ({ id: 'p1', name: 'Plan', skillIds, childIds: ['kid-1'], createdAt: YESTERDAY, updatedAt: YESTERDAY, deletedAt: null }) as Plan;
const dayOf = (states: SkillState[], more: { who?: Child; attempts?: Attempt[]; plans?: Plan[]; kept?: DayPlan | null; canListen?: boolean } = {}) =>
  summariseDay({ child: more.who ?? child(), nowIso: NOW, states, attempts: more.attempts ?? [], sessions: [], plans: more.plans ?? [], diagnostics: [], canListen: more.canListen ?? true, dayPlan: more.kept ?? null });
const practice = (parts: readonly PlanPart[], subject: string) => parts.find((part) => part.kind === 'keepGoing' && part.subject === subject) as Extract<PlanPart, { kind: 'keepGoing' }> | undefined;

describe('"Bring them all back": skills the old skip test passed', () => {
  it('are practised again, first on the ladder first, once nothing practised lately is waiting', () => {
    const back = [skipped('M-K-A10'), skipped('M-K-A2')];
    expect(practice(dayOf([going('M-K-B1'), ...back]).plan, 'math')?.skillId).toBe('M-K-B1');
    expect(practice(dayOf(back).plan, 'math')?.skillId).toBe('M-K-A2');
    // One the check-in placed past stays placed past.
    expect(practice(dayOf([placed('M-K-A1'), placed('M-K-B1')]).plan, 'math')?.skillId).not.toMatch(/^M-K-[AB]1$/);
  });

  it('are in the Mixed bag, Pop, the Hindi mix and a grown-up\'s plan', () => {
    expect(inProgress(skipped('M-K-A2'))).toBe(true);
    expect(inProgress(placed('M-K-A2'))).toBe(false);
    expect(mixedBagOrder([skipped('M-K-A2'), going('M-K-B1')], LADDERS, 'K')).toContain('M-K-A2');
    expect(popSkills(child(), [skipped('M-K-B2'), placed('M-K-B1')]).map((state) => state.skillId)).toEqual(['M-K-B2']);
    const hindi = child();
    expect(hindiInProgress([skipped('H-1E1'), placed('H-1E2')], { ...hindi, settings: withHindi(hindi.settings, true) })).toEqual(['H-1E1']);
    expect(practice(dayOf([skipped('M-K-A2'), going('M-K-B1')], { plans: [plan(['M-K-A2', 'M-K-A3'])] }).plan, 'math')?.skillId).toBe('M-K-A2');
  });

  it('a skill placed past and practised since is an ordinary skill in progress', () => {
    const since = { ...going('M-K-A4', YESTERDAY, 88), placedOut: true };
    expect(practice(dayOf([since]).plan, 'math')?.skillId).toBe('M-K-A4');
  });

  it('nothing is written, so no merge or undo brings the skip back, and no sticker or score goes', () => {
    const state = skipped('M-K-A2');
    const stale = { ...state, updatedAt: '2026-05-01T00:00:00.000Z' };
    expect(inProgress(mergeSkillState(state, stale))).toBe(true);
    expect(inProgress(mergeSkillState(stale, state))).toBe(true);
    const log = Array.from({ length: 5 }, () => answer('M-K-A2', { createdAt: YESTERDAY, day: '2026-03-08' }));
    expect(inProgress(restoredState(state, NOW, '2026-03-09T18:00:00.000Z', log, true, stale))).toBe(true);
    const totals = { questionsAnswered: 5, daysPractised: 1, diagnosticsFinished: { math: false, ela: false } };
    const all = awardSkills(child()).map((skill) => skipped(skill.id));
    expect(evaluateAwards(all, totals, awardSkills(child()))).toEqual(evaluateAwards(all.map((each) => ({ ...each, attempts: 0 })), totals, awardSkills(child())));
    expect(state).toEqual(skipped('M-K-A2'));
  });
});

describe('"Lesson first, every subject"', () => {
  it('a Practice part whose skill was never answered opens on the lesson choice, alone and in the run', () => {
    const first = dayOf([]).plan;
    for (const subject of ['math', 'ela', 'reasoning']) {
      const part = practice(first, subject) as PlanPart & { skillId: string };
      expect(partPath(part)).toBe(`/skill/${part.skillId}/learn`);
      expect(partRunPath(part)).toBe(`/skill/${part.skillId}/learn?run=10`);
    }
  });

  it('a skill answered before opens on its questions, one brought back from the skip test too', () => {
    for (const state of [going('M-K-A2'), skipped('M-K-A2')]) expect(partPath(practice(dayOf([state]).plan, 'math') as PlanPart)).toBe('/skill/M-K-A2');
    // Once one answer is in, today's part goes back to the questions.
    const begun = dayOf([going('M-K-A2', NOW)], { attempts: [answer('M-K-A2')] });
    expect(partPath(practice(begun.plan, 'math') as PlanPart)).toBe('/skill/M-K-A2');
  });

  it('a Hindi skill practised alone and never answered opens on its lesson too', () => {
    const who = child({ planNew: false });
    const plan = dayOf([], { who: { ...who, settings: { ...withHindi(who.settings, true), planMixed: false } } }).plan;
    expect(partPath(practice(plan, 'hindi') as PlanPart)).toMatch(/^\/skill\/H-1E1\/learn$/);
  });

  const fresh = (day: ReturnType<typeof dayOf>): string => {
    const part = day.plan.find((each) => each.kind === 'new');
    return part?.kind === 'new' ? (skillById(part.skillId)?.subject ?? '') : 'none';
  };
  it('the New skill goes to the subject that last started a skill longest ago', () => {
    const start = (skillId: string, day: string): { state: SkillState; attempt: Attempt } => ({ state: { ...going(skillId, `${day}T16:00:00.000Z`), attempts: 1 }, attempt: answer(skillId, { day, createdAt: `${day}T16:00:00.000Z` }) });
    const with2 = (math: string, ela: string) => {
      const rows = [start('M-K-A1', math), start('E-K-A1', ela), start('R-A1', '2026-03-07')];
      return dayOf(rows.map((row) => row.state), { attempts: rows.map((row) => row.attempt) });
    };
    expect(fresh(with2('2026-03-08', '2026-03-05'))).toBe('ela');
    expect(fresh(with2('2026-03-05', '2026-03-08'))).toBe('math');
    // Answers in another order, as another device holds them, give the same skill.
    const rows = [start('M-K-A1', '2026-03-08'), start('E-K-A1', '2026-03-05'), start('R-A1', '2026-03-07')];
    const flipped = dayOf(rows.map((row) => row.state).reverse(), { attempts: rows.map((row) => row.attempt).reverse() });
    expect(flipped.plan).toEqual(with2('2026-03-08', '2026-03-05').plan);
  });

  it('stays all day once chosen, whatever is answered since', () => {
    const first = dayOf([going('M-K-B1')], { attempts: [answer('M-K-B1', { day: '2026-03-08', createdAt: YESTERDAY })] });
    expect(first.remember?.newSkill).toBeTruthy();
    const kept = first.remember as DayPlan;
    const id = kept.newSkill?.skillId as string;
    const later = dayOf([going('M-K-B1'), { ...going(id, NOW), attempts: 1 }], { attempts: [answer(id)], kept });
    expect(later.plan.find((part) => part.kind === 'new')).toMatchObject({ skillId: id });
    expect(later.remember).toBeNull();
  });

  it('never leaves a subject without its Practice part', () => {
    const day = dayOf([]);
    expect(day.plan.filter((part) => part.kind === 'keepGoing')).toHaveLength(3);
    expect(day.plan.filter((part) => part.kind === 'new')).toHaveLength(1);
  });
});

describe('a skill that lost its medal in a review', () => {
  const lost = (skillId: string, at: string): SkillState => ({ ...applyReview(mastered(skillId, { lastPracticedAt: '2026-01-05T16:00:00.000Z' }), 0, at).state });
  const failed = (skillId: string, day: string): Attempt[] => [1, 2, 3].map(() => answer(skillId, { kind: 'review', correct: false, day, createdAt: `${day}T16:00:00.000Z` }));

  it('is practised next in its subject from the next day, before a skill practised yesterday and a grown-up\'s plan', () => {
    const states = [lost('M-K-A1', YESTERDAY), going('M-K-B1'), going('E-K-B1')];
    const day = dayOf(states, { attempts: failed('M-K-A1', '2026-03-08'), plans: [plan(['M-K-C1'])] });
    expect(practice(day.plan, 'math')?.skillId).toBe('M-K-A1');
    expect(practice(day.plan, 'ela')?.skillId).toBe('E-K-B1');
  });

  it('waits for tomorrow on the day it was lost, and stops being first once the medal is back', () => {
    expect(practice(dayOf([lost('M-K-A1', NOW), going('M-K-B1')], { attempts: failed('M-K-A1', TODAY) }).plan, 'math')?.skillId).toBe('M-K-B1');
    expect(practice(dayOf([mastered('M-K-A1'), going('M-K-B1')]).plan, 'math')?.skillId).toBe('M-K-B1');
  });

  it('comes first in the Hindi mix too', () => {
    const who = child({ planNew: false });
    const hindi = { ...who, settings: { ...withHindi(who.settings, true), planMixed: false } };
    const states = [going('H-1E1'), going('H-1E2'), going('H-1E3'), lost('H-1E4', YESTERDAY)];
    expect(practice(dayOf(states, { who: hindi, attempts: failed('H-1E4', '2026-03-08') }).plan, 'hindi')?.mix?.map((each) => each.skillId)).toEqual(['H-1E4', 'H-1E1', 'H-1E2']);
  });
});

describe('five right from the start', () => {
  const five = (grade: Child['grade']): Attempt[] => {
    let state = newSkillState('kid-1', 'M-K-C4', NOW);
    return [1, 2, 3, 4, 5].map((n) => {
      const at = `2026-03-09T17:0${n}:00.000Z`;
      const next = applyPractice(state, true, true, at, false, false, fastScore(grade)).state;
      const row = answer('M-K-C4', { scoreBefore: state.score, scoreAfter: next.score, createdAt: at });
      state = next;
      return row;
    });
  };

  it('takes a pre-K or kindergarten child to 70, a level below the hardest, and an older one to 90', () => {
    expect((['PK', 'K', '1', '2', '3'] as const).map(fastScore)).toEqual([70, 70, 90, 90, 90]);
    expect(five('K').map((row) => row.scoreAfter)).toEqual([10, 20, 31, 41, 70]);
    expect(five('1').map((row) => row.scoreAfter)).toEqual([10, 20, 31, 41, 90]);
    expect(stageLevel(70)).toBe(3);
    // Never down: a score already past 70 stays.
    expect(applyPractice({ ...going('M-K-C4', YESTERDAY, 75), attempts: 4, correct: 4 }, true, true, NOW, false, false, fastScore('K')).state.score).toBeGreaterThan(75);
  });

  it('a replay after an undo keeps the jump each answer recorded, whatever the rule or the grade is by then', () => {
    const start = newSkillState('kid-1', 'M-K-C4', NOW);
    // Answered in kindergarten under the old rule (to 90), and under the new one, replayed in either grade.
    for (const grade of ['K', '1'] as const) {
      expect(replay(start, five('1'), true, fastScore(grade)).score).toBe(90);
      expect(replay(start, five('K'), true, fastScore(grade)).score).toBe(70);
    }
    expect(restoredState(start, NOW, '2026-03-09T18:00:00.000Z', five('1'), true, undefined, fastScore('K')).score).toBe(90);
    // A jump that first happens in the replay (the marking undone had stood in its way) is this child's.
    const flat = five('K').map((row) => ({ ...row, scoreAfter: row.scoreBefore + 5 }));
    expect(replay(start, flat, true, fastScore('K')).score).toBe(70);
  });
});

describe('"After letter sounds"', () => {
  const READING = Object.keys(WAITS_FOR).filter((id) => id.startsWith('E-'));
  const planned = (day: ReturnType<typeof dayOf>): string[] => day.plan.flatMap((part) => (part.kind === 'keepGoing' || part.kind === 'new' ? [part.skillId] : []));
  const offered = (states: SkillState[], canListen = true): string[] => rankCandidates({ childId: 'kid-1', grade: 'K', nowIso: NOW, skills: CATALOGUE, ladders: LADDERS, states, plans: [], placements: {}, attemptsLast14Days: {}, lastSessionSkillId: null, canListen, isListenNext: (id) => id.startsWith('E-K-B'), hasGenerator: () => true }).map((pick) => pick.skillId);

  it('names skills that exist, and none of them waits for one that waits', () => {
    for (const [skillId, firsts] of Object.entries(WAITS_FOR)) {
      for (const id of [skillId, ...firsts]) expect(skillById(id)?.grade).toBe('K');
      for (const id of firsts) expect(WAITS_FOR[id]).toBeUndefined();
    }
  });

  it('a new kindergartner is offered no reading skill and no teen numbers, and still has Language Arts', () => {
    const first = offered([]);
    for (const id of Object.keys(WAITS_FOR)) expect(first).not.toContain(id);
    expect(first).toContain('E-K-B1');
    // The reading ladder's heard stories do not wait.
    expect(first).toContain('E-K-E2');
    expect(practice(dayOf([]).plan, 'ela')).toBeDefined();
  });

  it('they come once both are at 80 or placed past, and not before', () => {
    const at = (score: number): SkillState[] => [going('E-K-B1', YESTERDAY, 85), going('E-K-B3', YESTERDAY, score)];
    expect(offered(at(79)).some((id) => READING.includes(id))).toBe(false);
    expect(offered(at(80))).toEqual(expect.arrayContaining(['E-K-B4', 'E-K-C1', 'E-K-E1', 'E-K-D7']));
    expect(offered([placed('E-K-B1'), placed('E-K-B3')])).toEqual(expect.arrayContaining(['E-K-B4', 'E-K-C1']));
    expect(offered([going('M-K-A1', YESTERDAY, 80), going('M-K-C4', YESTERDAY, 80)])).toContain('M-K-D1');
  });

  it('one already started, or in a grown-up\'s plan, is never held back, nor is a child in another grade', () => {
    expect(planned(dayOf([going('E-K-C1')]))).toContain('E-K-C1');
    expect(planned(dayOf([going('M-K-B1')], { plans: [plan(['E-K-B4'])] }))).toContain('E-K-B4');
    expect(stillWaits('E-K-B4', '1', () => undefined)).toBe(false);
  });

  it('leaves no child without a Language Arts skill', () => {
    // Muted, so the letter skills cannot be asked, and every other kindergarten skill is mastered.
    const rest = CATALOGUE.filter((skill) => skill.subject === 'ela' && skill.grade === 'K' && !READING.includes(skill.id) && !['E-K-B1', 'E-K-B3'].includes(skill.id)).map((skill) => mastered(skill.id));
    expect(offered(rest, false).filter((id) => id.startsWith('E-')).length).toBeGreaterThan(0);
    // And with every reading skill waiting, whatever else is mastered, one of the two letter skills is there.
    expect(offered(rest)).toEqual(expect.arrayContaining(['E-K-B1']));
  });

  it('the Mixed bag does not bring one in either', () => {
    const states = CATALOGUE.filter((skill) => skill.subject === 'ela' && skill.grade === 'K' && !(skill.id in WAITS_FOR) && skill.id !== 'E-K-B3').map((skill) => mastered(skill.id));
    expect(mixedBagOrder([...states, going('M-K-B1')], LADDERS, 'K').some((id) => READING.includes(id))).toBe(false);
  });
});

describe('"Limit both": nothing above the child\'s grade', () => {
  const above = going('M-2-A1', NOW, 40);
  const today = Array.from({ length: 3 }, () => answer('M-2-A1'));

  it('a grade 2 skill opened from its tile is no plan part, today or later, and no Pop question', () => {
    for (const day of [dayOf([above, going('M-K-B1')], { attempts: today }), dayOf([{ ...above, lastPracticedAt: YESTERDAY }, going('M-K-B1')])]) {
      expect(practice(day.plan, 'math')?.skillId).toBe('M-K-B1');
      expect(day.plan.some((part) => (part.kind === 'keepGoing' || part.kind === 'new') && part.skillId === 'M-2-A1')).toBe(false);
      expect(day.picks.map((pick) => pick.skillId)).not.toContain('M-2-A1');
    }
    // The first skill of the day, never tried before: not today's new skill either.
    const first = dayOf([{ ...above, attempts: 3 }], { attempts: today });
    expect(first.plan.find((part) => part.kind === 'new')).not.toMatchObject({ skillId: 'M-2-A1' });
    const choice = CATALOGUE.filter((skill) => skill.grade === '2').map((skill) => going(skill.id));
    expect(popSkills(child(), choice)).toEqual([]);
    expect(popSkills(child({}, '2'), choice).length).toBeGreaterThan(0);
  });

  it('practising it does not move the kept plan, which is not written again on every screen', () => {
    const states = [above, going('M-K-B1')];
    const made = dayOf(states).remember as DayPlan;
    const later = dayOf(states, { attempts: today, kept: made });
    expect(practice(later.plan, 'math')?.skillId).toBe('M-K-B1');
    expect(later.remember).toBeNull();
  });

  it("a grown-up's own plan may still name one", () => {
    expect(practice(dayOf([going('M-K-B1')], { plans: [plan(['M-2-A1'])] }).plan, 'math')?.skillId).toBe('M-2-A1');
  });
});

describe('the check-in stops at the child\'s grade', () => {
  // Walks a whole check-in, every answer `right(skillId)`, and gives the skills asked and the last progress.
  const walk = (grade: Child['grade'], right: (skillId: string) => boolean, from?: DiagnosticProgress) => {
    const ladders = diagnosticLadders('math', grade);
    let progress = from ?? newProgress('kid-1', 'math', NOW);
    const asked: string[] = [];
    for (let n = 0; n < 500; n += 1) {
      const next = nextStep(progress, ladders, grade, { asked: 0, elapsedMs: 0 });
      if (next.kind !== 'ask') break;
      asked.push(next.skillId);
      progress = recordAnswer(progress, ladders, grade, next.ladderId, right(next.skillId), NOW);
    }
    return { asked, progress, ladders };
  };
  const rank = ['PK', 'K', '1', '2', '3'];

  it('every ladder goes up through the grades, so the walk\'s end is one place on it', () => {
    for (const ladder of LADDERS) {
      const ranks = ladder.skillIds.map((id) => rank.indexOf(skillById(id)?.grade ?? '')).filter((n) => n >= 0);
      expect(ranks).toEqual([...ranks].sort((a, b) => a - b));
    }
  });

  for (const grade of ['PK', 'K', '1', '2', '3'] as const) {
    it(`never asks a ${grade} child above the grade, and finishes`, () => {
      for (const right of [() => true, () => false, (id: string) => id.length % 2 === 0]) {
        const { asked, progress } = walk(grade, right);
        expect(progress.done).toBe(true);
        expect(asked.filter((id) => rank.indexOf(skillById(id)?.grade ?? '') > rank.indexOf(grade))).toEqual([]);
      }
    });
  }

  it('a child who passes it all is placed at the next grade\'s first skill, so the ladder goes on after the grade changes', () => {
    const { progress, ladders } = walk('K', () => true);
    const counting = placementsOf(progress, ladders, 'K').find((each) => each.ladderId === 'counting');
    expect(skillById(counting?.placementSkillId ?? '')?.grade).toBe('1');
    const settled = settle({ child: child(), subject: 'math', before: newProgress('kid-1', 'math', NOW), after: progress, ladders, states: [], nowIso: NOW });
    expect(settled.states.every((state) => rank.indexOf(skillById(state.skillId)?.grade ?? '') <= 1)).toBe(true);
    const older = summariseDay({ child: child({}, '1'), nowIso: NOW, states: settled.states, attempts: [], sessions: [], plans: [], diagnostics: settled.results, canListen: true });
    expect(older.picks.some((pick) => pick.skillId.startsWith('M-1-'))).toBe(true);
  });

  it('one half done on the old rule, standing on a grade 2 skill, goes on inside the grade or is finished', () => {
    const ladders = diagnosticLadders('math', 'K');
    const skills = LADDERS.find((ladder) => ladder.id === 'counting')?.skillIds as string[];
    const at = skills.find((id) => id.startsWith('M-2-')) as string;
    const standing = (passed: string[], failed: string[]): DiagnosticProgress => ({ ...newProgress('kid-1', 'math', NOW), ladders: { counting: { currentSkillId: at, right: 1, wrong: 0, passed, failed, asked: 5, done: false } } });
    // Passed grade 1 already: nothing is left to ask, and that pass still counts.
    const beyond = skills.find((id) => id.startsWith('M-1-')) as string;
    const finished = resumeProgress(standing(['M-K-A3', beyond], []), ladders, 'K');
    expect(finished.ladders.counting?.done).toBe(true);
    expect(placementsOf(finished, ladders, 'K').find((each) => each.ladderId === 'counting')?.placementSkillId).toBe(skills[skills.indexOf(beyond) + 1]);
    // Passed only a kindergarten skill: it goes on with one, and the walk ends.
    for (const from of [standing(['M-K-A3'], []), standing([], [])]) {
      const resumed = resumeProgress(from, ladders, 'K');
      expect(skillById(resumed.ladders.counting?.currentSkillId ?? '')?.grade).toBe('K');
      const { asked, progress } = walk('K', () => true, resumed);
      expect(progress.done).toBe(true);
      expect(asked.every((id) => rank.indexOf(skillById(id)?.grade ?? '') <= 1)).toBe(true);
    }
    // One inside the grade is left exactly as it is.
    const inside = { ...standing([], []), ladders: { counting: { ...(standing([], []).ladders.counting as LadderWalk), currentSkillId: 'M-K-A3' } } };
    expect(resumeProgress(inside, ladders, 'K')).toBe(inside);
  });
});
