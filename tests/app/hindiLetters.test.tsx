import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { diagnosticLadders } from '../../src/app/checkIn';
import { planSheetRequest, requestSkills } from '../../src/app/planSheet';
import { buildSheet } from '../../src/app/worksheet';
import { skillById } from '../../src/content/catalogue';
import type { Skill } from '../../src/content/catalogue';
import PaperSection from '../../src/screens/parent/worksheet/PaperSection';
import type { SkillState } from '../../src/storage/schema';
import { newSkillState } from '../../src/storage/schema';
import { useAppStore } from '../../src/app/store';
import GlyphSteps from '../../src/components/GlyphSteps';
import TeachLesson from '../../src/components/TeachLesson';
import { HINDI_STROKES } from '../../src/content/data/hindi/strokes';
import { answerWalk, newWalk, placementOf } from '../../src/engine/diagnostic';
import { hasDevanagari, sayLang } from '../../src/engine/lang';
import { LESSONS, lessonSays } from '../../src/lessons';
import type { Lesson, Moment } from '../../src/lessons/types';
import { advanceClock } from '../../src/lib/clock';
import { recentErrors } from '../../src/lib/errorLog';
import { openRepo } from '../../src/storage/index';
import { defaultSettings, withHindi } from '../../src/storage/schema';
import { isDot, startOf } from '../../src/visuals/strokePath';
import { strokeSamples } from '../../src/visuals/traceCheck';
import { openApp, setUp } from './practiceHelpers';

vi.mock('../../src/audio/speech', async (original) => ({ ...(await original<typeof import('../../src/audio/speech')>()), speak: async () => true, stop: () => undefined, isSpeechAvailable: () => true }));
vi.mock('../../src/audio/sfx', async (original) => ({ ...(await original<typeof import('../../src/audio/sfx')>()), playSfx: () => undefined, unlockAudio: async () => undefined }));

// The letters track on the screen (plan section 22): tracing in practice, the lessons, and the check-in's walk.

const IDS = Array.from({ length: 10 }, (_, i) => `H-2L${i + 1}`);
const lesson = (id: string): Lesson => {
  const make = LESSONS[id];
  if (!make) throw new Error(`no lesson for ${id}`);
  return make();
};
const shown = (made: Lesson): Moment[] => made.parts.flatMap((part) => (part.kind === 'show' ? [part.moment] : part.turn.why));

// A finger following one stroke (the pad leaves 26 units of room round the glyph).
const ROOM = 26;
function traceStroke(pad: Element, stroke: string): void {
  const points = isDot(stroke) ? [[startOf(stroke).x, startOf(stroke).y] as [number, number]] : strokeSamples(stroke).filter((_, i, all) => i % 4 === 0 || i === all.length - 1);
  const [first, ...rest] = points;
  if (!first) return;
  fireEvent.pointerDown(pad, { pointerId: 1, clientX: first[0] + ROOM, clientY: first[1] + ROOM });
  for (const [x, y] of rest) fireEvent.pointerMove(pad, { pointerId: 1, clientX: x + ROOM, clientY: y + ROOM });
  fireEvent.pointerUp(pad, { pointerId: 1 });
}

afterEach(cleanup);

describe('tracing a letter in practice', () => {
  it('Submit appears only when every stroke is traced; the tracing is saved as a right answer and moves the score', async () => {
    const kid = await setUp('K', { ...withHindi(defaultSettings('K'), true), homeView: 'list' });
    useAppStore.getState().setChild(kid);
    const user = openApp('/skill/H-2L4');
    const question = await screen.findByRole('region', { name: 'Question' });
    expect(question.getAttribute('data-type')).toBe('trace');
    await waitFor(() => expect(document.querySelector('[data-phase="asking"]')).not.toBeNull());
    const pad = question.querySelector('[data-trace-pad]') as Element;
    const glyph = question.querySelector('[data-trace]')?.getAttribute('data-trace') ?? '';
    const strokes = HINDI_STROKES[glyph]?.strokes ?? [];
    expect(strokes.length).toBeGreaterThan(0);
    // Nothing to hand in yet.
    expect(screen.queryByRole('button', { name: /Submit/ })).toBeNull();
    strokes.slice(0, -1).forEach((stroke) => traceStroke(pad, stroke));
    expect(screen.queryByRole('button', { name: /Submit/ })).toBeNull();
    traceStroke(pad, strokes[strokes.length - 1] ?? '');
    const submit = await screen.findByRole('button', { name: /Submit/ });
    advanceClock(1000);
    await user.click(submit);
    await waitFor(async () => expect((await (await openRepo()).repo.listAttempts('kid-1', { skillId: 'H-2L4' })).length).toBe(1));
    const { repo } = await openRepo();
    const [attempt] = await repo.listAttempts('kid-1', { skillId: 'H-2L4' });
    expect(attempt).toMatchObject({ itemType: 'trace', correct: true, hinted: false, kind: 'practice', scoreBefore: 0, scoreAfter: 10, response: { traced: true } });
    expect(attempt?.snapshot).toEqual({ prompt: `इस पर उँगली फेरो। [trace ${glyph}]`, correct: `${glyph}, traced`, given: `${glyph}, traced` });
    const state = (await repo.getSkillStates('kid-1')).find((each) => each.skillId === 'H-2L4');
    // Like a right answer: the score and the count go up. Unlike one: no streak, and it is counted as helped.
    expect(state).toMatchObject({ score: 10, attempts: 1, correct: 1, streak: 0, hintedRight: 1 });
    expect(recentErrors()).toEqual([]);
  });
});

