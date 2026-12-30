import { cleanup, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { loadChildDay } from '../../src/app/childDay';
import { VOICE_NEEDED } from '../../src/audio/recordingList';
import { refreshRecordings, setRecordingsOn } from '../../src/audio/recordings';
import { setRecordingsApiForTests } from '../../src/audio/recordingsApi';
import { grantPass } from '../../src/app/pin';
import { PLACES, placeOf, placesFor } from '../../src/app/parentPlaces';
import { dayWords, homeTodo, sheetsToMark } from '../../src/app/parentSummary';
import { throughHub, visitChild } from '../../src/app/parentVisit';
import { printedSheetFor } from '../../src/app/planSheet';
import { UNMARKED_SHOWN_DAYS, shownSheets } from '../../src/app/sheetLists';
import { useAppStore } from '../../src/app/store';
import { planProgress } from '../../src/app/todaysPlan';
import { addDays, localDay, localDayOf } from '../../src/lib/clock';
import { recentErrors } from '../../src/lib/errorLog';
import { TABLET_UP } from '../../src/lib/useMediaQuery';
import { openRepo } from '../../src/storage/index';
import type { Attempt, Child, PrintedSheet } from '../../src/storage/schema';
import { defaultSettings, newSkillState, withHindi } from '../../src/storage/schema';
import { NOW, finishCheckIn, openApp, setUp } from './practiceHelpers';

vi.mock('../../src/audio/speech', async (original) => ({ ...(await original<typeof import('../../src/audio/speech')>()), speak: async () => true, stop: () => undefined, isSpeechAvailable: () => true }));

// The grown-ups' Home and the frame round every grown-ups page (the redesign of Dec 4, 2026, navigation A): what is
// waiting for a grown-up, the five jobs as tiles on a phone and as a sidebar from tablet width, and today, the
// last 14 days and the levels of the topics a child has started.

const repo = async () => (await openRepo()).repo;
const TODAY = localDay(NOW);
const at = NOW.toISOString();

function attempt(id: string, skillId: string, day: string, ms: number, correct = true): Attempt {
  return { id, childId: 'kid-1', skillId, sessionId: 's-1', level: 1, seed: 1, itemType: 'choice', response: { index: 0 }, source: 'app', contentVersion: 1, snapshot: { prompt: 'p', correct: 'c', given: 'g' }, correct, hinted: false, ms, scoreBefore: 0, scoreAfter: 10, kind: 'practice', day, createdAt: `${day}T15:00:00.000Z` };
}

// Seven answers today (5 on a skill now mastered, 2 on one in progress), 30 seconds each.
async function practised(child: Child): Promise<void> {
  const store = await repo();
  await store.saveSkillState({ ...newSkillState(child.id, 'M-K-C4', at), score: 100, bestScore: 100, attempts: 5, correct: 5, hintedRight: 0, recent: [true, true, true, true, true], masteredAt: at, lastPracticedAt: at });
  await store.saveSkillState({ ...newSkillState(child.id, 'M-K-A1', at), score: 40, bestScore: 40, attempts: 2, correct: 2, hintedRight: 0, recent: [true, true], lastPracticedAt: at });
  for (let i = 0; i < 7; i += 1) await store.addAttempt(attempt(`t-${i}`, i < 5 ? 'M-K-C4' : 'M-K-A1', TODAY, 30_000));
}

// A skill the child is stuck on: six answers in the last days, four of them wrong.
async function stuckOn(child: Child, skillId: string): Promise<void> {
  const store = await repo();
  const right = [true, false, false, true, false, false];
  await store.saveSkillState({ ...newSkillState(child.id, skillId, at), score: 12, bestScore: 12, attempts: 6, correct: 2, hintedRight: 0, recent: right, lastPracticedAt: addDays(at, -1) });
  const day = localDayOf(addDays(at, -1));
  for (const [i, correct] of right.entries()) await store.addAttempt({ ...attempt(`${skillId}-${i}`, skillId, day, 20_000, correct), childId: child.id });
}

// A sheet printed for the child on a day, saved as the Worksheets page saves it.
async function printed(child: Child, day = TODAY, change: Partial<PrintedSheet> = {}): Promise<PrintedSheet> {
  const store = await repo();
  const record = { ...printedSheetFor(child, { skillIds: ['M-K-C4'], count: 10, shift: 0, seed: 12345 + Number(day.slice(-2)), grade: child.grade }, await store.getSkillStates(child.id), 'Worksheet'), day, ...change };
  await store.savePrintedSheet(record);
  return record;
}

async function secondChild(first: Child): Promise<Child> {
  const ada: Child = { ...first, id: 'kid-2', name: 'Ada', avatar: '🦄', grade: '1', createdAt: new Date(NOW.getTime() + 1000).toISOString() };
  await (await repo()).saveChild(ada);
  await finishCheckIn(ada.id);
  return ada;
}

// A screen at tablet width: only the sidebar's question is answered yes.
function tabletWide(): void {
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === TABLET_UP, media: query, addEventListener: () => undefined, removeEventListener: () => undefined, addListener: () => undefined, removeListener: () => undefined, onchange: null, dispatchEvent: () => false }));
}

