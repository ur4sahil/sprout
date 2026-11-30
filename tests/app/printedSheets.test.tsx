import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { loadChildDay } from '../../src/app/childDay';
import { mixedBagOrder } from '../../src/app/mixedBag';
import { PLAN_SHEET_TITLE, planSheetRequest, planSheetSections, printedSheetFor, requestSkills } from '../../src/app/planSheet';
import type { PlanPart } from '../../src/app/todaysPlan';
import { buildSheet } from '../../src/app/worksheet';
import { LADDERS } from '../../src/content/ladders';
import { REVIEW_QUESTIONS } from '../../src/engine/review';
import { mergePrintedSheet } from '../../src/engine/merge';
import { addDays, localDay } from '../../src/lib/clock';
import { recentErrors } from '../../src/lib/errorLog';
import { memoryBackend } from '../../src/storage/backend';
import { openRepo } from '../../src/storage/index';
import { trackedBackend } from '../../src/storage/online';
import { makeRepo } from '../../src/storage/repoCore';
import type { Child, PrintedSheet, SkillState } from '../../src/storage/schema';
import { defaultSettings, newSkillState } from '../../src/storage/schema';
import { NOW, PIN, openApp, setUp } from './practiceHelpers';
import type { User } from './practiceHelpers';

// Worksheets in each child's menu, Print today's plan and printed sheets (plan section 21, W2).

const repo = async () => (await openRepo()).repo;
const TODAY = localDay(NOW);
const at = NOW.toISOString();
const going = (skillId: string, score = 30): SkillState => ({ ...newSkillState('kid-1', skillId, at), score, bestScore: score, attempts: 6, correct: 3, recent: [true, false, true, false, true, false], lastPracticedAt: addDays(at, -1) });
const masteredDue = (skillId: string): SkillState => ({ ...newSkillState('kid-1', skillId, at), score: 100, bestScore: 100, attempts: 20, correct: 20, recent: Array(10).fill(true), masteredAt: addDays(at, -10), reviewBox: 1, reviewDueAt: addDays(at, -1), lastPracticedAt: addDays(at, -10) });

async function typePin(user: User): Promise<void> {
  for (const digit of PIN) {
    await waitFor(() => expect((screen.getByRole('button', { name: digit }) as HTMLButtonElement).disabled).toBe(false));
    await user.click(screen.getByRole('button', { name: digit }));
  }
}

// A sheet printed for this child from a request, saved like the page saves it.
async function printed(child: Child, request: Parameters<typeof printedSheetFor>[1], title = 'Worksheet'): Promise<PrintedSheet> {
  const store = await repo();
  const record = printedSheetFor(child, request, await store.getSkillStates(child.id), title);
  await store.savePrintedSheet(record);
  return record;
}
const rebuilt = (record: PrintedSheet) => buildSheet(requestSkills(record.request), [], record.request);

