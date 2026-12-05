import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { countedItems, marksFromVerdicts, markSheet } from '../../src/app/paperMarking';
import { printedSheetFor, requestSkills } from '../../src/app/planSheet';
import { markedNumbers, notMarkedCount, scoreLine, sheetAnswers, sheetTotal } from '../../src/app/sheetMarks';
import { undoSheetMarking } from '../../src/app/undoMarking';
import type { Sheet, SheetRequest } from '../../src/app/worksheet';
import { buildSheet } from '../../src/app/worksheet';
import { applyPractice } from '../../src/engine/skillscore';
import { paperRound } from '../../src/engine/undo';
import { recentErrors } from '../../src/lib/errorLog';
import { memoryBackend } from '../../src/storage/backend';
import { openRepo } from '../../src/storage/index';
import type { FakeDataApi } from '../../src/storage/online';
import { fakeDataApi, trackedBackend } from '../../src/storage/online';
import type { Repo } from '../../src/storage/repo';
import { makeRepo } from '../../src/storage/repoCore';
import type { Attempt, Child, PrintedSheet, SkillState } from '../../src/storage/schema';
import { newSkillState } from '../../src/storage/schema';
import { makeSyncer } from '../../src/storage/sync';
import { NOW, openApp, setUp } from './practiceHelpers';

// Right, wrong or not marked (the owner's choice, Dec 5, 2026: "find a way to show unmarked"). A marked sheet may
// hold questions that were not marked: they make no answer, move no score, show as not marked, and can be marked
// later without undoing the sheet.

const REVIEWED = 'M-1-A1';
const OTHER_REVIEW = 'M-1-A2';
const PRACTISED = 'M-1-B1';
const NEW = 'M-1-B2';
// Shaped like the owner's sheet 46039: two reviews, practice, a new skill; whole sections can go unphotographed.
const REQUEST: SheetRequest = {
  skillIds: [REVIEWED, OTHER_REVIEW, PRACTISED, NEW],
  count: 0,
  shift: 0,
  seed: 46,
  grade: '1',
  sections: [
    { skillId: REVIEWED, count: 3, kind: 'review', part: 'Review' },
    { skillId: OTHER_REVIEW, count: 3, kind: 'review', part: 'Review' },
    { skillId: PRACTISED, count: 4, kind: 'practice', part: 'Math practice' },
    { skillId: NEW, count: 3, kind: 'new', part: 'New skill' },
  ],
};
const at = (minutes: number): Date => new Date(NOW.getTime() + minutes * 60_000);
const repo = async (): Promise<Repo> => (await openRepo()).repo;
const core = (states: readonly SkillState[]): SkillState[] => [...states].sort((a, b) => a.skillId.localeCompare(b.skillId)).map((state) => ({ ...state, updatedAt: '', lastPracticedAt: null, masteredAt: state.masteredAt === null ? null : 'yes', reviewDueAt: state.reviewDueAt === null ? null : 'yes' }));
const mastered = (kid: Child, skillId: string): SkillState => ({ ...newSkillState(kid.id, skillId, at(-5000).toISOString()), score: 100, bestScore: 100, masteredAt: at(-5000).toISOString(), reviewBox: 1, reviewDueAt: at(-100).toISOString(), lastPracticedAt: at(-5000).toISOString() });

interface Set46 {
  kid: Child;
  store: Repo;
  record: PrintedSheet;
  sheet: Sheet;
  of: (skillId: string) => number[]; // the counted question numbers of a skill's section
}
async function printed(store: Repo, kid: Child, request: SheetRequest = REQUEST): Promise<Set46> {
  await store.saveSkillState(mastered(kid, REVIEWED));
  await store.saveSkillState(mastered(kid, OTHER_REVIEW));
  const record = { ...printedSheetFor(kid, request, await store.getSkillStates(kid.id), "Today's plan"), id: 'sheet-46' };
  await store.savePrintedSheet(record);
  const sheet = buildSheet(requestSkills(record.request), [], record.request);
  const of = (skillId: string): number[] => sheet.sections.filter((section) => section.skill.id === skillId).flatMap((section) => section.items.filter((item) => !item.together).map((item) => item.number));
  return { kid, store, record, sheet, of };
}
const kept = async (store: Repo, kid: Child): Promise<PrintedSheet> => (await store.listPrintedSheets(kid.id)).find((each) => each.id === 'sheet-46') as PrintedSheet;
// Marks (or adds marks to) the sheet as the marking page does.
async function mark(set: Set46, numbers: number[], wrong: number[], minute: number): Promise<PrintedSheet> {
  const record = await kept(set.store, set.kid);
  const marking = markSheet({ child: set.kid, printed: record, built: set.sheet, states: await set.store.getSkillStates(set.kid.id), wrong: new Set(wrong), at: at(minute), marked: new Set(numbers), already: sheetAnswers(record, await set.store.listAttempts(set.kid.id, {})) });
  await set.store.saveMarking(marking);
  return marking.sheet;
}
const stateOf = async (store: Repo, kid: Child, skillId: string): Promise<SkillState | undefined> => (await store.getSkillStates(kid.id)).find((state) => state.skillId === skillId);

