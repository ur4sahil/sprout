import { screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { loadChildDay } from '../../src/app/childDay';
import { planChanged } from '../../src/app/dayPlan';
import { countedItems, markSheet } from '../../src/app/paperMarking';
import { planSheetRequest, printedPlanFor, requestSkills } from '../../src/app/planSheet';
import { addToExtraPractice } from '../../src/app/plans';
import type { PlanPart } from '../../src/app/todaysPlan';
import { KEEP_GOING_QUESTIONS, NEW_QUESTIONS, nextPart, planProgress } from '../../src/app/todaysPlan';
import { buildSheet } from '../../src/app/worksheet';
import { applyPractice } from '../../src/engine/skillscore';
import { advanceClock, freezeClock, localDay, nowIso } from '../../src/lib/clock';
import { openRepo } from '../../src/storage/index';
import type { Attempt, Child, PrintedSheet, SkillState } from '../../src/storage/schema';
import { newSkillState } from '../../src/storage/schema';
import { NOW, openApp, setUp } from './practiceHelpers';

// A child's day end to end (the owner's three choices, Nov 30, 2026): the plan is kept when it is first made, a whole
// plan printed and marked ticks every part, and the Mixed bag stays the size it was printed at.

const repo = async () => (await openRepo()).repo;
const TODAY = localDay(NOW);
const shape = (plan: PlanPart[]): string[] => plan.map((part) => (part.kind === 'keepGoing' || part.kind === 'new' ? `${part.kind}:${part.skillId}` : part.kind));

// Prints today's plan as the Worksheets page does, and marks a printed sheet as the marking page does.
async function printPlan(child: Child): Promise<PrintedSheet> {
  const store = await repo();
  const [day, states] = await Promise.all([loadChildDay(child), store.getSkillStates(child.id)]);
  const record = printedPlanFor(child, day.plan, planSheetRequest(child, day.plan, states, 4321), states);
  await store.savePrintedSheet(record);
  return record;
}
const rebuilt = (record: PrintedSheet) => buildSheet(requestSkills(record.request), [], record.request);
async function mark(child: Child, record: PrintedSheet, wrong: number[] = []): Promise<void> {
  const store = await repo();
  await store.saveMarking(markSheet({ child, printed: record, built: rebuilt(record), states: await store.getSkillStates(child.id), wrong: new Set(wrong), at: new Date(nowIso()) }));
}
// Answers given in the app on one skill, saved as practice saves them.
async function practise(child: Child, skillId: string, count: number): Promise<void> {
  const store = await repo();
  const sessionId = `s-${skillId}-${nowIso()}`;
  let state: SkillState = (await store.getSkillStates(child.id)).find((each) => each.skillId === skillId) ?? newSkillState(child.id, skillId, nowIso());
  for (let i = 0; i < count; i += 1) {
    advanceClock(1000);
    const result = applyPractice(state, true, child.settings.gentleScoring, nowIso(), false, false);
    const attempt: Attempt = { id: `${sessionId}-${i}`, childId: child.id, skillId, sessionId, level: 1, seed: i, itemType: 'choice', response: { index: 0 }, source: 'app', contentVersion: 1, snapshot: { prompt: '', correct: '', given: '' }, correct: true, hinted: false, ms: 1000, scoreBefore: state.score, scoreAfter: result.state.score, kind: 'practice', day: TODAY, createdAt: nowIso() };
    state = result.state;
    await store.saveAnswer({ attempt, states: [state], session: { id: sessionId, childId: child.id, kind: 'practice', skillId, startedAt: attempt.createdAt, endedAt: null, questions: i + 1, correct: i + 1, day: TODAY, mixed: false } });
  }
}

describe("a brand-new kindergartner's first day", () => {
  it('the plan is kept the first time the day is loaded, and loading again keeps it as it is', async () => {
    const kid = await setUp('K');
    const store = await repo();
    expect(await store.getDayPlan(kid.id)).toBeNull();
    const day = await loadChildDay(kid);
    const kept = await store.getDayPlan(kid.id);
    expect(kept).toMatchObject({ childId: kid.id, day: TODAY });
    const fresh = day.plan.find((part) => part.kind === 'new');
    expect(kept?.newSkill?.skillId).toBe(fresh?.kind === 'new' ? fresh.skillId : '');
    expect(Object.keys(kept?.practice ?? {}).sort()).toEqual(['ela', 'math', 'reasoning']);
    advanceClock(60_000);
    expect((await loadChildDay(kid)).plan).toEqual(day.plan);
    expect(await store.getDayPlan(kid.id)).toEqual(kept);
  });

  it('prints the whole plan and marks all of it: every part is ticked, the goal is full, and no part has moved', async () => {
    const kid = await setUp('K');
    const before = (await loadChildDay(kid)).plan;
    expect(before.map((part) => part.kind)).toEqual(['keepGoing', 'keepGoing', 'keepGoing', 'new', 'mixed']);
    const record = await printPlan(kid);
    // A sheet never repeats a question, so at least one part prints fewer questions than it asks for.
    const built = rebuilt(record);
    const printedFor = (kind: string) => built.sections.filter((section) => section.kind === kind).map((section) => section.items.filter((item) => !item.together).length);
    expect(printedFor('practice').some((count) => count < KEEP_GOING_QUESTIONS)).toBe(true);
    // Printed and not yet marked: nothing is ticked, nothing has moved, and the bag is held at its printed size.
    const waiting = (await loadChildDay(kid)).plan;
    expect(shape(waiting)).toEqual(shape(before));
    expect(waiting.every((part) => !part.done && part.answered === 0)).toBe(true);
    expect(record.mixedSize).toBe(printedFor('mixed').reduce((sum, count) => sum + count, 0));

    advanceClock(3_600_000);
    await mark(kid, record, [countedItems(built)[1]?.number ?? 0]); // one wrong answer is still an answer
    const after = (await loadChildDay(kid)).plan;
    expect(shape(after)).toEqual(shape(before));
    expect(after.map((part) => part.done)).toEqual([true, true, true, true, true]);
    expect(nextPart(after)).toBeNull();
    const goal = planProgress(after);
    expect(goal).toEqual({ done: 3 * KEEP_GOING_QUESTIONS + NEW_QUESTIONS, goal: 3 * KEEP_GOING_QUESTIONS + NEW_QUESTIONS });
    // The bag reads its printed size, though the day's answers put more topics in progress.
    const bag = after.find((part) => part.kind === 'mixed');
    expect(bag).toMatchObject({ answered: record.mixedSize, size: record.mixedSize, done: true });
  });

  it('the new skill stays the new skill after app practice, whichever part is done first', async () => {
    const kid = await setUp('K');
    const before = (await loadChildDay(kid)).plan;
    const math = before.find((part) => part.kind === 'keepGoing' && part.subject === 'math');
    const fresh = before.find((part) => part.kind === 'new');
    if (math?.kind !== 'keepGoing' || fresh?.kind !== 'new') throw new Error('no Math practice or new skill in the plan');
    await practise(kid, math.skillId, KEEP_GOING_QUESTIONS);
    const afterPractice = (await loadChildDay(kid)).plan;
    expect(shape(afterPractice)).toEqual(shape(before));
    expect(afterPractice.find((part) => part.kind === 'keepGoing' && part.subject === 'math')).toMatchObject({ answered: KEEP_GOING_QUESTIONS, done: true });
    expect(afterPractice.find((part) => part.kind === 'new')).toMatchObject({ skillId: fresh.skillId, answered: 0, done: false });
    await practise(kid, fresh.skillId, NEW_QUESTIONS);
    const afterNew = (await loadChildDay(kid)).plan;
    expect(shape(afterNew)).toEqual(shape(before));
    expect(afterNew.find((part) => part.kind === 'new')).toMatchObject({ skillId: fresh.skillId, answered: NEW_QUESTIONS, done: true });
  });

  it('bag answers given in the app before printing are part of the frozen size', async () => {
    const kid = await setUp('K', { planPractice: [], planNew: false });
    const store = await repo();
    const open = (await loadChildDay(kid)).plan.find((part) => part.kind === 'mixed');
    if (open?.kind !== 'mixed') throw new Error('no Mixed bag');
    // Four bag answers in the app, then the plan is printed with what is left of the bag.
    for (let i = 0; i < 4; i += 1) {
      const attempt: Attempt = { id: `mix-${i}`, childId: kid.id, skillId: 'M-K-A1', sessionId: 'mix', level: 1, seed: i, itemType: 'choice', response: { index: 0 }, source: 'app', contentVersion: 1, snapshot: { prompt: '', correct: '', given: '' }, correct: true, hinted: false, ms: 1000, scoreBefore: 0, scoreAfter: 0, kind: 'practice', day: TODAY, createdAt: nowIso() };
      await store.saveAnswer({ attempt, session: { id: 'mix', childId: kid.id, kind: 'practice', skillId: null, startedAt: nowIso(), endedAt: null, questions: i + 1, correct: i + 1, day: TODAY, mixed: true } });
    }
    const record = await printPlan(kid);
    const onPaper = countedItems(rebuilt(record)).length;
    expect(record.mixedSize).toBe(4 + onPaper);
    await mark(kid, record);
    expect((await loadChildDay(kid)).plan.find((part) => part.kind === 'mixed')).toMatchObject({ answered: 4 + onPaper, size: 4 + onPaper, done: true });
  });
});

describe("a grown-up's change during the day", () => {
  it('a skill plan saved for the child: parts with no answers yet are chosen again, parts already started stay', async () => {
    const kid = await setUp('K', { planNew: false, planMixed: false, planPractice: ['math', 'ela'] });
    const store = await repo();
    const before = (await loadChildDay(kid)).plan;
    const ela = before.find((part) => part.kind === 'keepGoing' && part.subject === 'ela');
    if (ela?.kind !== 'keepGoing') throw new Error('no Language Arts practice');
    await practise(kid, ela.skillId, 2);
    // The grown-up puts other skills on the child's plan. Saved alone, the day's plan is still the one kept.
    for (const skillId of ['M-K-C4', 'E-K-B1']) {
      const plan = addToExtraPractice(await store.listPlans(), kid.id, skillId, nowIso());
      if (plan) await store.savePlan(plan);
    }
    expect(shape((await loadChildDay(kid)).plan)).toEqual(shape(before));
    advanceClock(60_000);
    await planChanged(store, [kid.id]);
    advanceClock(60_000);
    const after = (await loadChildDay(kid)).plan;
    expect(shape(after)).toEqual(['keepGoing:M-K-C4', `keepGoing:${ela.skillId}`]);
    expect(after[1]).toMatchObject({ answered: 2 });
    // It is chosen again once: the next load changes nothing.
    const kept = await store.getDayPlan(kid.id);
    advanceClock(60_000);
    expect(shape((await loadChildDay(kid)).plan)).toEqual(shape(after));
    expect(await store.getDayPlan(kid.id)).toEqual(kept);
  });

  it('saving a setting in Grown-ups → Settings notes the change on the day\'s kept plan', async () => {
    const kid = await setUp('K');
    freezeClock(NOW);
    const store = await repo();
    await loadChildDay(kid);
    expect((await store.getDayPlan(kid.id))?.changedAt).toBeNull();
    const user = openApp('/parent/settings');
    advanceClock(60_000);
    await user.click(await screen.findByRole('switch', { name: /^Mixed bag/ }));
    await waitFor(async () => expect((await store.listChildren())[0]?.settings.planMixed).toBe(false));
    await waitFor(async () => expect((await store.getDayPlan(kid.id))?.changedAt).toBe(nowIso()));
    expect((await loadChildDay((await store.listChildren())[0] as Child)).plan.some((part) => part.kind === 'mixed')).toBe(false);
  });
});
