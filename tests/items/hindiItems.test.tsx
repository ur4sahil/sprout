import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { recordAnswer } from '../../src/app/practiceRecord';
import { paperAnswer, paperForm } from '../../src/app/worksheet';
import { jobQuestion, readingIsRight } from '../../src/app/photoMarking';
import type { SheetItem } from '../../src/app/worksheet';
import { skillById } from '../../src/content/catalogue';
import { HINDI_STROKES } from '../../src/content/data/hindi/strokes';
import { questionKey } from '../../src/engine/canonical';
import { check } from '../../src/engine/check';
import { describeAnswer, describePrompt, describeResponse } from '../../src/engine/describe';
import { flawless } from '../../src/engine/fastTrack';
import { givesAway } from '../../src/engine/giveaway';
import { hi, showsHindi } from '../../src/engine/lang';
import { applyAnswer, applyPractice } from '../../src/engine/skillscore';
import type { Question, QuestionBase, Response } from '../../src/engine/types';
import { validateQuestion } from '../../src/engine/validate';
import { MATRAS, NUKTA, canonical } from '../../src/hindi/text';
import ItemView from '../../src/items/ItemView';
import QuestionView from '../../src/items/QuestionView';
import { now } from '../../src/lib/clock';
import PaperOwnAnswer from '../../src/screens/parent/worksheet/PaperOwnAnswer';
import { attemptSchema, defaultSettings, newSkillState } from '../../src/storage/schema';
import type { Child, Session, SkillState } from '../../src/storage/schema';
import { isDot, startOf } from '../../src/visuals/strokePath';
import { strokeSamples } from '../../src/visuals/traceCheck';
import TextVisual from '../../src/visuals/TextVisual';

// The three Hindi question types (plan section 22): aksharaTiles, matraBuilder and trace.

const AA = MATRAS.find((each) => each.vowel === 'आ')?.matra ?? '';
const line = 'बनाओ।';

function base(mode: QuestionBase['mode'] = 'look'): QuestionBase {
  const facts = { id: 'x' };
  return { skillId: 'T-1', level: 1, seed: 1, key: questionKey('T-1', 1, facts), facts, mode, prompt: { text: line, speak: [hi(line)] }, explanation: { speak: [hi(line)], steps: [line], stepsSay: [[hi(line)]] } };
}

function setup(question: Question, disabled = false) {
  const responses: (Response | null)[] = [];
  const view = render(<ItemView question={question} disabled={disabled} onChange={(r) => responses.push(r)} onSpeak={() => undefined} />);
  return { view, user: userEvent.setup(), last: (): Response | null => responses[responses.length - 1] ?? null, responses };
}

afterEach(cleanup);

