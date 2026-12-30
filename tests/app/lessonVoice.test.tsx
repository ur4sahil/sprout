import { act, render, renderHook, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TIMING, praiseLimitMs, readingMs, setTimingForTests } from '../../src/app/timing';
import { useTeach } from '../../src/app/useTeach';
import { useAppStore } from '../../src/app/store';
import { LINES } from '../../src/audio/lines';
import { spokenSteps } from '../../src/audio/stepSay';
import { resetVoice, setVoiceOn, voiceText } from '../../src/audio/voice';
import DailyPhrase from '../../src/components/DailyPhrase';
import HintPanel from '../../src/components/HintPanel';
import TeachLesson from '../../src/components/TeachLesson';
import { exampleFor } from '../../src/app/hints';
import { generateQuestion } from '../../src/content/registry';
import { moment, scene } from '../../src/lessons/build';
import type { Lesson } from '../../src/lessons/types';
import { openApp, setUp } from './practiceHelpers';

// The voice in a lesson, a hint and on the way out of a screen (the audit of Dec 30, 2026). The stand-in voice says
// each line until the test ends it.

const voice = vi.hoisted(() => ({ said: [] as string[], ends: [] as (() => void)[], stops: 0, silent: false }));
vi.mock('../../src/audio/speech', async (original) => ({
  ...(await original<typeof import('../../src/audio/speech')>()),
  speak: (say: unknown[]) => {
    voice.said.push(say.map((part) => (typeof part === 'string' ? part : JSON.stringify(part))).join(''));
    if (voice.silent) return Promise.resolve(false);
    return new Promise<boolean>((resolve) => voice.ends.push(() => resolve(true)));
  },
  stop: () => {
    voice.stops += 1;
  },
  isSpeechAvailable: () => true,
}));
vi.mock('../../src/audio/sfx', async (original) => ({
  ...(await original<typeof import('../../src/audio/sfx')>()),
  playSfx: () => undefined,
}));

const question = generateQuestion('M-K-A1', 1, 3);
const n = Number(question.facts.n);
const lesson: Lesson = {
  look: 'rich',
  parts: [
    { kind: 'show', moment: moment(['First moment.'], 'First', scene([])) },
    { kind: 'show', moment: moment(['Second moment.'], 'Second', scene([])) },
    { kind: 'turn', turn: { question, why: [moment(['Count with me.'], 'Count with me', scene([]))] } },
    { kind: 'show', moment: moment(['Last moment.'], 'Last', scene([])) },
  ],
};
let fetched: { text: string; pace?: string }[];
const usual = TIMING.praiseMaxMs;

beforeEach(() => {
  voice.said = [];
  voice.ends = [];
  voice.stops = 0;
  voice.silent = false;
  fetched = [];
  setTimingForTests({ momentGapMs: 0 });
  resetVoice();
  setVoiceOn(true);
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (url !== '/api/voice') throw new TypeError('Failed to fetch');
    fetched.push(JSON.parse(String(init?.body)) as { text: string; pace?: string });
    return new Response(new TextEncoder().encode('mp3'), { status: 200, headers: { 'Content-Type': 'audio/mpeg' } });
  });
});
afterEach(() => {
  setTimingForTests({ praiseMaxMs: usual });
  resetVoice();
  vi.unstubAllGlobals();
});
const end = async (index: number): Promise<void> => act(async () => voice.ends[index]?.());
const teach = (held = false) => <TeachLesson lesson={lesson} rate={0.85} who="pip" onPractise={() => undefined} held={held} />;

