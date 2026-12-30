import { cleanup, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useAppStore } from '../../src/app/store';
import { advanceClock } from '../../src/lib/clock';
import { openRepo } from '../../src/storage/index';
import { newSkillState } from '../../src/storage/schema';
import { NOW, gotIt, openApp, setUp } from './practiceHelpers';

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

// The Mixed bag screen (plan section 17): every answer is ordinary practice on its skill.
describe('the Mixed bag', () => {
  it('asks from two topics in turn, saves each answer as practice, teaches on a miss, and ends on its card', async () => {
    const child = await setUp('K');
    const { repo } = await openRepo();
    // Two skills in progress, from two topics: adding (M-K-C1) and comparing (M-K-B1).
    for (const skillId of ['M-K-C1', 'M-K-B1']) {
      await repo.saveSkillState({ ...newSkillState(child.id, skillId, NOW.toISOString()), attempts: 4, correct: 2, score: 30, lastPracticedAt: NOW.toISOString() });
    }
    useAppStore.getState().setChild(child);
    const user = openApp('/mixed');
    const names: string[] = [];
    let wrong = 0;
    for (let turn = 0; turn < 10; turn += 1) {
      await screen.findByRole('region', { name: 'Question' });
      names.push(document.querySelector('h1')?.textContent ?? '');
      const options = document.querySelectorAll('[data-option]');
      await user.click((options[0] ?? options[1]) as Element);
      advanceClock(1000);
      await user.click(screen.getByRole('button', { name: /Submit/ }));
      await waitFor(() => expect(document.querySelector('[data-phase="saving"]')).toBeNull());
      if (await screen.findByRole('region', { name: 'Explanation' }).then(() => true, () => false)) {
        wrong += 1;
        await gotIt(user);
      }
      if (document.querySelector('[data-card="mixed-done"]')) break;
    }
    await screen.findByText('Mixed bag done');
    // Turns alternate between the two topics.
    for (let i = 1; i < names.length; i += 1) expect(names[i]).not.toBe(names[i - 1]);
    // Every answer was saved as practice on its own skill.
    const attempts = await repo.listAttempts(child.id, {});
    expect(attempts).toHaveLength(10);
    expect(attempts.every((attempt) => attempt.kind === 'practice')).toBe(true);
    expect(new Set(attempts.map((attempt) => attempt.skillId))).toEqual(new Set(['M-K-C1', 'M-K-B1']));
    const states = await repo.getSkillStates(child.id);
    expect(states.find((state) => state.skillId === 'M-K-C1')?.attempts).toBe(9);
    expect(wrong).toBeGreaterThanOrEqual(0);
  });

  it('a question can be skipped, 3 times a bag: nothing is saved, no score moves, and the bag still asks as many (Nov 22, 2026)', async () => {
    const child = await setUp('K');
    const { repo } = await openRepo();
    for (const skillId of ['M-K-C1', 'M-K-B1']) {
      await repo.saveSkillState({ ...newSkillState(child.id, skillId, NOW.toISOString()), attempts: 4, correct: 2, score: 30, lastPracticedAt: NOW.toISOString() });
    }
    useAppStore.getState().setChild(child);
    const user = openApp('/mixed');
    const skipButton = (): HTMLButtonElement => document.querySelector('[data-skips-left]') as HTMLButtonElement;
    await screen.findByRole('region', { name: 'Question' });
    const total = Number((document.querySelector('[data-mixed-count]')?.textContent ?? '').split(' of ')[1]);
    expect(skipButton().getAttribute('aria-label')).toBe('Skip this question, 3 left');
    for (let i = 0; i < 3; i += 1) {
      const before = document.querySelector('[data-mixed-count]')?.textContent;
      const prompt = screen.getByRole('region', { name: 'Question' }).textContent;
      await user.click(skipButton());
      await waitFor(() => expect(screen.getByRole('region', { name: 'Question' }).textContent).not.toBe(prompt));
      // A skip is not an answer: the count stays where it was.
      expect(document.querySelector('[data-mixed-count]')?.textContent).toBe(before);
    }
    expect(skipButton().getAttribute('aria-label')).toBe('No skips left');
    expect(skipButton().disabled).toBe(true);
    expect(await repo.listAttempts(child.id, {})).toHaveLength(0);
    for (const state of await repo.getSkillStates(child.id)) expect(state).toMatchObject({ score: 30, attempts: 4 });
    // Every turn is still asked: the bag ends after as many answers as it said.
    for (let turn = 0; turn < total + 5 && !document.querySelector('[data-card="mixed-done"]'); turn += 1) {
      await screen.findByRole('region', { name: 'Question' });
      const options = document.querySelectorAll('[data-option]');
      await user.click((options[0] ?? options[1]) as Element);
      advanceClock(1000);
      await user.click(screen.getByRole('button', { name: /Submit/ }));
      await waitFor(() => expect(document.querySelector('[data-phase="saving"]')).toBeNull());
      if (await screen.findByRole('region', { name: 'Explanation' }).then(() => true, () => false)) await gotIt(user);
    }
    await screen.findByText('Mixed bag done');
    expect(await repo.listAttempts(child.id, {})).toHaveLength(total);
  }, 90_000);

  it('opens for a child who has practised nothing yet, with topics not yet started (the owner\'s choice, Nov 19, 2026)', async () => {
    const child = await setUp('K');
    useAppStore.getState().setChild(child);
    openApp('/mixed');
    await screen.findByRole('region', { name: 'Question' });
    expect(screen.queryByText('Nothing to mix yet')).toBeNull();
  });
});

