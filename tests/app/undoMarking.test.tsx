import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { countedItems, markSheet } from '../../src/app/paperMarking';
import { printedSheetFor, requestSkills } from '../../src/app/planSheet';
import { undoSheetMarking } from '../../src/app/undoMarking';
import type { SheetRequest } from '../../src/app/worksheet';
import { buildSheet } from '../../src/app/worksheet';
import { mergePrintedSheet } from '../../src/engine/merge';
import { applyReview } from '../../src/engine/review';
import { applyPractice } from '../../src/engine/skillscore';
import { paperAttemptId, paperRound } from '../../src/engine/undo';
import { memoryBackend } from '../../src/storage/backend';
import { openRepo } from '../../src/storage/index';
import type { FakeDataApi } from '../../src/storage/online';
import { fakeDataApi, trackedBackend } from '../../src/storage/online';
import type { Repo } from '../../src/storage/repo';
import { makeRepo } from '../../src/storage/repoCore';
import type { Attempt, Child, PrintedSheet, Session, SkillState } from '../../src/storage/schema';
import { newSkillState } from '../../src/storage/schema';
import { makeSyncer } from '../../src/storage/sync';
import { NOW, openApp, setUp } from './practiceHelpers';

// "Undo marking" (the owner's choice, Dec 4, 2026): a marked sheet goes back to not marked and the child's record is
// as if it had never been marked, on this device and on every other.

const PRACTISED = 'M-1-B1';
const FRESH = 'M-1-B2';
const MASTERED = 'M-1-A1';
// A review of a mastered skill, practice of one in progress, and a skill never tried.
const REQUEST: SheetRequest = {
  skillIds: [MASTERED, PRACTISED, FRESH],
  count: 0,
  shift: 0,
  seed: 77,
  grade: '1',
  sections: [
    { skillId: MASTERED, count: 3, kind: 'review', part: 'Review' },
    { skillId: PRACTISED, count: 4, kind: 'practice', part: 'Math practice' },
    { skillId: FRESH, count: 3, kind: 'new', part: 'New skill' },
  ],
};
const built = (record: PrintedSheet) => buildSheet(requestSkills(record.request), [], record.request);
const at = (minutes: number): Date => new Date(NOW.getTime() + minutes * 60_000);

// Answers given in the app, saved as the app saves them. `minute` is when the first is given.
async function practise(store: Repo, child: Child, skillId: string, results: boolean[], minute: number): Promise<void> {
  const sessionId = `s-${skillId}-${minute}`;
  let state: SkillState = (await store.getSkillStates(child.id)).find((each) => each.skillId === skillId) ?? newSkillState(child.id, skillId, at(minute).toISOString());
  for (const [i, correct] of results.entries()) {
    const time = new Date(at(minute).getTime() + i * 1000).toISOString();
    const result = applyPractice(state, correct, child.settings.gentleScoring, time, false, false);
    const attempt: Attempt = { id: `${sessionId}-${i}`, childId: child.id, skillId, sessionId, level: 1, seed: i, itemType: 'choice', response: { index: 0 }, source: 'app', contentVersion: 1, snapshot: { prompt: '', correct: '', given: '' }, correct, hinted: false, ms: 1000, scoreBefore: state.score, scoreAfter: result.state.score, kind: 'practice', day: time.slice(0, 10), createdAt: time };
    state = result.state;
    await store.saveAnswer({ attempt, states: [state], session: { id: sessionId, childId: child.id, kind: 'practice', skillId, startedAt: at(minute).toISOString(), endedAt: null, questions: i + 1, correct: results.slice(0, i + 1).filter(Boolean).length, day: time.slice(0, 10), mixed: false } });
  }
}
// A review of 3 in the app, all right: the skill moves up a box.
async function review(store: Repo, child: Child, skillId: string, minute: number): Promise<void> {
  const sessionId = `r-${skillId}-${minute}`;
  const state = (await store.getSkillStates(child.id)).find((each) => each.skillId === skillId) as SkillState;
  for (let i = 0; i < 3; i += 1) {
    const time = new Date(at(minute).getTime() + i * 1000).toISOString();
    const attempt: Attempt = { id: `${sessionId}-${i}`, childId: child.id, skillId, sessionId, level: 3, seed: i, itemType: 'choice', response: { index: 0 }, source: 'app', contentVersion: 1, snapshot: { prompt: '', correct: '', given: '' }, correct: true, hinted: false, ms: 1000, scoreBefore: state.score, scoreAfter: state.score, kind: 'review', day: time.slice(0, 10), createdAt: time };
    await store.saveAnswer({ attempt, states: i === 2 ? [applyReview(state, 3, time).state] : [], session: { id: sessionId, childId: child.id, kind: 'review', skillId: null, startedAt: at(minute).toISOString(), endedAt: null, questions: i + 1, correct: i + 1, day: time.slice(0, 10), mixed: false } });
  }
}
// The child's history before the sheet: one skill mastered and reviewed once, one in progress with a miss.
async function history(store: Repo, child: Child): Promise<void> {
  await practise(store, child, MASTERED, Array.from({ length: 12 }, () => true), -3000);
  await review(store, child, MASTERED, -2000);
  await practise(store, child, PRACTISED, [true, true, false, true, true], -1000);
}
async function print(store: Repo, child: Child, request: SheetRequest = REQUEST): Promise<PrintedSheet> {
  const record = { ...printedSheetFor(child, request, await store.getSkillStates(child.id), 'Worksheet'), id: 'sheet-1' };
  await store.savePrintedSheet(record);
  return record;
}
async function mark(store: Repo, child: Child, wrong: 'all' | number[], minute: number): Promise<PrintedSheet> {
  const record = (await store.listPrintedSheets(child.id)).find((each) => each.id === 'sheet-1') as PrintedSheet;
  const sheet = built(record);
  const marking = markSheet({ child, printed: record, built: sheet, states: await store.getSkillStates(child.id), wrong: new Set(wrong === 'all' ? countedItems(sheet).map((item) => item.number) : wrong), at: at(minute) });
  await store.saveMarking(marking);
  return marking.sheet;
}
interface Record {
  states: SkillState[];
  attempts: Attempt[];
  sessions: Session[];
  awards: string[];
}
async function recordOf(store: Repo, child: Child): Promise<Record> {
  return {
    states: (await store.getSkillStates(child.id)).sort((a, b) => a.skillId.localeCompare(b.skillId)),
    attempts: await store.listAttempts(child.id, {}),
    sessions: await store.listSessions(child.id),
    awards: (await store.listAwards(child.id)).map((award) => award.awardId),
  };
}
// What matters in a skill state: everything but the time it was last written.
const core = (states: readonly SkillState[]): SkillState[] => states.map((state) => ({ ...state, updatedAt: '' }));
const repo = async (): Promise<Repo> => (await openRepo()).repo;

