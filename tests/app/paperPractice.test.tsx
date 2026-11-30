import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { PracticeKind, PracticeSheet } from '../../src/app/paperPractice';
import { buildPractice, CUT_PAIRS, itemChoices, kindsFor, PRACTICE_KINDS, sightSetFor, sumValue, workingOn } from '../../src/app/paperPractice';
import { GROUP_WORDS, groupsClash, wordClashesWithGroup } from '../../src/content/data/categories';
import { COLOR_NAMES } from '../../src/content/data/colors';
import { COLOUR_PICTURE_NAMES, COLOUR_PICTURES } from '../../src/content/data/colourPictures';
import { SIGHT_WORDS } from '../../src/content/data/sightWords';
import { ASKING, SHOUTING, TELLING } from '../../src/content/data/sentences';
import { recentErrors } from '../../src/lib/errorLog';
import type { Attempt, Grade } from '../../src/storage/schema';
import { openApp, setUp } from './practiceHelpers';

const ALL_GRADES: Grade[] = ['PK', 'K', '1', '2', '3'];
const sheet = (kind: PracticeKind, grade: Grade, seed: number, items: string[] = []): PracticeSheet => buildPractice({ kind, grade, seed, items });
const of = <K extends PracticeSheet['kind']>(built: PracticeSheet, kind: K): Extract<PracticeSheet, { kind: K }> => {
  if (built.kind !== kind) throw new Error(`expected ${kind}, got ${built.kind}`);
  return built as Extract<PracticeSheet, { kind: K }>;
};

function attempt(skillId: string, correct: string, right: boolean, at: string): Attempt {
  return {
    id: `${skillId}-${correct}-${at}`,
    childId: 'kid-1',
    source: 'app',
    skillId,
    sessionId: 's1',
    level: 1,
    seed: 1,
    itemType: 'choice',
    response: 0,
    contentVersion: 1,
    snapshot: { prompt: 'p', correct, given: 'x' },
    correct: right,
    hinted: false,
    ms: 1000,
    scoreBefore: 0,
    scoreAfter: 0,
    kind: 'practice',
    day: '2026-03-09',
    createdAt: at,
  };
}

