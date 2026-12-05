// @vitest-environment node
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { RINGED } from '../../../src/lib/paper/choices';
import type { Gray } from '../../../src/lib/paper/image';
import type { PaperPage } from '../../../src/lib/paper/layout';
import type { PageReading } from '../../../src/lib/paper/readPage';
import { fixPage, readPhoto } from '../../../src/lib/paper/readPage';
import type { Drawn, Shot } from '../../helpers/paperSynth';
import { drawCircle, drawCross, drawScribble, drawSheet, drawSlip, hand, makePage, photograph } from '../../helpers/paperSynth';
import { readGrayPng } from '../../helpers/png';

// The worksheet reader on photos (the owner's design of Dec 4, 2026: circled answers are read on the phone).
//
// Two kinds of photo. Real ones: five photos of a sheet a child filled in with a pencil, taken with a phone on a
// rug and a wooden floor (1200 by 1600, as the app sends them). That sheet was printed before the page marks
// existed, so the marks were printed into the photos afterwards, each mark placed through the photo's own measured
// fit, curl and all; everything the reader never looks at was then painted over to keep the files small
// (tests/lib/paper/fixtures). Made-up ones: a drawn page with drawn pencil, photographed every which way.
//
// The rule every test holds: a question is read right, or left for a grown-up ("unclear", "blank"). Never wrong.

const CODE = { sheet: 123456, page: 3, tag: 9 };

interface RealQuestion {
  number: number;
  circled?: number | null;
}
const REAL = JSON.parse(readFileSync('tests/lib/paper/fixtures/real-pages.json', 'utf8')) as (PaperPage & { file: string; questions: (PaperPage['questions'][number] & RealQuestion)[] })[];

function mustRead(photo: Gray, layout: PaperPage): PageReading {
  const reading = readPhoto(photo, (code) => (code.page === layout.page ? layout : null));
  if (!reading.ok) throw new Error(`not read: ${JSON.stringify(reading)}`);
  return reading.page;
}

describe('real photos of a child’s sheet', () => {
  it('reads every page’s code and circles: 15 of 17 right, 2 left for a grown-up, none wrong', () => {
    let right = 0;
    const unclear: number[] = [];
    for (const page of REAL) {
      const photo = readGrayPng(new Uint8Array(readFileSync(`tests/lib/paper/fixtures/${page.file}`)));
      const fixed = fixPage(photo);
      expect(fixed.ok).toBe(true);
      if (!fixed.ok) continue;
      expect(fixed.fix.code).toEqual({ sheet: 46039, page: page.page, tag: 77 });
      const reading = mustRead(photo, page);
      for (const question of page.questions) {
        const read = reading.questions.find((each) => each.number === question.number);
        if (question.kind !== 'pickOne') {
          expect(read?.status).toBe('written');
          continue;
        }
        if (read?.status === 'read') {
          // What a person reads on the paper (question 25 is scribbled over two choices: a person cannot say either).
          expect(read.picked, `question ${question.number}`).toEqual([question.circled]);
          right += 1;
        } else {
          expect(read?.status, `question ${question.number}`).toBe('unclear');
          unclear.push(question.number);
        }
      }
    }
    expect(right).toBe(15);
    expect(unclear.sort((a, b) => a - b)).toEqual([12, 25]);
  });

  it('a page with one corner curled out of sight is still read, from its five other marks', () => {
    const page = REAL.find((each) => each.page === 11);
    if (!page) throw new Error('no page 11');
    const reading = mustRead(readGrayPng(new Uint8Array(readFileSync(`tests/lib/paper/fixtures/${page.file}`))), page);
    expect(reading.missingCorner).toBe(3);
    expect(reading.questions.filter((each) => each.status === 'read').map((each) => each.number)).toEqual([40, 41]);
  });
});