describe('aksharaTiles', () => {
  const question: Question = { ...base(), type: 'aksharaTiles', slots: 2, bank: ['न', 'का', 'क', 'ना'], answer: 'कान' };

  it('is valid, and is checked as a word in one spelling, never tile by tile', () => {
    expect(validateQuestion(question)).toEqual([]);
    expect(check(question, { tiles: ['का', 'न'] })).toBe(true);
    expect(check(question, { tiles: ['क', 'ना'] })).toBe(false);
    expect(check(question, { tiles: ['न', 'का'] })).toBe(false);
    expect(check(question, { tiles: ['का'] })).toBe(false);
    expect(check(question, { tiles: ['कान', ''] })).toBe(false);
    expect(check(question, { index: 0 })).toBe(false);
    expect(describeAnswer(question)).toBe('कान');
    expect(describeResponse(question, { tiles: ['क', 'ना'] })).toBe('कना');
    expect(describePrompt(question)).toBe(`${line} [tiles: न का क ना]`);
  });

  it('takes one word typed two ways as the same word: a dotted letter as one character or as two', () => {
    const dotted: Question = { ...base(), type: 'aksharaTiles', slots: 2, bank: [`ज${NUKTA}`, 'रा', 'र', 'जा'], answer: `ज${NUKTA}रा` };
    expect(validateQuestion(dotted)).toEqual([]);
    expect(check(dotted, { tiles: ['\u095B', 'रा'] })).toBe(true);
    expect(check(dotted, { tiles: ['ज', 'रा'] })).toBe(false); // the dot is never optional
  });

  it('validation (rule 21): whole aksharas, a word the tiles can build, two spare tiles that are not copies', () => {
    expect(validateQuestion({ ...question, bank: ['न', 'का', 'क', 'नाक'] })).toContain('21: every tile must be one whole akshara');
    expect(validateQuestion({ ...question, bank: ['न', 'क', 'ना', 'म'] })).toContain('21: the answer cannot be built from the tiles');
    expect(validateQuestion({ ...question, bank: ['न', 'का', 'क'] })).toContain('21: the bank needs at least 2 tiles that are not needed');
    expect(validateQuestion({ ...question, bank: ['न', 'का', 'क', 'क'] })).toContain('21: a spare tile is a copy of another tile');
    expect(validateQuestion({ ...question, slots: 3 })).toContain('21: the answer has 2 aksharas, not 3');
    // A word that needs the same akshara twice has it twice.
    expect(validateQuestion({ ...question, slots: 2, bank: ['मा', 'म', 'मा', 'ना'], answer: 'मामा' })).toEqual([]);
  });

  it('tiles fill the blanks in order, each drawn as Hindi, and the answer is reported in one spelling', async () => {
    const { view, user, last } = setup(question);
    expect(last()).toBeNull();
    for (const tile of view.container.querySelectorAll('[data-tile]')) expect(tile.querySelector('[data-hindi][lang="hi"]')).not.toBeNull();
    await user.click(screen.getByRole('button', { name: 'Tile का' }));
    expect(last()).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Tile न' }));
    expect(last()).toEqual({ tiles: ['का', 'न'] });
    expect(check(question, last() as Response)).toBe(true);
    // A filled blank sends its tile back.
    await user.click(view.container.querySelector('[data-slot="0"]') as Element);
    expect(last()).toBeNull();
  });
});

describe('matraBuilder', () => {
  const question: Question = { ...base(), type: 'matraBuilder', consonants: ['क', 'ब', 'म'], matras: [AA], answer: `क${AA}` };

  it('is valid, and is right when the letter and the sign make the akshara', () => {
    expect(validateQuestion(question)).toEqual([]);
    expect(check(question, { tiles: ['क', AA] })).toBe(true);
    expect(check(question, { tiles: ['ब', AA] })).toBe(false);
    expect(check(question, { tiles: ['क'] })).toBe(false);
    expect(check(question, { tiles: ['क', ''] })).toBe(false);
    expect(check(question, { value: 1 })).toBe(false);
    expect(describeAnswer(question)).toBe('का');
    expect(describeResponse(question, { tiles: ['ब', AA] })).toBe('बा');
    expect(describePrompt(question)).toBe(`${line} [letters: क ब म; signs: ${AA}]`);
  });

  it('validation (rule 21): one way to build the answer, and at least one wrong way', () => {
    expect(validateQuestion({ ...question, answer: `न${AA}` })).toContain('21: 0 ways to build the answer, not exactly 1');
    expect(validateQuestion({ ...question, consonants: ['क'] })).toContain('21: a matra builder needs at least one wrong way to build');
    expect(validateQuestion({ ...question, consonants: ['क', 'क', 'म'] })).toContain('21: a letter or sign tile is there twice');
    expect(validateQuestion({ ...question, answer: 'कान' })).toContain('21: the answer must be one akshara');
  });

  it('a letter and a sign are picked, and what is made is shown as one string', async () => {
    const { view, user, last } = setup(question);
    expect(last()).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Letter क' }));
    expect(last()).toBeNull();
    await user.click(screen.getByRole('button', { name: `Sign ${AA}` }));
    expect(last()).toEqual({ tiles: ['क', AA] });
    const built = view.container.querySelector('[data-built]');
    expect(built?.getAttribute('data-built')).toBe('का');
    // One run of text, so the device shapes the sign onto its letter: never two pieces side by side.
    expect(built?.querySelectorAll('[data-hindi]').length).toBe(1);
    expect(built?.querySelector('[data-hindi]')?.childElementCount).toBe(0);
    // Another letter changes the pick.
    await user.click(screen.getByRole('button', { name: 'Letter ब' }));
    expect(last()).toEqual({ tiles: ['ब', AA] });
    expect(check(question, last() as Response)).toBe(false);
  });
});

