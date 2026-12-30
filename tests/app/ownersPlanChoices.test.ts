// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { summariseDay } from '../../src/app/childDay';
import { popSkills } from '../../src/app/games';
import { hindiInProgress } from '../../src/app/hindiMix';
import { inProgress, mixedBagOrder } from '../../src/app/mixedBag';
import type { PlanPart } from '../../src/app/todaysPlan';
import { LADDERS } from '../../src/content/ladders';
import { mergeSkillState } from '../../src/engine/merge';
import { evaluateAwards } from '../../src/engine/awards';
import { awardSkills } from '../../src/app/awardsRun';
import { restoredState } from '../../src/engine/undo';
import type { Attempt, Child, DayPlan, Plan, SkillState } from '../../src/storage/schema';
import { defaultSettings, newSkillState, withHindi } from '../../src/storage/schema';

// The owner's choices of Dec 30, 2026, seen through the day a child is given.
const TODAY = '2026-03-09';
const NOW = `${TODAY}T16:30:00.000Z`;
const YESTERDAY = '2026-03-08T16:00:00.000Z';
const child = (change: Partial<Child['settings']> = {}, grade: Child['grade'] = 'K'): Child => ({ id: 'kid-1', name: 'Robin', avatar: '🐢', grade, settings: { ...withHindi(defaultSettings(grade), false), planMixed: false, ...change }, resetAt: null, levelWeeks: [], storiesRead: [], stickersPlaced: [], hindiDefaulted: true, createdAt: NOW, updatedAt: NOW, deletedAt: null });
const blank = (skillId: string): SkillState => newSkillState('kid-1', skillId, YESTERDAY);
const going = (skillId: string, at = YESTERDAY, score = 30): SkillState => ({ ...blank(skillId), attempts: 4, correct: 2, recent: [true, false, true, false], score, bestScore: score, lastPracticedAt: at });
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
