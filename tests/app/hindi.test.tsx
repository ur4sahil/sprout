import { grantPass, hasPass } from '../../src/app/pin';
import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { awardSkills, listSkills } from '../../src/app/awardsRun';
import { CHECK_IN_SUBJECTS } from '../../src/app/checkIn';
import { summariseDay } from '../../src/app/childDay';
import { popSkills, popTurn } from '../../src/app/games';
import { passesGate } from '../../src/app/hindiGate';
import { mixedBagOrder, mixedTurn } from '../../src/app/mixedBag';
import { planSheetSections } from '../../src/app/planSheet';
import { useAppStore } from '../../src/app/store';
import { KEEP_GOING_QUESTIONS, planProgress } from '../../src/app/todaysPlan';
import { CAST_NAMES, castFor, voiceFor } from '../../src/cast';
import { setVoiceEngine } from '../../src/audio/engine';
import { CATALOGUE, SUBJECT_IDS, SUBJECT_NAMES, skillById } from '../../src/content/catalogue';
import { LADDERS } from '../../src/content/ladders';
import { allAwards } from '../../src/engine/awards';
import { sayText } from '../../src/engine/describe';
import { keptApart, learnerOf, offeredTo, offeredToChild, showsEnglishLine, subjectOffered } from '../../src/engine/grades';
import { sayLang } from '../../src/engine/lang';
import type { Say } from '../../src/engine/types';
import { rankCandidates } from '../../src/engine/recommend';
import { gardenSkills, layoutGarden } from '../../src/garden/layout';
import { visitors } from '../../src/garden/visitors';
import { openRepo } from '../../src/storage/index';
import type { Attempt, Child, Grade, Plan, SkillState } from '../../src/storage/schema';
import { childSchema, childSettingsSchema, defaultSettings, newSkillState, withHindi } from '../../src/storage/schema';
import { GARDEN } from '../../src/worlds/garden';
import { openApp, setUp } from './practiceHelpers';

// A device that can speak: Hindi's first skills are listen skills, which are never picked for a device with no voice.
const spoken = vi.hoisted(() => ({ said: [] as { say: unknown; who: unknown }[] }));
vi.mock('../../src/audio/speech', async (original) => ({
  ...(await original<typeof import('../../src/audio/speech')>()),
  speak: async (say: unknown, _rate?: number, _pace?: string, who: unknown = 'sprout') => {
    spoken.said.push({ say, who });
    return true;
  },
  stop: () => undefined,
  isSpeechAvailable: () => true,
}));

// Hindi is the fourth subject (plan section 22), on for each child unless a grown-up turns it off (on by default since Nov 30, 2026). With it off a child sees
// no trace of Hindi, anywhere; with it on Hindi is offered like any subject, except that Pop never holds it and the
// Mixed bag takes it as one topic (Dec 5, 2026). Every rule here is checked both ways.

const HINDI = CATALOGUE.filter((skill) => skill.subject === 'hindi').map((skill) => skill.id);
const GRADES: Grade[] = ['PK', 'K', '1', '2', '3', '4', '5'];
const TODAY = '2026-03-09';
const NOW = `${TODAY}T16:30:00.000Z`;
const EARLIER = '2026-02-20T16:30:00.000Z';

const child = (hindi: boolean, grade: Grade = 'K', change: Partial<Child['settings']> = {}): Child => ({ id: 'kid-1', name: 'Robin', avatar: '🐢', grade, settings: { ...withHindi(defaultSettings(grade), hindi), ...change }, resetAt: null, levelWeeks: [], storiesRead: [], stickersPlaced: [], hindiDefaulted: true, createdAt: NOW, updatedAt: NOW, deletedAt: null });
const state = (skillId: string, change: Partial<SkillState>): SkillState => ({ ...newSkillState('kid-1', skillId, EARLIER), ...change });
const mastered = (skillId: string): SkillState => state(skillId, { attempts: 15, correct: 15, score: 100, bestScore: 100, masteredAt: EARLIER, lastPracticedAt: EARLIER, reviewDueAt: '2026-03-01T12:00:00.000Z' });
let made = 0;
const answer = (skillId: string, right: boolean, day = TODAY): Attempt => ({ id: `${skillId}-${(made += 1)}`, childId: 'kid-1', skillId, sessionId: 's1', level: 1, seed: made, itemType: 'choice', response: { index: 0 }, source: 'app', contentVersion: 1, snapshot: { prompt: '', correct: '', given: '' }, correct: right, hinted: false, ms: 3000, scoreBefore: 0, scoreAfter: 0, kind: 'practice', day, createdAt: `${day}T15:00:00.000Z` });

