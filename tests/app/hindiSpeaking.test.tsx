import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SAY_IT_COUNT, dayNumber, heardWords, hindiLevelOf, phraseOfDay, phraseWords, sayItWords } from '../../src/app/hindiSpeaking';
import { useAppStore } from '../../src/app/store';
import type { RecordingsApi } from '../../src/audio/recordingsApi';
import { setRecordingsApiForTests } from '../../src/audio/recordingsApi';
import type { Mic } from '../../src/audio/recordingsMic';
import { MicError, setMicForTests } from '../../src/audio/recordingsMic';
import DailyPhrase from '../../src/components/DailyPhrase';
import SayIt, { SAY_IT_MAX_MS, TAKE_LIMIT_MS } from '../../src/components/SayIt';
import { CATALOGUE } from '../../src/content/catalogue';
import { HINDI_PHRASES } from '../../src/content/data/hindi/phrases';
import { HINDI_WORDS } from '../../src/content/data/hindi/words';
import { generateQuestion } from '../../src/content/registry';
import { freezeClock } from '../../src/lib/clock';
import { openRepo } from '../../src/storage/index';
import type { Attempt } from '../../src/storage/schema';
import { defaultSettings, newSkillState, withHindi } from '../../src/storage/schema';
import { NOW, openApp, setUp } from './practiceHelpers';

// Speaking Hindi (plan section 22): record and compare, never scored and never saved; and the day's "say this to
// someone" phrase, shown and never ticked.

const heard = vi.hoisted(() => ({ said: [] as { text: string; who: unknown }[], played: [] as ArrayBuffer[], order: [] as string[] }));
vi.mock('../../src/audio/speech', async (original) => ({
  ...(await original<typeof import('../../src/audio/speech')>()),
  speak: async (say: { text?: string }[] | string[], _rate?: number, _pace?: string, who: unknown = 'sprout') => {
    const text = say.map((part) => (typeof part === 'string' ? part : (part.text ?? ''))).join(' ');
    heard.said.push({ text, who });
    heard.order.push(`model:${text}`);
    return true;
  },
  stop: () => undefined,
  isSpeechAvailable: () => true,
}));
vi.mock('../../src/audio/clips', async (original) => ({
  ...(await original<typeof import('../../src/audio/clips')>()),
  playBytes: async (bytes: ArrayBuffer) => {
    heard.played.push(bytes);
    heard.order.push('take');
    return true;
  },
}));

const TODAY = '2026-03-09';
const tone = (seconds: number, rate = 48_000): Float32Array => Float32Array.from({ length: Math.round(seconds * rate) }, (_, i) => Math.sin(i / 20) * 0.4);

// A microphone that hears a short word, and counts what it was asked to do.
function fakeMic(samples: Float32Array = tone(0.5)): Mic & { starts: number; stops: number; cancels: number } {
  const counts = {
    starts: 0,
    stops: 0,
    cancels: 0,
    async start() {
      counts.starts += 1;
      return {
        mimeType: 'audio/mp4',
        async stop() {
          counts.stops += 1;
          return { samples, sampleRate: 48_000 };
        },
        cancel() {
          counts.cancels += 1;
        },
      };
    },
  };
  return counts;
}

// Any call to the server for recordings fails the test that did not expect it.
const serverCalls: string[] = [];
const watchedApi = (): RecordingsApi => ({
  list: async () => (serverCalls.push('list'), []),
  fetch: async () => (serverCalls.push('fetch'), new ArrayBuffer(1)),
  save: async () => (serverCalls.push('save'), 'v1'),
  remove: async () => void serverCalls.push('remove'),
});

beforeEach(() => {
  heard.said = [];
  heard.played = [];
  heard.order = [];
  serverCalls.length = 0;
  setRecordingsApiForTests(watchedApi());
});