describe('a marking that leaves questions not marked', () => {
  it('makes answers only for the questions it marks, and the rest is told from the answers alone', async () => {
    const kid = await setUp('1');
    const set = await printed(await repo(), kid);
    const before = await set.store.getSkillStates(kid.id);
    // The owner's sheet: one review and the new skill were on pages not photographed.
    const photographed = [...set.of(REVIEWED), ...set.of(PRACTISED)];
    const blank = set.of(PRACTISED)[1] as number;
    const sheet = await mark(set, photographed, [blank], 0);
    expect(sheet).toMatchObject({ right: 6, counted: 7, wrong: [blank], round: 0 });
    expect(sheetTotal(sheet)).toBe(13);
    expect(notMarkedCount(sheet)).toBe(6);
    expect(scoreLine(sheet)).toBe('Marked: 6 of 7 · 6 not marked');
    expect(scoreLine(sheet, 'from photos')).toBe('Marked: 6 of 7 from photos · 6 not marked');
    const attempts = await set.store.listAttempts(kid.id, {});
    expect(attempts).toHaveLength(7);
    expect([...markedNumbers(sheet, attempts)].sort((a, b) => a - b)).toEqual([...photographed].sort((a, b) => a - b));
    // The skills on the pages left out are exactly as they were: no review result, no first answers.
    expect(await stateOf(set.store, kid, OTHER_REVIEW)).toEqual(before.find((state) => state.skillId === OTHER_REVIEW));
    expect(await stateOf(set.store, kid, NEW)).toBeUndefined();
    expect(await stateOf(set.store, kid, REVIEWED)).toMatchObject({ score: 100, reviewBox: 2 });
    // A sheet with every question marked says nothing of "not marked"; one not marked at all has none.
    expect(scoreLine({ ...sheet, right: 13, counted: 13 })).toBe('Marked: 13 of 13');
    expect(notMarkedCount(set.record)).toBe(0);
  });

  it('a sheet marked before this was built, with 17 questions left out by hand, shows them not marked with no change to its record', async () => {
    const kid = await setUp('1');
    const set = await printed(await repo(), kid);
    // As sheet 46039 stands on the family's record: marked through a sheet built without the questions left out.
    const out = new Set([...set.of(OTHER_REVIEW), ...set.of(NEW)]);
    const filtered: Sheet = { ...set.sheet, items: set.sheet.items.filter((item) => !out.has(item.number)), sections: set.sheet.sections.map((section) => ({ ...section, items: section.items.filter((item) => !out.has(item.number)) })) };
    const marking = markSheet({ child: kid, printed: set.record, built: filtered, states: await set.store.getSkillStates(kid.id), wrong: new Set(), at: at(0) });
    await set.store.saveMarking(marking);
    const sheet = await kept(set.store, kid);
    expect(scoreLine(sheet)).toBe('Marked: 7 of 7 · 6 not marked');
    const have = markedNumbers(sheet, await set.store.listAttempts(kid.id, {}));
    expect(countedItems(set.sheet).filter((item) => !have.has(item.number)).map((item) => item.number)).toEqual([...out].sort((a, b) => a - b));
  });

  it('a review of 3 is one result, applied when its last question is marked; until then its marked answers wait', async () => {
    const kid = await setUp('1');
    const set = await printed(await repo(), kid);
    const [one, two, three] = set.of(REVIEWED) as [number, number, number];
    const was = await stateOf(set.store, kid, REVIEWED);
    // Two of the three are marked: they are answers, and the skill has not moved.
    const first = await mark(set, [one, two], [], 0);
    expect(first).toMatchObject({ right: 2, counted: 2 });
    expect((await set.store.listAttempts(kid.id, {})).filter((attempt) => attempt.kind === 'review')).toHaveLength(2);
    expect(await stateOf(set.store, kid, REVIEWED)).toEqual(was);
    // The third is marked later, right: all 3 right, up a box, once.
    const second = await mark(set, [three], [], 30);
    expect(second).toMatchObject({ right: 3, counted: 3, markedAt: first.markedAt, round: 0 });
    expect(await stateOf(set.store, kid, REVIEWED)).toMatchObject({ score: 100, reviewBox: 2 });
    // Another review, finished later with its last answer wrong among two wrong: it fails as a review of 3 does.
    const [a, b, c] = set.of(OTHER_REVIEW) as [number, number, number];
    await mark(set, [a], [a], 40);
    expect(await stateOf(set.store, kid, OTHER_REVIEW)).toMatchObject({ score: 100, reviewBox: 1 });
    await mark(set, [b, c], [c], 50);
    expect(await stateOf(set.store, kid, OTHER_REVIEW)).toMatchObject({ score: 85, masteredAt: null, reviewBox: 0 });
    expect(await kept(set.store, kid)).toMatchObject({ right: 4, counted: 6, wrong: [a, c].sort((x, y) => x - y) });
  });

  // Marks a sheet in several goes without saving anything: each go from the states and answers the one before left.
  const inGoes = (set: Set46, start: readonly SkillState[], goes: number[][], wrong: number[]): { states: SkillState[]; sheet: PrintedSheet; attempts: Attempt[] } => {
    let states = [...start];
    let sheet = set.record;
    let attempts: Attempt[] = [];
    for (const [i, go] of goes.entries()) {
      const marking = markSheet({ child: set.kid, printed: sheet, built: set.sheet, states, wrong: new Set(wrong), at: at(i * 10), marked: new Set(go), already: attempts });
      const changed = new Set(marking.states.map((state) => state.skillId));
      states = [...states.filter((state) => !changed.has(state.skillId)), ...marking.states];
      sheet = marking.sheet;
      attempts = [...attempts, ...marking.attempts];
    }
    return { states, sheet, attempts };
  };

  it('marks added later give the same scores as marking all at once when they come after in the sheet', async () => {
    const kid = await setUp('1');
    const set = await printed(await repo(), kid);
    const start = await set.store.getSkillStates(kid.id);
    const numbers = countedItems(set.sheet).map((item) => item.number);
    const wrong = [set.of(PRACTISED)[0] as number];
    const whole = inGoes(set, start, [numbers], wrong);
    expect(whole.sheet).toMatchObject({ right: 12, counted: 13, wrong });
    // In sheet order, in three goes (the second ends in the middle of a section): the same states, the times apart.
    const parts = inGoes(set, start, [numbers.slice(0, 5), numbers.slice(5, 8), numbers.slice(8)], wrong);
    expect(parts.sheet).toMatchObject({ right: 12, counted: 13, wrong, markedAt: at(0).toISOString() });
    expect(notMarkedCount(parts.sheet)).toBe(0);
    expect(core(parts.states)).toEqual(core(whole.states));
    expect(parts.attempts.map((attempt) => attempt.id).sort()).toEqual(whole.attempts.map((attempt) => attempt.id).sort());
    expect(parts.attempts.map((attempt) => [attempt.id, attempt.correct, attempt.scoreBefore, attempt.scoreAfter]).sort()).toEqual(whole.attempts.map((attempt) => [attempt.id, attempt.correct, attempt.scoreBefore, attempt.scoreAfter]).sort());
    // The states kept for an undo are each skill's from before its first answer.
    expect(core(parts.sheet.before ?? [])).toEqual(core(whole.sheet.before ?? []));
  });

  it('out of sheet order the answers are applied as they are marked: the counts are the same, the score need not be', async () => {
    const kid = await setUp('1');
    const set = await printed(await repo(), kid);
    const numbers = set.of(PRACTISED);
    const wrong = [numbers[0] as number];
    const scoreOf = (goes: number[][]): SkillState => inGoes(set, [], goes, wrong).states.find((state) => state.skillId === PRACTISED) as SkillState;
    const inOrder = scoreOf([numbers]);
    const lastFirst = scoreOf([numbers.slice(2), numbers.slice(0, 2)]);
    expect([lastFirst.attempts, lastFirst.correct]).toEqual([inOrder.attempts, inOrder.correct]);
    // Wrong, right, right, right is not right, right, wrong, right: a miss costs more from a higher score.
    const walk = (results: boolean[]): number => results.reduce((state, correct) => applyPractice(state, correct, kid.settings.gentleScoring, NOW.toISOString()).state, newSkillState('k', PRACTISED, NOW.toISOString())).score;
    expect(inOrder.score).toBe(walk([false, true, true, true]));
    expect(lastFirst.score).toBe(walk([true, true, false, true]));
    expect(lastFirst.score).not.toBe(inOrder.score);
  });

  it('a reader\'s verdicts go straight in: right and wrong are marked, a question with no verdict is not', async () => {
    const kid = await setUp('1');
    const set = await printed(await repo(), kid);
    const [p1, p2, p3] = set.of(PRACTISED) as [number, number, number];
    // As `sheetStanding(...).verdicts` gives them: the third was unclear, so it has none.
    const { marked, wrong } = marksFromVerdicts({ [String(p1)]: 'right', [String(p2)]: 'wrong' });
    const marking = markSheet({ child: kid, printed: set.record, built: set.sheet, states: [], wrong, at: at(0), marked });
    expect(marking.sheet).toMatchObject({ right: 1, counted: 2, wrong: [p2] });
    expect(marking.attempts.map((attempt) => attempt.id)).toEqual([`paper-sheet-46-${p1}`, `paper-sheet-46-${p2}`]);
    expect(marking.attempts.some((attempt) => attempt.id.endsWith(`-${p3}`))).toBe(false);
  });

  it('the Repo refuses marks for a question that already has an answer, and added marks for a sheet not marked', async () => {
    const kid = await setUp('1');
    const set = await printed(await repo(), kid);
    const numbers = set.of(PRACTISED);
    const fresh = markSheet({ child: kid, printed: set.record, built: set.sheet, states: [], wrong: new Set(), at: at(0), marked: new Set(numbers.slice(0, 2)) });
    await expect(set.store.saveMarking({ ...fresh, adding: true })).rejects.toThrow(/no marking to add to/);
    await set.store.saveMarking(fresh);
    await expect(set.store.saveMarking(fresh)).rejects.toThrow(/already marked/);
    // Worked out without the answers already there (`already` left empty): the same questions again.
    const again = markSheet({ child: kid, printed: await kept(set.store, kid), built: set.sheet, states: [], wrong: new Set(), at: at(5), marked: new Set(numbers.slice(0, 2)) });
    expect(again.adding).toBe(true);
    await expect(set.store.saveMarking(again)).rejects.toThrow(/already marked/);
    expect(await set.store.listAttempts(kid.id, {})).toHaveLength(2);
  });

  it('Undo takes the whole marking away, the marks added later too, and a skill first marked later goes back to how it was then', async () => {
    const kid = await setUp('1');
    const set = await printed(await repo(), kid);
    const before = await set.store.getSkillStates(kid.id);
    await mark(set, [...set.of(REVIEWED), ...set.of(PRACTISED)], [], 0);
    // Between the two markings the child practises the new skill in the app.
    let state = newSkillState(kid.id, NEW, at(5).toISOString());
    for (let i = 0; i < 2; i += 1) {
      const time = new Date(at(5).getTime() + i * 1000).toISOString();
      const result = applyPractice(state, true, kid.settings.gentleScoring, time);
      const attempt: Attempt = { id: `app-${i}`, childId: kid.id, skillId: NEW, sessionId: 'app', level: 1, seed: i, itemType: 'choice', response: { index: 0 }, source: 'app', contentVersion: 1, snapshot: { prompt: '', correct: '', given: '' }, correct: true, hinted: false, ms: 1000, scoreBefore: state.score, scoreAfter: result.state.score, kind: 'practice', day: time.slice(0, 10), createdAt: time };
      state = result.state;
      await set.store.saveAnswer({ attempt, states: [state], session: { id: 'app', childId: kid.id, kind: 'practice', skillId: NEW, startedAt: at(5).toISOString(), endedAt: null, questions: i + 1, correct: i + 1, day: time.slice(0, 10), mixed: false } });
    }
    const practised = (await stateOf(set.store, kid, NEW)) as SkillState;
    const added = await mark(set, set.of(NEW), [], 20);
    expect(added.beforeAt[NEW]).toBe(added.updatedAt);
    expect((await stateOf(set.store, kid, NEW))?.attempts).toBe(5);

    const undone = await undoSheetMarking(set.store, kid, 'sheet-46', at(30));
    expect(undone).toMatchObject({ markedAt: null, round: 1, right: 0, counted: 0 });
    const attempts = await set.store.listAttempts(kid.id, {});
    expect(attempts.map((attempt) => attempt.id)).toEqual(['app-0', 'app-1']);
    // The app's two answers stand, applied once: the skill is as it was before the marks were added.
    expect({ ...(await stateOf(set.store, kid, NEW)), updatedAt: '' }).toEqual({ ...practised, updatedAt: '' });
    for (const was of before) expect({ ...(await stateOf(set.store, kid, was.skillId)), updatedAt: '' }).toEqual({ ...was, updatedAt: '' });
    expect(await stateOf(set.store, kid, PRACTISED)).toMatchObject({ score: 0, attempts: 0 });
    // Marked again from nothing: its ids are of the next round.
    const again = await mark(set, set.of(PRACTISED), [], 40);
    expect(again).toMatchObject({ right: 4, counted: 4, round: 1 });
    expect((await set.store.listAttempts(kid.id, {})).filter((attempt) => attempt.source === 'paper').every((attempt) => paperRound('sheet-46', attempt.id) === 1)).toBe(true);
  });
});

