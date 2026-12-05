import { act, renderHook, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { CHECK_IN_SUBJECTS, SUBJECT_NAME, checkInToday, diagnosticLadders, growthStates, hasWalk, hindiCheckIn, isFirstVisit, latestPlacements, startFromBeginning, walkGrade } from '../../src/app/checkIn';
import { loadChildDay } from '../../src/app/childDay';
import { useAppStore } from '../../src/app/store';
import { useDiagnostic } from '../../src/app/useDiagnostic';
import { HINDI_LADDERS } from '../../src/content/hindiLevels';
import type { Ladder } from '../../src/content/ladders';
import { LADDERS } from '../../src/content/ladders';
import { ladderCap, newProgress, nextStep, placementsOf, shouldWalk, sittingCap, startSkill } from '../../src/engine/diagnostic';
import type { Question, Response } from '../../src/engine/types';
import { CATALOGUE } from '../../src/content/catalogue';
import { aksharas, parts } from '../../src/hindi/text';
import { advanceClock, localDay } from '../../src/lib/clock';
import { recentErrors } from '../../src/lib/errorLog';
import { openRepo } from '../../src/storage/index';
import type { Child, DiagnosticProgress, Grade } from '../../src/storage/schema';
import { defaultSettings, withHindi } from '../../src/storage/schema';
import { NOW, openApp, setUp } from './practiceHelpers';

vi.mock('../../src/audio/speech', async (original) => ({ ...(await original<typeof import('../../src/audio/speech')>()), speak: async () => true, stop: () => undefined, isSpeechAvailable: () => true }));
vi.mock('../../src/audio/sfx', async (original) => ({ ...(await original<typeof import('../../src/audio/sfx')>()), playSfx: () => undefined, unlockAudio: async () => undefined }));

// The Hindi check-in (plan section 22): the structure. Hindi's two tracks are two ladders, placed separately, walked
// with the same engine as the school check-in but from the first skill whatever the child's school grade. It is
// offered on the Hindi page to a child with Hindi on who has no Hindi check-in record; "Start from the beginning"
// saves a record without walking.

const repo = async () => (await openRepo()).repo;
// The ear track as built so far, in ladder order: fifteen skills at level 1, then eleven at level 2.
const EAR = [...Array.from({ length: 15 }, (_, i) => `H-1E${i + 1}`), ...Array.from({ length: 11 }, (_, i) => `H-2E${i + 1}`)];
// The letters track, in ladder order, and what the check-in walks of it: tracing is never asked (a finished tracing
// is always right), so it is never placed past either.
const LETTERS = CATALOGUE.filter((skill) => skill.hindi?.track === 'letters').map((skill) => skill.id);
const LETTERS_WALKED = LETTERS.filter((id) => id !== 'H-2L4');

// The right answer to any question the Hindi check-in can ask.
function rightResponse(question: Question): Response | null {
  if (question.type === 'choice') return { index: question.answerIndex };
  if (question.type === 'match') return { pairs: question.answerPairs };
  if (question.type === 'aksharaTiles') return { tiles: aksharas(question.answer) };
  if (question.type === 'matraBuilder') return { tiles: [parts(question.answer).consonants.join(''), parts(question.answer).matra ?? ''] };
  return null;
}
const hindiOn = (grade: Grade = 'K'): Partial<Child['settings']> => ({ ...withHindi(defaultSettings(grade), true), homeView: 'list', preReader: false });
const kid = (hindi: boolean, grade: Grade = 'K'): Pick<Child, 'grade' | 'settings'> => ({ grade, settings: withHindi(defaultSettings(grade), hindi) });
const TODAY = '2026-03-09';
const progressOf = (change: Partial<DiagnosticProgress>): DiagnosticProgress => ({ ...newProgress('kid-1', 'hindi', NOW.toISOString()), ...change });
// The ladders with one track or the other emptied, or cut short: what the code must cope with as Hindi is built.
const withHindiLadders = (ear: string[], letters: string[]): Ladder[] => LADDERS.map((ladder) => (ladder.id === HINDI_LADDERS.ear ? { ...ladder, skillIds: ear } : ladder.id === HINDI_LADDERS.letters ? { ...ladder, skillIds: letters } : ladder));

describe('Hindi\'s ladders', () => {
  it('are one for each track, after every other ladder, each with its track\'s skills in order', () => {
    const hindi = LADDERS.filter((ladder) => ladder.subject === 'hindi');
    expect(hindi.map((ladder) => ladder.id)).toEqual(['hindi-ear', 'hindi-letters']);
    expect(LADDERS.slice(-2)).toEqual(hindi);
    expect(hindi[0]?.skillIds).toEqual(EAR);
    expect(hindi[1]?.skillIds).toEqual(LETTERS);
    expect(LETTERS.length).toBe(10);
  });

  it('the check-in leaves out a ladder with no built skill, so an empty track is never placed', () => {
    const ladders = diagnosticLadders('hindi');
    expect(ladders.map((ladder) => ladder.id)).toEqual(['hindi-ear', 'hindi-letters']);
    expect(ladders[0]?.skills.map((skill) => skill.id)).toEqual(EAR);
    // The tracing skill is left off the walk: it cannot tell what a child knows.
    expect(ladders[1]?.skills.map((skill) => skill.id)).toEqual(LETTERS_WALKED);
    // A track with nothing built is left out.
    expect(diagnosticLadders('hindi', undefined, withHindiLadders(EAR, [])).map((ladder) => ladder.id)).toEqual(['hindi-ear']);
    // With nothing built at all, there is nothing to walk and nothing is offered.
    const none = withHindiLadders([], []);
    expect(diagnosticLadders('hindi', undefined, none)).toEqual([]);
    expect(hasWalk('hindi', 'K', none)).toBe(false);
    expect(hindiCheckIn(kid(true), null, TODAY, none)).toBe('none');
    // A track with one skill is not worth a walk.
    const one = withHindiLadders(['H-1E1'], []);
    expect(hasWalk('hindi', 'K', one)).toBe(false);
    expect(hindiCheckIn(kid(true), null, TODAY, one)).toBe('none');
    // Skills that are not built are left off a ladder.
    expect(diagnosticLadders('hindi', undefined, withHindiLadders(['H-1E1', 'H-9X9', 'H-1E2'], ['H-2L1']))[0]?.skills.map((skill) => skill.id)).toEqual(['H-1E1', 'H-1E2']);
  });

  it('are walked from the first skill whatever the school grade, each track by itself', () => {
    for (const grade of ['PK', 'K', '1', '3', '5'] as Grade[]) {
      expect(walkGrade('hindi', grade)).toBe('PK');
      expect(walkGrade('math', grade)).toBe(grade);
      expect(hasWalk('hindi', grade), grade).toBe(true);
      const [ear] = diagnosticLadders('hindi', grade);
      if (!ear) throw new Error('no ear ladder');
      expect(shouldWalk(ear, walkGrade('hindi', grade))).toBe(true);
      expect(startSkill(ear, walkGrade('hindi', grade))).toBe('H-1E1');
      expect(nextStep(newProgress('kid-1', 'hindi', NOW.toISOString()), [ear], walkGrade('hindi', grade), { asked: 0, elapsedMs: 0 })).toMatchObject({ kind: 'ask', ladderId: 'hindi-ear', skillId: 'H-1E1' });
    }
    // Two tracks with skills are two walks, placed apart: a child can be far along by ear and at the start of letters.
    const both = diagnosticLadders('hindi', 'K', withHindiLadders(EAR, ['H-1E3', 'H-1E2']));
    expect(both.map((ladder) => ladder.id)).toEqual(['hindi-ear', 'hindi-letters']);
    const done = { currentSkillId: null, right: 0, wrong: 0, asked: 4, done: true };
    const placed = placementsOf({ ...newProgress('kid-1', 'hindi', NOW.toISOString()), ladders: { 'hindi-ear': { ...done, passed: ['H-1E1', 'H-1E2'], failed: ['H-1E3'] }, 'hindi-letters': { ...done, passed: [], failed: ['H-1E3'] } } }, both, 'PK');
    expect(placed.map((each) => [each.ladderId, each.walked, each.placementSkillId])).toEqual([['hindi-ear', true, 'H-1E3'], ['hindi-letters', true, 'H-1E3']]);
  });

  it('are never part of the school check-in, its turns, or its catalogue growth', () => {
    expect(CHECK_IN_SUBJECTS).toEqual(['math', 'ela']);
    expect(SUBJECT_NAME.hindi).toBe('Hindi');
    for (const subject of CHECK_IN_SUBJECTS) for (const ladder of diagnosticLadders(subject)) expect(ladder.skills.some((skill) => skill.id.startsWith('H-'))).toBe(false);
    expect(isFirstVisit('K', { math: null, ela: null })).toBe(true);
    expect(checkInToday('K', { math: null, ela: null }, TODAY)).toBe('math');
    // A saved Hindi placement places nothing out when the catalogue grows: Hindi's levels are not school grades.
    const child: Child = { id: 'kid-1', name: 'Robin', avatar: '🐢', ...kid(true), resetAt: null, levelWeeks: [], storiesRead: [], stickersPlaced: [], hindiDefaulted: true, createdAt: NOW.toISOString(), updatedAt: NOW.toISOString(), deletedAt: null };
    const result = { id: 'r1', childId: 'kid-1', subject: 'hindi' as const, ladderId: 'hindi-ear', placementSkillId: 'H-1E3', estimateGrade: null, estimateFraction: null, takenAt: NOW.toISOString() };
    expect(growthStates(child, [result], [], NOW.toISOString())).toEqual([]);
  });
});

describe('what the Hindi page offers', () => {
  it('the check-in to a child with Hindi on and no record; nothing to a child with Hindi off', () => {
    expect(hindiCheckIn(kid(true), null, TODAY)).toBe('new');
    expect(hindiCheckIn(kid(false), null, TODAY)).toBe('none');
    expect(hindiCheckIn(kid(true, '3'), null, TODAY)).toBe('new');
  });

  it('to carry on one that was begun, at most one sitting a day; nothing once it is finished', () => {
    expect(hindiCheckIn(kid(true), progressOf({}), TODAY)).toBe('unfinished');
    expect(hindiCheckIn(kid(true), progressOf({ sittings: 1, lastSittingDay: TODAY }), TODAY)).toBe('none');
    expect(hindiCheckIn(kid(true), progressOf({ sittings: 1, lastSittingDay: '2026-03-08' }), TODAY)).toBe('unfinished');
    expect(hindiCheckIn(kid(true), progressOf({ done: true }), TODAY)).toBe('none');
    expect(hindiCheckIn(kid(false), progressOf({}), TODAY)).toBe('none');
  });

  it('"Start from the beginning" is a finished record with no placement, and keeps what a begun check-in settled', () => {
    const fresh = startFromBeginning('kid-1', null, NOW.toISOString());
    expect(fresh).toEqual({ childId: 'kid-1', subject: 'hindi', ladders: {}, sittings: 0, done: true, lastSittingDay: '', updatedAt: NOW.toISOString() });
    const walk = { currentSkillId: null, right: 0, wrong: 0, passed: ['H-1E1'], failed: ['H-1E2'], asked: 4, done: true };
    const begun = progressOf({ ladders: { 'hindi-ear': walk }, sittings: 1, lastSittingDay: '2026-03-08' });
    expect(startFromBeginning('kid-1', begun, NOW.toISOString())).toEqual({ ...begun, done: true });
    expect(hindiCheckIn(kid(true), fresh, TODAY)).toBe('none');
  });
});

// Runs one sitting of the Hindi check-in through the hook, answering right only where `knows` says so.
async function sitting(child: Child, knows: (skillId: string) => boolean): Promise<{ asked: string[]; end: string }> {
  const { result, unmount } = renderHook(() => useDiagnostic(child, 'hindi'));
  const asked: string[] = [];
  for (;;) {
    await waitFor(() => expect(['asking', 'sittingOver', 'done', 'failed']).toContain(result.current.phase));
    if (result.current.phase !== 'asking') break;
    const question = result.current.question as Question;
    asked.push(question.skillId);
    advanceClock(4000);
    const right = rightResponse(question);
    if (knows(question.skillId) && right !== null) {
      act(() => result.current.setResponse(right));
      act(() => result.current.submit());
    } else {
      act(() => result.current.dontKnow());
    }
    await waitFor(() => expect(result.current.question === question && result.current.phase === 'asking').toBe(false));
  }
  const end = result.current.phase;
  unmount();
  return { asked, end };
}

describe('walking the Hindi check-in', () => {
  it('a child who knows the first words by ear is placed after them, and nothing moves a score', async () => {
    const child = await setUp('3', hindiOn('3'));
    const { asked, end } = await sitting(child, (id) => id === 'H-1E1' || id === 'H-1E2');
    expect(end).toBe('done');
    // It starts at the first skill, though the child is in grade 3.
    expect(asked[0]).toBe('H-1E1');
    // It jumps ahead from a pass and comes back after a miss: only the first three ear skills are ever asked.
    // The letters track is walked too: this child knows no letters, so it stops at the first letters skill.
    expect(new Set(asked)).toEqual(new Set([...EAR.slice(0, 3), 'H-2L1']));
    const store = await repo();
    expect(await store.getDiagnosticProgress('kid-1', 'hindi')).toMatchObject({ done: true, sittings: 1, lastSittingDay: localDay(NOW) });
    const results = (await store.listDiagnostics('kid-1')).filter((result) => result.subject === 'hindi');
    expect(results.map((result) => [result.ladderId, result.placementSkillId]).sort()).toEqual([
      ['hindi-ear', 'H-1E3'],
      ['hindi-letters', 'H-2L1'],
    ]);
    // The two skills below the placement are placed out at 80; the placement itself has no state.
    const states = (await store.getSkillStates('kid-1')).filter((state) => state.skillId.startsWith('H-'));
    expect(states.map((state) => state.skillId).sort()).toEqual(['H-1E1', 'H-1E2']);
    for (const state of states) expect(state).toMatchObject({ score: 80, placedOut: true, attempts: 0, masteredAt: null });
    const attempts = (await store.listAttempts('kid-1', {})).filter((attempt) => attempt.skillId.startsWith('H-'));
    expect(attempts).toHaveLength(asked.length);
    for (const attempt of attempts) {
      expect(attempt.kind).toBe('diagnostic');
      expect(attempt.scoreAfter).toBe(attempt.scoreBefore);
    }
    // Today's Hindi part is the placement skill: its lesson day, as the plan's new Hindi skill (nothing is in progress
    // yet to mix; the owner's choice, Dec 5, 2026).
    const day = await loadChildDay(child);
    expect(day.plan.find((part) => part.kind === 'new' && part.hindi === true)).toMatchObject({ skillId: 'H-1E3' });
    expect(recentErrors()).toEqual([]);
  });

  it('a child who knows none of it is placed at the first skill of each track, after two misses on it', async () => {
    const child = await setUp('K', hindiOn());
    const { asked, end } = await sitting(child, () => false);
    expect(end).toBe('done');
    expect(asked).toEqual(['H-1E1', 'H-1E1', 'H-2L1', 'H-2L1']);
    const results = (await (await repo()).listDiagnostics('kid-1')).filter((result) => result.subject === 'hindi');
    expect(results.map((result) => [result.ladderId, result.placementSkillId]).sort()).toEqual([
      ['hindi-ear', 'H-1E1'],
      ['hindi-letters', 'H-2L1'],
    ]);
    expect((await (await repo()).getSkillStates('kid-1')).filter((state) => state.skillId.startsWith('H-'))).toEqual([]);
  });

  it('a child who passes everything built so far is not marked as past the levels still to come', async () => {
    const child = await setUp('1', hindiOn('1'));
    // Two tracks are more than one sitting holds: the ear walk uses its eight questions, the letters walk begins,
    // and the sitting stops at its cap (Hindi is walked with the pre-K caps, whatever the school grade).
    const first = await sitting(child, () => true);
    expect(first.end).toBe('sittingOver');
    expect(first.asked).toHaveLength(sittingCap('PK'));
    expect(first.asked.filter((id) => EAR.includes(id))).toHaveLength(ladderCap('PK'));
    const store = await repo();
    expect(await store.getDiagnosticProgress('kid-1', 'hindi')).toMatchObject({ done: false, sittings: 1, lastSittingDay: localDay(NOW) });
    // The next day it carries on with the letters track and finishes.
    advanceClock(24 * 60 * 60 * 1000);
    const second = await sitting(child, () => true);
    expect(second.end).toBe('done');
    expect(second.asked.length).toBeGreaterThan(0);
    expect(second.asked.every((id) => LETTERS_WALKED.includes(id))).toBe(true);
    expect([...first.asked, ...second.asked]).not.toContain('H-2L4');
    // The ear walk climbs in jumps and stops at its question cap, so a child who gets every one right is placed just
    // above the highest skill passed: the first skill of level 2, never past the end of the track. The letters walk
    // reaches its last skill, and no "passed it all" placement is saved for a Hindi track: the levels above are not
    // built yet.
    const results = (await store.listDiagnostics('kid-1')).filter((result) => result.subject === 'hindi');
    expect(results.map((result) => [result.ladderId, result.placementSkillId])).toEqual([['hindi-ear', 'H-2E1']]);
    expect(results.every((result) => result.placementSkillId !== null)).toBe(true);
    expect(latestPlacements(results)).toEqual({ 'hindi-ear': 'H-2E1' });
    // What was passed is still placed out: every ear skill of level 1, and every letters skill the check-in walks
    // (tracing is never asked, so it is never placed past).
    const states = (await store.getSkillStates('kid-1')).filter((state) => state.skillId.startsWith('H-'));
    expect(states.map((state) => state.skillId).sort()).toEqual([...EAR.slice(0, 15), ...LETTERS_WALKED].sort());
    for (const state of states) expect(state).toMatchObject({ score: 80, placedOut: true });
    expect(await store.getDiagnosticProgress('kid-1', 'hindi')).toMatchObject({ done: true, sittings: 2 });
  });
});

describe('the Hindi page and the check-in screen', () => {
  const offer = (): Element | null => document.querySelector('[data-hindi-check-in]');

  it('offers the check-in to a child with Hindi on and no record, and "Start from the beginning" saves one without a question', async () => {
    const child = await setUp('K', hindiOn());
    useAppStore.getState().setChild(child);
    const user = openApp('/subject/hindi');
    await screen.findByRole('heading', { name: /^Hindi$/ });
    await waitFor(() => expect(offer()?.getAttribute('data-hindi-check-in')).toBe('new'));
    expect(screen.getByRole('button', { name: 'Start the check-in' })).toBeTruthy();
    expect(await (await repo()).getDiagnosticProgress('kid-1', 'hindi')).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Start from the beginning' }));
    await waitFor(() => expect(offer()).toBeNull());
    expect(await (await repo()).getDiagnosticProgress('kid-1', 'hindi')).toMatchObject({ subject: 'hindi', done: true, sittings: 0, ladders: {} });
    expect((await (await repo()).listDiagnostics('kid-1')).filter((result) => result.subject === 'hindi')).toEqual([]);
    expect((await (await repo()).listAttempts('kid-1', {})).length).toBe(0);
    // The skills are all still there to practise, from the first.
    expect([...document.querySelectorAll('[data-skill]')].map((tile) => tile.getAttribute('data-skill'))).toEqual([...EAR, ...LETTERS]);
    expect(recentErrors()).toEqual([]);
  });

  it('does not offer it again once there is a finished record', async () => {
    const child = await setUp('K', hindiOn());
    await (await repo()).saveDiagnosticProgress(startFromBeginning(child.id, null, NOW.toISOString()));
    useAppStore.getState().setChild(child);
    openApp('/subject/hindi');
    await screen.findByRole('heading', { name: /^Hindi$/ });
    await waitFor(() => expect(document.querySelectorAll('[data-skill]').length).toBe(EAR.length + LETTERS.length));
    expect(offer()).toBeNull();
  });

  it('"Start the check-in" opens the Hindi check-in, which asks a Hindi question', async () => {
    const child = await setUp('K', hindiOn());
    useAppStore.getState().setChild(child);
    const user = openApp('/subject/hindi');
    await user.click(await screen.findByRole('button', { name: 'Start the check-in' }));
    await screen.findByRole('heading', { name: /Check-in: Hindi/ });
    const question = await screen.findByRole('region', { name: 'Question' });
    expect(question.getAttribute('data-mode')).toBe('listen');
    await waitFor(async () => expect(await (await repo()).getDiagnosticProgress('kid-1', 'hindi')).toMatchObject({ done: false }));
  });

  it('the Hindi check-in never opens for a child with Hindi off: the address falls back to Math', async () => {
    const child = await setUp('K', { homeView: 'list', preReader: false }, { checkIn: 'new' });
    useAppStore.getState().setChild(child);
    openApp('/diagnostic?subject=hindi');
    await screen.findByRole('heading', { name: /Check-in: Math/ });
    expect(await (await repo()).getDiagnosticProgress('kid-1', 'hindi')).toBeNull();
  });
});