describe('the phrase of the day', () => {
  it('is the same all day and changes the next day', () => {
    expect(phraseOfDay(1, TODAY)).toBe(phraseOfDay(1, TODAY));
    expect(phraseOfDay(1, '2026-03-10')).not.toBe(phraseOfDay(1, TODAY));
    expect(dayNumber('2026-03-10') - dayNumber(TODAY)).toBe(1);
    // Across a month end and a year end the days still follow on.
    expect(dayNumber('2026-04-01') - dayNumber('2026-03-31')).toBe(1);
    expect(dayNumber('2027-01-01') - dayNumber('2026-12-31')).toBe(1);
  });

  it("is one of the child's own Hindi level, and goes round every phrase of that level before repeating", () => {
    for (const level of [1, 2, 3, 4, 5]) {
      const pool = HINDI_PHRASES.filter((phrase) => phrase.level === level);
      const seen = new Set<string>();
      for (let i = 0; i < pool.length; i += 1) {
        const phrase = phraseOfDay(level, new Date(Date.UTC(2026, 2, 9 + i)).toISOString().slice(0, 10));
        expect(phrase.level).toBe(level);
        seen.add(phrase.id);
      }
      expect(seen.size).toBe(pool.length);
    }
    // Above the last level with phrases a child keeps that level's; a level that makes no sense is level 1.
    expect(phraseOfDay(7, TODAY).level).toBe(5);
    expect(phraseOfDay(0, TODAY).level).toBe(1);
  });

  it("uses the girl's words only where they differ and only when asked for", () => {
    const changes = HINDI_PHRASES.find((phrase) => phrase.girl !== undefined);
    const same = HINDI_PHRASES.find((phrase) => phrase.girl === undefined);
    if (!changes?.girl || !same) throw new Error('the phrase list has lost its two kinds');
    expect(phraseWords(changes, false)).toEqual({ hi: changes.hi, say: changes.say });
    expect(phraseWords(changes, true)).toEqual(changes.girl);
    expect(phraseWords(same, true)).toEqual({ hi: same.hi, say: same.say });
  });

  it("follows the child's Hindi level: the highest level they have answered at or been placed past", () => {
    const hindi = CATALOGUE.filter((skill) => skill.subject === 'hindi');
    const first = hindi.find((skill) => skill.hindi?.level === 1);
    if (!first) throw new Error('no level 1 Hindi skill');
    const state = (skillId: string, attempts: number, placedOut = false) => ({ ...newSkillState('kid-1', skillId, NOW.toISOString()), attempts, placedOut });
    expect(hindiLevelOf([])).toBe(1);
    expect(hindiLevelOf([state(first.id, 4)])).toBe(1);
    // Math never moves it, and a Hindi skill not yet touched does not either.
    expect(hindiLevelOf([state('M-K-A1', 30), ...hindi.map((skill) => state(skill.id, 0))])).toBe(1);
    const top = Math.max(...hindi.map((skill) => skill.hindi?.level ?? 1));
    const highest = hindi.find((skill) => skill.hindi?.level === top);
    if (highest) expect(hindiLevelOf([state(first.id, 4), state(highest.id, 0, true)])).toBe(top);
  });
});