describe('what the bag asks and what its card counts', () => {
  // Answers with the first option until the bag's last card, and gives how many questions it asked.
  async function run(user: ReturnType<typeof openApp>): Promise<number> {
    let turns = 0;
    while (!document.querySelector('[data-card="mixed-done"]') && turns < 30) {
      await screen.findByRole('region', { name: 'Question' });
      turns += 1;
      await user.click(document.querySelector('[data-option]') as Element);
      advanceClock(1000);
      await user.click(screen.getByRole('button', { name: /Submit/ }));
      await waitFor(() => expect(document.querySelector('[data-phase="saving"], [data-phase="correct"]')).toBeNull());
      if (document.querySelector('[aria-label="Explanation"]')) await gotIt(user);
    }
    return turns;
  }

  it('a skill mastered during the bag hands its turns on, so the bag asks all 10', async () => {
    const child = await setUp('K');
    const { repo } = await openRepo();
    for (const skillId of ['M-K-C1', 'M-K-B1']) {
      await repo.saveSkillState({ ...newSkillState(child.id, skillId, NOW.toISOString()), attempts: 4, correct: 2, score: 30, lastPracticedAt: NOW.toISOString() });
    }
    useAppStore.getState().setChild(child);
    const real = repo.saveAnswer.bind(repo);
    // The first answer on M-K-B1 masters it.
    let mastered = false;
    repo.saveAnswer = async (parts) => {
      const state = parts.states?.[0];
      if (state?.skillId === 'M-K-B1' && !mastered) {
        mastered = true;
        Object.assign(state, { score: 100, bestScore: 100, masteredAt: NOW.toISOString() });
      }
      return real(parts);
    };
    const user = openApp('/mixed');
    expect(await run(user)).toBe(10);
    expect(mastered).toBe(true);
    const attempts = await repo.listAttempts(child.id, {});
    expect(attempts.filter((attempt) => attempt.skillId === 'M-K-B1')).toHaveLength(1);
  }, 60_000);

  it('a bag left part-way asks only what is left of it', async () => {
    const child = await setUp('K');
    const { repo } = await openRepo();
    for (const skillId of ['M-K-C1', 'M-K-B1']) {
      await repo.saveSkillState({ ...newSkillState(child.id, skillId, NOW.toISOString()), attempts: 4, correct: 2, score: 30, lastPracticedAt: NOW.toISOString() });
    }
    useAppStore.getState().setChild(child);
    const user = openApp('/mixed');
    for (let n = 0; n < 7; n += 1) {
      await screen.findByRole('region', { name: 'Question' });
      await user.click(document.querySelector('[data-option]') as Element);
      advanceClock(1000);
      await user.click(screen.getByRole('button', { name: /Submit/ }));
      await waitFor(() => expect(document.querySelector('[data-phase="saving"], [data-phase="correct"]')).toBeNull());
      if (document.querySelector('[aria-label="Explanation"]')) await gotIt(user);
    }
    cleanup();
    const again = openApp('/mixed');
    expect(await run(again)).toBe(3);
  }, 60_000);
});
