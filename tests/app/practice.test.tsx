import { PRAISE } from '../../src/audio/say';
import { screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useAppStore } from '../../src/app/store';
import { KEEP_GOING_QUESTIONS } from '../../src/app/todaysPlan';
import { setTimingForTests } from '../../src/app/timing';
import { skillById } from '../../src/content/catalogue';
import { advanceClock, localDay } from '../../src/lib/clock';
import { recentErrors } from '../../src/lib/errorLog';
import { openRepo } from '../../src/storage/index';
import { newSkillState } from '../../src/storage/schema';
import { NOW, answer, findOnMath, gotIt, holdHome, openApp, openSkill, passInterruptions, setUp, settled, sumOnScreen, wrongValue } from './practiceHelpers';

// What the app says and plays, recorded instead of spoken.
const spoken = vi.hoisted(() => ({ said: [] as unknown[], sounds: [] as string[] }));
vi.mock('../../src/audio/speech', async (original) => ({
  ...(await original<typeof import('../../src/audio/speech')>()),
  speak: async (say: unknown) => {
    spoken.said.push(say);
    return true;
  },
  stop: () => undefined,
}));
vi.mock('../../src/audio/sfx', async (original) => ({
  ...(await original<typeof import('../../src/audio/sfx')>()),
  playSfx: (name: string) => {
    spoken.sounds.push(name);
  },
  unlockAudio: async () => {
    spoken.sounds.push('unlock');
  },
}));

beforeEach(() => {
  spoken.said.length = 0;
  spoken.sounds.length = 0;
});

const repo = async () => (await openRepo()).repo;
const stateOf = async () => (await (await repo()).getSkillStates('kid-1')).find((s) => s.skillId === 'M-K-C4');
const attempts = async () => (await repo()).listAttempts('kid-1', {});

describe('a new child masters a skill', () => {
  it('10 correct answers from the start (the fast track): score 100, medal shown, 10 attempts stored with snapshots and days, review scheduled', async () => {
    await setUp('1');
    const user = openApp();
    await openSkill(user, 'Add to 10');
    const between: string[] = [];
    for (let i = 0; i < 10; i += 1) {
      await answer(user, sumOnScreen());
      await settled();
      // Each answer is saved before the next question renders.
      expect(await attempts()).toHaveLength(i + 1);
      between.push(...(await passInterruptions(user)));
    }

    // The medal.
    expect(document.querySelector('[data-celebration="100"]')).not.toBeNull();
    expect(screen.getByRole('heading', { name: 'Mastered!' })).toBeTruthy();
    expect(screen.getByText('You earned a medal.')).toBeTruthy();
    // Nothing but the milestones interrupts: practice carries on to 100, however long a session is.
    // Five right from the start go straight to 90, so the first celebration is the challenge zone.
    expect(between).toEqual(['celebration:90', 'celebration:100']);
    expect(spoken.sounds.filter((s) => s === 'fanfare')).toHaveLength(1);

    const state = await stateOf();
    expect(state).toMatchObject({ score: 100, bestScore: 100, streak: 10, attempts: 10, correct: 10, reviewBox: 0, placedOut: false });
    expect(state?.masteredAt).toBe(new Date(NOW.getTime() + 10_000).toISOString()); // each test answer is a second apart
    // The first review is due in 2 days.
    expect(localDay(new Date(state?.reviewDueAt ?? ''))).toBe('2026-03-11');

    const log = await attempts();
    expect(log).toHaveLength(10);
    expect(log.map((a) => a.scoreAfter)).toEqual([10, 20, 31, 41, 90, 92, 94, 96, 98, 100]);
    expect(log.map((a) => a.scoreBefore)).toEqual([0, 10, 20, 31, 41, 90, 92, 94, 96, 98]);
    // The level asked follows the score: 1, then 2 from 40, and 4 from 90.
    expect(log.map((a) => a.level)).toEqual([1, 1, 1, 1, 2, 4, 4, 4, 4, 4]);
    for (const a of log) {
      expect(a.day).toBe('2026-03-09');
      expect(a.kind).toBe('practice');
      expect(a.correct).toBe(true);
      expect(a.contentVersion).toBe(skillById('M-K-C4')?.version);
      expect(a.snapshot.prompt).toMatch(/^What (is|number equals) \d+ plus \d+\? \[.*□.*\]$/);
      expect(a.snapshot.correct).toMatch(/^\d+$/);
      expect(a.snapshot.given).toBe(a.snapshot.correct);
      expect(a.itemType).toBe(a.level <= 2 ? 'choice' : 'numberPad');
      expect(Number.isInteger(a.seed)).toBe(true);
    }
    // No question was asked twice in a row.
    for (let i = 1; i < log.length; i += 1) expect(log[i]?.snapshot.prompt).not.toBe(log[i - 1]?.snapshot.prompt);
    // One session holds them all.
    const sessions = await (await repo()).listSessions('kid-1');
    expect(sessions).toHaveLength(1);
    expect(sessions[0]).toMatchObject({ questions: 10, correct: 10, kind: 'practice', skillId: 'M-K-C4', day: '2026-03-09' });
    expect(new Set(log.map((a) => a.sessionId))).toEqual(new Set([sessions[0]?.id]));
    expect(recentErrors()).toEqual([]);

    // "All done" on the medal goes home, where the skill now shows as mastered.
    await user.click(screen.getByRole('button', { name: /All done/ }));
    await screen.findByRole('heading', { name: 'Robin' });
    expect((await findOnMath(user, 'Add to 10')).getAttribute('aria-label')).toBe('Add to 10. Score 100');
    expect(document.querySelector('[data-stage="mastered"]')).not.toBeNull();
  }, 60_000);
});

