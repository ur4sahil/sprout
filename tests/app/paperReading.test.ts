import { describe, expect, it } from 'vitest';
import { countedItems } from '../../src/app/paperMarking';
import { pageAnswers, sheetStanding } from '../../src/app/paperReading';
import { buildSheet } from '../../src/app/worksheet';
import { skillById } from '../../src/content/catalogue';
import type { PageReading, QuestionReading } from '../../src/lib/paper/readPage';

// What the phone read, as the marking page takes it (the owner's design of Dec 4, 2026): a sure circle is final,
// everything else waits for the vision model or a grown-up, and nothing is marked wrong for being unreadable.

const sheet = buildSheet([skillById('M-2-A5')!, skillById('M-2-B1')!], [], { skillIds: ['M-2-A5', 'M-2-B1'], count: 8, shift: 0, seed: 4242, grade: '2' });
const items = countedItems(sheet);
const circled = items.filter((item) => item.form === 'circle');
const written = items.filter((item) => item.form === 'write');
const reading = (number: number, change: Partial<QuestionReading>): QuestionReading => ({ number, status: 'read', picked: [], crossed: [], why: 'circled', area: [0, 0, 10, 10], ...change });
const page = (questions: QuestionReading[]): PageReading => ({ code: { sheet: 1, page: 1, tag: 1 }, scale: 2, crisp: 1, missingCorner: null, questions });
const rightPlace = (n: number): number => {
  const question = circled[n]?.question;
  return question?.type === 'choice' ? question.answerIndex : 0;
};

describe('a page read on the phone', () => {
  it('has circles and written answers to work with', () => {
    expect(circled.length).toBeGreaterThanOrEqual(3);
    expect(written.length).toBeGreaterThanOrEqual(1);
  });

  it('a sure circle is a reading; unclear and blank are asked; handwriting is sent on', () => {
    const [a, b, c] = circled;
    const w = written[0];
    if (!a || !b || !c || !w) throw new Error('too few questions');
    const answers = pageAnswers([a, b, c, w], page([reading(a.number, { picked: [1] }), reading(b.number, { status: 'unclear', why: 'more than one circled' }), reading(c.number, { status: 'blank', why: 'no pencil near any choice' }), reading(w.number, { status: 'written', why: 'written by hand' })]));
    expect(answers.readings).toEqual({ [String(a.number)]: 'B' });
    expect(answers.ask).toEqual([
      { number: b.number, why: 'unclear', note: 'more than one circled' },
      { number: c.number, why: 'blank', note: 'no pencil near any choice' },
    ]);
    expect(answers.written).toEqual([w.number]);
  });

  it('a question the page reading does not hold is asked, never guessed', () => {
    const a = circled[0];
    if (!a) throw new Error('no question');
    expect(pageAnswers([a], page([])).ask).toEqual([{ number: a.number, why: 'unclear', note: 'not in the page layout' }]);
  });
});

describe('where the sheet stands', () => {
  it('a reading is right or wrong by the key; unclear, blank and unread stay open and are never wrong', () => {
    const [a, b, c] = circled;
    if (!a || !b || !c) throw new Error('too few questions');
    const wrongPlace = (rightPlace(1) + 1) % 3;
    const standing = sheetStanding(items, { [String(a.number)]: 'ABCD'[rightPlace(0)] ?? '', [String(b.number)]: 'ABCD'[wrongPlace] ?? '', [String(c.number)]: 'unclear' }, {});
    expect(standing.verdicts).toEqual({ [String(a.number)]: 'right', [String(b.number)]: 'wrong' });
    expect(standing.open).toEqual(items.filter((item) => item.number !== a.number && item.number !== b.number).map((item) => item.number));
    expect(standing.right).toBe(1);
    expect(standing.counted).toBe(items.length);
  });

  it('a grown-up’s tap settles a question, over any reading, and the sheet is done when none is open', () => {
    const readings: Record<string, string> = {};
    const settled: Record<string, 'right' | 'wrong'> = {};
    items.forEach((item, index) => {
      if (index % 2 === 0) settled[String(item.number)] = 'right';
      else readings[String(item.number)] = 'unclear';
    });
    expect(sheetStanding(items, readings, settled).open.length).toBe(Math.floor(items.length / 2));
    for (const item of items) settled[String(item.number)] = item.number % 3 === 0 ? 'wrong' : 'right';
    const done = sheetStanding(items, { ...readings, [String(items[0]?.number)]: 'Z' }, settled);
    expect(done.open).toEqual([]);
    expect(done.right).toBe(items.filter((item) => item.number % 3 !== 0).length);
  });
});