// A finger following one stroke from its start dot to its end (the pad leaves 26 units of room round the glyph).
const ROOM = 26;
function traceStroke(pad: Element, stroke: string): void {
  const points = isDot(stroke) ? [[startOf(stroke).x, startOf(stroke).y] as [number, number]] : strokeSamples(stroke).filter((_, i, all) => i % 4 === 0 || i === all.length - 1);
  const [first, ...rest] = points;
  if (!first) return;
  fireEvent.pointerDown(pad, { pointerId: 1, clientX: first[0] + ROOM, clientY: first[1] + ROOM });
  for (const [x, y] of rest) fireEvent.pointerMove(pad, { pointerId: 1, clientX: x + ROOM, clientY: y + ROOM });
  fireEvent.pointerUp(pad, { pointerId: 1 });
}

describe('trace', () => {
  const question: Question = { ...base(), type: 'trace', glyph: 'क' };
  const strokes = HINDI_STROKES['क']?.strokes ?? [];

  it('is valid, and a finished tracing is always right', () => {
    expect(validateQuestion(question)).toEqual([]);
    expect(check(question, { traced: true })).toBe(true);
    expect(check(question, { value: 1 })).toBe(false);
    expect(check(question, { traced: false } as unknown as Response)).toBe(false);
    expect(describeAnswer(question)).toBe('क, traced');
    expect(describeResponse(question, { traced: true })).toBe('क, traced');
    expect(describePrompt(question)).toBe(`${line} [trace क]`);
    expect(validateQuestion({ ...question, glyph: 'Q' })).toContain('21: no strokes for "Q"');
    // Nothing names a tracing, so no hint can give it away.
    expect(givesAway(question, 'क', null)).toBe(false);
  });

  it('there is no answer until every stroke is traced, so Submit appears only when the letter is done', () => {
    const { view, responses } = setup(question);
    const pad = view.container.querySelector('[data-trace-pad]') as Element;
    expect(pad.getAttribute('aria-label')).toBe('Trace क');
    expect(strokes.length).toBeGreaterThan(1);
    strokes.slice(0, -1).forEach((stroke) => traceStroke(pad, stroke));
    expect(responses).toEqual([]);
    expect(pad.getAttribute('data-finished')).toBeNull();
    // A finger that goes down away from the start dot draws nothing and reports nothing.
    fireEvent.pointerDown(pad, { pointerId: 1, clientX: 0, clientY: 0 });
    fireEvent.pointerUp(pad, { pointerId: 1 });
    expect(responses).toEqual([]);
    traceStroke(pad, strokes[strokes.length - 1] ?? '');
    expect(responses).toEqual([{ traced: true }]);
    expect(pad.getAttribute('data-finished')).toBe('');
  });

  it('draws nothing for a letter it has no strokes for', () => {
    const { view } = setup({ ...question, glyph: 'Q' });
    expect(view.container.querySelector('[data-trace-pad]')).toBeNull();
  });
});

