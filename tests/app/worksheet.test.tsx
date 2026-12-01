import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { awardSkills } from '../../src/app/awardsRun';
import { buildSheet, LISTEN_PROMPT, onPaper, pageWords, paperAnswer, paperForm, paperPrompt } from '../../src/app/worksheet';
import type { Grade } from '../../src/storage/schema';
import { sayText } from '../../src/engine/describe';
import type { Level, Question } from '../../src/engine/types';
import { CATALOGUE, skillById } from '../../src/content/catalogue';
import type { Skill } from '../../src/content/catalogue';
import { generateQuestion } from '../../src/content/registry';
import { recentErrors } from '../../src/lib/errorLog';
import { openRepo } from '../../src/storage/index';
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

  it('puts a listen skill on the sheet as read-aloud questions, beside other skills', () => {
    const listenOnly = CATALOGUE.find((skill) => skill.id === 'E-PK-A1')!;
    expect(onPaper(generateQuestion('E-PK-A1', 1, 1))).toBe(true);
    const sheet = buildSheet([listenOnly, skillById('M-K-B2')!], [], { skillIds: [], count: 6, shift: 0, seed: 1, grade: 'K' });
    expect(sheet.left).toEqual([]);
    expect(sheet.sections.map((section) => section.skill.id)).toEqual(['E-PK-A1', 'M-K-B2']);
    expect(sheet.readAloud).toBe(true);
    expect(sheet.items.filter((item) => item.skill.id === 'E-PK-A1').every((item) => item.readAloud)).toBe(true);
    expect(sheet.items.filter((item) => item.skill.id === 'M-K-B2').every((item) => !item.readAloud && item.script === '')).toBe(true);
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

// Read-aloud sheets (plan section 21, W4): a listen skill goes on paper with only pictures on the child's page,
// and the grown-up's script on the answer key page.
const gradeOf = (skill: Skill): Grade => (skill.grade === 'all' ? '1' : skill.grade);
// The app's own rule 14: the target as a whole word.
const showsTarget = (text: string, question: Question): boolean => {
  const target = question.facts.target;
  if (target === undefined) return false;
  const word = String(target).toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|[^a-z0-9])${word}([^a-z0-9]|$)`).test(text.toLowerCase());
};
const listenSkills = CATALOGUE.filter((skill) =>
  Array.from({ length: skill.maxLevel }, (_, i) => i + 1).some((level) => [1, 2, 3, 4].some((seed) => generateQuestion(skill.id, level as Level, seed).mode === 'listen')),
);
// A Skill Score that asks each level, so every level of a skill is printed.
const stateAt = (skillId: string, score: number) => ({ childId: 'kid-1', skillId, score, bestScore: score, streak: 0, attempts: 10, correct: 8, hintedRight: 0, recent: [], masteredAt: null, placedOut: false, reviewBox: 0, reviewDueAt: null, lastPracticedAt: null, updatedAt: '2026-03-08T10:00:00.000Z' });
const SCORES = [0, 40, 75, 95];

describe('a read-aloud worksheet', () => {
  it('every skill in the catalogue gives a full sheet: nothing is left off', () => {
    for (const skill of CATALOGUE) {
      for (const score of SCORES) {
        const sheet = buildSheet([skill], [stateAt(skill.id, score)], { skillIds: [skill.id], count: 4, shift: 0, seed: 11, grade: gradeOf(skill) });
        expect(sheet.left, `${skill.id} at ${score}`).toEqual([]);
        expect(sheet.sections.map((section) => section.skill.id), `${skill.id} at ${score}`).toEqual([skill.id]);
        // A few skills have only a handful of different questions at a level, so their share can come up short.
        expect(yourTurn(sheet).length, `${skill.id} at ${score}`).toBeGreaterThan(0);
      }
    }
  });

  it('a sight word that is an instruction word ("the", "to", "circle") leaves that sentence off the page', () => {
    const found = new Map<string, Question>();
    for (const skill of listenSkills)
      for (let seed = 1; seed <= 300 && found.size < 3; seed += 1) {
        const question = generateQuestion(skill.id, 1, seed);
        const target = String(question.facts.target);
        if (question.mode === 'listen' && ['the', 'to', 'circle'].includes(target)) found.set(target, question);
      }
    expect([...found.keys()].sort()).toEqual(['circle', 'the', 'to']);
    expect(pageWords('Circle the answer.', found.get('the')!)).toBe('');
    expect(pageWords('Circle the answer. Then trace it in the row.', found.get('circle')!)).toBe('Then trace it in the row.');
    const sheet = buildSheet([skillById(found.get('to')!.skillId)!], [], { skillIds: [], count: 4, shift: 0, seed: found.get('to')!.seed, grade: 'K' });
    const item = sheet.items.find((each) => each.question.key === found.get('to')!.key);
    if (item) expect(item.prompt).toBe('Listen.');
    expect(pageWords('Circle the answer.', generateQuestion('M-K-B2', 1, 1))).toBe('Circle the answer.');
  });

  it('there are listen skills, and each one now goes on paper', () => {
    expect(listenSkills.length).toBeGreaterThanOrEqual(28);
    for (const skill of listenSkills) {
      for (const score of SCORES) {
        const sheet = buildSheet([skill], [stateAt(skill.id, score)], { skillIds: [skill.id], count: 4, shift: 0, seed: 3, grade: gradeOf(skill) });
        expect(sheet.left, skill.id).toEqual([]);
        expect(sheet.items.length, `${skill.id} at ${score}`).toBe(5);
      }
    }
  });

  it('a read-aloud question carries the very words the app says, and its page words never show the target', () => {
    let read = 0;
    for (const skill of listenSkills) {
      for (const score of SCORES) {
        const sheet = buildSheet([skill], [stateAt(skill.id, score)], { skillIds: [skill.id], count: 4, shift: 0, seed: 5, grade: gradeOf(skill) });
        for (const item of sheet.items) {
          expect(item.readAloud, skill.id).toBe(item.question.mode === 'listen');
          if (!item.readAloud) continue;
          read += 1;
          expect(item.script.length, skill.id).toBeGreaterThan(0);
          expect(item.script).toBe(sayText(item.question.prompt.speak));
          expect([LISTEN_PROMPT, 'Listen.']).toContain(item.prompt);
          expect(showsTarget(item.prompt, item.question), skill.id).toBe(false);
          for (const words of ['Circle the answer.', 'Trace the one you choose.', 'Circle the answer. Then trace it in the row.', 'Use these:', 'Write it on the line.']) expect(showsTarget(pageWords(words, item.question), item.question), `${skill.id} ${words}`).toBe(false);
          // The options stay on the page to find what was heard: never a box with the options gone.
          if (item.question.type === 'choice') expect(item.form).not.toBe('write');
        }
        const example = sheet.sections[0]?.example;
        if (example?.readAloud) {
          expect(example.script).toBe(sayText(example.question.prompt.speak));
          // Watch me's script is on the child's page, so it never asks for a target a numbered question asks for.
          for (const item of sheet.items) if (item.readAloud) expect(item.question.facts.target === example.question.facts.target, skill.id).toBe(false);
        }
      }
    }
    expect(read).toBeGreaterThan(100);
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
  it.each([
    ['K', 'E-K-C1'],
    ['PK', 'E-PK-A1'],
    ['1', 'M-1-A6'],
    ['K', 'E-K-E2'],
    ['K', 'E-K-B5'],
    ['K', 'E-K-C2'],
    ['1', 'E-1-B1'],
    ['1', 'E-1-B4'],
  ] as const)('a %s listen skill (%s): the page shows only the ear and what to circle; the key reads each script aloud, numbered like the questions', async (grade, skillId) => {
    {
      await setUp(grade);
      openApp(`/parent/worksheet?child=kid-1&skills=${skillId},M-K-B2&n=6&shift=0&seed=12`);
      const sheet = await screen.findByRole('article', { name: 'Worksheet' });
      await waitFor(() => expect(sheet.querySelectorAll('li[data-question]')).toHaveLength(8));
      const expected = buildSheet(skills(skillId, 'M-K-B2'), [], { skillIds: [], count: 6, shift: 0, seed: 12, grade });
      const heard = expected.items.filter((item) => item.readAloud);
      expect(heard.length, skillId).toBeGreaterThan(0);
      expect(sheet.querySelector('[data-left-off]')).toBeNull();
      expect(sheet.querySelector('[data-read-aloud-note]')).not.toBeNull();
      for (const item of heard) {
        const li = sheet.querySelector(`li[data-question="${item.number}"]`)!;
        expect(li.querySelector('[data-read-aloud] [data-how="listen"] svg'), skillId).not.toBeNull();
        expect(li.querySelector('[data-how="listen"]')?.textContent).toBe(item.prompt);
        // The words the child hears are never on the child's page, nor the target in any line of words.
        expect(sheet.textContent).not.toContain(item.script);
        for (const line of li.querySelectorAll('p')) expect(showsTarget(line.textContent ?? '', item.question), `${skillId} ${line.textContent}`).toBe(false);
      }
      const key = screen.getByRole('article', { name: 'Answer key' });
      const scripts = within(key).getByRole('region', { name: 'Read aloud' });
      expect([...scripts.querySelectorAll('li[data-script]')].map((li) => [li.getAttribute('value'), li.textContent])).toEqual(heard.map((item) => [String(item.number), `Say: “${item.script}”`]));
      expect(key.querySelectorAll('[data-answer]')).toHaveLength(8);
      const watch = sheet.querySelector(`[data-sheet-section="${skillId}"] [data-watch-me]`);
      const example = expected.sections[0]?.example;
      if (example) expect(watch?.querySelector('[data-watch-script]')?.textContent).toBe(`Grown-up, say: “${example.script}”`);
    }
    expect(recentErrors()).toEqual([]);
  });
});

// The owner's edits after seeing the printed samples (Nov 30, 2026).
describe('the printed sheet after the owner looked at it', () => {
  it('shows every question\'s number, writes a sum\'s answer in the sum\'s own box, and has one grown-up note', async () => {
    await setUp('1');
    openApp('/parent/worksheet?child=kid-1&skills=M-1-B1&n=4&shift=0&seed=4242');
    const sheet = await screen.findByRole('article', { name: 'Worksheet' });
    await waitFor(() => expect(sheet.querySelectorAll('li[data-question]')).toHaveLength(5));
    for (const li of sheet.querySelectorAll('li[data-question]')) {
      expect(li.firstElementChild?.textContent).toBe(li.getAttribute('data-question'));
      // A written sum: one box to write in, inside the sum, and no second box under it.
      if (li.querySelector('[data-paper-form="write"] [data-paper-sum]')) expect(li.querySelectorAll('[data-write-here]').length + li.querySelectorAll('[class*="writeBox"]').length).toBe(1);
    }
    expect(sheet.querySelectorAll('[data-paper-sum]').length).toBeGreaterThan(0);
  });

  it('a young read-aloud sheet has one note for the grown-up, not two', async () => {
    await setUp('K');
    openApp('/parent/worksheet?child=kid-1&skills=E-PK-A1,M-K-C2&n=4&shift=0&seed=77');
    const sheet = await screen.findByRole('article', { name: 'Worksheet' });
    await waitFor(() => expect(sheet.querySelectorAll('li[data-question]').length).toBeGreaterThan(0));
    const notes = sheet.querySelectorAll('[data-grown-up], [data-read-aloud-note]');
    expect(new Set(notes).size).toBe(1);
  });
});

// The two print choices by the Print button (plan section 21, "Fewer pages"): the answer key and the worked
// examples can stay off the paper. Only that: the sheet, its numbers, its key and the kept record are the same.
describe('the print choices', () => {
  const ADDRESS = '/parent/worksheet?child=kid-1&skills=E-K-C1,M-K-B2&n=6&shift=0&seed=12';
  const page = () => document.querySelector('main[data-parent-page="worksheet"]')!;
  const questions = () => [...page().querySelectorAll('li[data-question]')].map((li) => li.outerHTML);
  const key = () => [...page().querySelectorAll('li[data-answer], li[data-script]')].map((li) => li.outerHTML);
  const open = async (address = ADDRESS) => {
    const user = openApp(address);
    const sheet = await screen.findByRole('article', { name: 'Worksheet' });
    await waitFor(() => expect(sheet.querySelectorAll('li[data-question]').length).toBeGreaterThan(0));
    return user;
  };

  it('both are on until a grown-up switches one off, and everything is on the page', async () => {
    await setUp('K');
    await open();
    const choices = screen.getByRole('group', { name: 'What to print' });
    expect((within(choices).getByRole('switch', { name: 'Answer key' }) as HTMLInputElement).checked).toBe(true);
    expect((within(choices).getByRole('switch', { name: /Worked examples/ }) as HTMLInputElement).checked).toBe(true);
    expect(page().getAttribute('data-print-key')).toBe('on');
    expect(page().getAttribute('data-print-examples')).toBe('on');
    expect((await (await openRepo()).repo.getDeviceState()).printAnswerKey).toBe(true);
    expect(page().querySelector('[data-read-aloud-note]')?.textContent).toContain('on the answer key page');
  });

  it('switching them off marks the page for the printer and changes no question, number or answer', async () => {
    await setUp('K');
    const user = await open();
    const before = { questions: questions(), key: key(), watch: page().querySelectorAll('[data-watch-me]').length, together: page().querySelectorAll('[data-together]').length };
    expect(before.watch).toBe(2);
    await user.click(screen.getByRole('switch', { name: 'Answer key' }));
    await user.click(screen.getByRole('switch', { name: /Worked examples/ }));
    await waitFor(() => expect(page().getAttribute('data-print-examples')).toBe('off'));
    expect(page().getAttribute('data-print-key')).toBe('off');
    // The same sheet is still there: what is left off is decided by the print style alone.
    expect(questions()).toEqual(before.questions);
    expect(key()).toEqual(before.key);
    expect(page().querySelectorAll('[data-watch-me]')).toHaveLength(before.watch);
    expect(page().querySelectorAll('[data-together]')).toHaveLength(before.together);
    // A sheet with listening questions keeps its scripts: the key article is marked as holding them, the title and
    // the answers are the parts that go, and the note says where the scripts are now.
    const article = screen.getByRole('article', { name: 'Answer key' });
    expect(article.getAttribute('data-scripts')).toBe('');
    expect(article.querySelector('[data-read-aloud] [class*="keyOnly"]')).toBeNull();
    expect(article.querySelector('[data-key-answers]')?.className).toMatch(/keyOnly/);
    expect(article.querySelector('h2')?.className).toMatch(/keyOnly/);
    expect(page().querySelector('[data-read-aloud-note]')?.textContent).toContain('in Read aloud, on the last page');
    expect(recentErrors()).toEqual([]);
  });

  it('a sheet with nothing to read aloud has no scripts to keep', async () => {
    await setUp('1');
    await open('/parent/worksheet?child=kid-1&skills=M-1-B1&n=4&shift=0&seed=4242');
    expect(screen.getByRole('article', { name: 'Answer key' }).hasAttribute('data-scripts')).toBe(false);
  });

  it('the choice is remembered on the device for the next sheet', async () => {
    await setUp('K');
    const user = await open();
    await user.click(screen.getByRole('switch', { name: /Worked examples/ }));
    await waitFor(async () => expect((await (await openRepo()).repo.getDeviceState()).printWorkedExamples).toBe(false));
    expect((await (await openRepo()).repo.getDeviceState()).printAnswerKey).toBe(true);
    cleanup();
    await open('/parent/worksheet?child=kid-1&skills=M-K-B2&n=4&shift=0&seed=9');
    await waitFor(() => expect((screen.getByRole('switch', { name: /Worked examples/ }) as HTMLInputElement).checked).toBe(false));
    expect((screen.getByRole('switch', { name: 'Answer key' }) as HTMLInputElement).checked).toBe(true);
    expect(page().getAttribute('data-print-examples')).toBe('off');
    expect(page().getAttribute('data-print-key')).toBe('on');
  });

  it('the kept printed sheet is the same whatever is switched off', async () => {
    const kept = async (off: boolean) => {
      await setUp('K');
      const user = await open();
      if (off) {
        await user.click(screen.getByRole('switch', { name: 'Answer key' }));
        await user.click(screen.getByRole('switch', { name: /Worked examples/ }));
        await waitFor(() => expect(page().getAttribute('data-print-examples')).toBe('off'));
      }
      let printed = 0;
      window.print = () => {
        printed += 1;
      };
      await user.click(screen.getByRole('button', { name: /^Print$/ }));
      await waitFor(() => expect(printed).toBe(1));
      const [sheet] = await (await openRepo()).repo.listPrintedSheets('kid-1');
      cleanup();
      return { title: sheet?.title, day: sheet?.day, request: sheet?.request, markedAt: sheet?.markedAt, mixedSize: sheet?.mixedSize };
    };
    const on = await kept(false);
    const off = await kept(true);
    expect(on.request).toBeDefined();
    expect(off).toEqual(on);
  });
});