describe('a wrong answer', () => {
  it('shows the explanation, with no buzzer, and moves the score as the table says', async () => {
    await setUp('1'); // standard scoring
    const user = openApp();
    await openSkill(user, 'Add to 10');
    await answer(user, sumOnScreen());
    await settled();
    expect((await stateOf())?.score).toBe(10);

    const right = sumOnScreen();
    const wrong = wrongValue();
    await answer(user, wrong);
    const panel = await screen.findByRole('region', { name: 'Explanation' });
    expect(panel.querySelector('[data-given]')?.textContent).toBe(String(wrong));
    expect(panel.querySelector('[data-correct]')?.textContent).toBe(String(right));
    expect(screen.getByText('You answered')).toBeTruthy();
    expect(screen.getByText('Correct answer')).toBeTruthy();
    // It says so, keeps the question in view, and shows one step to begin with.
    expect(panel.querySelector('[data-verdict]')?.textContent).toContain('Not quite');
    expect(panel.querySelector('[data-asked]')?.textContent).toMatch(/What is \d+ plus \d+\?/);
    expect(panel.querySelectorAll('ol li')).toHaveLength(1);
    expect(screen.queryByRole('button', { name: /Got it/ })).toBeNull();
    // 10 with a loss of 2 is 8, and the streak is gone.
    expect(await stateOf()).toMatchObject({ score: 8, streak: 0, attempts: 2, correct: 1, recent: [true, false] });
    // The explanation is read aloud. No sound plays for a wrong answer.
    expect(spoken.sounds).toEqual(['unlock', 'chime']);
    // "Not quite", then the first step, is said. "Hear again" says that step once more.
    expect(JSON.stringify(spoken.said.at(-1))).toContain('Not quite.');
    expect(JSON.stringify(spoken.said.at(-1))).toContain('Start at');
    const before = spoken.said.length;
    await user.click(screen.getByRole('button', { name: /Hear again/ }));
    expect(spoken.said).toHaveLength(before + 1);
    expect(JSON.stringify(spoken.said.at(-1))).toContain('Start at');
    expect(JSON.stringify(spoken.said.at(-1))).not.toContain('Not quite.');

    const log = await attempts();
    expect(log[1]).toMatchObject({ correct: false, scoreBefore: 10, scoreAfter: 8 });
    expect(log[1]?.snapshot).toMatchObject({ correct: String(right), given: String(wrong) });

    // Each "Next step" shows one more step. The last one ends on the sum, and its button is "Got it".
    while (screen.queryByRole('button', { name: /Next step/ })) {
      const shown = panel.querySelectorAll('ol li').length;
      const saidBefore = spoken.said.length;
      await user.click(screen.getByRole('button', { name: /Next step/ }));
      expect(panel.querySelectorAll('ol li')).toHaveLength(shown + 1);
      // Each new step is said as it appears.
      expect(spoken.said).toHaveLength(saidBefore + 1);
    }
    expect(panel.querySelector('ol')?.textContent).toContain(`= ${right}`);
    // "Got it" loads the next question.
    await user.click(screen.getByRole('button', { name: /Got it/ }));
    await screen.findByRole('region', { name: 'Question' });
    expect(screen.queryByRole('region', { name: 'Explanation' })).toBeNull();
  });

  it('in gentle mode, the default for kindergarten, the loss is smaller', async () => {
    await setUp('K');
    const user = openApp();
    await openSkill(user, 'Add to 10');
    await answer(user, sumOnScreen());
    await settled();
    await answer(user, wrongValue());
    await screen.findByRole('region', { name: 'Explanation' });
    expect((await stateOf())?.score).toBe(9);
  });

  it('the next question after a miss is one level easier', async () => {
    await setUp('1');
    const user = openApp();
    await openSkill(user, 'Add to 10');
    // One miss first, so the fast track (five right from the start) does not apply.
    await answer(user, wrongValue());
    await gotIt(user);
    await screen.findByRole('region', { name: 'Question' });
    // Up to 52, where level 2 is asked.
    for (let i = 0; i < 5; i += 1) {
      await answer(user, sumOnScreen());
      await settled();
      await passInterruptions(user);
    }
    expect((await stateOf())?.score).toBe(52);
    await answer(user, wrongValue());
    await gotIt(user);
    await screen.findByRole('region', { name: 'Question' });
    await answer(user, sumOnScreen());
    await settled();
    const log = await attempts();
    expect(log.map((a) => a.level)).toEqual([1, 1, 1, 1, 1, 2, 2, 1]);
    // After that one easier question, the level goes back to what the score calls for.
    await passInterruptions(user);
    await answer(user, sumOnScreen());
    await settled();
    expect((await attempts()).at(-1)?.level).toBe(2);
  });
});