describe('marks added on one device reach another that has the earlier copy', () => {
  interface Device {
    repo: Repo;
    run: () => Promise<unknown>;
  }
  const device = (api: FakeDataApi): Device => {
    const backend = trackedBackend(memoryBackend());
    const store = makeRepo(backend);
    const sync = makeSyncer(store, backend, api);
    return { repo: store, run: () => sync.run() };
  };

  it('the later copy of the sheet wins, the new answers are added, and the scores are the adding device\'s', async () => {
    const kid = await setUp('1');
    const api = fakeDataApi();
    const a = device(api);
    const b = device(api);
    await a.repo.saveChild(kid);
    const set = await printed(a.repo, kid);
    await mark(set, [...set.of(REVIEWED), ...set.of(PRACTISED)], [], 0);
    await a.run();
    await b.run();
    expect(scoreLine(await kept(b.repo, kid))).toBe('Marked: 7 of 7 · 6 not marked');

    const late = await mark(set, [...set.of(OTHER_REVIEW), ...set.of(NEW)], [set.of(NEW)[0] as number], 30);
    await a.run();
    await b.run();
    const onB = await kept(b.repo, kid);
    expect(onB).toEqual(late);
    expect(scoreLine(onB)).toBe('Marked: 12 of 13');
    expect((await b.repo.listAttempts(kid.id, {})).map((attempt) => attempt.id).sort()).toEqual((await a.repo.listAttempts(kid.id, {})).map((attempt) => attempt.id).sort());
    const sorted = (states: SkillState[]): SkillState[] => [...states].sort((x, y) => x.skillId.localeCompare(y.skillId));
    expect(sorted(await b.repo.getSkillStates(kid.id))).toEqual(sorted(await a.repo.getSkillStates(kid.id)));
    expect(await stateOf(b.repo, kid, OTHER_REVIEW)).toMatchObject({ score: 100, reviewBox: 2 });
    // Nothing flips back.
    await b.run();
    await a.run();
    expect(await kept(a.repo, kid)).toEqual(late);
    // And an undo on the second device takes all 13 away on the first.
    await undoSheetMarking(b.repo, kid, 'sheet-46', at(60));
    await b.run();
    await a.run();
    expect(await a.repo.listAttempts(kid.id, {})).toEqual([]);
    expect(await kept(a.repo, kid)).toMatchObject({ markedAt: null, round: 1 });
  });
});