const todoCard = (): HTMLElement | null => screen.queryByRole('region', { name: 'To do' });
const row = (name: string): HTMLElement | null => document.querySelector(`[data-row="${name}"]`);
const jobs = (): HTMLElement => screen.getByRole('group', { name: 'Jobs' });
const job = (name: RegExp): HTMLElement => within(jobs()).getByRole('button', { name });
// The tiles are drawn once the children are read.
const findJob = async (name: RegExp): Promise<HTMLElement> => within(await screen.findByRole('group', { name: 'Jobs' })).getByRole('button', { name });

describe('what waits for a grown-up (pure)', () => {
  const sheet = (id: string, day: string, change: Partial<PrintedSheet> = {}): PrintedSheet => ({ id, childId: 'kid-1', day, title: 'Worksheet', request: { skillIds: ['M-K-C4'], count: 10, shift: 0, seed: 1, grade: 'K' }, createdAt: `${day}T10:00:00.000Z`, updatedAt: `${day}T10:00:00.000Z`, markedAt: null, wrong: [], right: 0, counted: 0, photoJob: null, mixedSize: null, photoPages: [], pageLayout: null, paperLayout: null, round: 0, before: null, beforeAt: {}, undo: null, ...change });
  const daysAgo = (n: number): string => localDayOf(addDays(at, -n));

  it('a sheet waits to be marked for as long as Worksheets shows it; a marked one never waits', () => {
    const sheets = [sheet('old', daysAgo(UNMARKED_SHOWN_DAYS + 1)), sheet('edge', daysAgo(UNMARKED_SHOWN_DAYS)), sheet('marked', daysAgo(1), { markedAt: at }), sheet('new', TODAY)];
    expect(sheetsToMark(sheets, TODAY).map((each) => each.id)).toEqual(['new', 'edge']);
    expect(sheetsToMark([], TODAY)).toEqual([]);
  });

  it("a plan sheet opened, never used and replaced the same day is not counted: Home counts what Worksheets shows", () => {
    const planned = (id: string, time: string, change: Partial<PrintedSheet> = {}): PrintedSheet => sheet(id, TODAY, { title: "Today's plan", createdAt: `${TODAY}T${time}:00.000Z`, request: { skillIds: [], count: 10, shift: 0, seed: Number(time.slice(0, 2)), grade: 'K', sections: [{ skillId: 'M-K-C4', count: 10, kind: 'practice', part: 'Math practice' }] }, ...change });
    // Three presses of Print today's plan as the plan changed: only the newest is the paper.
    const pressed = [planned('first', '09:00'), planned('second', '10:00'), planned('third', '11:00')];
    expect(sheetsToMark(pressed, TODAY).map((each) => each.id)).toEqual(['third']);
    const base = { goal: { done: 0, goal: 20 }, trouble: [], today: TODAY };
    expect(homeTodo({ ...base, sheets: pressed })).toMatchObject({ planLeft: 0, rows: 1 });
    expect(homeTodo({ ...base, sheets: pressed }).toMark.map((each) => each.id)).toEqual(['third']);
    // An earlier one that became paper (a PDF was made, photos were sent, or its marking was undone) still waits.
    const used = [planned('first', '09:00', { round: 1 }), planned('second', '10:00', { photoJob: 'job-1' }), planned('third', '11:00')];
    expect(sheetsToMark(used, TODAY).map((each) => each.id)).toEqual(['third', 'second', 'first']);
    // A worksheet made by hand is never replaced by another.
    const made = [sheet('a', TODAY, { createdAt: `${TODAY}T09:00:00.000Z` }), sheet('b', TODAY, { createdAt: `${TODAY}T10:00:00.000Z` })];
    expect(sheetsToMark(made, TODAY).map((each) => each.id)).toEqual(['b', 'a']);
    // Always the unmarked ones of the Worksheets page's own list.
    for (const list of [pressed, used, made]) expect(sheetsToMark(list, TODAY)).toEqual(shownSheets(list, `${TODAY}T12:00:00`).filter((each) => each.markedAt === null));
  });

  it("today's plan is to print while it has questions left and no plan sheet was printed today", () => {
    const base = { sheets: [] as PrintedSheet[], goal: { done: 11, goal: 35 }, trouble: [], today: TODAY };
    expect(homeTodo(base)).toMatchObject({ planLeft: 24, rows: 1 });
    expect(homeTodo({ ...base, goal: { done: 35, goal: 35 } })).toMatchObject({ planLeft: 0, rows: 0 });
    expect(homeTodo({ ...base, goal: { done: 0, goal: 0 } }).rows).toBe(0);
    const plan = sheet('plan', TODAY, { title: "Today's plan", request: { skillIds: [], count: 10, shift: 0, seed: 1, grade: 'K', sections: [{ skillId: 'M-K-C4', count: 10, kind: 'practice', part: 'Math practice' }] } });
    // Printed today: nothing to print, one sheet to mark.
    expect(homeTodo({ ...base, sheets: [plan] })).toMatchObject({ planLeft: 0, rows: 1 });
    // Yesterday's plan sheet does not stand for today's plan.
    expect(homeTodo({ ...base, sheets: [{ ...plan, day: daysAgo(1) }] })).toMatchObject({ planLeft: 24, rows: 2 });
    // A worksheet made by hand today is not the plan.
    expect(homeTodo({ ...base, sheets: [sheet('made', TODAY)] })).toMatchObject({ planLeft: 24, rows: 2 });
  });

  it('a day is said as people say it', () => {
    expect(dayWords('2026-12-04')).toBe('Dec 4');
    expect(dayWords('2026-01-21')).toBe('Jan 21');
    expect(dayWords('')).toBe('');
  });
});