describe('the short test on a new skill', () => {
  // The skill before "Add to 10" on its ladder, mastered without one miss.
  const masterTheOneBefore = async (correct = 10): Promise<void> => {
    await (await repo()).saveSkillState({ ...newSkillState('kid-1', 'M-K-C3', NOW.toISOString()), score: 100, bestScore: 100, attempts: 10, correct, masteredAt: NOW.toISOString(), lastPracticedAt: NOW.toISOString() });
  };

  it('is off: after a flawless skill before, five right answers practise the skill the usual way (the owner, Dec 29, 2026)', async () => {
    await setUp('1');
    await masterTheOneBefore();
    const user = openApp();
    await openSkill(user, 'Add to 10');
    for (let n = 0; n < 5; n += 1) {
      await answer(user, sumOnScreen());
      await settled();
      expect(screen.queryByRole('dialog', { name: 'You know this one!' })).toBeNull();
      await passInterruptions(user);
      await screen.findByRole('region', { name: 'Question' });
    }
    // No question was asked at the hardest level as a test, and the skill is not placed past.
    expect((await attempts()).map((a) => a.level)).not.toContain(4);
    expect(await stateOf()).toMatchObject({ placedOut: false, attempts: 5, correct: 5 });
  });

  it('there is no test when the skill before was mastered with a miss on the way', async () => {
    await setUp('1');
    await masterTheOneBefore(9);
    const user = openApp();
    await openSkill(user, 'Add to 10');
    await answer(user, sumOnScreen());
    await settled();
    expect((await attempts()).map((a) => a.level)).toEqual([1]);
  });
});