// A child who already holds Hindi skills, as one whose grown-up turned Hindi on and later off again: H-1E1 is
// mastered and due for review, H-1E2 is in progress, practised today and a trouble spot, and a grown-up's plan names
// all three. With two other topics in progress, so there is a Mixed bag.
const STATES: SkillState[] = [
  mastered('H-1E1'),
  state('H-1E2', { attempts: 6, correct: 2, score: 30, bestScore: 30, recent: [false, false, true, false, true, false], lastPracticedAt: NOW, updatedAt: NOW }),
  state('M-K-C1', { attempts: 4, correct: 2, score: 30, bestScore: 30, lastPracticedAt: EARLIER }),
  state('E-K-B1', { attempts: 4, correct: 2, score: 30, bestScore: 30, lastPracticedAt: EARLIER }),
];
const ATTEMPTS: Attempt[] = [...Array.from({ length: 4 }, (_, i) => answer('H-1E2', i % 2 === 0, '2026-03-05')), answer('H-1E2', false), answer('H-1E2', true)];
const PLAN: Plan = { id: 'p1', name: 'Hindi words', skillIds: ['H-1E1', 'H-1E2', 'H-1E3'], childIds: ['kid-1'], createdAt: EARLIER, updatedAt: EARLIER, deletedAt: null };

const day = (who: Child): ReturnType<typeof summariseDay> => summariseDay({ child: who, nowIso: NOW, states: STATES, attempts: ATTEMPTS, sessions: [], plans: [PLAN], diagnostics: [], canListen: true });
const inPlan = (summary: ReturnType<typeof summariseDay>): string[] => summary.plan.flatMap((part) => (part.kind === 'review' ? part.skillIds : part.kind === 'mixed' ? [] : [part.skillId]));
const ranked = (hindi: boolean | undefined, grade: Grade = 'K'): string[] =>
  rankCandidates({ childId: 'kid-1', grade, ...(hindi === undefined ? {} : { hindi }), nowIso: NOW, skills: CATALOGUE, ladders: LADDERS, states: STATES, plans: [PLAN], placements: {}, attemptsLast14Days: { 'H-1E2': 6 }, lastSessionSkillId: null, canListen: true, isListenNext: () => false, hasGenerator: () => true }).map((pick) => pick.skillId);
const isHindi = (id: string): boolean => HINDI.includes(id);

describe('Hindi, the fourth subject', () => {
  it('is named Hindi, comes after the other three, and its friend is Mithu the parrot', () => {
    expect(SUBJECT_IDS).toEqual(['math', 'ela', 'reasoning', 'hindi']);
    expect(SUBJECT_NAMES.hindi).toBe('Hindi');
    expect(castFor('hindi')).toBe('mithu');
    expect(CAST_NAMES.mithu).toBe('Mithu');
    // Sprout speaks for every subject until the server speaks with the new voices; then Hindi is Mithu's.
    expect(voiceFor('hindi')).toBe('sprout');
    setVoiceEngine('piper');
    expect(voiceFor('hindi')).toBe('mithu');
  });

  it('has skills, all with Hindi ids and no school grade', () => {
    expect(HINDI.length).toBeGreaterThanOrEqual(3);
    for (const id of HINDI) {
      expect(id).toMatch(/^H-[1-7][EL][1-9][0-9]*$/);
      expect(skillById(id)?.grade).toBe('all');
    }
    expect(CATALOGUE.filter((skill) => skill.id.startsWith('H-')).map((skill) => skill.id)).toEqual(HINDI);
  });
});

