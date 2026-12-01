import { describe, expect, it } from 'vitest';
import { isWide } from '../../src/app/sheetLayout';
import { buildSheet } from '../../src/app/worksheet';
import { CATALOGUE, skillById } from '../../src/content/catalogue';
import type { Question } from '../../src/engine/types';
import { gradeSchema } from '../../src/storage/schema';

// Where a question sits on the page (plan section 21, "Fewer pages"): two to a row unless it needs the whole width.
const base = { skillId: 'M-K-B3', level: 1, seed: 1, key: 'k', mode: 'look', facts: {}, prompt: { text: 'Number them.', speak: ['Number them.'] }, explanation: { speak: [], steps: [] } };
const order = (values: string[]): Question => ({ ...base, type: 'order', items: values.map((value) => ({ kind: 'text', value, size: 'xl' })), answerOrder: values.map((_, i) => i) }) as Question;

describe('where a question sits on a sheet', () => {
  it('three short numbers to put in order sit two to a row; more, or longer ones, take the whole width', () => {
    expect(isWide({ question: order(['2', '5', '1']), form: 'own', answer: '1, 2, 5' })).toBe(false);
    expect(isWide({ question: order(['12', '15', '11']), form: 'own', answer: '' })).toBe(false);
    expect(isWide({ question: order(['2', '5', '1', '4']), form: 'own', answer: '' })).toBe(true);
    expect(isWide({ question: order(['120', '15', '11']), form: 'own', answer: '' })).toBe(true);
    const pictures = { ...order(['1', '2', '3']), items: [{ kind: 'emojiGroup', emoji: '🍎', count: 3, layout: 'row' }] } as Question;
    expect(isWide({ question: pictures, form: 'own', answer: '' })).toBe(true);
  });

  it('circle-then-trace is wide for a letter (the alphabet goes under it) and not for a digit', () => {
    const choice = { ...base, type: 'choice', options: [], answerIndex: 0 } as unknown as Question;
    expect(isWide({ question: choice, form: 'circleTrace', answer: 'd' })).toBe(true);
    expect(isWide({ question: choice, form: 'circleTrace', answer: '7' })).toBe(false);
    expect(isWide({ question: choice, form: 'circle', answer: 'B: tree' })).toBe(false);
  });

  it('on real sheets: every match, sort, tiles and Hindi writing question is wide, and no plain choice is', () => {
    const always = new Set(['match', 'sort', 'buildBar', 'numberLineTap', 'tiles', 'dragWord', 'aksharaTiles', 'matraBuilder', 'trace']);
    let seen = 0;
    for (const skill of CATALOGUE.filter((_, i) => i % 7 === 0)) {
      const sheet = buildSheet([skillById(skill.id)!], [], { skillIds: [skill.id], count: 4, shift: 0, seed: 11, grade: gradeSchema.safeParse(skill.grade).success ? gradeSchema.parse(skill.grade) : '1' });
      for (const item of sheet.items) {
        seen += 1;
        if (always.has(item.question.type)) expect(isWide(item), `${skill.id} ${item.question.type}`).toBe(true);
        if (item.form === 'circle' || item.form === 'write' || item.form === 'tracePick') expect(isWide(item), `${skill.id} ${item.form}`).toBe(false);
      }
    }
    expect(seen).toBeGreaterThan(100);
  });
});
