import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { loadChildDay } from '../../src/app/childDay';
import { mixedBagOrder } from '../../src/app/mixedBag';
import { countedItems, markSheet } from '../../src/app/paperMarking';
import { hasPass } from '../../src/app/pin';
import { PLAN_SHEET_TITLE, planSheetRequest, planSheetSections, printedSheetFor, requestSkills } from '../../src/app/planSheet';
import { printTodaysPlan } from '../../src/app/printPlan';
import { UNMARKED_SHOWN_DAYS, hasBeenUsed, shownSheets } from '../../src/app/sheetLists';
import type { PlanPart } from '../../src/app/todaysPlan';
import { buildSheet } from '../../src/app/worksheet';
import { LADDERS } from '../../src/content/ladders';
import { REVIEW_QUESTIONS } from '../../src/engine/review';
import { applyPractice } from '../../src/engine/skillscore';
import { mergePrintedSheet } from '../../src/engine/merge';
import { addDays, freezeClock, localDay } from '../../src/lib/clock';
import { recentErrors } from '../../src/lib/errorLog';
import { memoryBackend } from '../../src/storage/backend';
import { openRepo } from '../../src/storage/index';
import { trackedBackend } from '../../src/storage/online';
import { makeRepo } from '../../src/storage/repoCore';
import type { Child, PrintedSheet, SkillState } from '../../src/storage/schema';
import { defaultSettings, newSkillState } from '../../src/storage/schema';
import { NOW, PIN, openApp, setUp } from './practiceHelpers';
import type { User } from './practiceHelpers';
import { standInPdf } from '../helpers/sheetPdf';

// Worksheets in each child's menu, Print today's plan, printed sheets (plan section 21, W2) and marking them (W3).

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
// The sheets list at the bottom of the worksheets page, opened ("Earlier sheets" is closed until asked for).
async function earlierSheets(user: User): Promise<HTMLElement> {
  const list = await screen.findByRole('region', { name: 'Printed sheets' });
  if (list.getAttribute('data-earlier-sheets') === 'closed') await user.click(await within(list).findByRole('button', { name: /Earlier sheets/ }));
  return list;
}
const rebuilt = (record: PrintedSheet) => buildSheet(requestSkills(record.request), [], record.request);
async function mark(child: Child, record: PrintedSheet, wrong: number[] = [], when = new Date()) {
  const store = await repo();
  const marking = markSheet({ child, printed: record, built: rebuilt(record), states: await store.getSkillStates(child.id), wrong: new Set(wrong), at: when });
  await store.saveMarking(marking);
  return marking;
}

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
      expect(hasPass()).toBe(false);
      expect(recentErrors()).toEqual([]);
    });
  }

  // The redesign of Dec 4, 2026: the child's menu item stays, and Worksheets is also one of the grown-ups' jobs.
  it("is also one of the grown-ups' jobs: from Home it keeps the way back, and Done leaves Grown-ups", async () => {
    await setUp('1');
    const user = openApp('/parent/home');
    await user.click(within(await screen.findByRole('group', { name: 'Jobs' })).getByRole('button', { name: /^Worksheets/ }));
    expect(await screen.findByRole('heading', { name: 'Worksheets for Robin' })).toBeTruthy();
    expect(await screen.findByRole('button', { name: /Print today's plan/ })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Back to Home' }));
    expect(await screen.findByRole('heading', { name: 'Home' })).toBeTruthy();
    await user.click(within(await screen.findByRole('group', { name: 'Jobs' })).getByRole('button', { name: /^Worksheets/ }));
    await screen.findByRole('heading', { name: 'Worksheets for Robin' });
    await user.click(screen.getByRole('button', { name: 'Done' }));
    // The profile page, not Robin's home.
    expect(await screen.findByRole('button', { name: 'Grown-ups' })).toBeTruthy();
    expect(screen.queryByRole('group', { name: 'Places to go' })).toBeNull();
    expect(recentErrors()).toEqual([]);
  });
});