describe('the per-child switch', () => {
  it('is on for a new child of every grade, and for a child saved before Hindi existed', () => {
    for (const grade of GRADES) {
      expect(defaultSettings(grade).hindi, grade).toBe(true);
      expect(defaultSettings(grade).planPractice, grade).toEqual(['math', 'ela', 'reasoning', 'hindi']);
    }
    // A record from before the field: it still loads, with Hindi on (the owner's choice, Nov 30, 2026) and its
    // plan parts as they were. It has not had the one-time turning on, which adds the Hindi part (hindiDefault.ts).
    const old = Object.fromEntries(Object.entries({ ...defaultSettings('1'), planPractice: ['ela'] }).filter(([name]) => name !== 'hindi'));
    expect('hindi' in old).toBe(false);
    const loaded = childSettingsSchema.parse(old);
    expect(loaded.hindi).toBe(true);
    expect(loaded.planPractice).toEqual(['ela']);
    const before = Object.fromEntries(Object.entries(child(false)).filter(([name]) => name !== 'hindiDefaulted'));
    const record = childSchema.parse({ ...before, settings: old });
    expect(record.settings.hindi).toBe(true);
    expect(record.hindiDefaulted).toBe(false);
    // A record saved with Hindi off in the two days the switch was off by default loads as it was saved.
    expect(childSchema.parse({ ...before }).settings.hindi).toBe(false);
  });

  it('turning it on adds the Hindi part to today\'s plan and turning it off takes it out, touching nothing else', () => {
    const before = { ...defaultSettings('K'), hindi: false, planPractice: ['reasoning', 'math'] as Child['settings']['planPractice'], planNew: false };
    const on = withHindi(before, true);
    expect(on).toEqual({ ...before, hindi: true, planPractice: ['reasoning', 'math', 'hindi'] });
    // On twice is on once.
    expect(withHindi(on, true)).toEqual(on);
    expect(withHindi(on, false)).toEqual({ ...before, hindi: false });
    expect(withHindi(before, false)).toEqual(before);
    // A grown-up who took the Hindi part out keeps Hindi itself.
    expect(withHindi({ ...on, planPractice: ['math'] }, true).planPractice).toEqual(['math', 'hindi']);
  });

  it('one function decides who is offered a skill', () => {
    for (const id of HINDI) {
      const skill = skillById(id);
      if (!skill) throw new Error(id);
      for (const grade of GRADES) {
        expect(offeredToChild(skill, child(false, grade)), `${id} off ${grade}`).toBe(false);
        expect(offeredToChild(skill, child(true, grade)), `${id} on ${grade}`).toBe(true);
        expect(offeredToChild(skill, { grade, hindi: true })).toBe(true);
        // A bare grade says nothing of Hindi, so Hindi counts as off; the grade rule alone has nothing against it.
        expect(offeredToChild(skill, grade)).toBe(false);
        expect(offeredTo(skill, grade)).toBe(true);
      }
    }
    // Every other skill is offered exactly as its grade rule says, whatever the switch.
    for (const skill of CATALOGUE.filter((each) => each.subject !== 'hindi')) {
      for (const grade of ['K', '2'] as Grade[]) {
        expect(offeredToChild(skill, child(false, grade)), skill.id).toBe(offeredTo(skill, grade));
        expect(offeredToChild(skill, child(true, grade)), skill.id).toBe(offeredTo(skill, grade));
      }
    }
    expect(learnerOf(child(true, '2'))).toEqual({ grade: '2', hindi: true });
    expect(learnerOf('2')).toEqual({ grade: '2', hindi: false });
    expect(subjectOffered('hindi', child(false))).toBe(false);
    expect(subjectOffered('hindi', child(true))).toBe(true);
    for (const subject of ['math', 'ela', 'reasoning']) expect(subjectOffered(subject, child(false))).toBe(true);
  });
});

