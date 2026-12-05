import { screen, waitFor } from '@testing-library/react';
import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { loadChildDay } from '../../src/app/childDay';
import { markSheet } from '../../src/app/paperMarking';
import { planSheetRequest, printedPlanFor, requestSkills } from '../../src/app/planSheet';
import { useAppStore } from '../../src/app/store';
import type { SheetRequest } from '../../src/app/worksheet';
import { buildSheet } from '../../src/app/worksheet';
import { advanceClock, nowIso } from '../../src/lib/clock';
import { openRepo } from '../../src/storage/index';
import type { Child, PrintedSheet } from '../../src/storage/schema';
import { defaultSettings, newSkillState, withHindi } from '../../src/storage/schema';
import { NOW, gotIt, openApp, setUp } from './practiceHelpers';
import before from './sheetsBeforeHindiMix.json';

vi.mock('../../src/audio/speech', async (original) => ({
  ...(await original<typeof import('../../src/audio/speech')>()),
  speak: async () => true,
  stop: () => undefined,
}));
vi.mock('../../src/audio/sfx', async (original) => ({
  ...(await original<typeof import('../../src/audio/sfx')>()),
  playSfx: () => undefined,
  unlockAudio: async () => undefined,
}));

// Hindi practice as a mix (the owner's choice, Dec 5, 2026), end to end: one run across the plan's Hindi skills, the
// plan printed with a section for each, and marking that credits each answer to its own skill.

const YESTERDAY = new Date(NOW.getTime() - 86_400_000).toISOString();
const repo = async () => (await openRepo()).repo;
// A child with Hindi only in the plan (so the run is the plan's first part) and these Hindi skills in progress since yesterday.
async function hindiChild(skillIds: string[]): Promise<Child> {
  const child = await setUp('K', { ...withHindi(defaultSettings('K'), true), planPractice: ['hindi'], planMixed: false, homeView: 'list', preReader: false });
  const store = await repo();
  for (const skillId of skillIds) await store.saveSkillState({ ...newSkillState(child.id, skillId, YESTERDAY), attempts: 6, correct: 3, score: 30, bestScore: 30, lastPracticedAt: YESTERDAY });
  return child;
}

describe('the Hindi practice run', () => {
  it('asks the 10 across the mix, 4, 3 and 3, never one skill twice running, each answer practice on its own skill; the part is then done', async () => {
    const child = await hindiChild(['H-1E1', 'H-1E2', 'H-1E3']);
    useAppStore.getState().setChild(child);
    const day = await loadChildDay(child);
    const part = day.plan.find((each) => each.kind === 'keepGoing' && each.subject === 'hindi');
    expect(part).toMatchObject({ mix: [{ skillId: 'H-1E1', share: 4 }, { skillId: 'H-1E2', share: 3 }, { skillId: 'H-1E3', share: 3 }] });
    const user = openApp('/hindi-practice?run=10');
    const names: string[] = [];
    for (let turn = 0; turn < 12; turn += 1) {
      await screen.findByRole('region', { name: 'Question' });
      names.push(document.querySelector('h1')?.textContent ?? '');
      // No skips in Hindi practice.
      expect(document.querySelector('[data-skips-left]')).toBeNull();
      const options = document.querySelectorAll('[data-option]');
      await user.click(options[0] as Element);
      advanceClock(1000);
      await user.click(screen.getByRole('button', { name: /Submit/ }));
      await waitFor(() => expect(document.querySelector('[data-phase="saving"]')).toBeNull());
      if (await screen.findByRole('region', { name: 'Explanation' }, { timeout: 300 }).then(() => true, () => false)) await gotIt(user);
      if (document.querySelector('[data-card="hindi-practice-done"]')) break;
    }
    await screen.findByText('Hindi practice done');
    expect(names).toHaveLength(10);
    expect(names.every((name) => name.startsWith('Hindi practice: '))).toBe(true);
    for (let i = 1; i < names.length; i += 1) expect(names[i]).not.toBe(names[i - 1]);
    const store = await repo();
    const attempts = await store.listAttempts(child.id, {});
    expect(attempts.every((attempt) => attempt.kind === 'practice')).toBe(true);
    const count = (skillId: string): number => attempts.filter((attempt) => attempt.skillId === skillId).length;
    expect([count('H-1E1'), count('H-1E2'), count('H-1E3')]).toEqual([4, 3, 3]);
    // Each skill's own score moved: its answers are on its own state.
    for (const skillId of ['H-1E1', 'H-1E2', 'H-1E3']) expect((await store.getSkillStates(child.id)).find((state) => state.skillId === skillId)?.attempts).toBe(6 + count(skillId));
    // Not a Mixed bag: the answers count for the plan's Hindi part, which is now done.
    const after = await loadChildDay(child);
    expect(after.plan.find((each) => each.kind === 'keepGoing' && each.subject === 'hindi')).toMatchObject({ answered: 10, done: true });
    // The run of today's plan goes on to the next part.
    await user.click(screen.getByRole('button', { name: /All done|Next one/ }));
  }, 120_000);

  it('a mix of one skill opens that skill\'s own practice, as Hindi practice always did', async () => {
    const child = await hindiChild(['H-1E1']);
    const day = await loadChildDay(child);
    const part = day.plan.find((each) => each.kind === 'keepGoing' && each.subject === 'hindi');
    expect(part).toMatchObject({ skillId: 'H-1E1', mix: [{ skillId: 'H-1E1', share: 10 }] });
    expect(day.plan.find((each) => each.kind === 'new' && each.hindi)).toMatchObject({ skillId: 'H-1E2' });
  });
});