describe('the places (pure)', () => {
  it('Home and five jobs, each old page inside one of them', () => {
    expect(PLACES.map((place) => place.label)).toEqual(['Home', 'Worksheets', 'Progress', 'Plans', 'Hindi voice', 'Settings']);
    expect(['dashboard', 'scores', 'trouble', 'facts', 'log'].map((page) => placeOf(page).id)).toEqual(Array(5).fill('progress'));
    expect(['settings', 'data'].map((page) => placeOf(page).id)).toEqual(['settings', 'settings']);
    expect(placeOf('plans').id).toBe('plans');
    expect(placeOf('hindi').id).toBe('hindi');
    expect(placeOf('worksheets').id).toBe('worksheets');
    expect(placeOf('nothing-known').id).toBe('home');
  });

  it('Hindi voice is offered only while Hindi is on for some child and a word is left to record, and Worksheets only with a child to print for', async () => {
    const child = await setUp('K');
    const both = [child, { ...child, id: 'kid-2', settings: withHindi(child.settings, true) }];
    expect(placesFor([child], 2).map((place) => place.id)).toEqual(['home', 'worksheets', 'progress', 'plans', 'settings']);
    expect(placesFor(both, 2).map((place) => place.id)).toContain('hindi');
    expect(placesFor(both, 1).map((place) => place.id)).toContain('hindi');
    // Every word recorded: the job is gone (Dec 5, 2026); its page keeps its address.
    expect(placesFor(both, 0).map((place) => place.id)).toEqual(['home', 'worksheets', 'progress', 'plans', 'settings']);
    expect(PLACES.find((place) => place.id === 'hindi')?.path).toBe('/parent/hindi-record');
    expect(placesFor([], 2).map((place) => place.id)).toEqual(['home', 'progress', 'plans', 'settings']);
  });
});