describe('with Hindi off a child sees no trace of it; with it on Hindi is offered', () => {
  it('Sprout\'s picks: not next, not to continue, not a plan\'s, not a trouble spot', () => {
    for (const hindi of [false, undefined]) {
      const picks = ranked(hindi);
      expect(picks.length).toBeGreaterThan(0);
      expect(picks.filter(isHindi), String(hindi)).toEqual([]);
    }
    expect(ranked(true)).toEqual(expect.arrayContaining(['H-1E1', 'H-1E2']));
  });

  it('today\'s plan and the reviews due', () => {
    // Off, even with the Hindi part still named in the child's plan settings: no Hindi part, no Hindi review.
    for (const who of [child(false), child(false, 'K', { planPractice: ['math', 'ela', 'reasoning', 'hindi'] })]) {
      const summary = day(who);
      expect(summary.plan.length).toBeGreaterThan(0);
      expect(inPlan(summary).filter(isHindi)).toEqual([]);
      expect(summary.picks.map((pick) => pick.skillId).filter(isHindi)).toEqual([]);
      expect(summary.reviewsDue.filter(isHindi)).toEqual([]);
      expect(summary.plan.some((part) => part.kind === 'keepGoing' && part.subject === 'hindi')).toBe(false);
    }
    const on = day(child(true));
    expect(on.reviewsDue).toContain('H-1E1');
    expect(on.plan.find((part) => part.kind === 'keepGoing' && part.subject === 'hindi')).toMatchObject({ skillId: 'H-1E2', answered: 2, done: false });
  });

  it('the Hindi part is 10 answers, comes after the other subjects, and counts in the day\'s goal', () => {
    const quiet = { planNew: false, planMixed: false };
    const off = day(child(false, 'K', quiet));
    const on = day(child(true, 'K', quiet));
    const subjects = (summary: ReturnType<typeof summariseDay>): string[] => summary.plan.flatMap((part) => (part.kind === 'keepGoing' ? [part.subject] : []));
    expect(subjects(off)).toEqual(['math', 'ela', 'reasoning']);
    expect(subjects(on)).toEqual(['math', 'ela', 'reasoning', 'hindi']);
    expect(KEEP_GOING_QUESTIONS).toBe(10);
    // On: one more part of 10 (2 of them answered today) and one Hindi skill to review (3 questions).
    expect(planProgress(on.plan).goal).toBe(planProgress(off.plan).goal + 10 + 3);
    expect(planProgress(on.plan).done).toBe(planProgress(off.plan).done + 2);
    // A grown-up who turned the Hindi part off keeps Hindi, without the part.
    const noPart = day(child(true, 'K', { ...quiet, planPractice: ['math'] }));
    expect(subjects(noPart)).toEqual(['math']);
    expect(noPart.reviewsDue).toContain('H-1E1');
  });

  it('the garden: no Hindi plants and no Hindi area when off; a fourth area with its plants when on', () => {
    for (const hindi of [false, undefined]) {
      const input = { grade: 'K' as Grade, ...(hindi === undefined ? {} : { hindi }), states: STATES, skills: CATALOGUE, plan: [] };
      expect(gardenSkills(input).map((skill) => skill.id).filter(isHindi)).toEqual([]);
      const layout = layoutGarden({ ...input, ladders: LADDERS, reviewsDue: ['H-1E1'] });
      expect(layout.areas.map((area) => area.subject)).toEqual(['math', 'ela', 'reasoning']);
      expect(layout.beds.flatMap((bed) => bed.plants).map((plant) => plant.skillId).filter(isHindi)).toEqual([]);
    }
    const input = { grade: 'K' as Grade, hindi: true, states: STATES, skills: CATALOGUE, plan: [] };
    expect(gardenSkills(input).map((skill) => skill.id)).toEqual(expect.arrayContaining(HINDI));
    const layout = layoutGarden({ ...input, ladders: LADDERS, reviewsDue: ['H-1E1'] });
    expect(layout.areas.map((area) => area.subject)).toEqual(['math', 'ela', 'reasoning', 'hindi']);
    const grove = layout.areas[3];
    // One bed for each track.
    expect(grove?.beds.map((bed) => bed.id)).toEqual(['hindi-ear', 'hindi-letters']);
    expect(grove?.beds.flatMap((bed) => bed.plants).map((plant) => plant.skillId)).toEqual(HINDI);
    expect(GARDEN.home?.areas.hindi).toMatchObject({ name: 'Parrot Grove', landmark: 'perch' });
    // No new animal comes with Hindi: its grove has no visitors, however many of its plants bloom.
    expect(visitors(HINDI.map(mastered), CATALOGUE).areas.map((area) => area.subject)).toEqual(['math', 'ela', 'reasoning']);
  });

  it('stickers and certificates count Hindi only for a child with Hindi on', () => {
    expect(awardSkills(child(false)).map((skill) => skill.id).filter(isHindi)).toEqual([]);
    expect(awardSkills('K').map((skill) => skill.id).filter(isHindi)).toEqual([]);
    expect(awardSkills(child(true)).map((skill) => skill.id)).toEqual(expect.arrayContaining(HINDI));
    const boards = (who: Child): string[] => [...new Set(allAwards(awardSkills(who)).map((award) => award.board))];
    expect(boards(child(false))).not.toContain('hindi');
    // Hindi has one board, like Reasoning, with a sticker for each level and track that has skills. No new kind of award.
    expect(boards(child(true))).toContain('hindi');
    const hindiAwards = allAwards(awardSkills(child(true))).filter((award) => award.board === 'hindi');
    expect(hindiAwards.filter((award) => award.family === 'category').map((award) => award.id)).toEqual([...new Set(HINDI.map((id) => `category:hindi:${id.slice(2, 4)}`))]);
    expect(hindiAwards.filter((award) => award.family === 'category').map((award) => award.id)).toEqual(['category:hindi:1E', 'category:hindi:2E', 'category:hindi:2L']);
    expect(new Set(hindiAwards.map((award) => award.family))).toEqual(new Set(['mastered', 'category']));
    // The milestones are the same either way.
    const milestones = (who: Child): string[] => allAwards(awardSkills(who)).filter((award) => award.board === 'milestones').map((award) => award.id);
    expect(milestones(child(true))).toEqual(milestones(child(false)));
  });

  it('the grown-ups\' lists (scores, trouble spots, worksheets, plans) hold Hindi only once it is on for a child', () => {
    expect(listSkills(child(false)).map((skill) => skill.id).filter(isHindi)).toEqual([]);
    expect(listSkills(null).map((skill) => skill.id).filter(isHindi)).toEqual([]);
    expect(listSkills([child(false), child(false, '2')]).map((skill) => skill.id).filter(isHindi)).toEqual([]);
    expect(listSkills(child(true)).map((skill) => skill.id)).toEqual(expect.arrayContaining(HINDI));
    expect(listSkills([child(false), child(true, '2')]).map((skill) => skill.id)).toEqual(expect.arrayContaining(HINDI));
    // Everything else is listed for every grade, as before.
    const others = (list: readonly { id: string }[]): string[] => list.map((skill) => skill.id).filter((id) => !isHindi(id));
    expect(others(listSkills(child(false)))).toEqual(others(awardSkills()));
    expect(others(listSkills(child(true)))).toEqual(others(awardSkills()));
  });

  it('today\'s plan on paper', () => {
    const quiet = { planNew: false, planMixed: false };
    const sections = (who: Child): string[] => planSheetSections(who, day(who).plan, STATES).map((section) => section.skillId);
    expect(sections(child(false, 'K', quiet)).filter(isHindi)).toEqual([]);
    expect(sections(child(true, 'K', quiet)).filter(isHindi)).toEqual(['H-1E1', 'H-1E2']);
  });
});