describe('the ids of paper answers', () => {
  it('the first marking keeps the ids it always had; a marking after an undo names its round', () => {
    expect(paperAttemptId('abc-1', 7, 0)).toBe('paper-abc-1-7');
    expect(paperAttemptId('abc-1', 7, 2)).toBe('paper-abc-1-7-r2');
    expect(paperRound('abc-1', 'paper-abc-1-7')).toBe(0);
    expect(paperRound('abc-1', 'paper-abc-1-7-r2')).toBe(2);
    // Another sheet whose id starts the same is not this sheet's.
    expect(paperRound('abc', 'paper-abc-1-7')).toBeNull();
    expect(paperRound('abc-1', 'some-other-id')).toBeNull();
  });
});

describe('undo marking: the child’s record is as if the sheet had never been marked', () => {
  it('skill states, answers, sessions and stickers are what they were; the sheet is not marked and has no photos', async () => {
    const kid = await setUp('1');
    const store = await repo();
    await history(store, kid);
    await store.addAward({ childId: kid.id, awardId: 'questions:25', earnedAt: at(-500).toISOString() });
    await print(store, kid);
    const before = await recordOf(store, kid);
    expect(before.states.find((state) => state.skillId === MASTERED)).toMatchObject({ score: 100, reviewBox: 1 });

    const marked = await mark(store, kid, 'all', 0);
    expect(marked).toMatchObject({ right: 0, counted: 10 });
    // A sticker the wrong marking earned: 1,000 answers is far more than the child has given.
    await store.addAward({ childId: kid.id, awardId: 'questions:1000', earnedAt: at(1).toISOString() });
    const during = await recordOf(store, kid);
    expect(during.attempts).toHaveLength(before.attempts.length + 10);
    expect(during.states.find((state) => state.skillId === MASTERED)).toMatchObject({ score: 85, masteredAt: null });
    expect(during.states.find((state) => state.skillId === FRESH)).toMatchObject({ attempts: 3 });

    const undone = await undoSheetMarking(store, kid, 'sheet-1', at(5));
    expect(undone).toMatchObject({ markedAt: null, wrong: [], right: 0, counted: 0, round: 1, photoPages: [], before: null });
    const after = await recordOf(store, kid);
    expect(after.attempts).toEqual(before.attempts);
    expect(after.sessions).toEqual(before.sessions);
    expect(before.awards).toContain('questions:25');
    expect(after.awards).toEqual(before.awards);
    // The skill never tried before is a state with nothing in it.
    expect(core(after.states.filter((state) => state.skillId !== FRESH))).toEqual(core(before.states));
    expect(after.states.find((state) => state.skillId === FRESH)).toMatchObject({ score: 0, bestScore: 0, attempts: 0, correct: 0, recent: [], masteredAt: null, lastPracticedAt: null, placedOut: false });
    expect((await store.listPrintedSheets(kid.id))[0]).toEqual(undone);
  });

  it('a sheet marked before the states were kept on it is put back from the answer log alone', async () => {
    const kid = await setUp('1');
    const store = await repo();
    await history(store, kid);
    await print(store, kid);
    const before = await recordOf(store, kid);
    const marked = await mark(store, kid, 'all', 0);
    // As a marking saved before Dec 4, 2026 left it: no copy of the states.
    await store.savePrintedSheet({ ...marked, before: null });

    await undoSheetMarking(store, kid, 'sheet-1', at(5));
    const after = await recordOf(store, kid);
    expect(after.attempts).toEqual(before.attempts);
    expect(after.sessions).toEqual(before.sessions);
    // Score, best score, streak, counts, last ten, mastery and its date, review box and date, last practised: all of it.
    expect(core(after.states.filter((state) => state.skillId !== FRESH))).toEqual(core(before.states));
    expect(after.states.find((state) => state.skillId === FRESH)).toMatchObject({ score: 0, attempts: 0, masteredAt: null, lastPracticedAt: null });
  });

  it('what the child did after the marking stays: it is applied again on the state from before', async () => {
    const kid = await setUp('1');
    const store = await repo();
    await history(store, kid);
    await print(store, kid);
    const before = (await recordOf(store, kid)).states.find((state) => state.skillId === PRACTISED) as SkillState;
    await mark(store, kid, 'all', 0);
    await practise(store, kid, PRACTISED, [true, false, true], 10);
    const low = (await recordOf(store, kid)).states.find((state) => state.skillId === PRACTISED) as SkillState;

    await undoSheetMarking(store, kid, 'sheet-1', at(30));
    // The same three answers, given to the state the marking never touched.
    let expected = before;
    for (const [i, correct] of [true, false, true].entries()) expected = applyPractice(expected, correct, kid.settings.gentleScoring, new Date(at(10).getTime() + i * 1000).toISOString(), false, false).state;
    const after = (await recordOf(store, kid)).states.find((state) => state.skillId === PRACTISED) as SkillState;
    expect(core([after])).toEqual(core([expected]));
    expect(after.score).toBeGreaterThan(low.score);
    expect(after.attempts).toBe(before.attempts + 3);
  });

  it('the sheet can be marked again, its new answers never meeting the old ones, and undone again', async () => {
    const kid = await setUp('1');
    const store = await repo();
    await history(store, kid);
    await print(store, kid);
    const before = await recordOf(store, kid);
    await mark(store, kid, 'all', 0);
    const first = (await store.listAttempts(kid.id, {})).filter((attempt) => attempt.source === 'paper').map((attempt) => attempt.id);
    await undoSheetMarking(store, kid, 'sheet-1', at(5));

    // Marked again on a device whose clock is behind the undo: still after it.
    const again = await mark(store, kid, [], 2);
    expect(again).toMatchObject({ right: 10, counted: 10, round: 1 });
    expect(Date.parse(again.markedAt ?? '')).toBeGreaterThan(at(5).getTime());
    const second = (await store.listAttempts(kid.id, {})).filter((attempt) => attempt.source === 'paper');
    expect(second).toHaveLength(10);
    expect(second.every((attempt) => attempt.correct && !first.includes(attempt.id) && paperRound('sheet-1', attempt.id) === 1)).toBe(true);
    expect((await recordOf(store, kid)).states.find((state) => state.skillId === MASTERED)).toMatchObject({ score: 100, reviewBox: 2 });
    await expect(store.saveMarking(markSheet({ child: kid, printed: again, built: built(again), states: [], wrong: new Set(), at: at(9) }))).rejects.toThrow(/already marked/);

    const undone = await undoSheetMarking(store, kid, 'sheet-1', at(20));
    expect(undone.round).toBe(2);
    const after = await recordOf(store, kid);
    expect(after.attempts).toEqual(before.attempts);
    expect(after.sessions).toEqual(before.sessions);
    expect(core(after.states.filter((state) => state.skillId !== FRESH))).toEqual(core(before.states));
    await expect(undoSheetMarking(store, kid, 'sheet-1', at(21))).rejects.toThrow(/no marking to undo/);
  });
});