describe('the words to say with Mithu', () => {
  const pictured = HINDI_WORDS.filter((word) => word.level === 1 && word.emoji !== null);

  it('are five level 1 words with pictures before the child has heard any, starting somewhere new each day', () => {
    const words = sayItWords([], TODAY);
    expect(words).toHaveLength(SAY_IT_COUNT);
    for (const word of words) expect(pictured.some((each) => each.hi === word.hi && each.emoji === word.emoji)).toBe(true);
    expect(new Set(words.map((word) => word.hi)).size).toBe(SAY_IT_COUNT);
    expect(sayItWords([], TODAY)).toEqual(words);
    expect(sayItWords([], '2026-03-10')[0]).toEqual(words[1]);
  });

  it('are the words heard most lately first, each once, with their pictures, made up to five', () => {
    const [a, b] = pictured;
    if (!a || !b) throw new Error('no pictured words');
    const words = sayItWords([b.hi, a.hi, b.hi, ` ${a.hi} `], TODAY);
    expect(words.slice(0, 2)).toEqual([{ hi: b.hi, emoji: b.emoji }, { hi: a.hi, emoji: a.emoji }]);
    expect(words).toHaveLength(SAY_IT_COUNT);
    expect(new Set(words.map((word) => word.hi)).size).toBe(SAY_IT_COUNT);
    // A word with no picture is still said, shown as its letters alone.
    expect(sayItWords(['माँ'], TODAY)[0]).toEqual({ hi: 'माँ', emoji: null });
    expect(sayItWords(Array.from({ length: 9 }, (_, i) => pictured[i]?.hi ?? ''), TODAY)).toHaveLength(SAY_IT_COUNT);
  });

  it("come from the child's recent Hindi answers: the word each question asked for", () => {
    const skill = CATALOGUE.find((each) => each.id === 'H-1E1');
    if (!skill) throw new Error('H-1E1 is gone');
    const attempt = (seed: number, at: string, change: Partial<Attempt> = {}): Attempt => ({ id: `a-${seed}-${at}`, childId: 'kid-1', skillId: skill.id, sessionId: 's1', level: 1, seed, itemType: 'choice', response: { index: 0 }, source: 'app', contentVersion: skill.version, snapshot: { prompt: '', correct: '', given: '' }, correct: true, hinted: false, ms: 3000, scoreBefore: 0, scoreAfter: 0, kind: 'practice', day: TODAY, createdAt: at, ...change });
    const wordOf = (seed: number): unknown => generateQuestion(skill.id, 1, seed).facts.word;
    const words = heardWords([attempt(3, '2026-03-08T10:00:00.000Z'), attempt(11, '2026-03-09T10:00:00.000Z'), attempt(5, '2026-03-09T09:00:00.000Z')]);
    // Newest first.
    expect(words).toEqual([wordOf(11), wordOf(5), wordOf(3)]);
    // An answer from an older version of the skill, and one from another subject, give nothing.
    expect(heardWords([attempt(3, '2026-03-08T10:00:00.000Z', { contentVersion: skill.version + 1 })])).toEqual([]);
    expect(heardWords([attempt(3, '2026-03-08T10:00:00.000Z', { skillId: 'M-K-A1', contentVersion: CATALOGUE.find((each) => each.id === 'M-K-A1')?.version ?? 1 })])).toEqual([]);
    expect(heardWords([attempt(3, '2026-03-08T10:00:00.000Z', { skillId: 'H-nothing' })])).toEqual([]);
  });

  it('are always Hindi: an answer on the letters track, which names its word by id, gives the word as it is written', () => {
    let given = 0;
    for (const skill of CATALOGUE.filter((each) => each.subject === 'hindi')) {
      for (let seed = 1; seed <= 6; seed += 1) {
        const attempt: Attempt = { id: `a-${seed}`, childId: 'kid-1', skillId: skill.id, sessionId: 's1', level: 1, seed, itemType: 'choice', response: { index: 0 }, source: 'app', contentVersion: skill.version, snapshot: { prompt: '', correct: '', given: '' }, correct: true, hinted: false, ms: 3000, scoreBefore: 0, scoreAfter: 0, kind: 'practice', day: TODAY, createdAt: `${TODAY}T10:00:00.000Z` };
        for (const word of heardWords([attempt])) {
          given += 1;
          expect(word, skill.id).not.toMatch(/[A-Za-z]/);
        }
      }
    }
    expect(given).toBeGreaterThan(50);
  });
});

describe('DailyPhrase', () => {
  beforeEach(() => freezeClock(NOW));

  it("shows a child today's phrase in Devanagari with a speaker, and no English letters", async () => {
    const user = userEvent.setup();
    render(<DailyPhrase level={1} rate={0.7} />);
    const phrase = phraseOfDay(1, TODAY);
    const card = screen.getByRole('region', { name: 'Say this to someone today' });
    expect(card.getAttribute('data-daily-phrase')).toBe(phrase.id);
    expect(card.textContent).toBe(phrase.hi);
    expect(card.textContent).not.toMatch(/[A-Za-z]/);
    expect(card.querySelector('[data-hindi]')?.getAttribute('lang')).toBe('hi');
    // Nothing to tick, nothing to answer: one button, the speaker.
    const buttons = within(card).getAllByRole('button');
    expect(buttons).toHaveLength(1);
    expect(card.querySelector('input')).toBeNull();
    await user.click(buttons[0] as HTMLElement);
    expect(heard.said).toEqual([{ text: phrase.hi, who: 'mithu' }]);
  });

  it('shows a grown-up how it is said and what it means too', () => {
    render(<DailyPhrase level={2} grownUp />);
    const phrase = phraseOfDay(2, TODAY);
    const card = screen.getByRole('region', { name: "Today's Hindi phrase" });
    expect(card.textContent).toContain(phrase.hi);
    expect(card.querySelector('[data-phrase-say]')?.textContent).toBe(`Said: ${phrase.say}`);
    expect(card.querySelector('[data-phrase-means]')?.textContent).toBe(`Means: ${phrase.en}`);
  });

  it('is the same phrase however often it is drawn that day, and saves nothing', async () => {
    const first = render(<DailyPhrase level={1} />);
    const id = first.container.querySelector('[data-daily-phrase]')?.getAttribute('data-daily-phrase');
    first.unmount();
    freezeClock(new Date(2026, 2, 9, 23, 50));
    const later = render(<DailyPhrase level={1} />);
    expect(later.container.querySelector('[data-daily-phrase]')?.getAttribute('data-daily-phrase')).toBe(id);
    later.unmount();
    freezeClock(new Date(2026, 2, 10, 0, 10));
    const next = render(<DailyPhrase level={1} />);
    expect(next.container.querySelector('[data-daily-phrase]')?.getAttribute('data-daily-phrase')).not.toBe(id);
    expect(await (await openRepo()).repo.listChildren()).toEqual([]);
  });
});