describe('Hindi in the Mixed bag and Pop', () => {
  it('is one topic of the Mixed bag (Dec 5, 2026): the day\'s Hindi skills in progress, only with Hindi on', () => {
    // The ladders alone never bring Hindi in: Hindi comes only as the topic the plan names.
    for (const who of [child(false), child(true), child(true, '3')]) expect(mixedBagOrder(STATES, LADDERS, who).filter(isHindi)).toEqual([]);
    // Hindi on: H-1E2 is in progress and the most recently practised, so its topic comes first, 5 turns of 3 topics.
    const on = mixedBagOrder(STATES, LADDERS, child(true), ['H-1E2']);
    expect(on.filter(isHindi)).toEqual(['H-1E2', 'H-1E2', 'H-1E2', 'H-1E2', 'H-1E2']);
    expect(on).toHaveLength(15);
    expect(on[0]).toBe('H-1E2');
    for (let i = 1; i < on.length; i += 1) expect(isHindi(on[i] as string) && isHindi(on[i - 1] as string)).toBe(false);
    // Hindi off: named or not, no Hindi.
    expect(mixedBagOrder(STATES, LADDERS, child(false), ['H-1E2']).filter(isHindi)).toEqual([]);
    // A Hindi skill never started (H-1E3) or mastered (H-1E1) never enters the bag.
    expect(mixedBagOrder(STATES, LADDERS, child(true), ['H-1E3', 'H-1E1']).filter(isHindi)).toEqual([]);
    // Hindi counts as a topic: a child who has practised only Hindi has a bag of Hindi and one topic filled in.
    const onlyHindi = STATES.filter((each) => isHindi(each.skillId));
    const lone = mixedBagOrder(onlyHindi, LADDERS, child(true), ['H-1E2']);
    expect(lone.filter(isHindi)).toHaveLength(5);
    expect(lone).toHaveLength(10);
  });

  it('today\'s plan names the bag\'s Hindi topic, and its size follows; with Hindi off nothing changes', () => {
    const bagOf = (who: Child) => day(who).plan.find((part) => part.kind === 'mixed');
    expect(bagOf(child(false))).toMatchObject({ size: 10 });
    expect(bagOf(child(false))?.kind === 'mixed' && bagOf(child(false))?.hindiSkills).toBeFalsy();
    expect(bagOf(child(true))).toMatchObject({ size: 15, hindiSkills: ['H-1E2'] });
    // On paper the bag deals the same topics, Hindi among them.
    const sections = planSheetSections(child(true), day(child(true)).plan, STATES).filter((entry) => entry.kind === 'mixed');
    expect(sections.find((entry) => entry.skillId === 'H-1E2')).toMatchObject({ count: 5, part: 'Mixed bag' });
    expect(planSheetSections(child(false), day(child(false)).plan, STATES).filter((entry) => entry.kind === 'mixed' && isHindi(entry.skillId))).toEqual([]);
  });

  it('asks a Hindi letters skill in the bag only with words the child has heard (the listening gate)', () => {
    const skill = skillById('H-2L6');
    if (!skill) throw new Error('no skill');
    const heard = new Set<string>();
    let held = 0;
    for (let n = 0; n < 40; n += 1) {
      const turn = state('H-2L6', { attempts: n + 1, score: 55, lastPracticedAt: NOW });
      expect(passesGate(mixedTurn(child(true), skill, turn, [], heard), heard)).toBe(true);
      if (!passesGate(mixedTurn(child(true), skill, turn, []), heard)) held += 1;
    }
    // Without the gate some of these would name words not yet heard: the gate is doing the work.
    expect(held).toBeGreaterThan(0);
  });

  it('is kept out of Pop, on or off', () => {
    const inProgress = STATES.find((each) => each.skillId === 'H-1E2');
    if (!inProgress) throw new Error('no state');
    for (const who of [child(false), child(true)]) {
      expect(popTurn(who, inProgress)).toBeNull();
      expect(popSkills(who, STATES).map((each) => each.skillId).filter(isHindi)).toEqual([]);
    }
    // The other subjects' skills are still in Pop for a child with Hindi on.
    expect(popSkills(child(true), STATES).map((each) => each.skillId)).toEqual(popSkills(child(false), STATES).map((each) => each.skillId));
    for (const id of HINDI) expect(keptApart(skillById(id) ?? {})).toBe(true);
    expect(keptApart(skillById('M-K-C1') ?? { subject: 'hindi' })).toBe(false);
  });

  it('is not part of the school check-in: Hindi\'s check-in is its own', () => {
    expect(CHECK_IN_SUBJECTS).toEqual(['math', 'ela']);
  });
});