// Paper-only practice (plan section 21, W5).
describe('paper practice sheets', () => {
  it('offers each kind only for the right grades', () => {
    expect(kindsFor('PK')).toEqual(['traceLetters', 'traceNumbers', 'cutAndGlue']);
    expect(kindsFor('K')).toEqual(['traceLetters', 'traceNumbers', 'writeNumbers', 'sightWords', 'colourByNumber', 'cutAndGlue']);
    for (const grade of ['1', '2', '3'] as const) expect(kindsFor(grade)).toEqual(['sightWords', 'copySentence', 'colourByNumber']);
    for (const { kind } of PRACTICE_KINDS) expect(ALL_GRADES.some((grade) => kindsFor(grade).includes(kind)), kind).toBe(true);
    expect(kindsFor('K')).not.toContain('copySentence');
  });

  it('every kind is the same for the same seed, and a different seed can change it', () => {
    for (const { kind } of PRACTICE_KINDS) {
      for (const grade of ALL_GRADES.filter((each) => kindsFor(each).includes(kind))) {
        expect(sheet(kind, grade, 77), `${kind} ${grade}`).toEqual(sheet(kind, grade, 77));
        expect(sheet(kind, grade, 77).seed).toBe(77);
      }
    }
    const seeds = Array.from({ length: 8 }, (_, i) => JSON.stringify(sheet('colourByNumber', '1', i + 1, ['house'])));
    expect(new Set(seeds).size).toBeGreaterThan(1);
  });

  it('trace letters and numbers print what was chosen, else the first ones in order, and have no answer key', () => {
    expect(of(sheet('traceLetters', 'PK', 1, ['m', 'B', 'zz', '3']), 'traceLetters').letters).toEqual(['m', 'b']);
    expect(of(sheet('traceLetters', 'PK', 1), 'traceLetters').letters).toEqual(['a', 'b', 'c', 'd']);
    expect(of(sheet('traceNumbers', 'K', 1, ['20', '7', '21', 'x']), 'traceNumbers').numbers).toEqual(['20', '7']);
    expect(of(sheet('traceNumbers', 'K', 1), 'traceNumbers').numbers).toEqual(['0', '1', '2', '3', '4']);
    expect(sheet('traceLetters', 'PK', 1).answers).toEqual([]);
    expect(sheet('traceNumbers', 'PK', 1).answers).toEqual([]);
  });

  it('write numbers: the key gives each count and every missing number', () => {
    for (let seed = 1; seed <= 20; seed += 1) {
      for (const upTo of ['10', '20']) {
        const built = of(sheet('writeNumbers', 'K', seed, [upTo]), 'writeNumbers');
        expect(built.upTo).toBe(Number(upTo));
        expect(built.given).toHaveLength(Number(upTo));
        expect(built.given[0]).toBe(true);
        const missing = built.given.flatMap((shown, i) => (shown ? [] : [i + 1]));
        expect(missing.length).toBeGreaterThanOrEqual(Number(upTo) / 2);
        expect(built.answers).toEqual([...built.counts.map((each, i) => `Box ${i + 1}: ${each.count}`), `Missing numbers: ${missing.join(', ')}`]);
        expect(new Set(built.counts.map((each) => each.count)).size).toBe(built.counts.length);
        expect(new Set(built.counts.map((each) => each.emoji)).size).toBe(built.counts.length);
      }
    }
  });

  it('sight words come from the lists, by the child\'s set', () => {
    expect(of(sheet('sightWords', 'K', 1, ['the', 'nope', 'and']), 'sightWords').words).toEqual(['the', 'and']);
    expect(of(sheet('sightWords', 'K', 1), 'sightWords').words).toEqual(SIGHT_WORDS[1].slice(0, 6));
    expect(sightSetFor('K', [])).toBe(1);
    expect(sightSetFor('1', [])).toBe(4);
    const started = { childId: 'kid-1', skillId: 'E-K-C2', score: 40, bestScore: 40, streak: 0, attempts: 6, correct: 3, hintedRight: 0, recent: [], masteredAt: null, placedOut: false, reviewBox: 0, reviewDueAt: null, lastPracticedAt: null, updatedAt: '2026-03-08T10:00:00.000Z' };
    expect(sightSetFor('K', [started])).toBe(2);
    expect(itemChoices('sightWords', 'K', [], [started], 'Robin')[0]?.label).toMatch(/^Set 2: /);
    expect(itemChoices('sightWords', 'K', [], [], 'Robin').some((choice) => choice.label.startsWith('Set 4'))).toBe(false);
  });

  it('copy a sentence takes short sentences from the sentence lists', () => {
    const lists = [...TELLING, ...ASKING, ...SHOUTING];
    for (let seed = 1; seed <= 10; seed += 1) {
      const first = of(sheet('copySentence', '1', seed), 'copySentence').sentences;
      expect(first).toHaveLength(3);
      for (const sentence of first) expect(TELLING).toContain(sentence);
      const second = of(sheet('copySentence', '2', seed), 'copySentence').sentences;
      expect(second).toHaveLength(4);
      for (const sentence of second) expect(lists).toContain(sentence);
    }
  });

  it('colour by number: every region\'s sum gives the number of its colour in the key, one number for each colour', () => {
    for (const grade of ['K', '1', '2', '3'] as const) {
      for (const picture of COLOUR_PICTURE_NAMES) {
        for (let seed = 1; seed <= 12; seed += 1) {
          const built = of(sheet('colourByNumber', grade, seed, [picture]), 'colourByNumber');
          expect(built.picture.name).toBe(picture);
          expect(built.sums).toHaveLength(COLOUR_PICTURES[picture].regions.length);
          const numbers = built.key.map((each) => each.number);
          expect(new Set(numbers).size).toBe(numbers.length);
          expect(new Set(built.key.map((each) => each.colour)).size).toBe(built.key.length);
          for (const { region, sum, answer } of built.sums) {
            expect(sumValue(sum), `${grade} ${picture} ${sum}`).toBe(answer);
            expect(built.key.find((each) => each.number === answer)?.colour).toBe(region.colour);
          }
          expect(built.answers).toEqual(built.sums.map(({ region, sum, answer }) => `${region.name}: ${sum} = ${answer}, ${region.colour}`));
        }
      }
    }
  });

  it('colour by number gets harder with the grade: small sums in K, times tables in grade 3', () => {
    const sums = (grade: Grade) => Array.from({ length: 10 }, (_, i) => of(sheet('colourByNumber', grade, i + 1, ['house']), 'colourByNumber').sums).flat();
    for (const { sum, answer } of sums('K')) {
      expect(sum).toMatch(/^\d\+\d+$/);
      expect(answer).toBeLessThanOrEqual(10);
    }
    expect(sums('1').every(({ answer }) => answer <= 18)).toBe(true);
    expect(sums('2').some(({ answer }) => answer > 18)).toBe(true);
    expect(sums('3').every(({ sum }) => /×/.test(sum))).toBe(true);
  });

  it('every picture is a few named shapes, each in a colour a child knows by name, its number inside the picture', () => {
    for (const picture of Object.values(COLOUR_PICTURES)) {
      expect(picture.regions.length).toBeGreaterThanOrEqual(4);
      expect(new Set(picture.regions.map((region) => region.id)).size).toBe(picture.regions.length);
      for (const region of picture.regions) {
        expect(COLOR_NAMES).toContain(region.colour);
        const [x, y] = region.label;
        expect(x, region.id).toBeGreaterThan(0);
        expect(x, region.id).toBeLessThan(240);
        expect(y, region.id).toBeGreaterThan(0);
        expect(y, region.id).toBeLessThan(240);
      }
    }
  });

  it('cut and glue: two groups that do not clash, the pictures from those groups, and a key that puts each in its own', () => {
    for (const [a, b] of CUT_PAIRS) expect(groupsClash(a, b)).toBe(false);
    for (const grade of ['PK', 'K'] as const) {
      for (let seed = 1; seed <= 20; seed += 1) {
        const built = of(sheet('cutAndGlue', grade, seed), 'cutAndGlue');
        const [one, two] = built.groups;
        expect(built.pictures).toHaveLength(grade === 'PK' ? 6 : 8);
        for (const picture of built.pictures) {
          expect(built.groups).toContain(picture.group);
          expect(GROUP_WORDS.find((word) => word.word === picture.word)?.group).toBe(picture.group);
          expect(wordClashesWithGroup(picture.word, picture.group === one ? two : one)).toBe(false);
        }
        const keyed = built.answers.map((line) => line.split(': ')[1]?.split(', ') ?? []);
        expect(keyed[0]?.sort()).toEqual(built.pictures.filter((p) => p.group === one).map((p) => p.word).sort());
        expect(keyed[1]?.sort()).toEqual(built.pictures.filter((p) => p.group === two).map((p) => p.word).sort());
      }
    }
    expect(of(sheet('cutAndGlue', 'K', 3, ['vehicles', 'clothes']), 'cutAndGlue').groups).toEqual(['vehicles', 'clothes']);
  });

  it('the chooser\'s first choice is what the child is working on, else the first ones in order', () => {
    const attempts = [attempt('E-PK-A1', 'B', false, '2026-03-09T10:00:00Z'), attempt('E-PK-A1', 'd', false, '2026-03-09T11:00:00Z'), attempt('E-PK-A1', 'q', true, '2026-03-09T12:00:00Z'), attempt('M-K-C2', 'B', false, '2026-03-09T12:00:00Z')];
    expect(workingOn('traceLetters', attempts)).toEqual(['d', 'b']);
    expect(itemChoices('traceLetters', 'PK', ['d', 'b'], [], 'Robin')[0]).toEqual({ value: 'd,b', label: 'What Robin is working on: D d, B b' });
    expect(itemChoices('traceLetters', 'PK', [], [], 'Robin')[0]).toEqual({ value: 'a,b,c,d', label: 'A to D' });
    expect(itemChoices('traceNumbers', 'PK', [], [], 'Robin')[0]?.value).toBe('0,1,2,3,4');
    expect(workingOn('traceNumbers', [attempt('M-PK-A1', '7', false, '2026-03-09T10:00:00Z'), attempt('M-PK-A1', '40', false, '2026-03-09T10:00:00Z')])).toEqual(['7']);
    expect(workingOn('colourByNumber', attempts)).toEqual([]);
  });
});