describe('undo marking on other devices', () => {
  interface Device {
    repo: Repo;
    run: () => Promise<unknown>;
  }
  function device(api: FakeDataApi): Device {
    const backend = trackedBackend(memoryBackend());
    const store = makeRepo(backend);
    const sync = makeSyncer(store, backend, api);
    return { repo: store, run: () => sync.run() };
  }
  // Two devices that both hold the marked sheet, as the owner's iPad and phone did.
  async function bothMarked(): Promise<{ kid: Child; a: Device; b: Device; api: FakeDataApi; before: Record }> {
    const kid = await setUp('1');
    const api = fakeDataApi();
    const a = device(api);
    const b = device(api);
    await a.repo.saveChild(kid);
    await history(a.repo, kid);
    await print(a.repo, kid);
    const before = await recordOf(a.repo, kid);
    await mark(a.repo, kid, 'all', 0);
    await a.run();
    await b.run();
    expect((await recordOf(b.repo, kid)).attempts).toHaveLength(before.attempts.length + 10);
    return { kid, a, b, api, before };
  }
  const paperOnServer = (api: FakeDataApi): string[] => api.rows().filter((row) => row.store === 'attempts' && row.key.startsWith('paper-')).map((row) => row.key);

  it('the undo wins over a device that still has the sheet marked, and nothing comes back', async () => {
    const { kid, a, b, api, before } = await bothMarked();
    await undoSheetMarking(a.repo, kid, 'sheet-1', at(5));
    // The device that undid it meets the server's marked copy first: it stays undone.
    await a.run();
    expect(paperOnServer(api)).toEqual([]);
    expect((await a.repo.listPrintedSheets(kid.id))[0]).toMatchObject({ markedAt: null, round: 1 });

    await b.run();
    const onB = await recordOf(b.repo, kid);
    expect((await b.repo.listPrintedSheets(kid.id))[0]).toMatchObject({ markedAt: null, round: 1 });
    expect(onB.attempts).toEqual(before.attempts);
    expect(onB.sessions).toEqual(before.sessions);
    expect(onB.states).toEqual((await recordOf(a.repo, kid)).states);
    expect(core(onB.states.filter((state) => state.skillId !== FRESH))).toEqual(core(before.states));

    // Round and round again: the marked copy never returns from either side.
    await b.run();
    await a.run();
    await b.run();
    expect(paperOnServer(api)).toEqual([]);
    expect((await recordOf(a.repo, kid)).attempts).toEqual(before.attempts);
    expect((await recordOf(a.repo, kid)).states).toEqual(onB.states);
    expect(api.rows().find((row) => row.store === 'printedSheets')?.value).toMatchObject({ markedAt: null, round: 1 });
  });

  it('a device that learns of the undo before the put-back states arrive builds them itself', async () => {
    const { kid, a, b, api, before } = await bothMarked();
    const undone = await undoSheetMarking(a.repo, kid, 'sheet-1', at(5));
    // Only the sheet has reached the server; the answers and states there are still the marked ones.
    api.put({ store: 'printedSheets', key: 'sheet-1', value: undone });
    await b.run();
    const onB = await recordOf(b.repo, kid);
    expect(onB.attempts).toEqual(before.attempts);
    expect(onB.sessions).toEqual(before.sessions);
    expect(core(onB.states.filter((state) => state.skillId !== FRESH))).toEqual(core(before.states));
    // And it took the marking off the server too.
    expect(paperOnServer(api)).toEqual([]);
    await a.run();
    expect(core((await recordOf(a.repo, kid)).states)).toEqual(core(onB.states));
  });

  it('marked again after the undo: the other device ends with the new answers only', async () => {
    const { kid, a, b, before } = await bothMarked();
    await undoSheetMarking(a.repo, kid, 'sheet-1', at(5));
    await mark(a.repo, kid, [], 8);
    await a.run();
    await b.run();
    const onB = await recordOf(b.repo, kid);
    const paper = onB.attempts.filter((attempt) => attempt.source === 'paper');
    expect(paper).toHaveLength(10);
    expect(paper.every((attempt) => attempt.correct && paperRound('sheet-1', attempt.id) === 1)).toBe(true);
    expect(onB.attempts).toHaveLength(before.attempts.length + 10);
    expect((await b.repo.listPrintedSheets(kid.id))[0]).toMatchObject({ right: 10, counted: 10, round: 1 });
    expect(onB.states).toEqual((await recordOf(a.repo, kid)).states);
  });

  it('the merge rule: an undo beats the marked copy it undid, and a marking after it beats the undo', () => {
    const kid = { id: 'kid', grade: '1' } as Child;
    const plain = printedSheetFor(kid, REQUEST, [], 'Worksheet');
    const marked: PrintedSheet = { ...plain, markedAt: at(0).toISOString(), updatedAt: at(0).toISOString(), right: 3, counted: 10 };
    const undone: PrintedSheet = { ...plain, round: 1, updatedAt: at(5).toISOString(), undo: { at: at(5).toISOString(), markedAt: at(0).toISOString(), states: [], sessions: [], awards: [], since: {} } };
    const again: PrintedSheet = { ...undone, markedAt: at(8).toISOString(), updatedAt: at(8).toISOString(), right: 10, counted: 10 };
    expect(mergePrintedSheet(marked, undone)).toBe(undone);
    expect(mergePrintedSheet(undone, marked)).toBe(undone);
    expect(mergePrintedSheet(undone, again)).toBe(again);
    expect(mergePrintedSheet(again, marked)).toBe(again);
    // Same round: a marked copy still beats an unmarked one.
    expect(mergePrintedSheet(plain, marked)).toBe(marked);
  });
});