describe("Worksheets in the child's own menu", () => {
  for (const homeView of ['garden', 'list'] as const) {
    it(`is in the ${homeView} home's menu, opens behind the PIN for that child only, and Done goes back home`, async () => {
      await setUp('1', { homeView }, { gate: 'closed' });
      const user = openApp();
      await user.click(await screen.findByRole('button', { name: 'Robin' }));
      const places = await screen.findByRole('group', { name: 'Places to go' });
      await user.click(within(places).getByRole('button', { name: 'Worksheets' }));
      expect(await screen.findByRole('heading', { name: 'Grown-ups only' })).toBeTruthy();
      expect(document.querySelector('[data-parent-page]')).toBeNull();
      await typePin(user);
      expect(await screen.findByRole('heading', { name: 'Worksheets for Robin' })).toBeTruthy();
      expect(await screen.findByRole('button', { name: /Print today's plan/ })).toBeTruthy();
      expect(screen.queryByRole('tab', { name: 'Robin' })).toBeNull();
      expect(screen.queryByRole('tablist', { name: 'Grown-ups pages' })).toBeNull();
      await user.click(screen.getByRole('button', { name: 'Done' }));
      expect(await screen.findByRole('group', { name: 'Places to go' })).toBeTruthy();
      expect(recentErrors()).toEqual([]);
    });
  }

  it('is no longer a grown-ups tab', async () => {
    await setUp('1');
    openApp('/parent/dashboard');
    const tabs = await screen.findByRole('tablist', { name: 'Grown-ups pages' });
    expect(within(tabs).queryByRole('tab', { name: 'Worksheets' })).toBeNull();
  });
});

describe("today's plan on paper", () => {
  const child = (grade: Child['grade'] = '1'): Child => ({ id: 'kid-1', name: 'Robin', avatar: '🐢', grade, settings: defaultSettings(grade), resetAt: null, levelWeeks: [], storiesRead: [], stickersPlaced: [], createdAt: at, updatedAt: at, deletedAt: null });

  it('holds each part not yet done in plan order: 3 a review skill, what practice and the new skill still need, the Mixed bag spread over its topics', () => {
    const states = [masteredDue('M-1-A1'), masteredDue('M-1-A2'), going('M-1-B1'), going('E-1-A1')];
    const plan: PlanPart[] = [
      { kind: 'review', skillIds: ['M-1-A1', 'M-1-A2'], answered: 0, done: false },
      { kind: 'keepGoing', subject: 'math', skillId: 'M-1-B1', answered: 4, done: false },
      { kind: 'keepGoing', subject: 'ela', skillId: 'E-1-A1', answered: 10, done: true },
      { kind: 'new', skillId: 'M-1-C1', answered: 0, done: false },
      { kind: 'mixed', answered: 0, size: 10, done: false, locked: false },
    ];
    const sections = planSheetSections(child(), plan, states);
    const bag = mixedBagOrder(states, LADDERS, '1').slice(0, 10);
    const mixed = sections.filter((entry) => entry.kind === 'mixed');
    expect(sections.slice(0, 4)).toEqual([
      { skillId: 'M-1-A1', count: REVIEW_QUESTIONS, kind: 'review', part: 'Review' },
      { skillId: 'M-1-A2', count: REVIEW_QUESTIONS, kind: 'review', part: 'Review' },
      { skillId: 'M-1-B1', count: 6, kind: 'practice', part: 'Math practice' },
      { skillId: 'M-1-C1', count: 5, kind: 'new', part: 'New skill' },
    ]);
    expect(mixed.reduce((sum, entry) => sum + entry.count, 0)).toBe(bag.length);
    for (const entry of mixed) expect(entry.count).toBe(bag.filter((id) => id === entry.skillId).length);
    expect(mixed.length).toBeGreaterThanOrEqual(2);
    // The done ELA part is left off, and a locked bag adds nothing.
    expect(sections.some((entry) => entry.skillId === 'E-1-A1' && entry.kind === 'practice')).toBe(false);
    expect(planSheetSections(child(), [{ kind: 'mixed', answered: 0, size: 0, done: false, locked: true }], states)).toEqual([]);

    // One sheet: the sections in that order, each with its exact count of questions to answer, after Try with me.
    const request = planSheetRequest(child(), plan, states, 777);
    const sheet = buildSheet(requestSkills(request), states, request);
    // A skill answered only by listening is left off and named (read-aloud sheets come in W4).
    const heard = new Set(sheet.left.map((each) => each.skill.id));
    expect(sheet.sections.map((section) => [section.skill.id, section.kind, section.items.filter((item) => !item.together).length])).toEqual(sections.filter((entry) => !heard.has(entry.skillId)).map((entry) => [entry.skillId, entry.kind, entry.count]));
    expect(heard.has('M-1-B1') || heard.has('M-1-A1')).toBe(false);
    expect(sheet.sections.every((section) => section.items[0]?.together === true && section.example !== null)).toBe(true);
    expect(sheet.items.map((item) => item.number)).toEqual(sheet.items.map((_, i) => i + 1));
    // A review on paper asks at the review level, as the app's review does.
    expect(sheet.sections.filter((section) => section.kind === 'review').every((section) => section.items.every((item) => item.question.level === 3))).toBe(true);
  });

  it('Print today\'s plan saves a printed sheet for today and opens one sheet with a heading for each part and one answer key', async () => {
    const kid = await setUp('1', { planPractice: ['math'], planNew: true, planMixed: false });
    const store = await repo();
    await store.saveSkillState(going('M-1-B1'));
    await store.saveSkillState(masteredDue('M-1-A1'));
    const day = await loadChildDay(kid);
    const user = openApp('/parent/worksheets/kid-1');
    await user.click(await screen.findByRole('button', { name: /Print today's plan/ }));
    const sheet = await screen.findByRole('article', { name: 'Worksheet' });
    const [saved] = await store.listPrintedSheets('kid-1');
    expect(saved).toMatchObject({ childId: 'kid-1', day: TODAY, title: PLAN_SHEET_TITLE, markedAt: null });
    expect(saved?.request.sections?.map((entry) => entry.kind)).toEqual(day.plan.filter((part) => !part.done).flatMap((part) => (part.kind === 'review' ? part.skillIds.map(() => 'review') : part.kind === 'keepGoing' ? ['practice'] : part.kind === 'new' ? ['new'] : [])));
    await waitFor(() => expect(sheet.querySelectorAll('[data-sheet-part]').length).toBe(new Set(saved?.request.sections?.map((entry) => entry.part)).size));
    expect([...sheet.querySelectorAll('[data-sheet-part]')].map((h) => h.textContent)).toEqual(['Review', 'Math practice', 'New skill']);
    const items = sheet.querySelectorAll('li[data-question]');
    expect(screen.getAllByRole('article', { name: 'Answer key' })).toHaveLength(1);
    expect(screen.getByRole('article', { name: 'Answer key' }).querySelectorAll('[data-answer]')).toHaveLength(items.length);
    expect(items.length).toBe(rebuilt(saved as PrintedSheet).items.length);
    expect(recentErrors()).toEqual([]);
  });

  it('leaves off parts already done today, and says so when nothing is left', async () => {
    await setUp('1', { planPractice: [], planNew: false, planMixed: false });
    const user = openApp('/parent/worksheets/kid-1');
    await user.click(await screen.findByRole('button', { name: /Print today's plan/ }));
    expect(await screen.findByText(/Nothing is left in Robin's plan for today/)).toBeTruthy();
    expect(await (await repo()).listPrintedSheets('kid-1')).toEqual([]);
  });
});

describe('a printed sheet', () => {
  it('a made sheet is kept when its Print button is pressed, and the list shows it newest first with Mark and Print again', async () => {
    await setUp('1');
    const user = openApp('/parent/worksheet?child=kid-1&skills=M-1-B1&n=4&shift=0&seed=4040');
    await screen.findByRole('article', { name: 'Worksheet' });
    const printing: string[] = [];
    window.print = () => printing.push('printed');
    await user.click(screen.getByRole('button', { name: /^Print$/ }));
    await waitFor(() => expect(printing).toEqual(['printed']));
    await user.click(screen.getByRole('button', { name: /Print/ }));
    const sheets = await (await repo()).listPrintedSheets('kid-1');
    expect(sheets).toHaveLength(1); // printed twice from one page, kept once
    expect(sheets[0]?.request).toMatchObject({ skillIds: ['M-1-B1'], count: 4, shift: 0, seed: 4040, grade: '1' });
    await user.click(screen.getByRole('button', { name: /Back/ }));
    const list = await screen.findByRole('region', { name: 'Printed sheets' });
    expect(within(list).getByRole('button', { name: 'Mark' })).toBeTruthy();
    expect(within(list).getByRole('button', { name: 'Print again' })).toBeTruthy();
    expect(list.textContent).toContain('Not marked yet');
  });

  it('is built again exactly from its record, whatever the scores are now', async () => {
    const kid = await setUp('1');
    const store = await repo();
    await store.saveSkillState(going('M-1-B1', 75));
    const request = { skillIds: ['M-1-B1', 'M-1-A1'], count: 8, shift: 1 as const, seed: 9191, grade: '1' as const };
    const states = await store.getSkillStates('kid-1');
    const first = buildSheet(requestSkills(request), states, request);
    const record = await printed(kid, request);
    await store.saveSkillState(going('M-1-B1', 10));
    expect(rebuilt(record)).toEqual(first);
    // The page builds the same sheet from the record's address.
    openApp(`/parent/worksheet?child=kid-1&sheet=${record.id}`);
    const sheet = await screen.findByRole('article', { name: 'Worksheet' });
    expect(sheet.getAttribute('data-sheet-seed')).toBe('9191');
    const answers = [...screen.getByRole('article', { name: 'Answer key' }).querySelectorAll('[data-answer]')].map((li) => li.textContent?.split(' (')[0]);
    expect(answers).toEqual(first.items.map((item) => item.answer));
  });

  it('is synced: saved with its outbox note in the same write, sent like the other child records', async () => {
    const backend = trackedBackend(memoryBackend());
    const store = makeRepo(backend);
    const kid: Child = { id: 'kid-1', name: 'Robin', avatar: '🐢', grade: '1', settings: defaultSettings('1'), resetAt: null, levelWeeks: [], storiesRead: [], stickersPlaced: [], createdAt: at, updatedAt: at, deletedAt: null };
    await store.saveChild(kid);
    await backend.sent(await backend.waiting());
    const record = printedSheetFor(kid, { skillIds: ['M-1-B1'], count: 4, shift: 0, seed: 1, grade: '1' }, [], 'Worksheet');
    await store.savePrintedSheet(record);
    expect((await backend.waiting()).map((entry) => [entry.store, entry.key])).toEqual([['printedSheets', record.id]]);
  });

  it('merges: a marked copy beats an unmarked one, otherwise the later copy wins; exported and imported with the rest', async () => {
    const kid = await setUp('1');
    const record = await printed(kid, { skillIds: ['M-1-B1'], count: 4, shift: 0, seed: 5, grade: '1' });
    const later = { ...record, title: 'Renamed', updatedAt: addDays(record.updatedAt, 1) };
    const marked = { ...record, markedAt: record.createdAt, right: 3, counted: 4, wrong: [3] };
    expect(mergePrintedSheet(record, later)).toBe(later);
    expect(mergePrintedSheet(record, marked)).toBe(marked);
    expect(mergePrintedSheet(marked, later)).toBe(marked);
    expect(mergePrintedSheet(later, record)).toBe(later);

    const store = await repo();
    const file = await store.exportAll();
    expect(file.printedSheets.map((sheet) => sheet.id)).toEqual([record.id]);
    // From another iPad: the sheet was marked there. Its marked copy wins over the newer unmarked one here.
    await store.savePrintedSheet(later);
    const report = await store.importAll({ ...file, printedSheets: [marked] });
    expect(report.updated).toBeGreaterThan(0);
    expect((await store.listPrintedSheets('kid-1'))[0]).toMatchObject({ markedAt: record.createdAt, right: 3 });
    // An older file with no printed sheets still imports.
    const { printedSheets: _none, ...old } = file;
    expect(_none).toHaveLength(1);
    await expect(store.importAll(old as typeof file)).resolves.toBeTruthy();
  });
});
