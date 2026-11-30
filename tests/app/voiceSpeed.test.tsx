import { screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useAppStore } from '../../src/app/store';
import { LINES } from '../../src/audio/lines';
import { PRAISE } from '../../src/audio/say';
import { VOICE_SPEEDS } from '../../src/audio/speeds';
import { voiceText } from '../../src/audio/voice';
import type { Say } from '../../src/engine/types';
import { advanceClock } from '../../src/lib/clock';
import { openRepo } from '../../src/storage/index';
import type { Child, SkillState } from '../../src/storage/schema';
import { newSkillState } from '../../src/storage/schema';
import { NOW, answer, findOnMath, gotIt, holdHome, openApp, setUp, settled, sumOnScreen, wrongValue } from './practiceHelpers';

// Voice speed (the owner's choice, Nov 30, 2026): five steps a grown-up chooses from, and the child's own turtle
// button on practice, review and the Mixed bag. The turtle says everything on that screen two steps slower than the
// child's setting and says the question again at once; the rabbit goes back. It lasts while the child stays, and it
// is never saved.

const heard = vi.hoisted(() => ({ said: [] as { say: unknown; rate: number | undefined }[] }));
vi.mock('../../src/audio/speech', async (original) => ({
  ...(await original<typeof import('../../src/audio/speech')>()),
  speak: async (say: unknown, rate?: number) => {
    heard.said.push({ say, rate });
    return true;
  },
  stop: () => undefined,
  isSpeechAvailable: () => true,
}));
vi.mock('../../src/audio/sfx', async (original) => ({
  ...(await original<typeof import('../../src/audio/sfx')>()),
  playSfx: () => undefined,
  unlockAudio: async () => undefined,
}));

beforeEach(() => {
  heard.said.length = 0;
});

const words = (say: unknown): string => voiceText(say as Say) ?? JSON.stringify(say);
const said = (): { words: string; rate: number | undefined }[] => heard.said.map((each) => ({ words: words(each.say), rate: each.rate }));
const last = (): { words: string; rate: number | undefined } | undefined => said().at(-1);
const count = (): number => heard.said.length;
// Waits for the next thing said after `before` lines, and gives it.
async function next(before: number): Promise<{ words: string; rate: number | undefined }> {
  await waitFor(() => expect(count()).toBeGreaterThan(before));
  return said()[before] as { words: string; rate: number | undefined };
}
const turtle = (): HTMLElement => screen.getByRole('button', { name: 'Slower voice' });
const rabbit = (): HTMLElement => screen.getByRole('button', { name: 'Usual voice' });
const hintButton = (): HTMLButtonElement => document.querySelector('[data-hints-left]') as HTMLButtonElement;
const praise = PRAISE.map((each) => words(each.say));

const started = (child: Child, skillId: string, score: number): SkillState => ({ ...newSkillState(child.id, skillId, NOW.toISOString()), score, bestScore: score, attempts: 6, correct: 3, recent: [true, false, true, false, true, false], lastPracticedAt: NOW.toISOString() });
async function choose(child: Child, states: SkillState[] = []): Promise<void> {
  const { repo } = await openRepo();
  for (const state of states) await repo.saveSkillState(state);
  useAppStore.getState().setChild(child);
}
async function savedChild(): Promise<Child | undefined> {
  return (await (await openRepo()).repo.listChildren())[0];
}
// The question on screen, as it is said.
async function promptSaid(): Promise<{ words: string; rate: number | undefined }> {
  await screen.findByRole('region', { name: 'Question' });
  return await waitFor(() => {
    const prompt = last();
    if (!prompt) throw new Error('nothing said yet');
    return prompt;
  });
}