describe('Hindi in the Mixed bag (Dec 5, 2026)', () => {
  it('is one of the bag\'s topics, from the day\'s Hindi skills; its answers are the bag\'s, not Hindi practice\'s', async () => {
    const child = await setUp('K', { ...withHindi(defaultSettings('K'), true), planPractice: ['math', 'hindi'], planMixed: true, homeView: 'list', preReader: false });
    const store = await repo();
    for (const skillId of ['M-K-C1', 'H-1E1', 'H-1E2']) await store.saveSkillState({ ...newSkillState(child.id, skillId, YESTERDAY), attempts: 6, correct: 3, score: 30, bestScore: 30, lastPracticedAt: YESTERDAY });
    useAppStore.getState().setChild(child);
    const day = await loadChildDay(child);
    expect(day.plan.find((part) => part.kind === 'mixed')).toMatchObject({ size: 10, hindiSkills: ['H-1E1', 'H-1E2'] });
    const user = openApp('/mixed');
    for (let turn = 0; turn < 12; turn += 1) {
      await screen.findByRole('region', { name: 'Question' });
      const options = document.querySelectorAll('[data-option]');
      await user.click(options[0] as Element);
      advanceClock(1000);
      await user.click(screen.getByRole('button', { name: /Submit/ }));
      await waitFor(() => expect(document.querySelector('[data-phase="saving"]')).toBeNull());
      if (await screen.findByRole('region', { name: 'Explanation' }, { timeout: 300 }).then(() => true, () => false)) await gotIt(user);
      if (document.querySelector('[data-card="mixed-done"]')) break;
    }
    await screen.findByText('Mixed bag done');
    const attempts = await store.listAttempts(child.id, {});
    expect(attempts).toHaveLength(10);
    const hindi = attempts.filter((attempt) => attempt.skillId.startsWith('H-'));
    expect(hindi).toHaveLength(5);
    expect(new Set(hindi.map((attempt) => attempt.skillId))).toEqual(new Set(['H-1E1', 'H-1E2']));
    const ordered = [...attempts].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    for (let i = 1; i < ordered.length; i += 1) expect(ordered[i]?.skillId.startsWith('H-')).not.toBe(ordered[i - 1]?.skillId.startsWith('H-'));
    // The bag's answers are extra practice: Hindi practice still has its 10 to do.
    const after = await loadChildDay(child);
    expect(after.plan.find((part) => part.kind === 'keepGoing' && part.subject === 'hindi')).toMatchObject({ answered: 0, done: false });
    expect(after.plan.find((part) => part.kind === 'mixed')).toMatchObject({ answered: 10, done: true });
  }, 120_000);
});

