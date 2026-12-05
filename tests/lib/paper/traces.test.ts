// @vitest-environment node
import { describe, expect, it } from 'vitest';
import type { PaperPage } from '../../../src/lib/paper/layout';
import { readPhoto } from '../../../src/lib/paper/readPage';
import type { Drawn, Shot } from '../../helpers/paperSynth';
import { drawCircle, drawDotted, drawRule, drawSheet, drawTracing, hand, letterPath, makePage, photograph } from '../../helpers/paperSynth';

// "Trace the one you choose" (the owner's choice of Dec 4, 2026: read on the phone by which dotted letter has pencil
// over it). The numbers in the reader come from a real kindergarten sheet drawn by the print engine; here the letters
// are made up: three dotted shapes side by side.

const CODE = { sheet: 55, page: 2, tag: 3 };
const SHAPES = ['L', 'O', 'N'] as const;

function traceSheet(): { layout: PaperPage; page: Drawn } {
  const layout = makePage(CODE.page, ['pictures', 'pictures']);
  for (const question of layout.questions) {
    question.kind = 'tracePick';
    question.choices = question.choices.slice(0, 3).map((choice) => ({ box: [choice.box[0], choice.box[1], 24, 33], letter: null }));
  }
  // Nothing but the dotted letters is printed where the choices are.
  const bare: PaperPage = { ...layout, questions: layout.questions.map((question) => ({ ...question, choices: [] })) };
  const page = drawSheet(bare, CODE);
  for (const question of layout.questions) question.choices.forEach((choice, n) => drawDotted(page, letterPath(choice.box, SHAPES[n] ?? 'L')));
  return { layout, page };
}

const read = (layout: PaperPage, page: Drawn, shot: Shot = {}) => {
  const reading = readPhoto(photograph(page, shot), () => layout);
  if (!reading.ok) throw new Error(`not read: ${JSON.stringify(reading)}`);
  return reading.page.questions;
};

const SHOTS: Record<string, Shot> = { 'flat on': {}, 'a small photo': { width: 1200, height: 1600 }, 'a phone photo': { width: 2250, height: 3000 }, 'bowed and from an angle': { curl: 4, tilt: 0.12, roll: -5, fill: 0.84 }, 'a dim room': { dim: 0.4 }, 'a little soft': { blur: 1 } };

describe('a traced pick', () => {
  for (const [name, shot] of Object.entries(SHOTS)) {
    it(`${name}: the traced letter is read, and untouched dots are blank`, () => {
      for (const pick of [0, 1, 2]) {
        const { layout, page } = traceSheet();
        const choice = layout.questions[0]?.choices[pick];
        if (!choice) throw new Error('no choice');
        drawTracing(page, hand(pick + 1, 0.45, 1), letterPath(choice.box, SHAPES[pick] ?? 'L'));
        const [traced, untouched] = read(layout, page, shot);
        expect(traced?.status, `choice ${pick}`).toBe('read');
        expect(traced?.picked).toEqual([pick]);
        expect(untouched?.status).toBe('blank');
      }
    });
  }

  it('two traced, or half a letter, is unclear; a circle round a dotted letter is read as the pick', () => {
    const { layout, page } = traceSheet();
    const [first, second] = layout.questions;
    const a = first?.choices[0];
    const c = first?.choices[2];
    const b = second?.choices[1];
    if (!a || !b || !c) throw new Error('no choices');
    drawTracing(page, hand(1, 0.45, 1), letterPath(a.box, 'L'));
    drawTracing(page, hand(2, 0.45, 1), letterPath(c.box, 'N'));
    drawCircle(page, hand(3), b.box, 4);
    const [two, circled] = read(layout, page);
    expect(two?.status).toBe('unclear');
    expect(two?.picked).toEqual([]);
    expect(circled?.status).toBe('read');
    expect(circled?.picked).toEqual([1]);

    const half = traceSheet();
    const box = half.layout.questions[0]?.choices[2]?.box;
    if (!box) throw new Error('no choice');
    drawTracing(half.page, hand(4, 0.45, 1), letterPath(box, 'N').slice(0, 2).map(([x, y], n) => [x, n === 1 ? y + 11 : y]));
    expect(read(half.layout, half.page)[0]?.status).not.toBe('read');
  });
});

// A row of dotted letters to trace, all of them (the owner's choice of Dec 4, 2026): done or not done, never wrong.
// Six letters 55 points high in boxes of 119, hanging from a headline with a base line under them, as a Hindi row.
describe('a traced row', () => {
  const HEAD = 55 / 215;
  const BASE = 155 / 215;
  const LINES = [HEAD, BASE];
  function rowSheet(): { layout: PaperPage; page: Drawn; paths: [number, number][][] } {
    const layout = makePage(CODE.page, ['pictures']);
    const question = layout.questions[0];
    if (!question) throw new Error('no question');
    question.kind = 'traced';
    question.lines = LINES;
    question.ink = [];
    question.choices = [0, 1, 2, 3, 4, 5].map((n) => ({ box: [70 + n * 60, 110, 44, 119], letter: null }));
    const page = drawSheet({ ...layout, questions: [{ ...question, choices: [] }] }, CODE);
    for (const share of LINES) drawRule(page, 40, 110 + 119 * share, 420);
    const paths = question.choices.map((choice, n) => letterPath([choice.box[0], 110 + 119 * HEAD + 1, 44, 119 * (BASE - HEAD) - 2], SHAPES[n % 3] ?? 'L'));
    for (const path of paths) drawDotted(page, path);
    return { layout, page, paths };
  }

  for (const [name, shot] of Object.entries(SHOTS)) {
    it(`${name}: every letter traced is done, none is not done, half is for a grown-up`, () => {
      for (const [traced, want] of [[6, 'read'], [4, 'read'], [0, 'blank'], [2, 'unclear']] as const) {
        const { layout, page, paths } = rowSheet();
        paths.slice(0, traced).forEach((path, n) => drawTracing(page, hand(n + 1, 0.45, 1), path));
        const [row] = read(layout, page, shot);
        // A soft photo may leave a done row for a grown-up (the pencil is too pale to follow); it never calls an
        // untouched row done, nor a traced one untouched.
        if (name === 'a little soft' && want === 'read') expect(['read', 'unclear'], `${traced} traced`).toContain(row?.status);
        else expect(row?.status, `${traced} traced`).toBe(want);
        // Never a letter more than was traced; in a soft photo a faint one may be missed.
        if (want === 'read') expect(row?.picked.every((letter) => letter < traced)).toBe(true);
      }
    });
  }
});