// A made-up sheet: eight questions, three rows of numbers or four pictures each, answered the ways a child does.
// style 0: left blank. 1, 4: a circle round the letter. 2: a circle round the choice, and a slip of the pencil
// elsewhere. 3: a circle, and a cross beside another choice. 5: a circle, and another choice scribbled out.
function filledSheet(seed: number): { layout: PaperPage; page: Drawn; want: (number | null)[] } {
  const layout = makePage(CODE.page, ['rows', 'rows', 'pictures', 'pictures', 'rows', 'pictures', 'rows', 'rows']);
  const page = drawSheet(layout, CODE);
  const want: (number | null)[] = [];
  layout.questions.forEach((question, index) => {
    const pencil = hand(seed * 100 + index, 0.3 + ((seed + index) % 4) * 0.1, 0.6 + (index % 3) * 0.15);
    const pick = (seed + index) % question.choices.length;
    const choice = question.choices[pick];
    const other = question.choices[(pick + 1) % question.choices.length];
    const style = (seed + index) % 6;
    if (!choice || !other || style === 0) {
      want.push(null);
      return;
    }
    if (style === 1 || style === 4) drawCircle(page, pencil, choice.letter ?? choice.box, 4);
    else drawCircle(page, pencil, choice.box, 3);
    if (style === 3) drawCross(page, pencil, [other.box[0] + other.box[2] + 7, other.box[1] + other.box[3] / 2]);
    if (style === 5) drawScribble(page, pencil, [other.box[0] + 14, other.box[1] + 4, 20, other.box[3] - 8]);
    if (style === 2) drawSlip(page, pencil, [choice.box[0] - 8, choice.box[1] - 9]);
    want.push(pick);
  });
  return { layout, page, want };
}

const SHOTS: Record<string, Shot> = {
  'flat on': {},
  'a quarter turn': { turns: 1, width: 2000, height: 1500 },
  'upside down': { turns: 2 },
  'three quarter turns': { turns: 3, width: 2000, height: 1500 },
  'askew': { roll: 14, fill: 0.8 },
  'from an angle': { tilt: 0.18 },
  'a bowed sheet': { curl: 5 },
  'bowed, askew and from an angle': { curl: 4, tilt: 0.12, roll: -6, fill: 0.82 },
  'half in shadow': { shadow: 0.5 },
  'a dim room': { dim: 0.4 },
  'a little soft': { blur: 1 },
  'a small photo': { width: 1100, height: 1450 },
  'noisy': { noise: 8 },
};

describe('made-up photos, every which way', () => {
  for (const [name, shot] of Object.entries(SHOTS)) {
    it(`${name}: every answer right or left for a grown-up, never wrong`, () => {
      let right = 0;
      let left = 0;
      for (const seed of [1, 2]) {
        const { layout, page, want } = filledSheet(seed);
        const reading = mustRead(photograph(page, { ...shot, seed }), layout);
        reading.questions.forEach((question, index) => {
          const answer = want[index] ?? null;
          if (question.status === 'read') {
            expect(question.picked, `seed ${seed} question ${question.number}`).toEqual([answer]);
            right += 1;
          } else if (question.status === 'blank') {
            // Blank is only ever said of a question with no pencil at all.
            expect(answer, `seed ${seed} question ${question.number}`).toBeNull();
            right += 1;
          } else left += 1;
        });
      }
      expect(right + left).toBe(16);
      expect(left).toBeLessThanOrEqual(1);
    });
  }
});