describe('the stroke model', () => {
  it('shows how many strokes are written, the newest picked out and the rest still to come', () => {
    const total = HINDI_STROKES['क']?.strokes.length ?? 0;
    const states = (drawn: number): (string | null)[] => {
      const view = render(<GlyphSteps glyph="क" drawn={drawn} />);
      const out = [...view.container.querySelectorAll('[data-stroke]')].map((each) => each.getAttribute('data-state'));
      view.unmount();
      return out;
    };
    expect(states(0)).toEqual(new Array(total).fill('later'));
    expect(states(1)).toEqual(['new', ...new Array(total - 1).fill('later')]);
    expect(states(total)).toEqual([...new Array(total - 1).fill('done'), 'new']);
    // The headline is the last stroke: one straight line from left to right.
    expect(HINDI_STROKES['क']?.strokes[total - 1]).toMatch(/^M [\d.]+ 55 L [\d.]+ 55$/);
    expect(render(<GlyphSteps glyph="Q" drawn={1} />).container.querySelector('svg')).toBeNull();
  });
});

describe('the letters lessons', () => {
  it('every skill has one, said in Hindi throughout, with Mithu on the stage', () => {
    for (const id of IDS) {
      const made = lesson(id);
      expect(made.host, id).toBe('mithu');
      expect(made.look).toBe('rich');
      for (const say of lessonSays(made)) expect(sayLang(say), id).toBe('hi');
      for (const each of shown(made)) {
        expect(hasDevanagari(each.text), each.text).toBe(true);
        expect(each.text, id).not.toMatch(/[A-Za-z0-9]/);
        if (each.english !== undefined) expect(each.english).toMatch(/^[^\u0900-\u097F]+$/);
      }
    }
  });

  it('a letter is written a stroke at a time, the line on top last, and then the child traces it', () => {
    const made = lesson('H-2L4');
    const turns = made.parts.flatMap((part, at) => (part.kind === 'turn' ? [{ part: part.turn, at }] : []));
    expect(turns.map((each) => (each.part.question.type === 'trace' ? each.part.question.glyph : ''))).toEqual(['म', 'प', 'न', 'ल']);
    for (const { part, at } of turns) {
      const glyph = part.question.type === 'trace' ? part.question.glyph : '';
      const total = HINDI_STROKES[glyph]?.strokes.length ?? 0;
      // The moments before the turn: the model with 0, 1, 2 ... strokes, one more each time, up to all of them.
      const before = made.parts.slice(at - total - 1, at).flatMap((each) => (each.kind === 'show' ? [each.moment] : []));
      const drawn = before.map((moment) => moment.scene.pieces.flatMap((piece) => (piece.look.kind === 'strokes' && piece.look.glyph === glyph ? [piece.look.drawn] : []))[0]);
      expect(drawn, glyph).toEqual(Array.from({ length: total + 1 }, (_, i) => i));
      expect(before[before.length - 1]?.text).toBe('सबसे बाद में ऊपर की रेखा।');
    }
    // The first lesson writes its first letter too, before the child picks it out.
    const first = lesson('H-2L1');
    expect(shown(first).some((moment) => moment.scene.pieces.some((piece) => piece.look.kind === 'strokes' && piece.look.glyph === 'क'))).toBe(true);
  });

  it('the first two lessons meet one letter at a time: its sound, a picture word, then the child picks it out', () => {
    const met = (id: string): string[] => shown(lesson(id)).flatMap((moment) => /^यह (.) है।$/u.exec(moment.text)?.[1] ?? []);
    expect([...new Set([...met('H-2L1'), ...met('H-2L2')])]).toEqual(['क', 'ब', 'स', 'म', 'प', 'न', 'ल']);
    const targets = lesson('H-2L1').parts.flatMap((part) => (part.kind === 'turn' ? [part.turn.question.facts.target] : []));
    expect(targets).toEqual(['क', 'ब', 'स']);
  });

  it('the sign lesson shows क, the sign, then का, and asks the child to hear it and to build it', () => {
    const made = lesson('H-2L5');
    const texts = shown(made).map((moment) => moment.text);
    expect(texts.slice(0, 3)).toEqual(['यह क है।', 'यह आ की मात्रा है।', 'क में आ की मात्रा लगी, तो का बना।']);
    expect(made.parts.flatMap((part) => (part.kind === 'turn' ? [part.turn.question.type] : []))).toEqual(['choice', 'matraBuilder']);
  });

  it('on screen: the stage draws the stroke model and Hindi words, the turn is a trace pad, and the English line is for grade 1 up', async () => {
    const made = lesson('H-2L4');
    const first = made.parts[0]?.kind === 'show' ? made.parts[0].moment : null;
    if (!first) throw new Error('the tracing lesson opens on a moment');
    const one: Lesson = { look: made.look, host: made.host, parts: [{ kind: 'show', moment: first }] };
    for (const [grade, sees] of [[undefined, false], ['PK', false], ['K', false], ['1', true], ['3', true]] as const) {
      const view = render(<TeachLesson lesson={one} rate={0.85} who="mithu" grade={grade} onPractise={() => undefined} />);
      expect(view.container.querySelector('[data-glyph-steps="म"]')?.getAttribute('data-drawn')).toBe('0');
      expect(view.container.querySelector('[data-moment-text] [data-hindi]')?.textContent).toBe(first.text);
      expect(view.container.querySelector('[data-moment-english]') !== null, String(grade)).toBe(sees);
      view.unmount();
    }
    const whole = render(<TeachLesson lesson={made} rate={0.85} who="mithu" grade="K" onPractise={() => undefined} />);
    await screen.findByText('Your turn!', undefined, { timeout: 8000 });
    expect(whole.container.querySelector('[data-turn-host="mithu"]')).not.toBeNull();
    const pad = whole.container.querySelector('[data-trace-pad]') as Element;
    expect(pad.getAttribute('aria-label')).toBe('Trace म');
    const check = screen.getByRole('button', { name: /Check/ }) as HTMLButtonElement;
    expect(check.disabled).toBe(true);
    for (const stroke of HINDI_STROKES['म']?.strokes ?? []) traceStroke(pad, stroke);
    expect(check.disabled).toBe(false);
  });
});