describe('milestones', () => {
  it('a milestone is not shown twice when the child drops below it and climbs back', async () => {
    await setUp('1');
    const user = openApp();
    await openSkill(user, 'Add to 10');
    // One miss first, so the fast track (five right from the start) does not apply.
    await answer(user, wrongValue());
    await gotIt(user);
    await screen.findByRole('region', { name: 'Question' });
    const seen: string[] = [];
    for (let i = 0; i < 5; i += 1) {
      await answer(user, sumOnScreen());
      await settled();
      seen.push(...(await passInterruptions(user)));
    }
    expect(seen).toEqual(['celebration:50']);
    expect((await stateOf())?.score).toBe(52);

    // Two misses: 52 to 46 to 42.
    for (let i = 0; i < 2; i += 1) {
      await answer(user, wrongValue());
      await gotIt(user);
      await screen.findByRole('region', { name: 'Question' });
    }
    expect((await stateOf())?.score).toBe(42);

    // Back past 50.
    await answer(user, sumOnScreen());
    await settled();
    seen.push(...(await passInterruptions(user)));
    await answer(user, sumOnScreen());
    await settled();
    seen.push(...(await passInterruptions(user)));
    expect((await stateOf())?.score).toBeGreaterThan(50);
    expect(seen.filter((s) => s === 'celebration:50')).toHaveLength(1);
  });

  it('a celebration says what happened, and "Keep going" returns to a new question', async () => {
    await setUp('1');
    const user = openApp();
    await openSkill(user, 'Add to 10');
    // One miss first, so the fast track (five right from the start) does not apply.
    await answer(user, wrongValue());
    await gotIt(user);
    await screen.findByRole('region', { name: 'Question' });
    for (let i = 0; i < 5; i += 1) {
      await answer(user, sumOnScreen());
      await settled();
    }
    expect(screen.getByRole('dialog', { name: 'Halfway there!' })).toBeTruthy();
    expect(JSON.stringify(spoken.said.at(-1))).toContain('Halfway there!');
    await user.click(screen.getByRole('button', { name: /Keep going/ }));
    await screen.findByRole('region', { name: 'Question' });
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('the answer flow', () => {
  it('reads the prompt aloud when a question appears, and praises a right answer with a chime', async () => {
    await setUp('1');
    const user = openApp();
    await openSkill(user, 'Add to 10');
    await waitFor(() => expect(JSON.stringify(spoken.said)).toContain('What is'));
    const before = spoken.said.length;
    await answer(user, sumOnScreen());
    await settled();
    expect(spoken.sounds).toEqual(['unlock', 'chime']);
    // Tapping the option said its number, then the praise, in the recorded voice like everything else,
    // then the next prompt was read, once.
    await waitFor(() => expect(spoken.said.length).toBe(before + 3));
    expect(spoken.said[before]).toEqual([{ number: expect.any(Number) }]);
    expect(PRAISE.map((p) => p.say)).toContainEqual(spoken.said[before + 1]);
    expect(JSON.stringify(spoken.said[before + 2])).toContain('What is');
    await new Promise((r) => setTimeout(r, 150));
    expect(spoken.said.length).toBe(before + 3);
  });

  it('does not read the prompt when auto-speak is off', async () => {
    await setUp('2'); // off by default above grade 1
    const user = openApp();
    await openSkill(user, 'Add to 10');
    expect(spoken.said.filter((say) => JSON.stringify(say).includes('What is'))).toEqual([]);
    // The speaker button still reads it.
    await user.click(screen.getByRole('button', { name: 'Hear the question' }));
    expect(JSON.stringify(spoken.said.at(-1))).toContain('What is');
  });

  it('Submit is off until there is an answer, and inputs lock once it is tapped', async () => {
    await setUp('1');
    const user = openApp();
    await openSkill(user, 'Add to 10');
    expect(screen.getByRole('button', { name: /Submit/ })).toHaveProperty('disabled', true);
    setTimingForTests({ praiseMinMs: 300, praiseMaxMs: 300 });
    await answer(user, sumOnScreen());
    await waitFor(() => expect(document.querySelector('[data-phase="correct"]')).not.toBeNull());
    expect(screen.getByRole('status').textContent).toContain('Correct!');
    expect([...document.querySelectorAll('[data-option]')].every((el) => (el as HTMLButtonElement).disabled)).toBe(true);
    expect(screen.queryByRole('button', { name: /Submit/ })).toBeNull();
    await settled();
  });

  it('ignores a tap in the first 400 ms after a question appears', async () => {
    await setUp('1');
    const user = openApp();
    await openSkill(user, 'Add to 10');
    setTimingForTests({ tapGuardMs: 400 });
    const right = [...document.querySelectorAll('[data-option]')].find((el) => el.getAttribute('aria-label') === String(sumOnScreen()));
    await user.click(right as Element);
    advanceClock(399);
    await user.click(screen.getByRole('button', { name: /Submit/ }));
    expect(await attempts()).toHaveLength(0);
    expect(document.querySelector('[data-phase]')?.getAttribute('data-phase')).toBe('asking');
    advanceClock(1);
    await user.click(screen.getByRole('button', { name: /Submit/ }));
    await settled();
    expect(await attempts()).toHaveLength(1);
  });

  it('when an answer cannot be saved it says so, stays on the question, and a retry saves it once', async () => {
    await setUp('1');
    const user = openApp();
    await openSkill(user, 'Add to 10');
    const store = await repo();
    const real = store.saveAnswer.bind(store);
    let fail = true;
    store.saveAnswer = async (parts) => {
      if (fail) throw new Error('storage is full');
      return real(parts);
    };
    const prompt = screen.getByRole('region', { name: 'Question' }).querySelector('p')?.textContent;
    await answer(user, sumOnScreen());
    expect((await screen.findByRole('alert')).textContent).toContain('could not be saved');
    expect(screen.getByRole('region', { name: 'Question' }).querySelector('p')?.textContent).toBe(prompt);
    expect((await stateOf())?.score ?? 0).toBe(0);
    expect(recentErrors().map((e) => e.message)).toContain('storage is full');

    fail = false;
    // The answer owed is locked and the button says so: what is saved is the answer first given.
    expect([...document.querySelectorAll('[data-option]')].every((each) => (each as HTMLButtonElement).disabled)).toBe(true);
    await user.click(screen.getByRole('button', { name: /Try again/ }));
    await settled();
    expect(await attempts()).toHaveLength(1); // not two
    expect((await stateOf())?.score).toBe(10);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('never stops for a break: practice carries on past the session length, until the child leaves', async () => {
    await setUp('1', { sessionLength: 3 });
    const user = openApp();
    await openSkill(user, 'Add to 10');
    for (let i = 0; i < 7; i += 1) {
      await answer(user, sumOnScreen());
      await settled();
      await passInterruptionsExceptBreak(user);
      // No break card, and nothing that says the skill is done.
      expect(document.querySelector('[data-break]')).toBeNull();
      expect(screen.queryByRole('button', { name: /All done|Stop for now/ })).toBeNull();
      expect(screen.getByRole('region', { name: 'Question' })).toBeTruthy();
    }
    expect(document.querySelector('[data-answered]')?.textContent).toBe('7');
    await holdHome();
    expect(await screen.findByRole('heading', { name: 'Robin' })).toBeTruthy();
    // Leaving closed the session.
    await waitFor(async () => expect((await (await repo()).listSessions('kid-1'))[0]?.endedAt).not.toBeNull());
  });

  it('the medal offers the games', async () => {
    await setUp('1');
    const store = await repo();
    await store.saveSkillState({ ...newSkillState('kid-1', 'M-K-C4', NOW.toISOString()), score: 97, bestScore: 97, attempts: 20, correct: 20, streak: 5, recent: [true, true, true, true, true] });
    const user = openApp();
    await openSkill(user, 'Add to 10');
    for (let i = 0; i < 4 && !document.querySelector('[data-celebration="100"]'); i += 1) {
      await answer(user, sumOnScreen());
      await settled();
    }
    const medal = document.querySelector('[data-celebration="100"]') as HTMLElement;
    expect(medal).not.toBeNull();
    expect(await screen.findByRole('button', { name: /Play Pairs/ })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: /Play Pairs/ }));
    await waitFor(() => expect(document.querySelectorAll('[data-card]')).toHaveLength(12));
  });

  it('shows the timer only when the parent turned it on', async () => {
    await setUp('1');
    const user = openApp();
    await openSkill(user, 'Add to 10');
    expect(document.querySelector('[data-time]')).toBeNull();
    expect(document.querySelector('[data-answered]')?.textContent).toBe('0');
  });

  it('with the timer on, the time is shown', async () => {
    await setUp('1', { showTimer: true });
    const user = openApp();
    await openSkill(user, 'Add to 10');
    expect(document.querySelector('[data-time]')?.textContent).toBe('0:00');
  });

  it('picks up where the child left off, and never repeats the question just answered', async () => {
    await setUp('1');
    const user = openApp();
    await openSkill(user, 'Add to 10');
    for (let i = 0; i < 3; i += 1) {
      await answer(user, sumOnScreen());
      await settled();
    }
    await holdHome();
    await screen.findByRole('heading', { name: 'Robin' });
    const tile = await findOnMath(user, 'Add to 10');
    expect(tile.getAttribute('aria-label')).toBe('Add to 10. Score 31');
    await user.click(tile);
    await screen.findByRole('region', { name: 'Question' });
    expect(document.querySelector('[data-score]')?.getAttribute('data-score')).toBe('31');
    await answer(user, sumOnScreen());
    await settled();
    const log = await attempts();
    expect(log).toHaveLength(4);
    expect(new Set(log.map((a) => a.snapshot.prompt)).size).toBe(4);
    expect((await (await repo()).listSessions('kid-1')).length).toBe(2);
  });
});

async function passInterruptionsExceptBreak(user: ReturnType<typeof openApp>): Promise<void> {
  const celebration = document.querySelector('[data-celebration]');
  if (celebration) await user.click(screen.getByRole('button', { name: /Keep going/ }));
}

describe('getting to a skill', () => {
  it('with no child chosen, a skill or the home path goes back to the profile picker', async () => {
    await setUp('1');
    openApp('/skill/M-K-C4');
    expect(await screen.findByRole('button', { name: 'Robin' })).toBeTruthy();
    expect(useAppStore.getState().child).toBeNull();
  });

  it('a skill that does not exist goes back to home', async () => {
    const child = await setUp('1');
    useAppStore.getState().setChild(child);
    openApp('/skill/M-9-Z9');
    expect(await screen.findByRole('heading', { name: 'Robin' })).toBeTruthy();
    expect(await screen.findByRole('button', { name: /^Math$/ })).toBeTruthy();
  });
});

describe('a run through today\'s plan (Nov 21, 2026)', () => {
  it('practice opened with ?run=2 hands back to /play after 2 answers, which says what is next', async () => {
    const child = await setUp('1');
    useAppStore.getState().setChild(child);
    const user = openApp('/skill/M-K-C4?run=2');
    for (let i = 0; i < 2; i += 1) {
      await screen.findByRole('region', { name: 'Question' });
      await answer(user, sumOnScreen());
      await settled();
      await passInterruptions(user);
    }
    expect(await screen.findByRole('dialog', { name: /^Next up: / })).toBeTruthy();
    expect(await attempts()).toHaveLength(2);
  });

  // Add to 10 two points short of its medal, practised before today: one right answer masters it.
  const nearlyMastered = async (): Promise<void> => {
    const at = new Date(NOW.getTime() - 86_400_000).toISOString();
    await (await repo()).saveSkillState({ ...newSkillState('kid-1', 'M-K-C4', at), score: 98, bestScore: 98, streak: 3, attempts: 30, correct: 28, recent: Array.from({ length: 10 }, () => true), lastPracticedAt: at });
  };
  const masterOnItsPart = async (planPractice: ('math' | 'ela')[]) => {
    const child = await setUp('K', { planPractice, planNew: false, planMixed: false });
    await nearlyMastered();
    useAppStore.getState().setChild(child);
    const user = openApp(`/skill/M-K-C4?run=${KEEP_GOING_QUESTIONS}`);
    await screen.findByRole('region', { name: 'Question' });
    await answer(user, sumOnScreen());
    await settled();
    expect(await screen.findByRole('heading', { name: 'Mastered!' })).toBeTruthy();
    return user;
  };

  it('a skill mastered on its part says "Next one" while the plan has more, and the run goes on (Nov 22, 2026)', async () => {
    const user = await masterOnItsPart(['math', 'ela']);
    expect(screen.queryByRole('button', { name: /All done/ })).toBeNull();
    await user.click(screen.getByRole('button', { name: /Next one/ }));
    expect(await screen.findByRole('dialog', { name: /^Next up: Language Arts/ })).toBeTruthy();
  });

  it('on the plan\'s last part the medal says "All done", and the run ends at home (Nov 22, 2026)', async () => {
    const user = await masterOnItsPart(['math']);
    expect(screen.queryByRole('button', { name: /Next one/ })).toBeNull();
    await user.click(screen.getByRole('button', { name: /All done/ }));
    expect(await screen.findByRole('heading', { name: 'Robin' })).toBeTruthy();
  });

  // Two points short of the medal it had before: a review took it.
  const nearlyBack = async (path: string) => {
    const child = await setUp('K', { planPractice: ['math'], planNew: false, planMixed: false });
    const at = new Date(NOW.getTime() - 86_400_000).toISOString();
    await (await repo()).saveSkillState({ ...newSkillState('kid-1', 'M-K-C4', at), score: 98, bestScore: 100, streak: 3, attempts: 30, correct: 28, recent: Array.from({ length: 10 }, () => true), lastPracticedAt: at });
    useAppStore.getState().setChild(child);
    const user = openApp(path);
    await screen.findByRole('region', { name: 'Question' });
    await answer(user, sumOnScreen());
    await settled();
    return user;
  };

  for (const path of ['/skill/M-K-C4', `/skill/M-K-C4?run=${KEEP_GOING_QUESTIONS}`]) {
    it(`a medal won back shows a quieter card, says so, and ends the practice (${path})`, async () => {
      const user = await nearlyBack(path);
      expect(await screen.findByRole('heading', { name: "You've got it again!" })).toBeTruthy();
      expect(JSON.stringify(spoken.said)).toContain("You've got it again!");
      expect(spoken.sounds).not.toContain('fanfare');
      expect(screen.queryByRole('button', { name: /Play Pairs/ })).toBeNull();
      expect((await stateOf())?.masteredAt).toBeTruthy();
      await user.click(screen.getByRole('button', { name: /All done/ }));
      expect(await screen.findByRole('heading', { name: 'Robin' })).toBeTruthy();
    });
  }
});