describe('the screens say which questions are not marked', () => {
  it('the marking page shows them as not marked, and they can be marked later without undoing the sheet', async () => {
    const kid = await setUp('1');
    const set = await printed(await repo(), kid);
    const blank = set.of(PRACTISED)[1] as number;
    await mark(set, [...set.of(REVIEWED), ...set.of(PRACTISED)], [blank], 0);
    const user = openApp(`/parent/worksheets/${kid.id}/mark/sheet-46`);
    const marking = await screen.findByRole('region', { name: 'Marking' });
    expect(await within(marking).findByText(/Marked: 6 of 7 right · 6 not marked\./)).toBeTruthy();
    const row = (n: number): HTMLElement => marking.querySelector<HTMLElement>(`[data-mark-question="${n}"] [data-mark-state]`) as HTMLElement;
    const state = (n: number): string | null => row(n).getAttribute('data-mark-state');
    // Three states, told apart: right, wrong, not marked.
    expect(state(set.of(PRACTISED)[0] as number)).toBe('right');
    expect(state(blank)).toBe('wrong');
    for (const n of [...set.of(OTHER_REVIEW), ...set.of(NEW)]) {
      expect(state(n)).toBe('none');
      expect(row(n).textContent).toContain('Not marked');
      expect(within(row(n)).getByRole('switch', { name: `${n} not marked` }).matches(':checked')).toBe(true);
    }
    // A marked question is settled: no way to change it here.
    expect(within(row(blank)).getByRole('switch', { name: `${blank} was wrong` }).hasAttribute('disabled')).toBe(true);
    expect(within(row(blank)).queryByRole('switch', { name: `${blank} not marked` })).toBeNull();
    expect(within(marking).queryByRole('button', { name: /Save/ })).toBeNull();
    expect(marking.querySelector('[data-not-marked-note]')?.textContent).toContain('6 questions are not marked');

    // The new skill's page turns up: its three are marked now, one of them wrong.
    const [n1, n2, n3] = set.of(NEW) as [number, number, number];
    for (const n of [n1, n2, n3]) await user.click(within(row(n)).getByRole('switch', { name: `${n} not marked` }));
    expect(state(n1)).toBe('right');
    await user.click(within(row(n2)).getByRole('switch', { name: `${n2} was wrong` }));
    expect(state(n2)).toBe('wrong');
    await user.click(within(marking).getByRole('button', { name: 'Save these marks (3)' }));
    expect(await within(marking).findByText(/Marked: 8 of 10 right · 3 not marked\./)).toBeTruthy();
    const sheet = await kept(set.store, kid);
    expect(sheet).toMatchObject({ right: 8, counted: 10, wrong: [blank, n2].sort((x, y) => x - y), round: 0 });
    expect(await set.store.listAttempts(kid.id, {})).toHaveLength(10);
    expect((await stateOf(set.store, kid, NEW))?.attempts).toBe(3);
    // Now they are settled too; the other review still waits.
    await waitFor(() => expect(within(row(n2)).queryByRole('switch', { name: `${n2} not marked` })).toBeNull());
    expect(state(set.of(OTHER_REVIEW)[0] as number)).toBe('none');
    expect(within(marking).getByRole('button', { name: 'Undo marking' })).toBeTruthy();
    expect(recentErrors()).toEqual([]);
  });

  it('marking by tapping from nothing can leave a question not marked', async () => {
    const kid = await setUp('1');
    const set = await printed(await repo(), kid, { skillIds: [PRACTISED], count: 4, shift: 0, seed: 31, grade: '1' });
    const [first, second] = set.of(PRACTISED) as [number, number];
    const user = openApp(`/parent/worksheets/${kid.id}/mark/sheet-46`);
    const marking = await screen.findByRole('region', { name: 'Marking' });
    await user.click(await within(marking).findByRole('switch', { name: `${first} not marked` }));
    // A question left out cannot also be wrong.
    expect(within(marking).getByRole('switch', { name: `${first} was wrong` }).hasAttribute('disabled')).toBe(true);
    await user.click(within(marking).getByRole('switch', { name: `${second} was wrong` }));
    await user.click(within(marking).getByRole('button', { name: /Save marks/ }));
    expect(await within(marking).findByText(/Marked: 2 of 3 right · 1 not marked\./)).toBeTruthy();
    expect(await kept(set.store, kid)).toMatchObject({ right: 2, counted: 3, wrong: [second] });
    expect((await set.store.listAttempts(kid.id, {})).map((attempt) => attempt.id)).not.toContain(`paper-sheet-46-${first}`);
  });

  it('the worksheets page says it on the result row and in Earlier sheets', async () => {
    const kid = await setUp('1');
    const set = await printed(await repo(), kid);
    await mark(set, [...set.of(REVIEWED), ...set.of(PRACTISED)], [], 0);
    const user = openApp(`/parent/worksheets/${kid.id}`);
    await waitFor(() => expect(document.querySelector('[data-sheet-result="sheet-46"]')?.textContent).toContain('Marked: 7 of 7 · 6 not marked'));
    await user.click(await screen.findByRole('button', { name: /Earlier sheets/ }));
    expect(document.querySelector('[data-printed-sheet="sheet-46"] [data-sheet-score]')?.textContent).toContain('Marked: 7 of 7 · 6 not marked');
  });
});