describe('how a tracing is scored', () => {
  const state = (change: Partial<SkillState> = {}): SkillState => ({ ...newSkillState('kid-1', 'H-2L4', '2026-03-09T10:00:00.000Z'), ...change });
  const AT = '2026-03-09T12:00:00.000Z';

  it('gains its band in full, like a right answer, with no streak bonus, and leaves the streak where it was', () => {
    const from = { score: 20, streak: 4, masteredAt: null };
    expect(applyAnswer(from, true, false)).toEqual({ score: 33, streak: 5, mastered: false }); // 10 and a bonus of 3
    expect(applyAnswer(from, true, false, false, true)).toEqual({ score: 30, streak: 4, mastered: false }); // 10, no bonus
    expect(applyAnswer(from, true, false, true)).toEqual({ score: 25, streak: 4, mastered: false }); // a hinted answer gains half
    expect(applyAnswer({ score: 95, streak: 0, masteredAt: null }, true, false, false, true)).toEqual({ score: 97, streak: 0, mastered: false });
  });

  it('never takes the fast track: five tracings in a row do not jump to 90, and a skill mastered by tracing earns no skip test', () => {
    let traced = state();
    let answered = state();
    for (let i = 0; i < 5; i += 1) {
      traced = applyPractice(traced, true, false, AT, false, true).state;
      answered = applyPractice(answered, true, false, AT).state;
    }
    expect(answered.score).toBe(90);
    expect(traced.score).toBe(46); // 10, 10, 10, 8, 8
    expect(traced).toMatchObject({ attempts: 5, correct: 5, hintedRight: 5, streak: 0 });
    for (let i = 0; i < 40 && traced.masteredAt === null; i += 1) traced = applyPractice(traced, true, false, AT, false, true).state;
    expect(traced.masteredAt).not.toBeNull();
    expect(traced.attempts).toBe(traced.correct);
    expect(flawless(traced)).toBe(false);
    expect(flawless(answered)).toBe(false); // not mastered yet
  });

  it('a traced answer is saved as an attempt of type trace, and moves the score through the same rule', () => {
    const skill = skillById('H-2L4');
    if (!skill) throw new Error('no H-2L4');
    const child: Child = { id: 'kid-1', name: 'Kid', avatar: '🦊', grade: 'K', settings: defaultSettings('K'), createdAt: AT, updatedAt: AT, deletedAt: null } as unknown as Child;
    const session: Session = { id: 's-1', childId: 'kid-1', kind: 'practice', skillId: 'H-2L4', startedAt: AT, endedAt: null, questions: 0, correct: 0, day: '2026-03-09', mixed: false };
    const facts = { glyph: 'क', set: 'L1' };
    const traced: Question = { ...base(), skillId: 'H-2L4', key: questionKey('H-2L4', 1, facts), facts, type: 'trace', glyph: 'क' };
    const outcome = recordAnswer({ child, skill, state: state({ score: 20, streak: 4 }), session, question: traced, response: { traced: true }, shownAt: now(), answeredAt: now() });
    expect(outcome.correct).toBe(true);
    expect(outcome.state).toMatchObject({ score: 30, streak: 4, hintedRight: 1 });
    expect(outcome.attempt).toMatchObject({ itemType: 'trace', correct: true, hinted: false, scoreBefore: 20, scoreAfter: 30, response: { traced: true } });
    expect(attemptSchema.safeParse(outcome.attempt).success).toBe(true);
    for (const type of ['aksharaTiles', 'matraBuilder', 'trace']) expect(attemptSchema.safeParse({ ...outcome.attempt, itemType: type }).success).toBe(true);
  });
});