describe('the Hindi check-in and the letters track', () => {
  const letters = () => {
    const ladder = diagnosticLadders('hindi', 'K').find((each) => each.id === 'hindi-letters');
    if (!ladder) throw new Error('the letters ladder is not walked');
    return ladder;
  };

  it('walks the letters track from its first skill, and never asks the tracing skill', () => {
    const ladder = letters();
    expect(ladder.skills.map((skill) => skill.id)).toEqual(IDS.filter((id) => id !== 'H-2L4'));
    expect(newWalk(ladder, 'PK').currentSkillId).toBe('H-2L1');
  });

  it('a child who knows no letters is placed at the start after two misses', () => {
    const ladder = letters();
    let walk = newWalk(ladder, 'PK');
    walk = answerWalk(walk, ladder, false, 8);
    expect(walk).toMatchObject({ done: false, currentSkillId: 'H-2L1', wrong: 1 });
    walk = answerWalk(walk, ladder, false, 8);
    expect(walk).toMatchObject({ done: true, asked: 2, failed: ['H-2L1'], passed: [] });
    expect(placementOf(walk, ladder)).toBe('H-2L1');
  });

  it('a child who knows the letters but not the words is placed where the misses begin', () => {
    const ladder = letters();
    let walk = newWalk(ladder, 'PK');
    const knows = new Set(['H-2L1', 'H-2L2', 'H-2L3', 'H-2L5']);
    for (let n = 0; n < 8 && !walk.done; n += 1) walk = answerWalk(walk, ladder, knows.has(walk.currentSkillId ?? ''), 8);
    expect(walk.done).toBe(true);
    // Everything it passed is something the child knows, and the placement is no higher than the first skill not
    // known (the walk has 8 questions, so it may stop one skill short of it). Tracing is never the placement.
    for (const id of walk.passed) expect(knows.has(id), id).toBe(true);
    expect(walk.passed.length).toBeGreaterThanOrEqual(2);
    expect(['H-2L5', 'H-2L6']).toContain(placementOf(walk, ladder));
  });
});