describe('Home on a phone', () => {
  it('Grown-ups opens on Home: no way back, Done, and the jobs as tiles', async () => {
    await setUp('K');
    const user = openApp('/parent');
    expect(await screen.findByRole('heading', { level: 1, name: 'Home' })).toBeTruthy();
    expect(document.querySelector('[data-parent-page]')?.getAttribute('data-parent-page')).toBe('home');
    expect(screen.queryByRole('button', { name: /^Back/ })).toBeNull();
    expect(screen.queryByRole('navigation')).toBeNull();
    expect(screen.queryByRole('tablist')).toBeNull();
    await screen.findByRole('group', { name: 'Jobs' });
    expect(within(jobs()).getAllByRole('button').map((each) => each.getAttribute('data-job'))).toEqual(['worksheets', 'progress', 'plans', 'settings']);
    // One child: nothing to switch.
    expect(screen.queryByRole('group', { name: 'Child' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Done' }));
    expect(await screen.findByRole('button', { name: 'Grown-ups' })).toBeTruthy();
    expect(recentErrors()).toEqual([]);
  });

  it('with nothing waiting there is no To do card at all', async () => {
    // No parts in today's plan, nothing printed, nothing the child is stuck on.
    await setUp('K', { planPractice: [], planNew: false, planMixed: false });
    openApp('/parent/home');
    await screen.findByRole('region', { name: 'Today' });
    expect(todoCard()).toBeNull();
    expect(document.querySelectorAll('button[data-tone="main"]')).toHaveLength(0);
    expect(document.querySelector('[data-home-goal]')?.textContent).toBe('No plan');
  });

  it("today's plan is one tap from Home: Print keeps the sheet and opens it, and then it waits to be marked", async () => {
    const child = await setUp('K');
    const left = planProgress((await loadChildDay(child)).plan);
    const user = openApp('/parent/home');
    const card = await screen.findByRole('region', { name: 'To do' });
    expect(within(card).getByRole('heading', { name: 'To do for Robin' })).toBeTruthy();
    expect(card.getAttribute('data-todo')).toBe('1');
    expect(row('print')?.textContent).toContain("Today's plan on paper");
    expect(row('print')?.textContent).toContain(`${left.goal - left.done} questions left`);
    expect(row('mark')).toBeNull();
    expect(row('trouble')).toBeNull();
    await user.click(within(card).getByRole('button', { name: 'Print' }));
    // The sheet itself, built from the record just kept.
    expect(await screen.findByRole('article', { name: 'Worksheet' })).toBeTruthy();
    const sheets = await (await repo()).listPrintedSheets(child.id);
    expect(sheets).toHaveLength(1);
    expect(sheets[0]).toMatchObject({ title: "Today's plan", day: TODAY, markedAt: null });
    expect((sheets[0]?.request.sections ?? []).length).toBeGreaterThan(0);
    expect(recentErrors()).toEqual([]);
  });

  it('one sheet to mark opens that sheet; the way back goes to Worksheets, then Home', async () => {
    const child = await setUp('K');
    const sheet = await printed(child);
    await printed(child, localDayOf(addDays(at, -30)));
    await printed(child, localDayOf(addDays(at, -2)), { markedAt: at, right: 9, counted: 10 });
    const user = openApp('/parent/home');
    const card = await screen.findByRole('region', { name: 'To do' });
    expect(row('mark')?.textContent).toContain('1 sheet to mark');
    expect(row('mark')?.textContent).toContain('Worksheet');
    // The job's tile says how many wait too.
    expect(job(/^Worksheets/).textContent).toContain('1');
    // The page's one filled button.
    expect([...document.querySelectorAll('button[data-tone="main"]')].map((each) => each.textContent)).toEqual(['Mark']);
    await user.click(within(card).getByRole('button', { name: 'Mark' }));
    expect(await screen.findByRole('heading', { name: 'Mark a sheet' })).toBeTruthy();
    await waitFor(() => expect(document.querySelector('[data-marking]')).not.toBeNull());
    expect((await (await repo()).listPrintedSheets(child.id)).find((each) => each.id === sheet.id)?.markedAt).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Back to Worksheets' }));
    expect(await screen.findByRole('heading', { name: 'Worksheets for Robin' })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Back to Home' }));
    expect(await screen.findByRole('heading', { name: 'Home' })).toBeTruthy();
    expect(recentErrors()).toEqual([]);
  });

  it('several sheets to mark open the child\'s Worksheets', async () => {
    const child = await setUp('K');
    await printed(child);
    await printed(child, localDayOf(addDays(at, -1)), { title: "Today's plan" });
    const user = openApp('/parent/home');
    const card = await screen.findByRole('region', { name: 'To do' });
    expect(row('mark')?.textContent).toContain('2 sheets to mark');
    expect(row('mark')?.textContent).toContain("Worksheet · Today's plan");
    await user.click(within(card).getByRole('button', { name: 'Mark' }));
    expect(await screen.findByRole('heading', { name: 'Worksheets for Robin' })).toBeTruthy();
    expect(await screen.findByRole('region', { name: 'Printed sheets' })).toBeTruthy();
  });

  it('a trouble spot is named, and its row opens Trouble spots inside Progress', async () => {
    const child = await setUp('K');
    await stuckOn(child, 'M-K-C4');
    const user = openApp('/parent/home');
    await screen.findByRole('region', { name: 'To do' });
    expect(row('trouble')?.textContent).toContain('1 trouble spot');
    expect(row('trouble')?.textContent).toContain('C.4 Add to 10');
    await user.click(screen.getByRole('button', { name: /1 trouble spot/ }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Trouble spots' })).toBeTruthy();
    expect(document.querySelector('[data-trouble="M-K-C4"]')).not.toBeNull();
    const tabs = screen.getByRole('tablist', { name: 'Progress pages' });
    expect(within(tabs).getByRole('tab', { name: 'Trouble spots' }).getAttribute('aria-selected')).toBe('true');
  });

  it('today, the last 14 days and the levels of the topics started', async () => {
    const child = await setUp('K');
    await practised(child);
    const user = openApp('/parent/home');
    const today = await screen.findByRole('region', { name: 'Today' });
    const goal = planProgress((await loadChildDay(child)).plan);
    expect(today.querySelector('[data-home-goal]')?.textContent).toBe(`${goal.done} of ${goal.goal}`);
    expect(within(today).getByRole('img', { name: `Today's plan: ${goal.done} of ${goal.goal} questions` })).toBeTruthy();
    expect(today.querySelector('[data-home-stat="questions"]')?.textContent).toBe('7questions');
    expect(today.querySelector('[data-home-stat="minutes"]')?.textContent).toBe('4minutes');
    expect(today.querySelector('[data-home-stat="mastered"]')?.textContent).toBe('1skill mastered');

    const days = screen.getByRole('region', { name: 'Last 14 days' });
    expect(within(days).getByRole('img', { name: 'Questions each day for the last 14 days. 7 in all.' })).toBeTruthy();
    expect(days.querySelectorAll('[data-day]')).toHaveLength(14);
    expect(days.querySelector(`[data-day="${TODAY}"]`)?.getAttribute('data-value')).toBe('7');
    expect(days.querySelector(`[data-day="${TODAY}"]`)?.hasAttribute('data-today')).toBe(true);
    expect(days.textContent).toContain('Feb 24');
    expect(days.textContent).toContain('7 questions');
    await user.click(within(days).getByRole('button', { name: 'Minutes' }));
    expect(within(days).getByRole('img', { name: 'Minutes each day for the last 14 days. 4 in all.' })).toBeTruthy();
    expect(days.textContent).toContain('4 minutes');

    // Only topics with a level: no row says "not tried yet".
    const levels = screen.getByRole('region', { name: 'Levels by topic' });
    const rows = [...levels.querySelectorAll('[data-row]')];
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.length).toBeLessThanOrEqual(4);
    expect(levels.textContent).not.toContain('not tried yet');
    expect(levels.querySelector('[data-row="add-subtract"]')?.textContent).toContain('Math: Adding and subtracting');
    await user.click(within(levels).getByRole('button', { name: 'See all' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Dashboard' })).toBeTruthy();
    expect((await screen.findByRole('region', { name: 'Levels by topic' })).textContent).toContain('not tried yet');
    expect(recentErrors()).toEqual([]);
  });

  it('a child who has started nothing has no Levels card', async () => {
    await setUp('K');
    openApp('/parent/home');
    await screen.findByRole('region', { name: 'Today' });
    expect(screen.queryByRole('region', { name: 'Levels by topic' })).toBeNull();
  });

  it('each job opens its place, and a place with several pages shows them as its own tabs', async () => {
    await setUp('K');
    const user = openApp('/parent/home');
    await screen.findByRole('heading', { name: 'Home' });
    const backHome = async (): Promise<void> => {
      await user.click(screen.getByRole('button', { name: 'Back to Home' }));
      await screen.findByRole('heading', { level: 1, name: 'Home' });
    };

    await user.click(await findJob(/^Progress/));
    expect(await screen.findByRole('heading', { level: 1, name: 'Dashboard' })).toBeTruthy();
    expect(within(screen.getByRole('tablist', { name: 'Progress pages' })).getAllByRole('tab').map((tab) => tab.textContent)).toEqual(['Dashboard', 'Scores', 'Trouble spots', 'Fast facts', 'Question log']);
    await user.click(screen.getByRole('tab', { name: 'Scores' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Scores' })).toBeTruthy();
    await backHome();

    await user.click(await findJob(/^Plans/));
    expect(await screen.findByRole('heading', { level: 1, name: 'Plans' })).toBeTruthy();
    expect(screen.queryByRole('tablist', { name: /pages$/ })).toBeNull();
    await backHome();

    await user.click(await findJob(/^Settings/));
    expect(await screen.findByRole('heading', { level: 1, name: 'Settings' })).toBeTruthy();
    expect(within(screen.getByRole('tablist', { name: 'Settings pages' })).getAllByRole('tab').map((tab) => tab.textContent)).toEqual(['Settings', 'Data']);
    await user.click(screen.getByRole('tab', { name: 'Data' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Data' })).toBeTruthy();
    await backHome();
    expect(recentErrors()).toEqual([]);
  });

  it('Hindi voice is a job only while Hindi is on for a child, saying the words left to record, with a To do row', async () => {
    const child = await setUp('K');
    const first = openApp('/parent/home');
    await screen.findByRole('group', { name: 'Jobs' });
    expect(within(jobs()).queryByRole('button', { name: /Hindi/ })).toBeNull();
    expect(row('hindi-voice')).toBeNull();
    await first.click(screen.getByRole('button', { name: 'Done' }));
    await (await repo()).saveChild({ ...child, settings: withHindi(child.settings, true) });
    useAppStore.getState().bumpData();
    // Done closed the gate; the grown-up is let in again here, as by the PIN.
    grantPass();
    await first.click(await screen.findByRole('button', { name: 'Grown-ups' }));
    const tile = await waitFor(() => job(/^Hindi voice/));
    expect(tile.textContent).toContain('2 words to record');
    await waitFor(() => expect(row('hindi-voice')?.textContent).toContain('2 Hindi words to record'));
    await first.click(within(row('hindi-voice') as HTMLElement).getByRole('button'));
    expect(await screen.findByRole('heading', { level: 1, name: 'Hindi recordings' })).toBeTruthy();
    expect(document.querySelector('[data-parent-page]')?.getAttribute('data-parent-page')).toBe('hindi');
    expect(screen.getByRole('button', { name: 'Back to Home' })).toBeTruthy();
  });

  it('once every word is recorded, Hindi voice leaves Home, its To do row and the sidebar; its page still opens', async () => {
    await setUp('K', withHindi(defaultSettings('K'), true));
    const kept = new Map(VOICE_NEEDED.slice(0, 1).map((key) => [key, 'v1']));
    setRecordingsApiForTests({
      list: async () => [...kept].map(([key, etag]) => ({ key, etag })),
      fetch: async () => new ArrayBuffer(8),
      save: async (key) => {
        kept.set(key, 'v2');
        return 'v2';
      },
      remove: async () => undefined,
    });
    setRecordingsOn(true);
    openApp('/parent/home');
    // One of the two recorded on another device: one left.
    await waitFor(() => expect(job(/^Hindi voice/).textContent).toContain('1 word to record'));
    await waitFor(() => expect(row('hindi-voice')?.textContent).toContain('1 Hindi word to record'));
    // The other recorded too: the list is heard again and the job goes.
    for (const key of VOICE_NEEDED) kept.set(key, 'v1');
    await refreshRecordings();
    await waitFor(() => expect(within(jobs()).queryByRole('button', { name: /Hindi/ })).toBeNull());
    expect(row('hindi-voice')).toBeNull();
    cleanup();
    tabletWide();
    openApp('/parent/home');
    const side = await screen.findByRole('navigation', { name: 'Grown-ups' });
    expect(within(side).queryByRole('button', { name: /Hindi/ })).toBeNull();
    cleanup();
    openApp('/parent/hindi-record');
    expect(await screen.findByText('Nothing to record. Sprout uses your recordings for these words.')).toBeTruthy();
  });

  it('the child picked on Home is the child on the next page, until Done', async () => {
    const child = await setUp('K');
    await secondChild(child);
    const user = openApp('/parent/home');
    const kids = await screen.findByRole('group', { name: 'Child' });
    expect(within(kids).getByRole('button', { name: /Robin/ }).getAttribute('aria-pressed')).toBe('true');
    expect(within(kids).getByRole('button', { name: /Ada/ }).textContent).toContain('Grade 1');
    await screen.findByRole('heading', { name: 'To do for Robin' });
    await user.click(within(kids).getByRole('button', { name: /Ada/ }));
    expect(await screen.findByRole('heading', { name: 'To do for Ada' })).toBeTruthy();
    expect(visitChild()).toBe('kid-2');
    await user.click(await findJob(/^Progress/));
    await screen.findByRole('heading', { level: 1, name: 'Dashboard' });
    expect((await screen.findByRole('tab', { name: 'Ada' })).getAttribute('aria-selected')).toBe('true');
    await user.click(screen.getByRole('button', { name: 'Back to Home' }));
    await user.click(await findJob(/^Worksheets/));
    expect(await screen.findByRole('heading', { name: 'Worksheets for Ada' })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Done' }));
    await screen.findByRole('button', { name: 'Grown-ups' });
    expect(visitChild()).toBeNull();
    expect(throughHub()).toBe(false);
  });

  it('reminds a grown-up to sign in again from 5 days before the end', async () => {
    await setUp('K');
    useAppStore.getState().setAccount({ status: 'signedIn', email: 'parent.one@example.com', expiresAt: new Date(NOW.getTime() + 4 * 86_400_000).toISOString() });
    openApp('/parent/home');
    await screen.findByRole('heading', { name: 'Home' });
    await waitFor(() => expect(document.querySelector('[data-signin-banner]')?.textContent).toContain('Sign in again by 2026-03-13'));
  });
});

describe('from tablet width', () => {
  it('the jobs are a sidebar that stays, with the child switch and Done in it', async () => {
    const child = await setUp('K');
    await secondChild(child);
    await printed(child);
    tabletWide();
    const user = openApp('/parent/home');
    const side = await screen.findByRole('navigation', { name: 'Grown-ups' });
    await screen.findByRole('region', { name: 'To do' });
    // No tiles, no way back, and one Done on the screen: the sidebar's.
    expect(screen.queryByRole('group', { name: 'Jobs' })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Back/ })).toBeNull();
    expect(screen.getAllByRole('button', { name: 'Done' })).toHaveLength(1);
    expect(within(side).getByRole('button', { name: 'Done' })).toBeTruthy();
    expect(screen.getAllByRole('group', { name: 'Child' })).toHaveLength(1);
    expect(within(side).getByRole('group', { name: 'Child' })).toBeTruthy();
    const items = ['Home', 'Worksheets', 'Progress', 'Plans', 'Settings'];
    for (const name of items) expect(within(side).getByRole('button', { name: new RegExp(`^${name}`) })).toBeTruthy();
    expect(within(side).getByRole('button', { name: 'Home' }).getAttribute('aria-current')).toBe('page');
    // Robin's one sheet waits on the Worksheets item.
    await waitFor(() => expect(side.querySelector('[data-waiting]')?.textContent).toBe('1'));

    await user.click(within(side).getByRole('button', { name: /^Worksheets/ }));
    expect(await screen.findByRole('heading', { name: 'Worksheets for Robin' })).toBeTruthy();
    const there = screen.getByRole('navigation', { name: 'Grown-ups' });
    expect(within(there).getByRole('button', { name: /^Worksheets/ }).getAttribute('aria-current')).toBe('page');
    // The other child's worksheets are one tap away.
    await user.click(within(there).getByRole('button', { name: /Ada/ }));
    expect(await screen.findByRole('heading', { name: 'Worksheets for Ada' })).toBeTruthy();
    await user.click(within(screen.getByRole('navigation', { name: 'Grown-ups' })).getByRole('button', { name: 'Progress' }));
    await screen.findByRole('heading', { level: 1, name: 'Dashboard' });
    expect((await screen.findByRole('tab', { name: 'Ada' })).getAttribute('aria-selected')).toBe('true');
    await user.click(within(screen.getByRole('navigation', { name: 'Grown-ups' })).getByRole('button', { name: 'Done' }));
    expect(await screen.findByRole('button', { name: 'Grown-ups' })).toBeTruthy();
    expect(recentErrors()).toEqual([]);
  });

  it("Worksheets opened from a child's own menu still stands alone: no sidebar, and Done goes back to that child's home", async () => {
    await setUp('1');
    tabletWide();
    const user = openApp();
    await user.click(await screen.findByRole('button', { name: 'Robin' }));
    await user.click(within(await screen.findByRole('group', { name: 'Places to go' })).getByRole('button', { name: 'Worksheets' }));
    expect(await screen.findByRole('heading', { name: 'Worksheets for Robin' })).toBeTruthy();
    expect(screen.queryByRole('navigation', { name: 'Grown-ups' })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Back/ })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Done' }));
    expect(await screen.findByRole('group', { name: 'Places to go' })).toBeTruthy();
  });
});