describe('the practice sheet pages', () => {
  it('a grown-up picks a kind offered for the child\'s grade and the sheet opens', async () => {
    await setUp('K');
    openApp('/parent/worksheets/kid-1');
    const form = await screen.findByRole('region', { name: 'Paper practice' });
    const kinds = [...(within(form).getByLabelText('Kind of sheet') as HTMLSelectElement).options].map((option) => option.value);
    expect(kinds).toEqual(kindsFor('K'));
    fireEvent.change(within(form).getByLabelText('Kind of sheet'), { target: { value: 'traceNumbers' } });
    fireEvent.change(within(form).getByLabelText('On the sheet'), { target: { value: '5,6,7,8,9' } });
    fireEvent.click(within(form).getByRole('button', { name: /Make the practice sheet/ }));
    const page = await screen.findByRole('article', { name: 'Practice sheet' });
    expect(page.getAttribute('data-practice-kind')).toBe('traceNumbers');
    expect([...page.querySelectorAll('[data-practice-block]')].map((block) => block.getAttribute('data-practice-block'))).toEqual(['5', '6', '7', '8', '9']);
    expect(screen.queryByRole('article', { name: 'Answer key' })).toBeNull();
    expect(recentErrors()).toEqual([]);
  });

  it('only a grade\'s own kinds are offered: a grade 2 child is never offered tracing letters', async () => {
    await setUp('2');
    openApp('/parent/worksheets/kid-1');
    const form = await screen.findByRole('region', { name: 'Paper practice' });
    const kinds = [...(within(form).getByLabelText('Kind of sheet') as HTMLSelectElement).options].map((option) => option.value);
    expect(kinds).toEqual(['sightWords', 'copySentence', 'colourByNumber']);
  });

  it('every kind prints with the name, the date and a drawn instruction on each block, and a key where there are answers', async () => {
    const cases: [Grade, PracticeKind, string][] = [
      ['K', 'traceLetters', 'a,b'],
      ['K', 'traceNumbers', '3,14'],
      ['K', 'writeNumbers', '20'],
      ['K', 'sightWords', 'the,and'],
      ['2', 'copySentence', ''],
      ['1', 'colourByNumber', 'rocket'],
      ['PK', 'cutAndGlue', 'animals,food'],
    ];
    for (const [grade, kind, items] of cases) {
      await setUp(grade);
      openApp(`/parent/practice-sheet?child=kid-1&kind=${kind}&items=${items}&seed=4242`);
      const page = await screen.findByRole('article', { name: 'Practice sheet' });
      expect(page.textContent, kind).toContain('Name: Robin');
      expect(page.textContent, kind).toContain('March 9, 2026');
      expect(page.textContent).toContain('Sheet 4242');
      const blocks = page.querySelectorAll('[data-practice-block]');
      expect(blocks.length, kind).toBeGreaterThan(0);
      for (const block of blocks) expect(block.querySelector('[data-how] svg'), `${kind} block`).not.toBeNull();
      const expected = buildPractice({ kind, items: items.split(',').filter((each) => each.length > 0), seed: 4242, grade });
      const key = screen.queryByRole('article', { name: 'Answer key' });
      if (expected.answers.length === 0) expect(key, kind).toBeNull();
      else expect([...(key?.querySelectorAll('[data-answer]') ?? [])].map((li) => li.textContent)).toEqual(expected.answers);
      expect(screen.getByRole('button', { name: /Print/ })).toBeTruthy();
      cleanup();
    }
  });

  it('draws letters from their strokes: a model with start dots, arrows and numbers, a row to trace, a row of start dots', async () => {
    await setUp('PK');
    openApp('/parent/practice-sheet?child=kid-1&kind=traceLetters&items=a&seed=5');
    const page = await screen.findByRole('article', { name: 'Practice sheet' });
    const block = page.querySelector('[data-practice-block="A a"]');
    expect(block).not.toBeNull();
    const rows = [...(block?.querySelectorAll('[data-writing-row]') ?? [])];
    expect(rows.map((row) => row.getAttribute('data-writing-row'))).toEqual(['model', 'trace', 'dots']);
    expect(rows[0]?.querySelectorAll('[data-arrow]').length).toBe(5); // A has 3 strokes, a has 2
    expect(rows[1]?.querySelectorAll('[data-stroke]').length).toBe(15); // AAA aaa
    expect(rows[2]?.querySelectorAll('[data-stroke]').length).toBe(0);
    expect(rows[2]?.querySelectorAll('[data-start-dot]').length).toBe(6);
    expect(page.querySelector('[data-grown-up]')).not.toBeNull();
    expect(page.querySelector('text[font-family]')).toBeNull();
  });

  it('colour by number prints the sums on the sheet and the picture coloured in on the key', async () => {
    await setUp('1');
    openApp('/parent/practice-sheet?child=kid-1&kind=colourByNumber&items=fish&seed=12');
    const page = await screen.findByRole('article', { name: 'Practice sheet' });
    const built = of(buildPractice({ kind: 'colourByNumber', items: ['fish'], seed: 12, grade: '1' }), 'colourByNumber');
    expect([...page.querySelectorAll('[data-sum]')].map((text) => text.textContent)).toEqual(built.sums.map((each) => each.sum));
    expect([...page.querySelectorAll('[data-key-number]')].map((li) => li.getAttribute('data-key-number'))).toEqual(built.key.map((each) => String(each.number)));
    const key = screen.getByRole('article', { name: 'Answer key' });
    await waitFor(() => expect(key.querySelector('[data-colour-picture="fish"]')).not.toBeNull());
    expect(key.querySelectorAll('[data-sum]')).toHaveLength(0);
  });

  it('a kind not offered for the child\'s grade does not open', async () => {
    await setUp('PK');
    openApp('/parent/practice-sheet?child=kid-1&kind=copySentence&items=&seed=5');
    expect(await screen.findByRole('alert')).toBeTruthy();
  });
});