describe('undo marking on the screens', () => {
  it('a marked sheet’s page asks first, then goes back to not marked and can be marked again by tapping', async () => {
    const kid = await setUp('1');
    const store = await repo();
    await history(store, kid);
    await print(store, kid);
    const before = await recordOf(store, kid);
    await mark(store, kid, 'all', 0);
    const user = openApp(`/parent/worksheets/${kid.id}/mark/sheet-1`);
    const marking = await screen.findByRole('region', { name: 'Marking' });
    expect(await within(marking).findByText(/Marked: 0 of 10 right/)).toBeTruthy();
    expect(within(marking).queryByRole('button', { name: /Save marks/ })).toBeNull();

    await user.click(within(marking).getByRole('button', { name: 'Undo marking' }));
    const ask = within(marking).getByRole('group', { name: 'Undo marking' });
    expect(ask.textContent).toContain(`Remove this sheet’s marks from ${kid.name}’s record?`);
    // "Keep the marks" changes nothing.
    await user.click(within(ask).getByRole('button', { name: /Keep the marks/ }));
    expect((await store.listPrintedSheets(kid.id))[0]?.markedAt).not.toBeNull();
    await user.click(within(marking).getByRole('button', { name: 'Undo marking' }));
    await user.click(within(marking).getByRole('button', { name: /Yes, undo marking/ }));

    const save = await within(marking).findByRole('button', { name: /Save marks/ });
    expect(within(marking).queryByText(/Marked: 0 of 10/)).toBeNull();
    expect(within(marking).getByRole('button', { name: /Mark from a photo/ })).toBeTruthy();
    expect((await recordOf(store, kid)).attempts).toEqual(before.attempts);
    // Every switch is back to right; saving marks it 10 of 10.
    expect(within(marking).getAllByRole('switch').every((each) => each.getAttribute('aria-checked') !== 'true' && !(each as HTMLInputElement).checked)).toBe(true);
    await user.click(save);
    expect(await within(marking).findByText(/Marked: 10 of 10 right/)).toBeTruthy();
    expect((await store.listPrintedSheets(kid.id))[0]).toMatchObject({ right: 10, round: 1 });
  });

  it('Printed sheets has Undo marking on a marked sheet, with the same question', async () => {
    const kid = await setUp('1');
    const store = await repo();
    await history(store, kid);
    await print(store, kid);
    await mark(store, kid, 'all', 0);
    const user = openApp(`/parent/worksheets/${kid.id}`);
    await user.click(await screen.findByRole('button', { name: /Earlier sheets/ }));
    const row = await waitFor(() => {
      const found = document.querySelector<HTMLElement>('[data-printed-sheet="sheet-1"]');
      if (!found) throw new Error('no row yet');
      return found;
    });
    expect(row.textContent).toContain('Marked: 0 of 10');
    await user.click(within(row).getByRole('button', { name: 'Undo marking' }));
    expect(within(row).getByRole('group', { name: 'Undo marking' }).textContent).toContain(`from ${kid.name}’s record?`);
    await user.click(within(row).getByRole('button', { name: /Yes, undo marking/ }));
    await waitFor(() => expect(document.querySelector('[data-printed-sheet="sheet-1"]')?.textContent).toContain('Not marked yet'));
    expect((await store.listPrintedSheets(kid.id))[0]).toMatchObject({ markedAt: null, round: 1 });
  });
});