describe('SayIt', () => {
  const WORD = { hi: 'बिल्ली', emoji: '🐱' };
  const phase = (): string | null => document.querySelector('[data-say-it]')?.getAttribute('data-say-it') ?? null;
  const button = (name: string): HTMLButtonElement => screen.getByRole('button', { name }) as HTMLButtonElement;

  it('shows the picture and the word, says the model, then waits for the child', async () => {
    setMicForTests(fakeMic());
    render(<SayIt word={WORD} onDone={() => undefined} rate={0.7} />);
    await waitFor(() => expect(phase()).toBe('ready'));
    expect(heard.said).toEqual([{ text: 'बिल्ली', who: 'mithu' }]);
    const card = screen.getByRole('region', { name: 'Say it' });
    expect(card.querySelector('[data-emoji="🐱"], [aria-hidden="true"]')).not.toBeNull();
    expect(card.querySelector('[data-hindi]')?.textContent).toBe('बिल्ली');
    // Every control is a drawing with a name for a screen reader: no words to read, no English letters, no clock.
    expect(card.textContent).toBe('बिल्ली');
    for (const control of within(card).getAllByRole('button')) {
      expect(control.querySelector('[data-icon]')).not.toBeNull();
      expect(control.getAttribute('aria-label')).toBeTruthy();
    }
    expect(within(card).getAllByRole('button').map((control) => control.getAttribute('aria-label'))).toEqual(['Hear it', 'Say it', 'Done']);
    expect(card.querySelector('progress, [role="timer"], [role="progressbar"]')).toBeNull();
  });

  it('records the child, then plays the model and the child one after the other, and offers Again and Done', async () => {
    const user = userEvent.setup();
    const microphone = fakeMic();
    setMicForTests(microphone);
    render(<SayIt word={WORD} onDone={() => undefined} />);
    await waitFor(() => expect(phase()).toBe('ready'));
    heard.order = [];

    await user.click(button('Say it'));
    await waitFor(() => expect(phase()).toBe('recording'));
    expect(microphone.starts).toBe(1);
    expect(document.querySelector('[data-say-mic] [data-icon="stop"]')).not.toBeNull();
    await user.click(button('Stop'));
    await waitFor(() => expect(phase()).toBe('compared'));
    expect(heard.order).toEqual(['model:बिल्ली', 'take']);
    // The take is the child's own voice, tidied: a small WAV file, in memory.
    expect(new TextDecoder().decode((heard.played[0] ?? new ArrayBuffer(0)).slice(0, 4))).toBe('RIFF');
    expect(screen.getByRole('button', { name: 'Again' })).toBeTruthy();
    expect(button('Done').disabled).toBe(false);
    // Never right or wrong.
    expect(document.body.textContent).not.toMatch(/right|wrong|correct|score|not quite|great/i);

    // Again: the model once more, then the microphone waits for a new take.
    await user.click(button('Again'));
    await waitFor(() => expect(phase()).toBe('ready'));
    expect(screen.queryByRole('button', { name: 'Again' })).toBeNull();
    await user.click(button('Say it'));
    await waitFor(() => expect(phase()).toBe('recording'));
    expect(microphone.starts).toBe(2);
  });

  it('stops by itself after four seconds, with no clock shown', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const user = userEvent.setup({ advanceTimers: (ms) => vi.advanceTimersByTime(ms) });
      const microphone = fakeMic();
      setMicForTests(microphone);
      render(<SayIt word={WORD} onDone={() => undefined} />);
      await waitFor(() => expect(phase()).toBe('ready'));
      await user.click(button('Say it'));
      await waitFor(() => expect(phase()).toBe('recording'));
      expect(SAY_IT_MAX_MS).toBe(4000);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(SAY_IT_MAX_MS - 100);
      });
      expect(microphone.stops).toBe(0);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(200);
      });
      await waitFor(() => expect(phase()).toBe('compared'));
      expect(microphone.stops).toBe(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('a microphone that never hands over its take is let go, and Done is never shut', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const user = userEvent.setup({ advanceTimers: (ms) => vi.advanceTimersByTime(ms) });
      let cancels = 0;
      setMicForTests({ start: async () => ({ mimeType: 'audio/mp4', stop: () => new Promise(() => undefined), cancel: () => void (cancels += 1) }) });
      let finished = 0;
      render(<SayIt word={WORD} onDone={() => (finished += 1)} />);
      await waitFor(() => expect(phase()).toBe('ready'));
      await user.click(button('Say it'));
      await waitFor(() => expect(phase()).toBe('recording'));
      expect(button('Done').disabled).toBe(false);
      await user.click(button('Stop'));
      await act(async () => {
        await vi.advanceTimersByTimeAsync(TAKE_LIMIT_MS + 50);
      });
      expect(phase()).toBe('ready');
      expect(cancels).toBe(1);
      await user.click(button('Done'));
      expect(finished).toBe(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('never saves and never uploads: no attempt, no score, no recording, no request', async () => {
    const user = userEvent.setup();
    const kid = await setUp('K', withHindi(defaultSettings('K'), true));
    const { repo } = await openRepo();
    const before = { attempts: await repo.listAttempts(kid.id, {}), states: await repo.getSkillStates(kid.id), sessions: await repo.listSessions(kid.id) };
    const calls: string[] = [];
    vi.stubGlobal('fetch', async (url: string) => {
      calls.push(url);
      return new Response('{}', { status: 200 });
    });
    const microphone = fakeMic();
    setMicForTests(microphone);
    let finished = 0;
    const view = render(<SayIt word={WORD} onDone={() => (finished += 1)} />);
    await waitFor(() => expect(phase()).toBe('ready'));
    await user.click(button('Say it'));
    await waitFor(() => expect(phase()).toBe('recording'));
    await user.click(button('Stop'));
    await waitFor(() => expect(phase()).toBe('compared'));
    await user.click(button('Done'));
    expect(finished).toBe(1);
    view.unmount();

    expect(await repo.listAttempts(kid.id, {})).toEqual(before.attempts);
    expect(await repo.getSkillStates(kid.id)).toEqual(before.states);
    expect(await repo.listSessions(kid.id)).toEqual(before.sessions);
    expect(calls).toEqual([]);
    expect(serverCalls).toEqual([]);
  });

  it('drops a take that is still running when the card goes away', async () => {
    const user = userEvent.setup();
    const microphone = fakeMic();
    setMicForTests(microphone);
    const view = render(<SayIt word={WORD} onDone={() => undefined} />);
    await waitFor(() => expect(phase()).toBe('ready'));
    await user.click(button('Say it'));
    await waitFor(() => expect(phase()).toBe('recording'));
    view.unmount();
    expect(microphone.cancels).toBe(1);
    expect(microphone.stops).toBe(0);
    expect(heard.played).toEqual([]);
  });

  it('with the microphone refused it quietly becomes listen and repeat: the model twice, then Done, and no error', async () => {
    const user = userEvent.setup();
    setMicForTests({
      start: async () => {
        throw new MicError('refused');
      },
    });
    let finished = 0;
    render(<SayIt word={WORD} onDone={() => (finished += 1)} />);
    await waitFor(() => expect(phase()).toBe('ready'));
    heard.order = [];
    await user.click(button('Say it'));
    await waitFor(() => expect(phase()).toBe('compared'));
    expect(heard.order).toEqual(['model:बिल्ली', 'model:बिल्ली']);
    expect(heard.played).toEqual([]);
    const card = screen.getByRole('region', { name: 'Say it' });
    expect(card.getAttribute('data-say-mode')).toBe('repeat');
    // No microphone button any more, no Again, nothing said about what went wrong.
    expect(within(card).getAllByRole('button').map((control) => control.getAttribute('aria-label'))).toEqual(['Hear it', 'Done']);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByRole('status')).toBeNull();
    expect(card.textContent).toBe('बिल्ली');
    await user.click(button('Done'));
    expect(finished).toBe(1);
  });

  it('a take with no sound in it is simply not a take: the microphone waits again', async () => {
    const user = userEvent.setup();
    setMicForTests(fakeMic(new Float32Array(48_000)));
    render(<SayIt word={WORD} onDone={() => undefined} />);
    await waitFor(() => expect(phase()).toBe('ready'));
    await user.click(button('Say it'));
    await waitFor(() => expect(phase()).toBe('recording'));
    await user.click(button('Stop'));
    await waitFor(() => expect(phase()).toBe('ready'));
    expect(heard.played).toEqual([]);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('a word with no picture is shown as its letters alone', async () => {
    setMicForTests(fakeMic());
    render(<SayIt word={{ hi: 'माँ', emoji: null }} onDone={() => undefined} />);
    await waitFor(() => expect(phase()).toBe('ready'));
    expect(document.querySelector('[data-say-it] img')).toBeNull();
    expect(screen.getByRole('region', { name: 'Say it' }).textContent).toBe('माँ');
  });
});

describe('on the screens', () => {
  const hindiChild = async (homeView: 'list' | 'garden') => {
    const kid = await setUp('K', { ...withHindi(defaultSettings('K'), true), homeView, preReader: false });
    useAppStore.getState().setChild(kid);
    return kid;
  };

  it.each(['list', 'garden'] as const)("home (%s) shows today's phrase for a child with Hindi on", async (homeView) => {
    await hindiChild(homeView);
    openApp('/home');
    const card = await screen.findByRole('region', { name: 'Say this to someone today' });
    expect(card.getAttribute('data-daily-phrase')).toBe(phraseOfDay(1, TODAY).id);
    expect(document.querySelectorAll('[data-daily-phrase]')).toHaveLength(1);
  });

  it.each(['list', 'garden'] as const)('home (%s) shows no phrase for a child with Hindi off', async (homeView) => {
    const kid = await setUp('K', { homeView, preReader: false });
    useAppStore.getState().setChild(kid);
    openApp('/home');
    await screen.findByRole('group', { name: 'Places to go' });
    await waitFor(() => expect(document.querySelector('[data-home-view]')).not.toBeNull());
    expect(document.querySelector('[data-daily-phrase]')).toBeNull();
  });

  it('the Hindi page has the phrase and "Say it with Mithu": five words, one at a time, and back to the card', async () => {
    await hindiChild('list');
    setMicForTests(fakeMic());
    const user = openApp('/subject/hindi');
    await screen.findByRole('region', { name: 'Say this to someone today' });
    const card = await screen.findByRole('region', { name: 'Say it with Mithu' });
    expect(card.querySelector('[data-character="mithu"]')).not.toBeNull();
    const start = within(card).getByRole('button', { name: 'Say it' });
    await waitFor(() => expect((start as HTMLButtonElement).disabled).toBe(false));
    const expected = sayItWords([], TODAY);
    await user.click(start);
    for (const word of expected) {
      await waitFor(() => expect(card.querySelector('[data-say-it] [data-hindi]')?.textContent).toBe(word.hi));
      await waitFor(() => expect(card.querySelector('[data-say-it]')?.getAttribute('data-say-it')).toBe('ready'));
      await user.click(within(card).getByRole('button', { name: 'Done' }));
    }
    await waitFor(() => expect(card.getAttribute('data-say-it-card')).toBe('closed'));
    expect(heard.said.map((line) => line.text)).toEqual(expect.arrayContaining(expected.map((word) => word.hi)));
    expect(serverCalls).toEqual([]);
  });

  it("the grown-ups' dashboard shows the same phrase with how it is said and what it means", async () => {
    await setUp('K', withHindi(defaultSettings('K'), true));
    openApp('/parent/dashboard');
    const panel = await screen.findByRole('region', { name: 'Hindi phrase of the day' });
    const phrase = phraseOfDay(1, TODAY);
    expect(panel.textContent).toContain(phrase.hi);
    expect(panel.textContent).toContain(`Said: ${phrase.say}`);
    expect(panel.textContent).toContain(`Means: ${phrase.en}`);
  });

  it("the dashboard has no Hindi phrase for a child with Hindi off", async () => {
    await setUp('K');
    openApp('/parent/dashboard');
    await screen.findByRole('region', { name: 'Practice' });
    expect(screen.queryByRole('region', { name: 'Hindi phrase of the day' })).toBeNull();
  });
});