describe("today's plan on paper", () => {
  const child = (grade: Child['grade'] = '1'): Child => ({ id: 'kid-1', name: 'Robin', avatar: '🐢', grade, settings: defaultSettings(grade), resetAt: null, levelWeeks: [], storiesRead: [], stickersPlaced: [], hindiDefaulted: true, createdAt: at, updatedAt: at, deletedAt: null });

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
    // The PDF maker is busy the first time; Try again makes it.
    const pdf = standInPdf('busy', `/api/sheet-pdf/${'b'.repeat(32)}`);
    await user.click(screen.getByRole('button', { name: /^Print$/ }));
    await user.click(await screen.findByRole('button', { name: /Try again/ }));
    expect(await screen.findByRole('link', { name: /Open PDF/ })).toBeTruthy();
    expect(pdf.sent).toHaveLength(2);
    const sheets = await (await repo()).listPrintedSheets('kid-1');
    expect(sheets).toHaveLength(1); // two taps on one page, kept once
    expect(sheets[0]?.request).toMatchObject({ skillIds: ['M-1-B1'], count: 4, shift: 0, seed: 4040, grade: '1' });
    await user.click(screen.getByRole('button', { name: /Back/ }));
    const list = await earlierSheets(user);
    expect(within(list).getByRole('button', { name: 'Mark' })).toBeTruthy();
    expect(within(list).getByRole('button', { name: 'Print again' })).toBeTruthy();
    expect(list.textContent).toContain('Not marked yet');
  });

  it('Print sends the sheet for a PDF, says so, and keeps the sheet in the tap itself', async () => {
    await setUp('1');
    openApp('/parent/worksheet?child=kid-1&skills=M-1-B1&n=4&shift=0&seed=4041');
    await screen.findByRole('article', { name: 'Worksheet' });
    const url = `/api/sheet-pdf/${'c'.repeat(32)}`;
    const pdf = standInPdf(url);
    const printing: string[] = [];
    window.print = () => printing.push('printed');
    fireEvent.click(screen.getByRole('button', { name: /^Print$/ }));
    expect(screen.getByRole('status').textContent).toBe('Making your PDF…');
    expect((screen.getByRole('button', { name: /^Print$/ }) as HTMLButtonElement).disabled).toBe(true);
    // The PDF, ready: opened by a tap of its own, in a new tab (an iPhone's Home Screen app: a Safari view with Share).
    const open = await screen.findByRole('link', { name: /Open PDF/ });
    expect(open.getAttribute('href')).toBe(url);
    expect(open.getAttribute('target')).toBe('_blank');
    expect(open.getAttribute('rel')).toBe('noopener noreferrer');
    expect(printing).toEqual([]);
    // What was sent: the page with the sheet and its key, without the buttons, and its print choices.
    const sent = pdf.sent[0];
    expect(sent?.html.startsWith('<main')).toBe(true);
    expect(sent?.html).toContain('data-print-key="on"');
    expect(sent?.html).toContain('aria-label="Worksheet"');
    expect(sent?.html).toContain('aria-label="Answer key"');
    expect(sent?.html).not.toContain('data-print-controls');
    expect(sent?.html).not.toContain('Open PDF');
    await waitFor(async () => expect(await (await repo()).listPrintedSheets('kid-1')).toHaveLength(1));
    expect(recentErrors()).toEqual([]);
  });

  it('the sheet sent marks every numbered question and the key, and where the PDF put them is kept for photo marking', async () => {
    await setUp('1');
    const user = openApp('/parent/worksheet?child=kid-1&skills=M-1-B1&n=4&shift=0&seed=4042');
    await screen.findByRole('article', { name: 'Worksheet' });
    const pdf = standInPdf(`/api/sheet-pdf/${'d'.repeat(32)}`);
    const numbers = [...document.querySelectorAll('li[data-question]')].map((li) => li.getAttribute('data-question'));
    // The server read back: the first two questions on page 1, the rest on page 2, the key on page 3.
    pdf.layout = { pages: 3, sheetPages: 2, places: { ...Object.fromEntries(numbers.map((n, i) => [`q${n}`, i < 2 ? 1 : 2])), key: 3 } };
    await user.click(screen.getByRole('button', { name: /^Print$/ }));
    await screen.findByRole('link', { name: /Open PDF/ });
    const links = [...(pdf.sent[0]?.html.matchAll(/href="\/\?sheet-place=([a-z0-9]+)"/g) ?? [])].map((found) => found[1]);
    expect(links).toEqual([...numbers.map((n) => `q${n}`), 'key']);
    await waitFor(async () => expect((await (await repo()).listPrintedSheets('kid-1'))[0]?.pageLayout).not.toBeNull());
    const [sheet] = await (await repo()).listPrintedSheets('kid-1');
    const counted = countedItems(rebuilt(sheet as PrintedSheet)).map((item) => item.number);
    expect(sheet?.pageLayout).toEqual({ sheetPages: 2, questionPage: Object.fromEntries(counted.map((n) => [String(n), numbers.indexOf(String(n)) < 2 ? 1 : 2])) });
    // On the page itself the links are not there: only in the copy sent.
    expect(document.querySelector('a[data-pdf-link]')).toBeNull();
    expect(recentErrors()).toEqual([]);
  });

  it('when the PDF cannot be made, says why and prints from the device in a tap of its own', async () => {
    await setUp('1');
    openApp('/parent/worksheet?child=kid-1&skills=M-1-B1&n=4&shift=0&seed=4042');
    await screen.findByRole('article', { name: 'Worksheet' });
    standInPdf('offline');
    const printing: string[] = [];
    window.print = () => printing.push('printed');
    fireEvent.click(screen.getByRole('button', { name: /^Print$/ }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/^This device is offline, so the PDF could not be made\. You can print from this device instead/);
    fireEvent.click(screen.getByRole('button', { name: /Print from this device/ }));
    // Synchronously, in the same tap: an iPhone ignores the print box after a wait.
    expect(printing).toEqual(['printed']);
    // The sheet is still kept.
    await waitFor(async () => expect(await (await repo()).listPrintedSheets('kid-1')).toHaveLength(1));
    expect(recentErrors()).toEqual([]);
  });

  it('a changed print choice makes a new PDF, with the choice in it', async () => {
    await setUp('1');
    const user = openApp('/parent/worksheet?child=kid-1&skills=M-1-B1&n=4&shift=0&seed=4043');
    await screen.findByRole('article', { name: 'Worksheet' });
    const pdf = standInPdf();
    await user.click(screen.getByRole('button', { name: /^Print$/ }));
    await screen.findByRole('link', { name: /Open PDF/ });
    await user.click(screen.getByRole('switch', { name: 'Answer key' }));
    // The old PDF is gone; Print makes one with the key left off.
    expect(screen.queryByRole('link', { name: /Open PDF/ })).toBeNull();
    await user.click(screen.getByRole('button', { name: /^Print$/ }));
    await screen.findByRole('link', { name: /Open PDF/ });
    expect(pdf.sent[1]?.html).toContain('data-print-key="off"');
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
    const kid: Child = { id: 'kid-1', name: 'Robin', avatar: '🐢', grade: '1', settings: defaultSettings('1'), resetAt: null, levelWeeks: [], storiesRead: [], stickersPlaced: [], hindiDefaulted: true, createdAt: at, updatedAt: at, deletedAt: null };
    await store.saveChild(kid);
    await backend.sent(await backend.waiting());
    const record = printedSheetFor(kid, { skillIds: ['M-1-B1'], count: 4, shift: 0, seed: 1, grade: '1' }, [], 'Worksheet');
    await store.savePrintedSheet(record);
    expect((await backend.waiting()).map((entry) => [entry.store, entry.key])).toEqual([['printedSheets', record.id]]);
    // Marking it notes the sheet, its answers, the skill state and the session in the same way.
    const marking = markSheet({ child: kid, printed: record, built: rebuilt(record), states: [], wrong: new Set(), at: NOW });
    await store.saveMarking(marking);
    const stores = new Set((await backend.waiting()).map((entry) => entry.store));
    expect(stores).toEqual(new Set(['printedSheets', 'attempts', 'skillStates', 'sessions']));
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

describe('Mark a finished sheet, at the top of the worksheets page', () => {
  it('is one button for the newest sheet not marked yet, straight on its photos, with no list of the others under it', async () => {
    const child = await setUp('1');
    const older = await printed(child, { skillIds: ['M-1-B1'], count: 4, shift: 0, seed: 501, grade: '1' }, 'Older sheet');
    freezeClock(new Date(NOW.getTime() + 60_000));
    const done = await printed(child, { skillIds: ['M-1-B1'], count: 4, shift: 0, seed: 502, grade: '1' }, 'Marked sheet');
    await mark(child, done);
    freezeClock(new Date(NOW.getTime() + 120_000));
    const newest = await printed(child, { skillIds: ['M-1-B1'], count: 4, shift: 0, seed: 503, grade: '1' }, 'Newest sheet');
    const user = openApp('/parent/worksheets/kid-1');
    const top = await screen.findByRole('region', { name: 'Mark a sheet' });
    // It comes before Print today's plan, and the printed sheets list stays at the bottom.
    const regions = screen.getAllByRole('region').map((region) => region.getAttribute('aria-label'));
    expect(regions.indexOf('Mark a sheet')).toBeLessThan(regions.indexOf("Today's plan on paper"));
    expect(regions.at(-1)).toBe('Printed sheets');
    const button = within(top).getByRole('button', { name: /Mark a finished sheet/ });
    expect(button.getAttribute('data-mark-newest')).toBe(newest.id);
    expect(top.textContent).toContain('Newest sheet');
    expect(within(top).queryByRole('list')).toBeNull();
    expect(top.textContent).not.toContain('Older sheet');
    // The sheet marked just now is there as a result, with its score.
    expect(top.querySelector(`[data-sheet-result="${done.id}"]`)?.textContent).toContain('Marked: 4 of 4');
    expect(top.querySelectorAll('[data-sheet-progress]')).toHaveLength(0);
    expect(top.textContent).toContain('ready for photos');
    // The others are under Earlier sheets, closed until asked for.
    expect(document.querySelector(`[data-printed-sheet="${older.id}"]`)).toBeNull();
    await user.click(button);
    const marking = await screen.findByRole('region', { name: 'Marking' });
    expect(marking.getAttribute('data-marking')).toBe(newest.id);
    expect(within(marking).getByRole('button', { name: /Mark from a photo/ })).toBeTruthy();
    expect(within(marking).getByRole('button', { name: /Add photos/ })).toBeTruthy();
  });

  it('Earlier sheets is closed at first; opened, it lists every sheet newest first, and another unmarked sheet opens from it', async () => {
    const child = await setUp('1');
    const older = await printed(child, { skillIds: ['M-1-B1'], count: 4, shift: 0, seed: 511, grade: '1' }, 'Older sheet');
    freezeClock(new Date(NOW.getTime() + 60_000));
    const newest = await printed(child, { skillIds: ['M-1-B1'], count: 4, shift: 0, seed: 512, grade: '1' }, 'Newest sheet');
    const user = openApp('/parent/worksheets/kid-1');
    const list = await screen.findByRole('region', { name: 'Printed sheets' });
    const toggle = await within(list).findByRole('button', { name: 'Earlier sheets (2)' });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(list.querySelectorAll('[data-printed-sheet]')).toHaveLength(0);
    await user.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect([...list.querySelectorAll('[data-printed-sheet]')].map((row) => row.getAttribute('data-printed-sheet'))).toEqual([newest.id, older.id]);
    const row = list.querySelector<HTMLElement>(`[data-printed-sheet="${older.id}"]`) as HTMLElement;
    expect(row.querySelector('[data-sheet-score]')?.textContent).toContain('Not marked yet');
    await user.click(within(row).getByRole('button', { name: 'Mark' }));
    expect((await screen.findByRole('region', { name: 'Marking' })).getAttribute('data-marking')).toBe(older.id);
  });

  it('with nothing to mark there is no button, only a quiet note', async () => {
    const child = await setUp('1');
    await mark(child, await printed(child, { skillIds: ['M-1-B1'], count: 4, shift: 0, seed: 521, grade: '1' }));
    openApp('/parent/worksheets/kid-1');
    const top = await screen.findByRole('region', { name: 'Mark a sheet' });
    expect(within(top).queryByRole('button', { name: /Mark a finished sheet/ })).toBeNull();
    expect(top.querySelector('[data-nothing-to-mark]')?.textContent).toMatch(/Every printed sheet is marked/);
  });
});

describe('marking a printed sheet', () => {
  it('saves paper answers that move the score exactly like app answers; Try with me does not count', async () => {
    const kid = await setUp('1');
    const store = await repo();
    const start = going('M-1-B1');
    await store.saveSkillState(start);
    const record = await printed(kid, { skillIds: ['M-1-B1'], count: 5, shift: 0, seed: 12, grade: '1' });
    const sheet = rebuilt(record);
    const counted = countedItems(sheet);
    expect(counted).toHaveLength(5);
    const together = sheet.items.find((item) => item.together);
    const wrongOnes = [counted[1]?.number ?? 0, together?.number ?? 0];
    const marking = await mark(kid, record, wrongOnes);

    // The same engine as practice, answer by answer.
    let expected = start;
    for (const item of counted) expected = applyPractice(expected, item.number !== wrongOnes[0], kid.settings.gentleScoring, at).state;
    const [state] = (await store.getSkillStates('kid-1')).filter((each) => each.skillId === 'M-1-B1');
    expect(state?.score).toBe(expected.score);
    expect(state?.attempts).toBe(start.attempts + 5);
    expect(state?.streak).toBe(expected.streak);
    const attempts = (await store.listAttempts('kid-1', {})).filter((attempt) => attempt.source === 'paper');
    expect(attempts).toHaveLength(5);
    expect(attempts.map((attempt) => attempt.correct)).toEqual([true, false, true, true, true]);
    expect(attempts.every((attempt) => attempt.kind === 'practice' && attempt.day === record.day && attempt.hinted === false)).toBe(true);
    expect(attempts.some((attempt) => attempt.id.endsWith(`-${together?.number}`))).toBe(false);
    const saved = (await store.listPrintedSheets('kid-1'))[0];
    expect(saved).toMatchObject({ markedAt: marking.sheet.markedAt, right: 4, counted: 5, wrong: [counted[1]?.number] });
    // Marked once: a second marking is refused and changes nothing.
    await expect(store.saveMarking(marking)).rejects.toThrow();
    expect((await store.listAttempts('kid-1', {})).filter((attempt) => attempt.source === 'paper')).toHaveLength(5);
  });

  it('a whole plan marked right ticks off that day\'s plan; a review on paper moves the skill up a box once', async () => {
    const kid = await setUp('1', { planPractice: ['math'], planNew: false, planMixed: false });
    const store = await repo();
    await store.saveSkillState(going('M-1-B1'));
    await store.saveSkillState(masteredDue('M-1-A1'));
    const before = await loadChildDay(kid);
    expect(before.plan.map((part) => [part.kind, part.done])).toEqual([['review', false], ['keepGoing', false]]);
    const record = await printed(kid, planSheetRequest(kid, before.plan, await store.getSkillStates('kid-1'), 321), PLAN_SHEET_TITLE);
    // Printing alone ticks nothing off.
    expect((await loadChildDay(kid)).plan.map((part) => part.done)).toEqual([false, false]);
    await mark(kid, record);
    const after = await loadChildDay(kid);
    expect(after.plan.map((part) => part.done)).toEqual([true, true]);
    const reviewed = (await store.getSkillStates('kid-1')).find((state) => state.skillId === 'M-1-A1');
    expect(reviewed?.reviewBox).toBe(2);
    expect(reviewed?.score).toBe(100);
    const reviews = (await store.listAttempts('kid-1', { skillId: 'M-1-A1' })).filter((attempt) => attempt.kind === 'review');
    expect(reviews).toHaveLength(REVIEW_QUESTIONS);
    expect(reviews.every((attempt) => attempt.scoreBefore === 100 && attempt.scoreAfter === 100 && attempt.source === 'paper')).toBe(true);
  });

  it('a review with one wrong on paper keeps its box: all 3 must be right to move up', async () => {
    const kid = await setUp('1', { planPractice: [], planNew: false, planMixed: false });
    const store = await repo();
    await store.saveSkillState(masteredDue('M-1-A1'));
    const day = await loadChildDay(kid);
    const record = await printed(kid, planSheetRequest(kid, day.plan, await store.getSkillStates('kid-1'), 55), PLAN_SHEET_TITLE);
    const first = countedItems(rebuilt(record))[0]?.number ?? 0;
    await mark(kid, record, [first]);
    expect((await store.getSkillStates('kid-1')).find((state) => state.skillId === 'M-1-A1')?.reviewBox).toBe(1);
  });

  it('a Mixed bag on paper counts as the bag: its answers tick off the bag part', async () => {
    const kid = await setUp('1', { planPractice: [], planNew: false, planMixed: true });
    const store = await repo();
    await store.saveSkillState(going('M-1-B1'));
    await store.saveSkillState(going('E-1-A1'));
    const day = await loadChildDay(kid);
    const bag = day.plan.find((part) => part.kind === 'mixed');
    expect(bag).toMatchObject({ locked: false, done: false });
    const record = await printed(kid, planSheetRequest(kid, day.plan, await store.getSkillStates('kid-1'), 66), PLAN_SHEET_TITLE);
    await mark(kid, record);
    const after = (await loadChildDay(kid)).plan.find((part) => part.kind === 'mixed');
    expect(after?.answered).toBe(countedItems(rebuilt(record)).length);
    expect(after?.done).toBe(countedItems(rebuilt(record)).length >= (bag?.kind === 'mixed' ? bag.size : 0));
  });

  it('marked days later, the answers still count for the day it was printed for', async () => {
    const kid = await setUp('1', { planPractice: ['math'], planNew: false, planMixed: false });
    const store = await repo();
    await store.saveSkillState(going('M-1-B1'));
    const day = await loadChildDay(kid);
    const record = await printed(kid, planSheetRequest(kid, day.plan, await store.getSkillStates('kid-1'), 77), PLAN_SHEET_TITLE);
    const later = new Date(NOW.getTime() + 3 * 86_400_000);
    freezeClock(later);
    await mark(kid, record, [], later);
    const attempts = (await store.listAttempts('kid-1', {})).filter((attempt) => attempt.source === 'paper');
    expect(attempts.every((attempt) => attempt.day === TODAY)).toBe(true);
    expect((await store.listSessions('kid-1')).filter((session) => session.day === TODAY && session.questions > 0).length).toBeGreaterThan(0);
    // Today, three days on, nothing is ticked by them; back on the printed day, the plan is done.
    expect((await loadChildDay(kid)).plan.find((part) => part.kind === 'keepGoing')?.answered).toBe(0);
    freezeClock(NOW);
    expect((await loadChildDay(kid)).plan.find((part) => part.kind === 'keepGoing')?.done).toBe(true);
  });

  it('an unmarked sheet counts for nothing', async () => {
    const kid = await setUp('1', { planPractice: ['math'], planNew: false, planMixed: false });
    const store = await repo();
    await store.saveSkillState(going('M-1-B1'));
    const before = await loadChildDay(kid);
    await printed(kid, planSheetRequest(kid, before.plan, await store.getSkillStates('kid-1'), 88), PLAN_SHEET_TITLE);
    expect(await store.listAttempts('kid-1', {})).toEqual([]);
    expect((await store.getSkillStates('kid-1')).find((state) => state.skillId === 'M-1-B1')).toEqual(going('M-1-B1'));
    expect((await loadChildDay(kid)).plan).toEqual(before.plan);
  });

  it('the marking page: tap the wrong ones, Save, then it shows Marked with its score, and the log says on paper', async () => {
    const kid = await setUp('1');
    const record = await printed(kid, { skillIds: ['M-1-B1'], count: 4, shift: 0, seed: 31, grade: '1' });
    const user = openApp('/parent/worksheets/kid-1');
    const list = await earlierSheets(user);
    await user.click(within(list).getByRole('button', { name: 'Mark' }));
    const marking = await screen.findByRole('region', { name: 'Marking' });
    const sheet = rebuilt(record);
    expect(marking.querySelectorAll('[data-mark-question]')).toHaveLength(sheet.items.length);
    expect(marking.querySelectorAll('[data-mark-question][data-together]')).toHaveLength(1);
    // Two switches a counted question: was wrong, and not marked.
    expect(within(marking).queryAllByRole('switch')).toHaveLength(8);
    expect(within(marking).queryAllByRole('switch', { name: /was wrong$/ })).toHaveLength(4);
    for (const item of sheet.items) expect(marking.querySelector(`[data-mark-question="${item.number}"]`)?.textContent).toContain(item.answer);
    const second = countedItems(sheet)[1]?.number ?? 0;
    await user.click(within(marking).getByRole('switch', { name: `${second} was wrong` }));
    await user.click(within(marking).getByRole('button', { name: /Save marks/ }));
    expect((await within(marking).findByRole('status')).textContent).toMatch(/Marked: 3 of 4 right/);
    expect(within(marking).queryByRole('button', { name: /Save marks/ })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Done' }));
    const again = await earlierSheets(user);
    expect(again.textContent).toContain('Marked: 3 of 4');
    expect(within(again).getByRole('button', { name: 'Marked' })).toBeTruthy();
    expect(recentErrors()).toEqual([]);
  });

  it('the question log says "on paper" for a marked answer', async () => {
    const kid = await setUp('1');
    await mark(kid, await printed(kid, { skillIds: ['M-1-B1'], count: 4, shift: 0, seed: 31, grade: '1' }));
    openApp('/parent/log');
    await waitFor(() => expect(document.querySelectorAll('[data-paper]').length).toBe(4));
    expect(document.querySelector('[data-paper]')?.textContent).toContain('on paper');
  });
});

describe('one plan sheet a day, old ones hidden (the owner\'s choice, Dec 4, 2026)', () => {
  const kidOf = { id: 'kid-1', grade: '1' } as Child;
  const sheetAt = (id: string, day: string, minute: number, change: Partial<PrintedSheet> = {}): PrintedSheet => ({ ...printedSheetFor(kidOf, { skillIds: ['M-1-B1'], count: 4, shift: 0, seed: 1, grade: '1' }, [], PLAN_SHEET_TITLE), id, day, createdAt: `${day}T10:${String(minute).padStart(2, '0')}:00.000Z`, updatedAt: `${day}T10:${String(minute).padStart(2, '0')}:00.000Z`, ...change });
  const ids = (sheets: PrintedSheet[]): string[] => sheets.map((sheet) => sheet.id);
  const daysAgo = (n: number): string => localDay(new Date(NOW.getTime() - n * 86_400_000));

  it('of several plan sheets of one day that were never used, only the newest is shown', () => {
    // The owner's page: ten "Today's plan" sheets of one day, every press of the button a new one.
    const ten = Array.from({ length: 10 }, (_, i) => sheetAt(`plan-${i}`, TODAY, i));
    expect(ids(shownSheets(ten, at))).toEqual(['plan-9']);
    // Another child's sheets, another day's, and a made worksheet are not its copies.
    const other = sheetAt('other-child', TODAY, 20, { childId: 'kid-2' });
    const yesterday = sheetAt('yesterday', daysAgo(1), 5);
    const made = sheetAt('made', TODAY, 1, { title: 'Worksheet' });
    const twin = sheetAt('made-twin', TODAY, 2, { title: 'Worksheet' });
    expect(ids(shownSheets([...ten, other, yesterday, made, twin], at)).sort()).toEqual(['made', 'made-twin', 'other-child', 'plan-9', 'yesterday']);
  });

  it('a sheet that was used is never hidden for a newer one: marked, marked and undone, photographed, or made into a PDF', () => {
    const layout = { sheetPages: 1, questionPage: {} };
    const photo = { slot: 1, page: null, job: 'job-1', sentAt: at, readings: null, failed: false, whole: false };
    const used = [
      sheetAt('marked', TODAY, 1, { markedAt: at, right: 3, counted: 4 }),
      sheetAt('undone', TODAY, 2, { round: 1 }),
      sheetAt('photographed', TODAY, 3, { photoPages: [photo] }),
      sheetAt('old-photo-job', TODAY, 4, { photoJob: 'job-from-before-0123' }),
      sheetAt('pdf-made', TODAY, 5, { pageLayout: layout }),
    ];
    expect(used.every(hasBeenUsed)).toBe(true);
    const untouched = sheetAt('untouched', TODAY, 6);
    const newest = sheetAt('newest', TODAY, 7);
    expect(hasBeenUsed(untouched)).toBe(false);
    expect(ids(shownSheets([...used, untouched, newest], at))).toEqual(['newest', 'pdf-made', 'old-photo-job', 'photographed', 'undone', 'marked']);
  });

  it('a sheet not marked drops off a week after its day; a marked one stays', () => {
    expect(UNMARKED_SHOWN_DAYS).toBe(7);
    const sheets = [sheetAt('week-old', daysAgo(7), 1, { title: 'Worksheet' }), sheetAt('eight-days', daysAgo(8), 1, { title: 'Worksheet' }), sheetAt('old-marked', daysAgo(40), 1, { title: 'Worksheet', markedAt: at, right: 4, counted: 4 }), sheetAt('old-undone', daysAgo(9), 1, { round: 1 })];
    expect(ids(shownSheets(sheets, at))).toEqual(['week-old', 'old-marked']);
  });

  it('nothing is removed: a hidden sheet is still kept, and its marking page still opens', async () => {
    const kid = await setUp('1');
    const hidden = await printed(kid, { skillIds: ['M-1-B1'], count: 4, shift: 0, seed: 601, grade: '1' }, PLAN_SHEET_TITLE);
    freezeClock(new Date(NOW.getTime() + 60_000));
    const shown = await printed(kid, { skillIds: ['M-1-B1'], count: 4, shift: 0, seed: 602, grade: '1' }, PLAN_SHEET_TITLE);
    const user = openApp('/parent/worksheets/kid-1');
    const list = await earlierSheets(user);
    expect([...list.querySelectorAll('[data-printed-sheet]')].map((row) => row.getAttribute('data-printed-sheet'))).toEqual([shown.id]);
    expect(within(list).getByRole('button', { name: 'Earlier sheets (1)' })).toBeTruthy();
    expect((await (await repo()).listPrintedSheets('kid-1')).map((sheet) => sheet.id).sort()).toEqual([hidden.id, shown.id].sort());
  });

  it('Print today\'s plan pressed again with the same plan gives the sheet already kept, number and all', async () => {
    const kid = await setUp('1', { planPractice: ['math'], planNew: true, planMixed: false });
    const store = await repo();
    await store.saveSkillState(going('M-1-B1'));
    await store.saveSkillState(masteredDue('M-1-A1'));
    const first = await printTodaysPlan(kid);
    freezeClock(new Date(NOW.getTime() + 5 * 60_000));
    const second = await printTodaysPlan(kid);
    expect(second).toEqual(first);
    expect(await store.listPrintedSheets('kid-1')).toHaveLength(1);
    // From the page too: the button opens that sheet, with its number.
    const user = openApp('/parent/worksheets/kid-1');
    await user.click(await screen.findByRole('button', { name: /Print today's plan/ }));
    await screen.findByRole('article', { name: 'Worksheet' });
    expect(document.body.textContent).toContain(String(first?.request.seed));
    expect((await store.listPrintedSheets('kid-1')).map((sheet) => sheet.id)).toEqual([first?.id]);
  });

  it('when the plan has changed a new sheet is kept: the earlier one is hidden if never used, and shown beside it if it was', async () => {
    const kid = await setUp('1', { planPractice: ['math'], planNew: true, planMixed: false });
    const store = await repo();
    await store.saveSkillState(going('M-1-B1'));
    await store.saveSkillState(masteredDue('M-1-A1'));
    const first = (await printTodaysPlan(kid)) as PrintedSheet;
    // The practice skill's score moves to another level: the sheet printed now would not be the same.
    freezeClock(new Date(NOW.getTime() + 5 * 60_000));
    await store.saveSkillState(going('M-1-B1', 75));
    const second = (await printTodaysPlan(kid)) as PrintedSheet;
    expect(second.id).not.toBe(first.id);
    expect(second.request.levels).not.toEqual(first.request.levels);
    const all = await store.listPrintedSheets('kid-1');
    expect(all).toHaveLength(2);
    expect(ids(shownSheets(all, new Date(NOW.getTime() + 6 * 60_000).toISOString()))).toEqual([second.id]);
    // Had photos of the first been sent, it is paper in someone's hand: both are shown.
    await store.savePrintedSheet({ ...first, photoPages: [{ slot: 1, page: null, job: 'job-1', sentAt: at, readings: null, failed: false, whole: false }] });
    expect(ids(shownSheets(await store.listPrintedSheets('kid-1'), new Date(NOW.getTime() + 6 * 60_000).toISOString()))).toEqual([second.id, first.id]);
    // A marked plan sheet is never given again: the next press keeps a new one.
    await mark(kid, second, [], new Date(NOW.getTime() + 7 * 60_000));
    freezeClock(new Date(NOW.getTime() + 8 * 60_000));
    const third = await printTodaysPlan(kid);
    expect(third === null || (third.id !== second.id && third.markedAt === null)).toBe(true);
  });

  it('the same made worksheet printed twice in a day is kept once', async () => {
    await setUp('1');
    const address = '/parent/worksheet?child=kid-1&skills=M-1-B1&n=4&shift=0&seed=4141';
    for (const round of [1, 2]) {
      const user = openApp(address);
      await screen.findByRole('article', { name: 'Worksheet' });
      standInPdf(`/api/sheet-pdf/${String(round).repeat(32)}`);
      await user.click(screen.getByRole('button', { name: /^Print$/ }));
      expect(await screen.findByRole('link', { name: /Open PDF/ })).toBeTruthy();
      await waitFor(async () => expect(await (await repo()).listPrintedSheets('kid-1')).toHaveLength(1));
      cleanup();
    }
    // Another seed is another sheet.
    const user = openApp('/parent/worksheet?child=kid-1&skills=M-1-B1&n=4&shift=0&seed=4242');
    await screen.findByRole('article', { name: 'Worksheet' });
    standInPdf(`/api/sheet-pdf/${'c'.repeat(32)}`);
    await user.click(screen.getByRole('button', { name: /^Print$/ }));
    await waitFor(async () => expect(await (await repo()).listPrintedSheets('kid-1')).toHaveLength(2));
  });
});
