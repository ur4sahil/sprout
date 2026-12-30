import { hasPass } from '../../src/app/pin';
import { act, screen, waitFor } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { loadChildDay } from '../../src/app/childDay';
import { useAppStore } from '../../src/app/store';
import { setTimingForTests } from '../../src/app/timing';
import { addDays, advanceClock, freezeClock } from '../../src/lib/clock';
import { openRepo } from '../../src/storage/index';
import type { Child } from '../../src/storage/schema';
import { defaultSettings, newSkillState, withHindi } from '../../src/storage/schema';
import { NOW, answer, holdHome, openApp, setUp, settled, sumOnScreen } from './practiceHelpers';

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

// The dead ends found by the audit of Dec 30, 2026: a child is never left on a screen with no way on or out.

const repo = async () => (await openRepo()).repo;
const at = NOW.toISOString();
const yesterday = addDays(at, -1);
const going = (childId: string, skillId: string, score = 30) => ({ ...newSkillState(childId, skillId, yesterday), attempts: 6, correct: 3, score, bestScore: score, lastPracticedAt: yesterday });
const due = (childId: string, skillId: string) => ({ ...newSkillState(childId, skillId, yesterday), score: 100, bestScore: 100, attempts: 12, correct: 11, masteredAt: addDays(at, -5), lastPracticedAt: addDays(at, -5), reviewBox: 0, reviewDueAt: yesterday });
const home = () => screen.findByRole('heading', { name: 'Robin' });
const choose = (child: Child): void => useAppStore.getState().setChild(child);

async function hindiChild(): Promise<Child> {
  const child = await setUp('K', { ...withHindi(defaultSettings('K'), true), planPractice: ['hindi'], planMixed: false, homeView: 'list', preReader: false });
  for (const skillId of ['H-1E1', 'H-1E2', 'H-1E3']) await (await repo()).saveSkillState(going(child.id, skillId));
  choose(child);
  return child;
}

describe('leaving Hindi practice', () => {
  it('the press and hold goes home from a run through the plan, not back into the plan', async () => {
    await hindiChild();
    openApp('/hindi-practice?run=10');
    await screen.findByRole('region', { name: 'Question' });
    await holdHome();
    await home();
    expect(document.querySelector('[data-card="next-up"]')).toBeNull();
  });
});

describe('a day that cannot be loaded', () => {
  it.each(['/play', '/review', '/mixed', '/hindi-practice'])('%s says so, with a way home', async (path) => {
    await hindiChild();
    const store = await repo();
    const real = store.listSessions.bind(store);
    store.listSessions = async () => {
      throw new Error('storage is closed');
    };
    const user = openApp(path);
    expect((await screen.findByRole('alert')).textContent).toContain('could not be read');
    store.listSessions = real;
    await user.click(screen.getByRole('button', { name: /Home/ }));
    await home();
  });
});

describe('the half-way lesson in a run', () => {
  it('carries the run on, so practice after it still hands back to the plan', async () => {
    const child = await setUp('1');
    // One right answer from 47 crosses 50.
    await (await repo()).saveSkillState({ ...going(child.id, 'M-K-C4', 47) });
    choose(child);
    const user = openApp('/skill/M-K-C4?run=4');
    await screen.findByRole('region', { name: 'Question' });
    await answer(user, sumOnScreen());
    await user.click(await screen.findByRole('button', { name: /Lesson, part 2/ }));
    await user.click(await screen.findByRole('button', { name: 'Back to practice' }));
    await screen.findByRole('region', { name: 'Question' });
    for (let n = 0; n < 3; n += 1) {
      await answer(user, sumOnScreen());
      if (n < 2) await settled();
    }
    // Four answers in all: the run goes on by itself.
    await waitFor(() => expect(document.querySelector('[aria-label="Question"]')).toBeNull());
  });
});

