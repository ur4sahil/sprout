import { describe, expect, it } from 'vitest';
import { paperCodeOf } from '../../src/app/paperLayout';
import { countedItems } from '../../src/app/paperMarking';
import type { PhotoResult } from '../../src/app/paperPhoto';
import { cardsFromReadings, knownSheets, planPhoto } from '../../src/app/paperSession';
import { keyAnswer } from '../../src/app/photoMarking';
import { buildSheet } from '../../src/app/worksheet';
import { skillById } from '../../src/content/catalogue';
import type { QuestionReading } from '../../src/lib/paper/readPage';
import { printedSheetSchema } from '../../src/storage/schema';

// One photo, from what the phone read to what the marking page is to do (the owner's design of Dec 4, 2026).

const request = { skillIds: ['M-2-A5', 'M-2-B1'], count: 8, shift: 0 as const, seed: 4242, grade: '2' as const };
const sheet = buildSheet([skillById('M-2-A5')!, skillById('M-2-B1')!], [], request);
const items = countedItems(sheet);
const circled = items.filter((item) => item.form === 'circle');
const written = items.filter((item) => item.form === 'write');
const layout = { tag: 4, pages: [{ page: 2, other: [], questions: [] }] };
const printed = printedSheetSchema.parse({ id: 'sheet-a', childId: 'kid-1', day: '2026-12-04', request, createdAt: '2026-12-04T10:00:00.000Z', updatedAt: '2026-12-04T10:00:00.000Z', paperLayout: layout });
const built = (id: string) => (id === 'sheet-a' ? { printed, sheet } : null);
const reading = (number: number, change: Partial<QuestionReading>): QuestionReading => ({ number, status: 'read', picked: [], crossed: [], why: '', area: [0, 0, 1, 1], ...change });
const jpeg = (name: string): Blob => new Blob([name], { type: 'image/jpeg' });
const result = (questions: QuestionReading[], cuts: Record<string, Blob>): PhotoResult => ({ read: { kind: 'page', sheetId: 'sheet-a', page: 2, reading: { code: { sheet: paperCodeOf('sheet-a'), page: 2, tag: 4 }, scale: 3, crisp: 1, missingCorner: null, questions } }, cuts });

describe('the sheets a photo may be of', () => {
  it('are the unmarked ones printed with page marks', () => {
    const marked = printedSheetSchema.parse({ ...printed, id: 'sheet-b', markedAt: '2026-12-04T12:00:00.000Z' });
    const old = printedSheetSchema.parse({ ...printed, id: 'sheet-c', paperLayout: null });
    expect(knownSheets([printed, marked, old])).toEqual([{ sheetId: 'sheet-a', code: paperCodeOf('sheet-a'), layout }]);
  });
});

describe('what one photo leads to', () => {
  const [a, b, c] = circled;
  const [w1, w2] = written;
  if (!a || !b || !c || !w1 || !w2) throw new Error('too few questions');

  it('sure circles are readings; handwriting is a job of its cut-outs; the rest are cards with the right answer beside the cut-out', () => {
    const plan = planPhoto(
      result(
        [reading(a.number, { picked: [0] }), reading(b.number, { status: 'unclear', why: 'more than one circled' }), reading(c.number, { status: 'blank' }), reading(w1.number, { status: 'written' }), reading(w2.number, { status: 'written' })],
        { [String(b.number)]: jpeg('b'), [String(c.number)]: jpeg('c'), [String(w1.number)]: jpeg('w1') },
      ),
      built,
    );
    expect(plan.kind).toBe('page');
    if (plan.kind !== 'page') return;
    expect(plan).toMatchObject({ sheetId: 'sheet-a', page: 2, readings: { [String(a.number)]: 'A' }, missed: [w2.number] });
    expect(plan.jobs).toHaveLength(1);
    expect(plan.jobs[0]?.job).toMatchObject({ crops: true, photos: 1, sheetPage: 2 });
    expect(plan.jobs[0]?.job.questions.map((question) => [question.number, question.page])).toEqual([[w1.number, 1]]);
    expect(plan.jobs[0]?.cuts).toHaveLength(1);
    // No answer is in what is sent.
    expect(JSON.stringify(plan.jobs[0]?.job)).not.toContain(`"${keyAnswer(w1)}"`);
    expect(plan.cards.map((card) => [card.number, card.why, card.cut !== null])).toEqual([
      [b.number, 'unclear', true],
      [c.number, 'blank', true],
      // Handwriting whose cut-out could not be made is asked of the grown-up, never dropped.
      [w2.number, 'unclear', false],
    ]);
    expect(plan.cards[0]).toMatchObject({ words: b.prompt, answer: keyAnswer(b) });
  });

  it('a photo that was not read, or names a sheet that is gone, is refused in words', () => {
    expect(planPhoto({ read: { kind: 'retake', why: 'blurred' }, cuts: {} }, built)).toEqual({ kind: 'refused', words: 'The photo is blurred. Hold still and take it again.', reason: 'blurred' });
    expect(planPhoto({ read: { kind: 'older', sheetId: 'sheet-a' }, cuts: {} }, built)).toMatchObject({ kind: 'refused' });
    const gone = result([reading(a.number, { picked: [0] })], {});
    expect(planPhoto(gone, () => null)).toMatchObject({ kind: 'refused' });
  });

  it('handwriting the vision model could not read becomes a card too', () => {
    const cards = cardsFromReadings([w1, w2], { [String(w1.number)]: 'unclear', [String(w2.number)]: '12' }, { [String(w1.number)]: jpeg('w1') });
    expect(cards).toEqual([{ number: w1.number, why: 'unclear', words: w1.prompt, answer: keyAnswer(w1), cut: expect.any(Blob) }]);
    // Not read yet is not a card: it is still being read.
    expect(cardsFromReadings([w1], {}, {})).toEqual([]);
  });
});