describe('the turtle on practice', () => {
  it('says the question again two steps slower, then everything on the screen at that speed; the rabbit goes back and says nothing', async () => {
    const child = await setUp('K');
    await choose(child, [started(child, 'M-K-C4', 20)]);
    const user = openApp('/skill/M-K-C4');
    const prompt = await promptSaid();
    expect(prompt.rate).toBe(0.85);

    // The button is a drawing of a turtle, beside the hint button, and big enough for a small finger.
    const button = turtle();
    expect(button.querySelector('[data-icon="turtle"]')).not.toBeNull();
    expect(button.textContent).toBe('');
    expect(button.nextElementSibling).toBe(hintButton());
    expect(screen.queryByRole('button', { name: 'Usual voice' })).toBeNull();

    // A tap: the question at once, at Very slow (two steps under Normal). Now it is a rabbit.
    let before = count();
    await user.click(button);
    expect(await next(before)).toEqual({ words: prompt.words, rate: 0.6 });
    expect(count()).toBe(before + 1);
    expect(rabbit().querySelector('[data-icon="rabbit"]')).not.toBeNull();
    expect(screen.queryByRole('button', { name: 'Slower voice' })).toBeNull();

    // Tapping the friend to hear it again.
    before = count();
    await user.click(screen.getByRole('button', { name: /hear the question again/ }));
    expect(await next(before)).toEqual({ words: prompt.words, rate: 0.6 });

    // The hint and its worked example.
    before = count();
    await user.click(hintButton());
    const hint = await next(before);
    expect(hint.words).toMatch(/^Here is a hint\. /);
    expect(hint.rate).toBe(0.6);
    before = count();
    await user.click(screen.getByRole('button', { name: /Show me an example/ }));
    const example = await next(before);
    expect(example.words).toMatch(/^Here is one like it, worked out\. /);
    expect(example.rate).toBe(0.6);
    await user.click(screen.getByRole('button', { name: /Back to my question/ }));

    // A miss: "Not quite" and each step.
    before = count();
    await answer(user, wrongValue());
    // (A tapped option may say its own name first: that is slower too.)
    await waitFor(() => expect(said().slice(before).some((each) => each.words.startsWith('Not quite. '))).toBe(true));
    expect(said().slice(before).every((each) => each.rate === 0.6)).toBe(true);
    before = count();
    await user.click(screen.getByRole('button', { name: /Next step/ }));
    expect((await next(before)).rate).toBe(0.6);
    await gotIt(user);

    // The next question is read slowly too, and so is the praise.
    await waitFor(() => expect(last()?.words).not.toBe(prompt.words));
    const second = await promptSaid();
    expect(second.rate).toBe(0.6);
    before = count();
    await answer(user, sumOnScreen());
    await waitFor(() => expect(said().slice(before).some((each) => praise.includes(each.words))).toBe(true));
    expect(said().slice(before).find((each) => praise.includes(each.words))?.rate).toBe(0.6);
    await settled();
    await screen.findByRole('region', { name: 'Question' });
    await waitFor(() => expect(document.querySelector('[data-phase="asking"]')).not.toBeNull());
    await waitFor(() => expect(praise.includes(last()?.words ?? '')).toBe(false));
    expect(heard.said.slice(1).every((each) => each.rate === 0.6)).toBe(true);

    // The rabbit: back to the child's own speed, and the question is not said again.
    before = count();
    await user.click(rabbit());
    expect(turtle()).toBeDefined();
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(count()).toBe(before);
    await user.click(screen.getByRole('button', { name: /hear the question again/ }));
    expect((await next(before)).rate).toBe(0.85);
    before = count();
    await answer(user, wrongValue());
    expect((await next(before)).rate).toBe(0.85);

    // Nothing of it was written to the child: the setting is what the grown-up chose, and the record is untouched.
    const saved = await savedChild();
    expect(saved?.settings).toEqual(child.settings);
    expect(saved?.updatedAt).toBe(child.updatedAt);
  });

  it('is two steps under whatever the grown-up chose, and never below the slowest', async () => {
    for (const [own, slow] of [[1.15, 0.85], [1, 0.7], [0.7, 0.6], [0.6, 0.6]] as const) {
      heard.said.length = 0;
      const child = await setUp('K', { speechRate: own });
      await choose(child, [started(child, 'M-K-C4', 20)]);
      const user = openApp('/skill/M-K-C4');
      const prompt = await promptSaid();
      expect(prompt.rate).toBe(own);
      const before = count();
      await user.click(turtle());
      expect(await next(before)).toEqual({ words: prompt.words, rate: slow });
      expect((await savedChild())?.settings.speechRate).toBe(own);
      document.body.innerHTML = '';
    }
  });

  it('says the question even when questions are not read aloud by themselves, and stays quiet under an open hint', async () => {
    const child = await setUp('K', { autoSpeak: false });
    await choose(child, [started(child, 'M-K-C4', 20)]);
    const user = openApp('/skill/M-K-C4');
    await screen.findByRole('region', { name: 'Question' });
    expect(count()).toBe(0);
    await user.click(turtle());
    const prompt = await next(0);
    expect(prompt.rate).toBe(0.6);
    await user.click(rabbit());

    // With the hint open, the turtle does not talk over it: the hint's next words are the slower ones.
    let before = count();
    await user.click(hintButton());
    expect((await next(before)).rate).toBe(0.85);
    before = count();
    await user.click(turtle());
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(count()).toBe(before);
    await user.click(screen.getByRole('button', { name: /Show me an example/ }));
    expect((await next(before)).rate).toBe(0.6);
  });

  it('is gone when the child leaves: coming back to the skill starts at the child\'s own speed', async () => {
    const child = await setUp('K', { planPractice: ['math'], planNew: false, planMixed: false });
    await choose(child, [started(child, 'M-K-C4', 20)]);
    const user = openApp('/skill/M-K-C4');
    await promptSaid();
    let before = count();
    await user.click(turtle());
    expect((await next(before)).rate).toBe(0.6);
    expect(rabbit()).toBeDefined();

    await holdHome();
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Question' })).toBeNull());
    expect(screen.queryByRole('button', { name: 'Usual voice' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Slower voice' })).toBeNull();
    await user.click(await findOnMath(user, 'Add to 10'));
    await screen.findByRole('region', { name: 'Question' });
    expect(turtle()).toBeDefined();
    before = count();
    await user.click(screen.getByRole('button', { name: /hear the question again/ }));
    expect((await next(before)).rate).toBe(0.85);
    expect((await savedChild())?.settings.speechRate).toBe(0.85);
  });
});

describe('the turtle on a review', () => {
  it('slows the question, Not quite, the steps, the praise and the end card; the rabbit goes back', async () => {
    const child = await setUp('K');
    const at = new Date(NOW.getTime() - 3 * 86_400_000).toISOString();
    const due = new Date(NOW.getTime() - 86_400_000).toISOString();
    await choose(child, [{ ...newSkillState(child.id, 'M-K-C4', at), score: 100, bestScore: 100, streak: 6, attempts: 20, correct: 19, recent: Array.from({ length: 10 }, () => true), masteredAt: at, reviewDueAt: due, lastPracticedAt: at }]);
    const user = openApp('/review');
    const prompt = await promptSaid();
    expect(prompt.rate).toBe(0.85);
    expect(turtle().nextElementSibling).toBe(hintButton());

    let before = count();
    await user.click(turtle());
    expect(await next(before)).toEqual({ words: prompt.words, rate: 0.6 });
    expect(count()).toBe(before + 1);

    before = count();
    await user.click(hintButton());
    expect((await next(before)).rate).toBe(0.6);
    await user.click(screen.getByRole('button', { name: /Back to my question|Close/ }));

    before = count();
    await answer(user, wrongValue());
    const notQuite = await next(before);
    expect(notQuite.words).toMatch(/^Not quite\. /);
    expect(notQuite.rate).toBe(0.6);
    await gotIt(user);

    await waitFor(() => expect(document.querySelector('[data-phase="asking"]')).not.toBeNull());
    before = count();
    await answer(user, sumOnScreen());
    await waitFor(() => expect(said().slice(before).some((each) => praise.includes(each.words))).toBe(true));
    expect(said().slice(before).find((each) => praise.includes(each.words))?.rate).toBe(0.6);
    await settled();
    expect(heard.said.slice(1).every((each) => each.rate === 0.6)).toBe(true);

    // The rabbit on the last question: nothing is said by the tap, and what follows is at the child's own speed.
    await screen.findByRole('region', { name: 'Question' });
    await waitFor(() => expect(document.querySelector('[data-phase="asking"]')).not.toBeNull());
    await waitFor(() => expect(praise.includes(last()?.words ?? '')).toBe(false));
    before = count();
    await user.click(rabbit());
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(count()).toBe(before);
    await answer(user, sumOnScreen());
    await screen.findByRole('dialog', { name: 'Review done' });
    await waitFor(() => expect(last()?.words).toBe(words(LINES.reviewDone)));
    expect(heard.said.slice(before).every((each) => each.rate === 0.85)).toBe(true);
    expect((await savedChild())?.settings).toEqual(child.settings);
    expect((await savedChild())?.updatedAt).toBe(child.updatedAt);
  });

  it('a review left with the turtle on starts the next one at the child\'s own speed', async () => {
    const child = await setUp('K');
    const at = new Date(NOW.getTime() - 3 * 86_400_000).toISOString();
    const due = new Date(NOW.getTime() - 86_400_000).toISOString();
    await choose(child, [{ ...newSkillState(child.id, 'M-K-C4', at), score: 100, bestScore: 100, streak: 6, attempts: 20, correct: 19, recent: Array.from({ length: 10 }, () => true), masteredAt: at, reviewDueAt: due, lastPracticedAt: at }]);
    const first = openApp('/review');
    await promptSaid();
    await first.click(turtle());
    expect(rabbit()).toBeDefined();
    await holdHome();
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Question' })).toBeNull());
    document.body.innerHTML = '';
    heard.said.length = 0;
    openApp('/review');
    expect((await promptSaid()).rate).toBe(0.85);
    expect(turtle()).toBeDefined();
  });
});

describe('the turtle in the Mixed bag', () => {
  it('slows every question that follows, whatever its subject, and the rabbit goes back', async () => {
    const child = await setUp('K', { speechRate: 1 });
    await choose(child, [started(child, 'M-K-C1', 30), started(child, 'E-K-A1', 30)]);
    const user = openApp('/mixed');
    const prompt = await promptSaid();
    expect(prompt.rate).toBe(1);
    // Turtle, hint, skip: side by side in the bar.
    expect(turtle().nextElementSibling).toBe(hintButton());

    let before = count();
    await user.click(turtle());
    // Two steps under Fast is Slow.
    expect(await next(before)).toEqual({ words: prompt.words, rate: 0.7 });
    expect(count()).toBe(before + 1);

    // Three questions, right or wrong: everything said is at the slower speed.
    const slowFrom = count();
    const subjects = new Set<string>();
    for (let turn = 0; turn < 3; turn += 1) {
      await screen.findByRole('region', { name: 'Question' });
      await waitFor(() => expect(document.querySelector('[data-phase="asking"]')).not.toBeNull());
      subjects.add(document.querySelector('[data-subject]')?.getAttribute('data-subject') ?? '');
      const options = document.querySelectorAll('[data-option]');
      await user.click(options[0] as Element);
      advanceClock(1000);
      const asked = count();
      await user.click(screen.getByRole('button', { name: /Submit/ }));
      // Praise or "Not quite" follows every answer.
      await next(asked);
      await waitFor(() => expect(document.querySelector('[data-phase="saving"]')).toBeNull());
      if (await screen.findByRole('region', { name: 'Explanation' }, { timeout: 300 }).then(() => true, () => false)) await gotIt(user);
      await waitFor(() => {
        const phase = document.querySelector('[data-phase]')?.getAttribute('data-phase');
        if (phase !== 'asking') throw new Error('still on the last answer');
      });
    }
    expect(subjects.size).toBe(2);
    expect(count()).toBeGreaterThan(slowFrom + 5);
    expect(heard.said.slice(slowFrom).every((each) => each.rate === 0.7)).toBe(true);

    // Skipping a question keeps the turtle on.
    await waitFor(() => expect(praise.includes(last()?.words ?? '')).toBe(false));
    before = count();
    await user.click(screen.getByRole('button', { name: /^Skip this question/ }));
    expect((await next(before)).rate).toBe(0.7);
    expect(rabbit()).toBeDefined();

    before = count();
    await user.click(rabbit());
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(count()).toBe(before);
    await user.click(screen.getByRole('button', { name: /hear the question again/ }));
    expect((await next(before)).rate).toBe(1);
    expect((await savedChild())?.settings).toEqual(child.settings);
    expect((await savedChild())?.updatedAt).toBe(child.updatedAt);
  });
});

describe('where there is no turtle', () => {
  it.each(['/home', '/subject/math', '/skill/M-K-C4/learn', '/diagnostic?subject=math', '/facts', '/stories', '/awards'])('%s has none: it keeps the child\'s setting', async (path) => {
    const child = await setUp('1');
    await choose(child, [started(child, 'M-K-C4', 20)]);
    openApp(path);
    await waitFor(() => expect(document.querySelector('main')).not.toBeNull());
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.queryByRole('button', { name: 'Slower voice' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Usual voice' })).toBeNull();
    expect(document.querySelector('[data-icon="turtle"], [data-icon="rabbit"]')).toBeNull();
    expect(heard.said.every((each) => each.rate === undefined || each.rate === child.settings.speechRate)).toBe(true);
  });
});

describe('Voice speed in Grown-ups → Settings', () => {
  it('offers the five speeds, shows the child\'s own, and saves each one chosen', async () => {
    await setUp('K');
    const user = openApp('/parent/settings');
    await screen.findByRole('region', { name: 'Settings for Robin' });
    const field = screen.getByLabelText('Voice speed') as HTMLSelectElement;
    expect([...field.options].map((option) => [option.value, option.textContent])).toEqual([
      ['0.6', 'Very slow'],
      ['0.7', 'Slow'],
      ['0.85', 'Normal'],
      ['1', 'Fast'],
      ['1.15', 'Very fast'],
    ]);
    expect(field.value).toBe('0.85');
    for (const speed of [...VOICE_SPEEDS].reverse()) {
      await user.selectOptions(screen.getByLabelText('Voice speed'), String(speed.rate));
      await waitFor(async () => expect((await savedChild())?.settings.speechRate).toBe(speed.rate));
      expect((screen.getByLabelText('Voice speed') as HTMLSelectElement).value).toBe(String(speed.rate));
    }
  });

  it('opens on a child saved at Slow by an older build with Slow chosen, and changes nothing by opening', async () => {
    const child = await setUp('K', { speechRate: 0.7 });
    openApp('/parent/settings');
    await screen.findByRole('region', { name: 'Settings for Robin' });
    const field = screen.getByLabelText('Voice speed') as HTMLSelectElement;
    expect(field.value).toBe('0.7');
    expect(field.selectedOptions[0]?.textContent).toBe('Slow');
    expect(field.options).toHaveLength(5);
    expect((await savedChild())?.updatedAt).toBe(child.updatedAt);
  });

  it('still shows a saved speed that is not one of the five, so opening the screen never changes it', async () => {
    await setUp('K', { speechRate: 1.1 });
    openApp('/parent/settings');
    await screen.findByRole('region', { name: 'Settings for Robin' });
    const field = screen.getByLabelText('Voice speed') as HTMLSelectElement;
    expect(field.value).toBe('1.1');
    expect(field.options).toHaveLength(6);
    expect((await savedChild())?.settings.speechRate).toBe(1.1);
  });
});