describe('the three types on paper', () => {
  const tiles: Question = { ...base('listen'), facts: { id: 'x', target: 'कान' }, type: 'aksharaTiles', slots: 2, bank: ['न', 'का', 'क', 'ना'], answer: 'कान' };
  const matra: Question = { ...base(), type: 'matraBuilder', consonants: ['क', 'ब', 'म'], matras: [AA], answer: `क${AA}` };
  const traced: Question = { ...base(), type: 'trace', glyph: 'क' };
  const item = (question: Question): SheetItem => ({ number: 2, skill: skillById('H-2L4') as SheetItem['skill'], question, form: 'own', prompt: '', answer: paperAnswer(question, 'own'), together: false, readAloud: false, script: '' });

  it('each has its own paper form, and the key gives the word, the akshara, or says the letter is traced', () => {
    for (const question of [tiles, matra, traced]) for (const grade of ['PK', 'K', '1', '3'] as const) expect(paperForm(question, grade, 0)).toBe('own');
    expect(paperAnswer(tiles, 'own')).toBe('कान');
    expect(paperAnswer(matra, 'own')).toBe('का');
    expect(paperAnswer(traced, 'own')).toBe('क, traced');
  });

  it('tiles print as "write the word" with the tile bank shown and a Hindi line to write on', () => {
    const { container } = render(<PaperOwnAnswer question={tiles} />);
    expect(container.textContent).toContain('Write the word on the line. Use these:');
    expect([...container.querySelectorAll('[data-tile-bank] [data-hindi]')].map((tile) => tile.textContent)).toEqual(['न', 'का', 'क', 'ना']);
    expect(container.querySelector('[data-tile-bank]')?.textContent).not.toContain('कान');
    expect(container.querySelector('svg')).not.toBeNull();
  });

  it('a matra builder prints as "write the letter with its sign", the sign on its dotted circle', () => {
    const { container } = render(<PaperOwnAnswer question={matra} />);
    expect(container.textContent).toContain('Write the letter with its sign.');
    expect([...container.querySelectorAll('[data-tile-bank] [data-hindi]')].map((tile) => tile.textContent)).toEqual(['क', 'ब', 'म', `\u25CC${AA}`]);
  });

  it('a tracing prints as the stroke-model block: the model, a row to trace, a row to write', () => {
    const { container } = render(<PaperOwnAnswer question={traced} />);
    const block = container.querySelector('[data-practice-block="क"]');
    expect(block).not.toBeNull();
    expect(block?.textContent).toContain('The line on top comes last.');
    expect(block?.querySelectorAll('svg').length).toBeGreaterThanOrEqual(3);
  });

  it('the photo job says what to look for and never the answer; a reading is compared in one spelling', () => {
    expect(jobQuestion(item(tiles))).toMatchObject({ marks: 'word', type: 'aksharaTiles' });
    expect(JSON.stringify(jobQuestion(item(tiles)))).not.toContain('कान');
    expect(JSON.stringify(jobQuestion(item(matra)))).not.toContain('का');
    expect(readingIsRight(item(tiles), 'कान')).toBe(true);
    expect(readingIsRight(item(tiles), 'का न')).toBe(true);
    expect(readingIsRight(item(tiles), 'कन')).toBe(false);
    expect(readingIsRight(item(matra), canonical('का'))).toBe(true);
    expect(readingIsRight(item(matra), 'क')).toBe(false);
    expect(readingIsRight(item(traced), 'traced')).toBe(true);
    expect(readingIsRight(item(traced), 'unclear')).toBe(false);
  });
});

describe('Hindi on the question screen', () => {
  it('the prompt and a text picture are drawn by HindiText as one run, never a letter at a time', () => {
    const question: Question = { ...base(), type: 'choice', facts: { id: 'x', options: ['a', 'b'] }, options: [{ kind: 'text', value: 'काम', size: 'l' }, { kind: 'text', value: 'कम', size: 'l' }], answerIndex: 0 };
    const { container } = render(<QuestionView question={{ ...question, key: questionKey('T-1', 1, question.facts) }} disabled={false} onChange={() => undefined} onSpeak={() => undefined} />);
    const prompt = container.querySelector('[data-friend-line] p [data-hindi]');
    expect(prompt?.textContent).toBe(line);
    expect(prompt?.getAttribute('lang')).toBe('hi');
    const words = [...container.querySelectorAll('[data-visual="text"] [data-hindi]')];
    expect(words.map((word) => word.textContent)).toEqual(['काम', 'कम']);
    for (const word of words) expect(word.childElementCount).toBe(0);
  });

  it('a Hindi line of words may wrap; English text is drawn as it always was', () => {
    const hindi = render(<TextVisual visual={{ kind: 'text', value: 'मामा का नाम', size: 'l' }} />);
    expect(hindi.container.querySelector('[data-wraps]')).not.toBeNull();
    const english = render(<TextVisual visual={{ kind: 'text', value: 'cat', size: 'l' }} />);
    expect(english.container.querySelector('[data-hindi]')).toBeNull();
    expect(english.container.textContent).toBe('cat');
  });
});

describe('a Hindi target in a line of text', () => {
  it('a word is found anywhere; a single letter or akshara only standing on its own', () => {
    expect(showsHindi('सुनो और चुनो।', 'न')).toBe(false);
    expect(showsHindi('यह न है।', 'न')).toBe(true);
    expect(showsHindi('किस चित्र का नाम', 'का')).toBe(true);
    expect(showsHindi('उसका नाम', 'का')).toBe(false);
    expect(showsHindi('बिल्लियाँ कहाँ हैं?', 'बिल्ली')).toBe(false);
    expect(showsHindi('बिल्ली कहाँ है?', 'बिल्ली')).toBe(true);
    expect(showsHindi('यह नमकीन है।', 'नमक')).toBe(true);
  });
});
