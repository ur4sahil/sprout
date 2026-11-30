import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { awardSkills } from '../../src/app/awardsRun';
import { buildSheet, onPaper, paperAnswer, paperForm, paperPrompt } from '../../src/app/worksheet';
import { CATALOGUE, skillById } from '../../src/content/catalogue';
import { generateQuestion } from '../../src/content/registry';
import { recentErrors } from '../../src/lib/errorLog';
import { openApp, setUp } from './practiceHelpers';

const skills = (...ids: string[]) => ids.map((id) => skillById(id)!);

const yourTurn = (sheet: ReturnType<typeof buildSheet>) => sheet.items.filter((item) => !item.together);

// Printable worksheets (plan section 21, which replaces 15.6 where they differ).
describe('a worksheet', () => {
  it('has a section for each skill: Watch me, Try with me, then its share of Your turn, the same for the same seed', () => {
    const request = { skillIds: ['M-1-B1', 'M-2-A1'], count: 10, shift: 0 as const, seed: 4242, grade: '1' as const };
    const sheet = buildSheet(skills('M-1-B1', 'M-2-A1'), [], request);
    expect(sheet.sections.map((section) => section.skill.id)).toEqual(['M-1-B1', 'M-2-A1']);
    expect(sheet.sections.map((section) => section.items.length)).toEqual([6, 6]);
    expect(sheet.sections.map((section) => section.items[0]?.together)).toEqual([true, true]);
    expect(yourTurn(sheet)).toHaveLength(10);
    expect(sheet.items.map((item) => item.number)).toEqual(Array.from({ length: 12 }, (_, i) => i + 1));
    expect(buildSheet(skills('M-1-B1', 'M-2-A1'), [], request)).toEqual(sheet);
    const keys = [...sheet.items.map((item) => item.question.key), ...sheet.sections.map((section) => section.example?.question.key)];
    expect(sheet.sections.every((section) => section.example !== null)).toBe(true);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('a number answer is written from grade 1; pre-K and K mix tracing, circling and writing', () => {
    const forms = (id: string, grade: 'PK' | 'K' | '1') => buildSheet(skills(id), [], { skillIds: [id], count: 12, shift: 0, seed: 5, grade }).items.map((item) => item.form);
    expect(new Set(forms('M-1-B1', '1'))).toEqual(new Set(['write']));
    expect(new Set(forms('M-PK-A2', 'PK'))).toEqual(new Set(['tracePick', 'circleTrace']));
    expect(new Set(forms('M-K-C2', 'K'))).toEqual(new Set(['tracePick', 'circleTrace', 'write']));
  });

  it('a question about the options themselves is circled, never written', () => {
    for (let seed = 1; seed <= 30; seed += 1) {
      const question = generateQuestion('M-K-B2', 1, seed);
      if (/Which number is (greater|less|more)/.test(question.prompt.text)) expect(paperForm(question, '1', 0)).toBe('circle');
    }
  });

  it('no question on paper says tap, drag or speaker', () => {
    for (const skill of awardSkills()) {
      for (let level = 1; level <= skill.maxLevel; level += 1) {
        for (let seed = 1; seed <= 4; seed += 1) {
          const question = generateQuestion(skill.id, level, seed);
          if (!onPaper(question)) continue;
          expect(paperPrompt(question), `${skill.id} level ${level}`).not.toMatch(/\b(tap|drag|speaker|swipe|slide)\b/i);
        }
      }
    }
  });

  it('the answer key gives the real answer, and a circled one names its letter and what it is', () => {
    const written = buildSheet(skills('M-1-B1'), [], { skillIds: [], count: 4, shift: 0, seed: 9, grade: '1' });
    for (const item of written.items) {
      const question = item.question;
      if (question.type !== 'choice') continue;
      const option = question.options[question.answerIndex];
      expect(item.answer).toBe(option?.kind === 'text' ? option.value : '');
    }
    const circled = buildSheet(skills('M-K-E1'), [], { skillIds: [], count: 4, shift: 0, seed: 9, grade: '1' });
    for (const item of circled.items) if (item.form === 'circle') expect(item.answer).toMatch(/^[A-F]: ./);
  });

  it('a young child traces a row at the end of a section that holds every option offered, so it gives nothing away', () => {
    const sheet = buildSheet(skills('M-PK-A2'), [], { skillIds: [], count: 6, shift: 0, seed: 21, grade: 'PK' });
    expect(sheet.young).toBe(true);
    const row = sheet.sections[0]?.traceRow ?? [];
    expect(row.length).toBeGreaterThan(1);
    for (const item of sheet.items) if (item.question.type === 'choice') for (const option of item.question.options) if (option.kind === 'text') expect(row).toContain(option.value);
    expect(buildSheet(skills('M-1-B1'), [], { skillIds: [], count: 4, shift: 0, seed: 21, grade: '1' }).sections[0]?.traceRow).toEqual([]);
  });

  it('asks at the child\'s level, or one easier or harder', () => {
    const state = { childId: 'kid-1', skillId: 'M-1-B1', score: 75, bestScore: 75, streak: 0, attempts: 10, correct: 8, hintedRight: 0, recent: [], masteredAt: null, placedOut: false, reviewBox: 0, reviewDueAt: null, lastPracticedAt: null, updatedAt: '2026-03-08T10:00:00.000Z' };
    const at = (shift: -1 | 0 | 1) => buildSheet(skills('M-1-B1'), [state], { skillIds: ['M-1-B1'], count: 4, shift, seed: 7, grade: '1' }).items.map((item) => item.question.level);
    expect(at(0)).toEqual([3, 3, 3, 3, 3]);
    expect(at(-1)).toEqual([2, 2, 2, 2, 2]);
  });

  it('leaves off listen questions, and names a skill that is only heard', () => {
    const listenOnly = CATALOGUE.find((skill) => skill.id === 'E-PK-A1')!;
    expect(onPaper(generateQuestion('E-PK-A1', 1, 1))).toBe(false);
    const sheet = buildSheet([listenOnly, skillById('M-K-B2')!], [], { skillIds: [], count: 6, shift: 0, seed: 1, grade: 'K' });
    expect(sheet.left.map((each) => each.skill.id)).toEqual(['E-PK-A1']);
    expect(sheet.items.every((item) => onPaper(item.question))).toBe(true);
    expect(yourTurn(sheet)).toHaveLength(6);
  });

  it('has an answer for every question of every skill that can go on paper', () => {
    for (const skill of awardSkills()) {
      for (let level = 1; level <= skill.maxLevel; level += 1) {
        const question = generateQuestion(skill.id, level, 3);
        if (!onPaper(question)) continue;
        expect(paperAnswer(question).length, `${skill.id} level ${level}`).toBeGreaterThan(0);
      }
    }
  });
});

describe('the worksheet pages', () => {
  it('a grown-up chooses skills and opens a sheet with its answer key', async () => {
    await setUp('1');
    openApp('/parent/worksheets/kid-1');
    const form = await screen.findByRole('region', { name: 'Make a worksheet' });
    fireEvent.change(within(form).getByLabelText('What to practise'), { target: { value: 'choose' } });
    fireEvent.click(await within(form).findByRole('switch', { name: 'B.1 Add within 20' }));
    fireEvent.click(within(form).getByRole('button', { name: /Make the worksheet/ }));
    const sheet = await screen.findByRole('article', { name: 'Worksheet' });
    await waitFor(() => expect(sheet.querySelectorAll('li[data-question]')).toHaveLength(11));
    expect(sheet.querySelectorAll('[data-watch-me]')).toHaveLength(1);
    expect(sheet.querySelectorAll('[data-together]')).toHaveLength(1);
    expect(sheet.textContent).toContain('Name: Robin');
    expect(sheet.querySelector('[data-grown-up]')).toBeNull();
    const key = screen.getByRole('article', { name: 'Answer key' });
    expect(key.querySelectorAll('[data-answer]')).toHaveLength(11);
    expect(screen.getByRole('button', { name: /Print/ })).toBeTruthy();
    expect(recentErrors()).toEqual([]);
  });

  it('the same address prints the same sheet', async () => {
    await setUp('1');
    openApp('/parent/worksheet?child=kid-1&skills=M-1-B1,M-1-A1&n=10&shift=0&seed=31337');
    const sheet = await screen.findByRole('article', { name: 'Worksheet' });
    expect(sheet.getAttribute('data-sheet-seed')).toBe('31337');
    expect(sheet.textContent).toContain('Sheet 31337');
    const expected = buildSheet(skills('M-1-B1', 'M-1-A1'), [], { skillIds: [], count: 10, shift: 0, seed: 31337, grade: '1' });
    const answers = [...screen.getByRole('article', { name: 'Answer key' }).querySelectorAll('[data-answer]')].map((li) => li.textContent?.split(' (')[0]);
    expect(answers).toEqual(expected.items.map((item) => item.answer));
  });

  it('a young child\'s sheet tells the grown-up to read it aloud and draws what to do beside each question', async () => {
    await setUp('K');
    openApp('/parent/worksheet?child=kid-1&skills=M-K-C2&n=6&shift=0&seed=8');
    const sheet = await screen.findByRole('article', { name: 'Worksheet' });
    await waitFor(() => expect(sheet.querySelectorAll('li[data-question]')).toHaveLength(7));
    expect(sheet.querySelector('[data-grown-up]')?.textContent).toMatch(/read each question aloud/);
    for (const item of sheet.querySelectorAll('li[data-question]')) expect(item.querySelector('[data-how] svg')).not.toBeNull();
    expect(sheet.querySelectorAll('[data-trace]').length).toBeGreaterThan(0);
  });
});