describe('the letters track on paper', () => {
  const NOW_ISO = '2026-03-09T16:30:00.000Z';
  const skills = (...ids: string[]): Skill[] => ids.map((id) => skillById(id)).filter((skill): skill is Skill => skill !== undefined);
  // A score that asks for level 2: the sign skill's builder, and the tracing skill's sign.
  const at = (skillId: string, score: number): SkillState => ({ ...newSkillState('kid-1', skillId, NOW_ISO), attempts: 8, correct: 7, score, bestScore: score, recent: [true, true], lastPracticedAt: NOW_ISO });

  it('a made worksheet prints a tracing as the stroke block, tiles as a word to write and a builder as a letter with its sign', () => {
    const chosen = skills('H-2L4', 'H-2L5', 'H-2L7');
    const sheet = buildSheet(chosen, [at('H-2L5', 50)], { skillIds: chosen.map((skill) => skill.id), count: 6, shift: 0, seed: 11, grade: 'K' });
    expect(sheet.left).toEqual([]);
    expect(sheet.sections.map((section) => section.skill.id)).toEqual(['H-2L4', 'H-2L5', 'H-2L7']);
    expect(sheet.sections.map((section) => [...new Set(section.items.map((item) => item.question.type))])).toEqual([['trace'], ['matraBuilder'], ['aksharaTiles']]);
    for (const item of sheet.items) expect(item.form).toBe('own');
    // Heard questions carry their script for the grown-up, exactly what the app says.
    for (const item of sheet.sections[2]?.items ?? []) {
      expect(item.readAloud).toBe(true);
      expect(item.script).toBe(`${item.answer}। यह शब्द बनाओ।`);
    }
    for (const section of sheet.sections) {
      const view = render(<PaperSection section={section} />);
      const type = section.items[0]?.question.type;
      const drawn = [...view.container.querySelectorAll('[data-question] [data-paper-type]')];
      expect(drawn.length).toBe(section.items.length);
      for (const each of drawn) {
        expect(each.getAttribute('data-paper-type')).toBe(type);
        if (type === 'trace') expect(each.querySelector('[data-practice-block]')).not.toBeNull();
        else expect(each.querySelectorAll('[data-tile-bank] [data-hindi]').length).toBeGreaterThanOrEqual(4);
        // A heard word is read aloud by the grown-up: the question shows the listen instruction, and the words only in
        // the grown-up's line printed with it.
        if (type === 'aksharaTiles') {
          expect(each.getAttribute('data-read-aloud')).toBe('');
          expect(each.textContent).toContain('Listen to your grown-up.');
          expect(each.querySelector('[data-script]')?.textContent).toMatch(/^Grown-up, say: “.+यह शब्द बनाओ।”$/);
          const rest = [...each.childNodes].filter((node) => !(node instanceof Element && node.hasAttribute('data-script'))).map((node) => node.textContent ?? '').join('');
          expect(rest).not.toContain('यह शब्द बनाओ');
        }
      }
      view.unmount();
    }
    // The key says what to look for.
    expect(sheet.sections[0]?.items.every((item) => / traced$/.test(item.answer))).toBe(true);
    expect(sheet.sections[1]?.items.every((item) => item.question.type === 'matraBuilder' && item.answer === item.question.answer)).toBe(true);
  });

  it("Print today's plan carries the Hindi part's letters skill, whatever its type", async () => {
    const kid = await setUp('K', { ...withHindi(defaultSettings('K'), true), homeView: 'list' });
    for (const id of ['H-2L4', 'H-2L7']) {
      const request = planSheetRequest(kid, [{ kind: 'keepGoing', subject: 'hindi', skillId: id, answered: 0, total: 10, done: false }] as never, [], 7);
      expect(request.sections?.map((section) => [section.skillId, section.count, section.kind])).toEqual([[id, 10, 'practice']]);
      const sheet = buildSheet(requestSkills(request), [], request);
      // Tracing has seven letters at its first level, so its part is as long as the letters there are to trace.
      expect(sheet.items.length).toBeGreaterThanOrEqual(id === 'H-2L4' ? 7 : 9);
      expect(new Set(sheet.items.map((item) => item.question.type))).toEqual(new Set([id === 'H-2L4' ? 'trace' : 'aksharaTiles']));
    }
  });
});