describe('a Hindi answer\'s English line', () => {
  it('may be shown from grade 1, never below', () => {
    expect(GRADES.map(showsEnglishLine)).toEqual([false, false, true, true, true, true, true]);
  });
});

describe('the screens', () => {
  const places = (): string[] => within(screen.getByRole('group', { name: 'Places to go' })).getAllByRole('button').map((button) => button.textContent ?? '');

  it('home has no Hindi for a child with Hindi off, and the Hindi page sends them home', async () => {
    const kid = await setUp('K', { homeView: 'list', preReader: false });
    useAppStore.getState().setChild(kid);
    openApp('/home');
    const plan = await screen.findByRole('list', { name: "Today's plan" });
    expect(places()).toEqual(expect.arrayContaining(['Math', 'Language Arts', 'Reasoning']));
    expect(places()).not.toContain('Hindi');
    expect(plan.textContent).not.toMatch(/Hindi/);
    expect(document.body.textContent).not.toMatch(/Hindi|Mithu/);
    expect(document.querySelector('[data-character="mithu"]')).toBeNull();
  });

  it('the Hindi page does not open for a child with Hindi off', async () => {
    const kid = await setUp('K', { homeView: 'list', preReader: false });
    useAppStore.getState().setChild(kid);
    openApp('/subject/hindi');
    await screen.findByRole('list', { name: "Today's plan" });
    expect(screen.queryByRole('heading', { name: /Hindi/ })).toBeNull();
    expect(document.querySelectorAll('[data-skill^="H-"]')).toHaveLength(0);
  });

  it('home has Hindi, and a Hindi part in today\'s plan, for a child with Hindi on', async () => {
    const kid = await setUp('K', { ...withHindi(defaultSettings('K'), true), homeView: 'list', preReader: false });
    useAppStore.getState().setChild(kid);
    const user = openApp('/home');
    const plan = await screen.findByRole('list', { name: "Today's plan" });
    expect(places()).toEqual(expect.arrayContaining(['Math', 'Language Arts', 'Reasoning', 'Hindi']));
    // A child with no Hindi started begins with a lesson: the first skill is the plan's new Hindi skill, and it joins
    // Hindi practice tomorrow (the mix, the owner's choice, Dec 5, 2026).
    await waitFor(() => expect(plan.textContent).toMatch(/New Hindi skill/));
    expect(plan.querySelector('[data-plan-part="new"][data-skill="H-1E1"]')).not.toBeNull();

    await user.click(screen.getByRole('button', { name: 'Hindi' }));
    await screen.findByRole('heading', { name: /^Hindi$/ });
    await waitFor(() => expect(document.querySelectorAll('[data-skill]').length).toBeGreaterThan(0));
    // One page, no grade tabs, grouped by Hindi level and track.
    expect(screen.queryAllByRole('tab')).toHaveLength(0);
    expect([...document.querySelectorAll('[data-skill]')].map((tile) => tile.getAttribute('data-skill'))).toEqual(HINDI);
    expect(screen.getByRole('heading', { name: '1E. First words: Ear and talk' })).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Find the animal\./ })).toBeTruthy();
  });

  it('a Hindi skill does not open for a child with Hindi off, to practise or to learn', async () => {
    const kid = await setUp('K', { homeView: 'list', preReader: false });
    useAppStore.getState().setChild(kid);
    for (const path of ['/skill/H-1E1', '/skill/H-1E1/learn']) {
      openApp(path);
      await screen.findByRole('list', { name: "Today's plan" });
      expect(screen.queryByRole('region', { name: 'Question' })).toBeNull();
      expect(document.querySelector('[data-character="mithu"]')).toBeNull();
      document.body.innerHTML = '';
    }
  });

  it("a Hindi question is asked in Hindi with Mithu beside it: in Sprout's turn before the voice switch, in Mithu's after", async () => {
    for (const [engine, who] of [[null, 'sprout'], ['piper', 'mithu']] as const) {
      setVoiceEngine(engine);
      spoken.said.length = 0;
      const kid = await setUp('K', { ...withHindi(defaultSettings('K'), true), homeView: 'list', autoSpeak: true });
      useAppStore.getState().setChild(kid);
      openApp('/skill/H-1E1');
      const question = await screen.findByRole('region', { name: 'Question' });
      expect(question.getAttribute('data-mode')).toBe('listen');
      // What is on screen is Devanagari, and never the word asked for.
      expect(question.querySelector('p')?.textContent).toBe('सुनो और चुनो।');
      expect(document.querySelector('[data-character="mithu"]')).not.toBeNull();
      expect(screen.getByText(/Hindi · Level 1/)).toBeTruthy();
      await waitFor(() => expect(spoken.said.some((each) => sayLang(each.say as Say) === 'hi')).toBe(true));
      const asked = spoken.said.find((each) => sayLang(each.say as Say) === 'hi');
      expect(sayText(asked?.say as Say).endsWith(' कहाँ है?')).toBe(true);
      expect(asked?.who).toBe(who);
      document.body.innerHTML = '';
    }
  });

  it('a grown-up turns Hindi on and off in Settings, and today\'s plan gains and loses its Hindi part', async () => {
    await setUp('1', { planPractice: ['math', 'reasoning'] });
    const user = openApp('/parent/settings');
    const toggle = await screen.findByRole('switch', { name: /^Hindi/ });
    expect((toggle as HTMLInputElement).checked).toBe(false);
    // While Hindi is off the plan has no Hindi part to switch.
    expect(screen.queryByRole('switch', { name: /^Hindi practice/ })).toBeNull();
    const saved = async (): Promise<Child['settings'] | undefined> => (await (await openRepo()).repo.listChildren())[0]?.settings;

    await user.click(toggle);
    await waitFor(async () => expect((await saved())?.hindi).toBe(true));
    expect((await saved())?.planPractice).toEqual(['math', 'reasoning', 'hindi']);
    const part = await screen.findByRole('switch', { name: /^Hindi practice/ });
    expect((part as HTMLInputElement).checked).toBe(true);
    // With Hindi on, its check-in can be restarted like the others.
    expect(screen.getByRole('button', { name: 'Restart Hindi check-in' })).toBeTruthy();

    // Another plan part switched while Hindi is on keeps the Hindi part.
    await user.click(screen.getByRole('switch', { name: /^Language Arts practice/ }));
    await waitFor(async () => expect((await saved())?.planPractice).toEqual(['math', 'ela', 'reasoning', 'hindi']));

    await user.click(screen.getByRole('switch', { name: /^Hindi(?! practice)/ }));
    await waitFor(async () => expect((await saved())?.hindi).toBe(false));
    expect((await saved())?.planPractice).toEqual(['math', 'ela', 'reasoning']);
    await waitFor(() => expect(screen.queryByRole('switch', { name: /^Hindi practice/ })).toBeNull());
    expect(screen.queryByRole('button', { name: 'Restart Hindi check-in' })).toBeNull();
  });

  it('a new child has Hindi on unless the grown-up turns it off while adding them', async () => {
    await setUp('1');
    for (const [name, withIt] of [['Asha', true], ['Kabir', false]] as const) {
      grantPass(); // adding a child ends the grown-up's pass, so each one starts with the gate open
      const user = openApp('/parent/settings?add=1');
      await user.type(await screen.findByLabelText('First name'), name);
      await user.click(screen.getByRole('button', { name: 'Next' }));
      await user.click(await screen.findByRole('button', { name: 'Kindergarten' }));
      const toggle = screen.getByRole('switch', { name: /^Hindi/ });
      expect((toggle as HTMLInputElement).checked).toBe(true);
      if (!withIt) await user.click(toggle);
      await user.click(screen.getByRole('button', { name: 'Save' }));
      await waitFor(async () => expect((await (await openRepo()).repo.listChildren()).some((each) => each.name === name)).toBe(true));
      const added = (await (await openRepo()).repo.listChildren()).find((each) => each.name === name);
      expect(added?.settings.hindi).toBe(withIt);
      expect(added?.settings.planPractice).toEqual(withIt ? ['math', 'ela', 'reasoning', 'hindi'] : ['math', 'ela', 'reasoning']);
      // Either way the choice was made on the setup screen: the one-time turning on never touches this child.
      expect(added?.hindiDefaulted).toBe(true);
      await waitFor(() => expect(hasPass()).toBe(false));
      document.body.innerHTML = '';
    }
  });

  it('a child added through the setup screen, left as it is, has Hindi on home and in today\'s plan', async () => {
    await setUp('1');
    const user = openApp('/parent/settings?add=1');
    await user.type(await screen.findByLabelText('First name'), 'Asha');
    await user.click(screen.getByRole('button', { name: 'Next' }));
    await user.click(await screen.findByRole('button', { name: 'Kindergarten' }));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(async () => expect((await (await openRepo()).repo.listChildren()).some((each) => each.name === 'Asha')).toBe(true));
    const added = (await (await openRepo()).repo.listChildren()).find((each) => each.name === 'Asha');
    if (!added) throw new Error('no child');
    expect(subjectOffered('hindi', added)).toBe(true);
    const today = summariseDay({ child: added, nowIso: NOW, states: [], attempts: [], sessions: [], plans: [], diagnostics: [], canListen: true });
    // Its first Hindi skill comes as today's new Hindi skill (its lesson day); the mix starts tomorrow.
    expect(today.plan.some((part) => part.kind === 'new' && part.hindi === true && part.skillId === 'H-1E1')).toBe(true);
  });
});
