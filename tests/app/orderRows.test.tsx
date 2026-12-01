import { render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { isWide } from '../../src/app/sheetLayout';
import { jobQuestion, readingIsRight } from '../../src/app/photoMarking';
import type { SheetItem } from '../../src/app/worksheet';
import { LETTERS, ORDER_ROWS_QUESTION, buildSheet, orderRows, orderRowsHow, ordersNumbers, paperAnswer, paperForm } from '../../src/app/worksheet';
import { skillById } from '../../src/content/catalogue';
import { generateQuestion } from '../../src/content/registry';
import type { Level, Question } from '../../src/engine/types';
import type { Grade } from '../../src/storage/schema';
import PaperQuestion from '../../src/screens/parent/worksheet/PaperQuestion';
import WatchMe from '../../src/screens/parent/worksheet/WatchMe';
import { openApp, setUp } from './practiceHelpers';

// Circle the right row (the owner's choice, Dec 1, 2026): numbers to put in order print as three rows of the same
// numbers, lettered A, B, C, and the child circles the row in order. The app is unchanged; only the paper is.

type OrderQuestion = Extract<Question, { type: 'order' }>;
const asOrder = (question: Question): OrderQuestion => {
  if (!ordersNumbers(question)) throw new Error(`${question.skillId} is not numbers to put in order`);
  return question;
};
const questions = (skillId: string, level: Level, seeds = 40): OrderQuestion[] => Array.from({ length: seeds }, (_, seed) => asOrder(generateQuestion(skillId, level, seed + 1)));
const valuesOf = (question: OrderQuestion, order: readonly number[]): string[] => order.map((i) => {
  const item = question.items[i];
  return item?.kind === 'text' ? item.value : '';
});
// M-K-B3's own question with the numbers set by hand.
const made = (values: string[], answerOrder: number[]): OrderQuestion => ({ ...asOrder(generateQuestion('M-K-B3', 1, 1)), items: values.map((value) => ({ kind: 'text', value, size: 'xl' })), answerOrder });
const NUMBER_ORDERS: [string, Level][] = [['M-K-B3', 1], ['M-K-B3', 2], ['M-K-B3', 3], ['M-1-A8', 1], ['M-1-A8', 2], ['M-2-A8', 1], ['M-2-A8', 3], ['M-3-A3', 4]];

describe('which questions are circled as a row', () => {
  it('numbers to put in order, at every grade; pictures, shapes, bars, words and sentences keep the boxes', () => {
    for (const [skillId, level] of NUMBER_ORDERS) for (const grade of ['PK', 'K', '1', '3'] as Grade[]) expect(paperForm(generateQuestion(skillId, level, 3), grade, 0), skillId).toBe('circleRow');
    for (const [skillId, level] of [['M-PK-C9', 1], ['M-PK-C9', 3], ['M-1-C2', 1], ['E-K-E4', 2], ['E-1-B5', 2], ['E-1-D3', 1], ['E-2-B6', 3]] as [string, Level][]) {
      const question = generateQuestion(skillId, level, 3);
      expect(question.type, skillId).toBe('order');
      expect(paperForm(question, 'K', 0), skillId).toBe('own');
    }
  });

  it('the app is untouched: the question is still an order to tap', () => {
    const question = generateQuestion('M-K-B3', 1, 5);
    expect(question.type).toBe('order');
    expect(question.prompt.text).toBe('Tap the numbers from smallest to biggest.');
  });
});

describe('the three rows', () => {
  it('are three different orders of the same numbers, exactly one of them the right order', () => {
    for (const [skillId, level] of NUMBER_ORDERS) {
      for (const question of questions(skillId, level, 20)) {
        const { rows, right } = orderRows(question);
        const inOrder = valuesOf(question, question.answerOrder);
        expect(rows).toHaveLength(3);
        expect(new Set(rows.map((row) => row.join(' '))).size, skillId).toBe(3);
        for (const row of rows) expect([...row].sort(), skillId).toEqual(valuesOf(question, question.items.map((_, i) => i)).sort());
        expect(rows[right]).toEqual(inOrder);
        expect(rows.filter((row) => row.join(' ') === inOrder.join(' '))).toHaveLength(1);
      }
    }
  });

  it('are built from the question alone, so a reprinted or re-marked sheet is the same', () => {
    for (const question of questions('M-K-B3', 1, 10)) {
      expect(orderRows(question)).toEqual(orderRows(structuredClone(question)));
      expect(orderRows(question)).toEqual(orderRows(asOrder(generateQuestion('M-K-B3', 1, question.seed))));
    }
  });

  it('use the numbers as shown and the right order backwards as the wrong rows, when they differ', () => {
    const question = made(['3', '2', '5'], [1, 0, 2]);
    const { rows, right } = orderRows(question);
    expect(rows[right]).toEqual(['2', '3', '5']);
    expect(rows.filter((_, i) => i !== right)).toEqual([['3', '2', '5'], ['5', '3', '2']]);
  });

  it('find another order when the numbers are shown in order already', () => {
    const question = made(['1', '2', '3'], [0, 1, 2]);
    const { rows, right } = orderRows(question);
    expect(rows[right]).toEqual(['1', '2', '3']);
    expect(rows.filter((_, i) => i !== right)).toEqual([['3', '2', '1'], ['1', '3', '2']]);
  });

  it('put the right row at A, B or C, changing from question to question', () => {
    const places = questions('M-K-B3', 1, 40).map((question) => orderRows(question).right);
    expect(new Set(places)).toEqual(new Set([0, 1, 2]));
    const sheet = buildSheet([skillById('M-K-B3')!], [], { skillIds: ['M-K-B3'], count: 9, shift: 0, seed: 7, grade: 'K' });
    expect(new Set(sheet.items.map((item) => item.answer[0])).size).toBeGreaterThan(1);
  });

  it('biggest first when the question asks for it, and the words say so', () => {
    for (const question of questions('M-2-A8', 3, 10)) {
      const rows = orderRows(question);
      const numbers = (rows.rows[rows.right] ?? []).map(Number);
      expect(rows.descending).toBe(true);
      expect(numbers).toEqual([...numbers].sort((a, b) => b - a));
      expect(orderRowsHow(rows)).toBe('Circle the row that goes from biggest to smallest.');
    }
    expect(orderRowsHow(orderRows(questions('M-K-B3', 1, 1)[0]!))).toBe('Circle the row that goes from smallest to biggest.');
  });
});

describe('the answer', () => {
  it('the key gives the right row\'s letter and its numbers, as "B: 2 3 5"', () => {
    for (const question of questions('M-K-B3', 2, 10)) {
      const { rows, right } = orderRows(question);
      expect(paperAnswer(question, 'circleRow')).toBe(`${LETTERS[right]}: ${(rows[right] ?? []).join(' ')}`);
      expect(paperAnswer(question, 'circleRow')).toMatch(/^[ABC]: \d+ \d+ \d+$/);
    }
    const sheet = buildSheet([skillById('M-K-B3')!], [], { skillIds: ['M-K-B3'], count: 4, shift: 0, seed: 3, grade: 'K' });
    for (const item of sheet.items) {
      expect(item.form).toBe('circleRow');
      expect(item.prompt).toBe(ORDER_ROWS_QUESTION);
      expect(item.answer).toBe(paperAnswer(item.question, 'circleRow'));
    }
    expect(sheet.sections[0]?.example?.answer).toMatch(/^[ABC]: \d+ \d+ \d+$/);
  });

  it('photo marking asks for the circled row\'s letter, never which one is right, and reads it against the key', () => {
    const sheet = buildSheet([skillById('M-K-B3')!], [], { skillIds: ['M-K-B3'], count: 4, shift: 0, seed: 3, grade: 'K' });
    for (const item of sheet.items) {
      const entry = jobQuestion(item);
      expect(entry).toMatchObject({ form: 'circleRow', marks: 'letter' });
      expect(entry.options).toBeUndefined();
      const { rows, right } = orderRows(asOrder(item.question));
      for (let i = 0; i < 3; i += 1) expect(readingIsRight(item, (LETTERS[i] ?? '').toLowerCase())).toBe(i === right);
      // The row read out in numbers is right too; another row is not.
      expect(readingIsRight(item, (rows[right] ?? []).join(', '))).toBe(true);
      expect(readingIsRight(item, (rows[(right + 1) % 3] ?? []).join(' '))).toBe(false);
    }
  });

  it('three short rows sit two to a page row', () => {
    const item = (question: Question): Pick<SheetItem, 'question' | 'form' | 'answer'> => ({ question, form: 'circleRow', answer: paperAnswer(question, 'circleRow') });
    expect(isWide(item(generateQuestion('M-K-B3', 1, 1)))).toBe(false);
    expect(isWide(item(generateQuestion('M-K-B3', 3, 1)))).toBe(false);
    expect(isWide(item(generateQuestion('M-3-A3', 4, 1)))).toBe(false);
  });
});

describe('on paper', () => {
  const question = made(['3', '2', '5'], [1, 0, 2]);
  const { right } = orderRows(question);
  const letter = LETTERS[right] ?? '';

  it('prints three lettered rows and the words to circle one, with no boxes to number', () => {
    const { container } = render(<PaperQuestion question={question} form="circleRow" prompt={ORDER_ROWS_QUESTION} />);
    const rows = [...container.querySelectorAll('[data-row]')];
    expect(rows.map((row) => row.getAttribute('data-row'))).toEqual(['A', 'B', 'C']);
    expect(rows[right]?.textContent).toBe(`${letter}235`);
    expect(container.querySelector('[data-how="circle"]')?.textContent).toBe('Circle the row that goes from smallest to biggest.');
    expect(container.querySelector('[data-how] svg')).toBeNull();
    expect(container.textContent).toContain(ORDER_ROWS_QUESTION);
    expect(container.textContent).not.toMatch(/Write 1, 2, 3|boxes/);
    expect(container.querySelector('[data-circled]')).toBeNull();
  });

  it('Try with me circles the right row faintly', () => {
    const { container } = render(<PaperQuestion question={question} form="circleRow" prompt={ORDER_ROWS_QUESTION} show="faint" />);
    expect([...container.querySelectorAll('[data-circled]')].map((row) => [row.getAttribute('data-row'), row.getAttribute('data-circled')])).toEqual([[letter, 'faint']]);
  });

  it('Watch me circles the right row and its answer line names the row', () => {
    const answer = paperAnswer(question, 'circleRow');
    render(<WatchMe example={{ question, form: 'circleRow', prompt: ORDER_ROWS_QUESTION, answer, steps: question.explanation.steps, readAloud: false, script: '' }} />);
    const watch = screen.getByText('Watch me').parentElement as HTMLElement;
    expect([...watch.querySelectorAll('[data-circled]')].map((row) => [row.getAttribute('data-row'), row.getAttribute('data-circled')])).toEqual([[letter, 'worked']]);
    expect(watch.textContent).toContain(`Answer: ${letter}: 2 3 5`);
  });

  it('a kindergartner\'s sheet of K B.3 prints rows, with the row letters on the key', async () => {
    await setUp('K');
    openApp('/parent/worksheet?child=kid-1&skills=M-K-B3&n=4&shift=0&seed=8');
    const sheet = await screen.findByRole('article', { name: 'Worksheet' });
    await waitFor(() => expect(sheet.querySelectorAll('li[data-question]')).toHaveLength(5));
    for (const li of sheet.querySelectorAll('li[data-question]')) expect(li.querySelectorAll('[data-row]')).toHaveLength(3);
    const key = [...screen.getByRole('article', { name: 'Answer key' }).querySelectorAll('[data-answer]')].map((li) => li.textContent ?? '');
    expect(key).toHaveLength(5);
    for (const line of key) expect(line).toMatch(/[ABC]: \d+ \d+ \d+/);
  });
});