describe('the mix on paper', () => {
  const rebuilt = (record: PrintedSheet) => buildSheet(requestSkills(record.request), [], record.request);

  it('prints a section for each skill under one heading, and marking credits each answer to its own skill', async () => {
    const child = await hindiChild(['H-1E1', 'H-1E2']);
    const store = await repo();
    const [day, states] = await Promise.all([loadChildDay(child), store.getSkillStates(child.id)]);
    const record = printedPlanFor(child, day.plan, planSheetRequest(child, day.plan, states, 4321), states);
    await store.savePrintedSheet(record);
    // (The plan's other new skill, a Math one, is on the sheet too.)
    expect(record.request.sections?.filter((entry) => entry.skillId.startsWith('H-'))).toEqual([
      { skillId: 'H-1E1', count: 5, kind: 'practice', part: 'Hindi practice' },
      { skillId: 'H-1E2', count: 5, kind: 'practice', part: 'Hindi practice' },
      { skillId: 'H-1E3', count: 5, kind: 'new', part: 'New Hindi skill' },
    ]);
    const built = rebuilt(record);
    expect(built.sections.filter((section) => section.skill.id.startsWith('H-')).map((section) => [section.skill.id, section.part])).toEqual([
      ['H-1E1', 'Hindi practice'],
      ['H-1E2', 'Hindi practice'],
      ['H-1E3', 'New Hindi skill'],
    ]);
    await store.saveMarking(markSheet({ child, printed: record, built, states: await store.getSkillStates(child.id), wrong: new Set(), at: new Date(nowIso()) }));
    const attempts = (await store.listAttempts(child.id, {})).filter((attempt) => attempt.source === 'paper');
    const on = (skillId: string): number => attempts.filter((attempt) => attempt.skillId === skillId).length;
    expect([on('H-1E1'), on('H-1E2'), on('H-1E3')]).toEqual([5, 5, 5]);
    const after = await store.getSkillStates(child.id);
    expect(after.find((state) => state.skillId === 'H-1E1')?.attempts).toBe(11);
    expect(after.find((state) => state.skillId === 'H-1E2')?.attempts).toBe(11);
    // The marked sheet ticks the Hindi part and the new Hindi skill.
    const ticked = await loadChildDay(child);
    expect(ticked.plan.filter((each) => (each.kind === 'keepGoing' && each.subject === 'hindi') || (each.kind === 'new' && each.hindi)).map((each) => each.done)).toEqual([true, true]);
  });

  // Plan sheets printed before the mix keep building exactly as printed: the sheet is built from its kept sections.
  const OLD: Record<string, SheetRequest> = {
    hindiOne: { skillIds: ['M-K-C4', 'H-1E1', 'H-1E2'], count: 25, shift: 0, seed: 31337, grade: 'K', distinct: true, apart: true, heard: [], levels: { 'M-K-C4': 2, 'H-1E1': 2, 'H-1E2': 1 },
      sections: [ { skillId: 'M-K-C4', count: 10, kind: 'practice', part: 'Math practice' }, { skillId: 'H-1E1', count: 10, kind: 'practice', part: 'Hindi practice' }, { skillId: 'H-1E2', count: 5, kind: 'new', part: 'New skill' } ] },
    bag: { skillIds: ['M-K-C4', 'E-K-A1', 'H-2L1'], count: 18, shift: 0, seed: 777, grade: '1', distinct: true, apart: true, heard: ['w-bas'], levels: { 'M-K-C4': 1, 'E-K-A1': 1, 'H-2L1': 1 },
      sections: [ { skillId: 'H-2L1', count: 8, kind: 'practice', part: 'Hindi practice' }, { skillId: 'M-K-C4', count: 5, kind: 'mixed', part: 'Mixed bag' }, { skillId: 'E-K-A1', count: 5, kind: 'mixed', part: 'Mixed bag' } ] },
  };
  it('old plan sheets build exactly as they were printed', () => {
    for (const [name, request] of Object.entries(OLD)) {
      const sheet = buildSheet(requestSkills(request), [], request);
      expect(sheet.sections.length, name).toBe(3);
      expect(createHash('sha256').update(JSON.stringify(sheet)).digest('hex').slice(0, 16), name).toBe(before.hashes[name as keyof typeof before.hashes]);
    }
  });
});