describe('a lesson', () => {
  it("asks early for each line at the pace it is said at: a turn's question at the normal one", async () => {
    render(teach());
    await waitFor(() => expect(fetched).toHaveLength(5));
    const prompt = voiceText(question.prompt.speak);
    expect(fetched.filter((each) => each.text === prompt).map((each) => each.pace)).toEqual([undefined]);
    expect(fetched.filter((each) => each.text !== prompt).map((each) => each.pace)).toEqual(Array(4).fill('lesson'));
  });

  it('under a video keeps its place and says nothing, then says the same moment again', async () => {
    const view = render(teach());
    await waitFor(() => expect(voice.said).toHaveLength(1));
    await end(0);
    await waitFor(() => expect(voice.said.at(-1)).toBe('Second moment.'));
    view.rerender(teach(true));
    await end(1);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(voice.said).toHaveLength(2);
    view.rerender(teach(false));
    await waitFor(() => expect(voice.said).toHaveLength(3));
    expect(voice.said[2]).toBe('Second moment.');
  });

  it('holds each picture for a reading time when nothing could say it, and moves on at once when it was said', async () => {
    setTimingForTests({ readLeastMs: 400, readWordMs: 1 });
    voice.silent = true;
    render(teach());
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(voice.said).toEqual(['First moment.']);
    await waitFor(() => expect(voice.said).toContain('Second moment.'));
    setTimingForTests({ readLeastMs: 2000, readWordMs: 526 });
  });

  it("keeps the teacher's mouth moving when a cut-off line ends after the next has begun", async () => {
    const { result } = renderHook(() => useTeach(lesson, 0.85, 'pip'));
    await waitFor(() => expect(result.current.talking).toBe(true));
    act(() => result.current.restart());
    await waitFor(() => expect(voice.said).toHaveLength(2));
    await end(0);
    expect(result.current.talking).toBe(true);
  });

  it('does not wait for praise that never comes: the lesson moves on', async () => {
    setTimingForTests({ praiseMaxMs: 30 });
    const user = userEvent.setup();
    render(teach());
    await waitFor(() => expect(voice.said).toHaveLength(1));
    await end(0);
    await waitFor(() => expect(voice.said).toHaveLength(2));
    await end(1);
    await screen.findByText('Your turn!');
    await user.click(screen.getByRole('button', { name: new RegExp(`^${n}$`) }));
    await user.click(screen.getByRole('button', { name: /Check/ }));
    // The praise is never ended here.
    await waitFor(() => expect(voice.said.at(-1)).toBe('Last moment.'));
  });
});

it('praise is given longer at a slower voice, never less than usual at a faster one', () => {
  expect(praiseLimitMs(0.85)).toBe(TIMING.praiseMaxMs);
  expect(praiseLimitMs(0.6)).toBeCloseTo((TIMING.praiseMaxMs * 0.85) / 0.6, 6);
  expect(praiseLimitMs(1.15)).toBe(TIMING.praiseMaxMs);
});

it('a line nothing could say stays up for its words, longer at a slower voice, never a blink', () => {
  const line = 'one two three four five six seven eight nine ten';
  expect(readingMs(line, 0.85)).toBeCloseTo(5260, 0);
  expect(readingMs(line, 0.6)).toBeGreaterThan(readingMs(line, 0.85));
  expect(readingMs('Hi', 0.85)).toBe(2000);
});

it("a hint asks early for exactly what its example says: the opening line and the later steps, nothing else", async () => {
  const asked = generateQuestion('M-1-B1', 1, 7);
  const example = exampleFor(asked);
  if (!example) throw new Error('no example');
  const steps = spokenSteps(example);
  render(<HintPanel question={asked} who="pip" onClose={() => undefined} onSpeak={() => undefined} />);
  const says = [[...LINES.hintExample, ' ', ...example.prompt.speak, ' ', ...(steps[0] ?? [])], ...steps.slice(1).flatMap((step) => (step ? [step] : []))];
  await waitFor(() => expect(fetched.map((each) => each.text)).toEqual(says.map((say) => voiceText(say))));
});

describe('leaving a screen stops what it was saying', () => {
  it.each(['/home', '/subject/math', '/awards', '/garden'])('%s', async (path) => {
    const child = await setUp('K');
    useAppStore.getState().setChild(child);
    openApp(path);
    await screen.findAllByRole('button');
    await waitFor(() => expect(document.querySelector('main')).not.toBeNull());
    await new Promise((resolve) => setTimeout(resolve, 50));
    voice.stops = 0;
    act(() => useAppStore.getState().setChild(null));
    await waitFor(() => expect(voice.stops).toBeGreaterThan(0));
  });

  it("the day's Hindi phrase", () => {
    const view = render(<DailyPhrase level={1} />, { wrapper: MemoryRouter });
    voice.stops = 0;
    view.unmount();
    expect(voice.stops).toBe(1);
  });
});