describe('the profile page', () => {
  it("shows every child when one child's day cannot be worked out", async () => {
    const child = await setUp('1');
    const store = await repo();
    await store.saveChild({ ...child, id: 'kid-2', name: 'Wren' });
    const real = store.getSkillStates.bind(store);
    store.getSkillStates = async (id) => {
      if (id === 'kid-2') throw new Error('unreadable');
      return real(id);
    };
    openApp();
    await screen.findByRole('button', { name: /Robin/ });
    await screen.findByRole('button', { name: /Wren/ });
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('the child in use is a copy', () => {
  it('ten more minutes change only the minutes, keeping a setting changed elsewhere', async () => {
    const child = await setUp('1', { dailyMinutes: 1 });
    const store = await repo();
    await store.addAttempt({ ...(await anAttempt(child.id)), ms: 120_000 });
    choose(child);
    openApp('/skill/M-K-C4');
    const more = await screen.findByRole('button', { name: /add 10 minutes/ });
    await store.saveChild({ ...child, settings: { ...child.settings, speechRate: 0.6, dailyMinutes: 15 }, updatedAt: at });
    act(() => more.click());
    await waitFor(async () => expect((await store.listChildren())[0]?.settings.extraMinutes.minutes).toBe(10));
    expect((await store.listChildren())[0]?.settings).toMatchObject({ speechRate: 0.6, dailyMinutes: 15 });
    // The iPad goes back to the child, so the grown-ups' gate is closed again (the audit of Dec 30, 2026).
    await waitFor(() => expect(hasPass()).toBe(false));
  });

  it('says so when the minutes cannot be saved', async () => {
    const child = await setUp('1', { dailyMinutes: 1 });
    const store = await repo();
    await store.addAttempt({ ...(await anAttempt(child.id)), ms: 120_000 });
    choose(child);
    openApp('/skill/M-K-C4');
    const more = await screen.findByRole('button', { name: /add 10 minutes/ });
    const refuse = async () => {
      throw new Error('storage is full');
    };
    Object.assign(store, { saveChild: refuse, updateChild: refuse });
    act(() => more.click());
    expect((await screen.findByRole('alert')).textContent).toContain('could not be saved');
  });

  it('home follows a setting changed elsewhere', async () => {
    const child = await setUp('1');
    choose(child);
    await (await repo()).saveChild({ ...child, settings: { ...child.settings, speechRate: 0.6 }, updatedAt: addDays(at, 1) });
    openApp('/home');
    await home();
    await waitFor(() => expect(useAppStore.getState().child?.settings.speechRate).toBe(0.6));
  });
});

async function anAttempt(childId: string) {
  const { recordAnswer, newSession } = await import('../../src/app/practiceRecord');
  const { skillById } = await import('../../src/content/catalogue');
  const { generateQuestion } = await import('../../src/content/registry');
  const skill = skillById('M-K-C4');
  if (!skill) throw new Error('no skill');
  const child = (await (await repo()).listChildren()).find((each) => each.id === childId) as Child;
  return recordAnswer({ child, skill, state: newSkillState(childId, skill.id, at), session: newSession(child, skill.id, NOW), question: generateQuestion(skill.id, 1, 1), response: { index: 0 }, shownAt: NOW, answeredAt: NOW }).attempt;
}

describe('home the next morning', () => {
  it("reads the day again when the app comes back to the front on a new day, or when another device's records arrive", async () => {
    const child = await setUp('1', { homeView: 'list' });
    choose(child);
    openApp('/home');
    await home();
    const line = (): string => document.querySelector('[data-today-line]')?.textContent ?? '';
    await waitFor(() => expect(line()).toMatch(/^0 of/));
    const day = await loadChildDay(child);
    const part = day.plan.find((each) => each.kind === 'keepGoing');
    if (part?.kind !== 'keepGoing') throw new Error('no practice part');
    const store = await repo();
    await store.addAttempt({ ...(await anAttempt(child.id)), skillId: part.skillId });
    act(() => useAppStore.getState().bumpData());
    await waitFor(() => expect(line()).toMatch(/^1 of/));
    freezeClock(new Date(NOW.getTime() + 86_400_000));
    act(() => void document.dispatchEvent(new Event('visibilitychange')));
    await waitFor(() => expect(line()).toMatch(/^0 of/));
  });
});

describe('a review', () => {
  it('ends with what was done when the next skill cannot be opened after a right answer', async () => {
    const child = await setUp('1');
    const store = await repo();
    await store.saveSkillState(due(child.id, 'M-K-C4'));
    await store.saveSkillState({ ...due(child.id, 'M-K-C1'), reviewDueAt: at });
    choose(child);
    const real = store.getSkillStates.bind(store);
    const user = openApp('/review');
    for (let n = 0; n < 3; n += 1) {
      await screen.findByRole('region', { name: 'Question' });
      if (n === 2) store.getSkillStates = async () => Promise.reject(new Error('unreadable'));
      await answer(user, sumOnScreen());
      await settled();
    }
    await screen.findByText('Review done');
    store.getSkillStates = real;
  }, 30_000);

  it('the last card says "All done" when no other part is left in the run', async () => {
    const child = await setUp('1', { planPractice: [], planNew: false, planMixed: false });
    const store = await repo();
    await store.saveSkillState(due(child.id, 'M-K-C4'));
    choose(child);
    const user = openApp('/review?run=1');
    for (let n = 0; n < 3; n += 1) {
      await screen.findByRole('region', { name: 'Question' });
      await answer(user, sumOnScreen());
      await settled();
    }
    await screen.findByText('Review done');
    screen.getByRole('button', { name: /All done/ });
  }, 30_000);

  it('a review that cannot be opened has a button home', async () => {
    const child = await setUp('1');
    const store = await repo();
    await store.saveSkillState(due(child.id, 'M-K-C4'));
    choose(child);
    const real = store.listAttempts.bind(store);
    store.listAttempts = async (id, opts) => {
      if (opts.skillId) throw new Error('unreadable');
      return real(id, opts);
    };
    const user = openApp('/review');
    expect((await screen.findByRole('alert')).textContent).toContain('could not be opened');
    await user.click(screen.getByRole('button', { name: /^Home$/ }));
    await home();
  });
});

describe('a lesson', () => {
  it('still plays when the list of removed videos cannot be read, with no video offered', async () => {
    const child = await setUp('1');
    choose(child);
    const store = await repo();
    const real = store.getFamily.bind(store);
    openApp('/home');
    await home();
    store.getFamily = async () => Promise.reject(new Error('unreadable'));
    document.body.replaceChildren();
    const user = openApp('/skill/M-K-C4/learn');
    await user.click(await screen.findByRole('button', { name: /Lesson with/ }));
    await waitFor(() => expect(document.querySelector('[data-teach-phase]')).not.toBeNull());
    expect(screen.queryByRole('tab', { name: /Video/ })).toBeNull();
    store.getFamily = real;
  });
});

describe('a run that comes back to a part with nothing new', () => {
  it('goes home instead of round and round', async () => {
    const child = await setUp('1');
    choose(child);
    openApp('/play?go=1');
    await screen.findByRole('region', { name: /Question|Choose how to learn/ }).catch(() => null);
    document.body.replaceChildren();
    openApp('/play');
    await home();
    expect(document.querySelector('[data-card="next-up"]')).toBeNull();
  });
});

describe('a game whose save fails', () => {
  it('fast facts: the same answer is tried again, saved once, and the race goes on', async () => {
    const child = await setUp('1');
    choose(child);
    const store = await repo();
    const real = store.saveFactStates.bind(store);
    let fail = true;
    store.saveFactStates = async (states) => (fail ? Promise.reject(new Error('storage is full')) : real(states));
    const user = openApp('/facts/add10');
    const race = await screen.findByRole('region', { name: 'Question' });
    const first = race.getAttribute('data-fact');
    for (const digit of ['9', '9']) {
      const key = screen.queryByRole('button', { name: digit });
      if (key && !document.querySelector('[role="alert"]')) await user.click(key);
    }
    await screen.findByRole('alert');
    screen.getByRole('button', { name: /^Home$/ });
    fail = false;
    await user.click(screen.getByRole('button', { name: /Try again/ }));
    await waitFor(async () => expect(await store.listFactStates(child.id)).toHaveLength(1));
    expect((await store.listFactStates(child.id))[0]?.factId).toBe(first);
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('saving an answer', () => {
  it('a save that never answers is given up, and the retry keeps one answer', async () => {
    await setUp('1');
    setTimingForTests({ saveMaxMs: 60 });
    choose((await (await repo()).listChildren())[0] as Child);
    const user = openApp('/skill/M-K-C4');
    await screen.findByRole('region', { name: 'Question' });
    const store = await repo();
    const real = store.saveAnswer.bind(store);
    let ids: string[] = [];
    store.saveAnswer = (parts) => {
      ids = [...ids, parts.attempt.id];
      return ids.length === 1 ? new Promise(() => undefined) : real(parts);
    };
    await answer(user, sumOnScreen());
    expect((await screen.findByRole('alert')).textContent).toContain('could not be saved');
    setTimingForTests({ saveMaxMs: 8000 });
    await user.click(screen.getByRole('button', { name: /Try again/ }));
    await settled();
    expect(new Set(ids).size).toBe(1);
    expect(await store.listAttempts('kid-1', {})).toHaveLength(1);
  });

  it('leaving in the middle of a save closes the session with that answer counted', async () => {
    await setUp('1');
    choose((await (await repo()).listChildren())[0] as Child);
    const user = openApp('/skill/M-K-C4');
    await screen.findByRole('region', { name: 'Question' });
    const store = await repo();
    const real = store.saveAnswer.bind(store);
    let letGo: () => void = () => undefined;
    store.saveAnswer = async (parts) => {
      await new Promise<void>((resolve) => (letGo = resolve));
      return real(parts);
    };
    await answer(user, sumOnScreen());
    await holdHome();
    await home();
    letGo();
    await waitFor(async () => {
      const [session] = await store.listSessions('kid-1');
      expect(session).toMatchObject({ questions: 1 });
      expect(session?.endedAt).not.toBeNull();
    });
  });

  it('a pre-K tap in the first moment is ignored whole: no tile stays raised', async () => {
    const child = await setUp('PK');
    choose(child);
    setTimingForTests({ tapGuardMs: 400 });
    const user = openApp('/skill/E-PK-A1');
    await screen.findByRole('region', { name: 'Question' });
    await user.click(document.querySelector('[data-option]') as Element);
    expect(document.querySelector('[data-option][aria-pressed="true"]')).toBeNull();
    advanceClock(1000);
    await user.click(document.querySelector('[data-option]') as Element);
    await waitFor(async () => expect(await (await repo()).listAttempts('kid-1', {})).toHaveLength(1));
  });
});

describe('cards over the whole screen', () => {
  it.each(['Celebration', 'ErrorBoundary'])('%s never opens the text menu on a long press', (name) => {
    const css = readFileSync(`src/components/${name}.module.css`, 'utf8');
    expect(css).toContain('-webkit-user-select: none');
    expect(css).toContain('-webkit-touch-callout: none');
  });
});