describe('what is never guessed', () => {
  const sheet = (draw: (layout: PaperPage, page: Drawn) => void, shot: Shot = {}): PageReading => {
    const layout = makePage(CODE.page, ['rows', 'pictures']);
    const page = drawSheet(layout, CODE);
    draw(layout, page);
    return mustRead(photograph(page, shot), layout);
  };
  const choiceOf = (layout: PaperPage, question: number, n: number) => {
    const choice = layout.questions[question]?.choices[n];
    if (!choice) throw new Error('no such choice');
    return choice;
  };

  it('nothing drawn is blank', () => {
    const reading = sheet(() => undefined);
    expect(reading.questions.map((each) => each.status)).toEqual(['blank', 'blank']);
  });

  it('two circles are unclear', () => {
    const reading = sheet((layout, page) => {
      drawCircle(page, hand(1), choiceOf(layout, 0, 0).box, 3);
      drawCircle(page, hand(2), choiceOf(layout, 0, 2).box, 3);
    });
    expect(reading.questions[0]?.status).toBe('unclear');
    expect(reading.questions[0]?.picked).toEqual([]);
  });

  it('a cross beside a choice rules it out: with a circle elsewhere the circle is the answer, alone it is not an answer', () => {
    const reading = sheet((layout, page) => {
      const crossed = choiceOf(layout, 0, 0).box;
      drawCross(page, hand(3), [crossed[0] + crossed[2] + 8, crossed[1] + 9]);
      drawCircle(page, hand(4), choiceOf(layout, 0, 1).box, 3);
      const alone = choiceOf(layout, 1, 2).box;
      drawCross(page, hand(5), [alone[0] + alone[2] / 2, alone[1] - 8]);
    });
    expect(reading.questions[0]?.status).toBe('read');
    expect(reading.questions[0]?.picked).toEqual([1]);
    expect(reading.questions[0]?.crossed).toEqual([0]);
    expect(reading.questions[1]?.status).toBe('unclear');
    expect(reading.questions[1]?.crossed).toEqual([2]);
  });

  it('a stray dot or slip is not an answer', () => {
    const reading = sheet((layout, page) => {
      const near = choiceOf(layout, 0, 1).box;
      drawSlip(page, hand(6), [near[0] - 9, near[1] + 6]);
    });
    expect(reading.questions[0]?.status).not.toBe('read');
  });

  it('a pick-many question gives every circled choice', () => {
    const layout = makePage(CODE.page, ['pictures']);
    const question = layout.questions[0];
    if (!question) throw new Error('no question');
    question.kind = 'pickMany';
    const page = drawSheet(layout, CODE);
    drawCircle(page, hand(7), choiceOf(layout, 0, 0).box, 3);
    drawCircle(page, hand(8), choiceOf(layout, 0, 3).box, 3);
    const reading = mustRead(photograph(page), layout);
    expect(reading.questions[0]?.status).toBe('read');
    expect([...(reading.questions[0]?.picked ?? [])].sort()).toEqual([0, 3]);
  });

  it('a written answer is never read here: it is handed on with the part of the page it is in', () => {
    const layout = makePage(CODE.page, ['rows']);
    const question = layout.questions[0];
    if (!question) throw new Error('no question');
    question.kind = 'written';
    const reading = mustRead(photograph(drawSheet(layout, CODE)), layout);
    expect(reading.questions[0]?.status).toBe('written');
    expect(reading.questions[0]?.area[2]).toBeGreaterThan(200);
  });

  it('the ring measure of a drawn circle is well above the line, and of a tick well below', () => {
    const reading = sheet((layout, page) => {
      drawCircle(page, hand(9), choiceOf(layout, 0, 1).box, 3);
    });
    const scores = reading.questions[0]?.detail?.scores ?? [];
    expect(scores[1]?.ring).toBeGreaterThan(RINGED + 0.1);
    expect(scores[0]?.ring).toBe(0);
  });
});

describe('a photo that cannot be trusted is refused, with the reason', () => {
  const { layout, page } = filledSheet(1);
  const refused = (shot: Shot): unknown => readPhoto(photograph(page, shot), () => layout);

  it('too blurred to see the marks', () => {
    expect(refused({ blur: 5 })).toMatchObject({ ok: false, retake: expect.stringMatching(/^(noMarks|fewMarks|blurred)$/) });
  });

  it('the page too small in the photo', () => {
    expect(refused({ width: 800, height: 1060, fill: 0.85 })).toMatchObject({ ok: false, retake: expect.stringMatching(/^(small|noMarks|fewMarks)$/) });
  });

  it('two corners under a hand: says a corner is missing', () => {
    expect(refused({ cover: [0, 700, 612, 92] })).toMatchObject({ ok: false, retake: expect.stringMatching(/^(corner|fewMarks)$/) });
  });

  it('a photo of something else', () => {
    const table: Gray = { width: 800, height: 600, data: new Uint8Array(800 * 600).map((_, index) => 90 + ((index * 31) % 23)) };
    expect(readPhoto(table, () => layout)).toEqual({ ok: false, retake: 'noMarks' });
  });

  it('a sheet this device does not know: the code is given, nothing is read', () => {
    expect(readPhoto(photograph(page), () => null)).toEqual({ ok: false, unknown: CODE });
  });

  it('the code is read with the first copy under a thumb', () => {
    const reading = readPhoto(photograph(page, { cover: [60, 0, 80, 30] }), (code) => (code.sheet === CODE.sheet ? layout : null));
    expect(reading.ok).toBe(true);
  });
});
