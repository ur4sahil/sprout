// @vitest-environment node
import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { nudgeFor } from '../../src/app/hints';
import { CATALOGUE, CATALOGUE_VERSION, skillById } from '../../src/content/catalogue';
import { HINDI_COMMANDS } from '../../src/content/data/hindi/commands';
import { CONTRASTS } from '../../src/content/data/hindi/contrasts';
import { FRAMES, fillFrame, frame } from '../../src/content/data/hindi/frames';
import { HINDI_STORIES } from '../../src/content/data/hindi/stories';
import { HINDI_WORDS } from '../../src/content/data/hindi/words';
import type { HindiWord, Theme } from '../../src/content/data/hindi/words';
import { hindiPlace } from '../../src/content/hindiLevels';
import { LADDERS, ladderPrerequisite } from '../../src/content/ladders';
import { allGenerators, generateQuestion } from '../../src/content/registry';
import { check } from '../../src/engine/check';
import { sayText } from '../../src/engine/describe';
import { hasDevanagari, isHindiText, sayLang } from '../../src/engine/lang';
import type { Level, Question, Visual } from '../../src/engine/types';
import { LESSONS } from '../../src/lessons';

// The ear track of Hindi levels 1 and 2 (plan section 22), skill by skill and level by level: what each level may
// ask, that every wrong picture is a fair one of the same kind, that the picture marked is the picture of the word
// heard, that a child who cannot read can answer every one, and that every question names its word for the
// listening gate. The lists typed here are this test's own; the rest is checked against the Hindi data.

const SEEDS = 200;
type Choice = Extract<Question, { type: 'choice' }>;
const every = (skillId: string, level: number): Choice[] =>
  Array.from({ length: SEEDS }, (_, i) => {
    const question = generateQuestion(skillId, level, i + 1);
    if (question.type !== 'choice') throw new Error(`${skillId} gave a ${question.type}`);
    return question;
  });

const WORDS = new Map(HINDI_WORDS.map((word) => [word.id, word]));
const word = (id: unknown): HindiWord => {
  const found = typeof id === 'string' ? WORDS.get(id) : undefined;
  if (!found) throw new Error(`"${String(id)}" is not in the word list`);
  return found;
};
const emojiOf = (visual: Visual | undefined): string => (visual?.kind === 'emojiGroup' && visual.count === 1 ? visual.emoji : '');
const ids = (question: Choice): string[] => (question.facts.options as string[]).map(String);
const said = (question: Question): string => sayText(question.prompt.speak);
const wordsIn = (text: string): string[] => text.split(/[\s,।?!]+/).filter((each) => each.length > 0);

const LEVEL_1 = Array.from({ length: 12 }, (_, i) => `H-1E${i + 4}`);
const LEVEL_2 = Array.from({ length: 11 }, (_, i) => `H-2E${i + 1}`);
const NEW = [...LEVEL_1, ...LEVEL_2];
const maxLevel = (skillId: string): number => skillById(skillId)?.maxLevel ?? 0;
const ALL: Choice[] = NEW.flatMap((skillId) => Array.from({ length: maxLevel(skillId) }, (_, i) => every(skillId, i + 1)).flat());

// The skills that ask for one word of a list, with the kinds of thing each may show.
const WORD_SKILLS: Record<string, { themes: Theme[]; ask: 'where' | 'show' | 'alone' }> = {
  'H-1E4': { themes: ['animals'], ask: 'where' },
  'H-1E5': { themes: ['food'], ask: 'where' },
  'H-1E6': { themes: ['body'], ask: 'where' },
  'H-1E7': { themes: ['home', 'outside', 'nature'], ask: 'where' },
  'H-1E8': { themes: ['family'], ask: 'where' },
  'H-1E9': { themes: ['actions'], ask: 'alone' },
  'H-2E3': { themes: ['home'], ask: 'show' },
  'H-2E5': { themes: ['clothes', 'outside', 'nature'], ask: 'show' },
  'H-2E7': { themes: ['animals'], ask: 'show' },
  'H-2E8': { themes: ['food'], ask: 'show' },
};
// The words level 1 of each word skill asks, typed here by hand.
const FIRST_WORDS: Record<string, string[]> = {
  'H-1E4': ['bhaloo', 'khargosh', 'chooha', 'titli', 'chidiya'],
  'H-1E5': ['angoor', 'santara', 'gajar', 'aaloo', 'tamatar'],
  'H-1E6': ['aankh', 'naak', 'kaan', 'munh', 'haath'],
  'H-1E7': ['ped', 'phool', 'ghar', 'gend', 'gaadi'],
  'H-1E8': ['ladka', 'ladki', 'aadmi', 'aurat'],
  'H-1E9': ['v-kha', 'v-pi', 'v-so', 'v-ro', 'v-hans', 'v-daud'],
  'H-2E3': ['darvaza', 'khidki', 'kursi', 'palang', 'ghadi', 'chaabi', 'batti', 'thali'],
  'H-2E5': ['joota', 'topi', 'school', 'bas', 'cycle', 'baadal'],
  'H-2E7': ['saanp', 'mendhak', 'murga', 'battakh', 'oont', 'baagh'],
  'H-2E8': ['tarbooj', 'neemboo', 'biskut', 'ras'],
};
// Pictures that could be taken for one another: never the word asked for beside the other.
const ALIKE: [string, string][] = [
  ['chidiya', 'tota'], ['chidiya', 'mor'], ['bachcha', 'ladka'], ['bachcha', 'ladki'], ['munh', 'jeebh'], ['pair', 'taang'], ['haath', 'ungli'],
  ['v-bol', 'v-ga'], ['v-kha', 'v-hans'], ['khilauna', 'gudiya'], ['khilauna', 'gubbara'], ['khilauna', 'patang'], ['kalam', 'pencil'], ['baadal', 'baarish'],
];
// Level-2 words asked in a level-1 skill, each for a reason written beside its list in ear1.ts.
const BORROWED = new Set(['aadmi', 'aurat', 'jeebh', 'taang', 'ungli', 'udaas', 'thaka', 'n6', 'n7', 'n8', 'n9', 'n10', 'janvar', 'phal']);

describe('the ear track in the catalogue', () => {
  it('has fifteen skills at level 1 and eleven at level 2, each on the ear ladder in order', () => {
    const rows = CATALOGUE.filter((skill) => skill.subject === 'hindi' && hindiPlace(skill)?.track === 'ear');
    const expected = ['H-1E1', 'H-1E2', 'H-1E3', ...NEW];
    expect(rows.map((skill) => skill.id)).toEqual(expected);
    expect(LADDERS.find((ladder) => ladder.id === 'hindi-ear')?.skillIds).toEqual(expected);
    expect(rows.filter((skill) => hindiPlace(skill)?.level === 1)).toHaveLength(15);
    expect(rows.filter((skill) => hindiPlace(skill)?.level === 2)).toHaveLength(11);
    expect(ladderPrerequisite('H-1E4')).toBe('H-1E3');
    expect(ladderPrerequisite('H-2E1')).toBe('H-1E15');
    expect(CATALOGUE_VERSION).toBe(27);
    expect(new Set(rows.map((skill) => skill.name)).size).toBe(rows.length);
    for (const skill of rows) {
      expect(skill.itemTypes, skill.id).toEqual(['choice']);
      expect(skill.maxLevel, skill.id).toBeGreaterThanOrEqual(2);
      expect(skill.maxLevel, skill.id).toBeLessThanOrEqual(3);
      expect(existsSync(`tests/golden/${skill.id}.json`), skill.id).toBe(true);
    }
    for (const skillId of NEW) expect(allGenerators().find((each) => each.skillId === skillId)?.oracle, skillId).toBe('hindiEar');
  });

  it('every level-1 skill and every sentence skill of level 2 has a lesson that teaches', () => {
    for (const skillId of ['H-1E1', 'H-1E2', 'H-1E3', ...LEVEL_1, 'H-2E1', 'H-2E2', 'H-2E4', 'H-2E6']) expect(LESSONS[skillId], skillId).toBeDefined();
  });
});

describe('every ear question', () => {
  it('is heard in Hindi, shows no English letter, and is answered by tapping a silent picture', () => {
    for (const question of ALL) {
      const where = `${question.skillId} L${question.level} seed ${question.seed}`;
      expect(question.mode, where).toBe('listen');
      expect(sayLang(question.prompt.speak), where).toBe('hi');
      for (const part of question.prompt.speak) expect(typeof part === 'object' && 'lang' in part && isHindiText(part.text), where).toBe(true);
      for (const text of [question.prompt.text, ...question.explanation.steps, question.explanation.hint?.text ?? '']) expect(/[A-Za-z0-9]/.test(text), `${where}: ${text}`).toBe(false);
      // Nothing to read is on a picture, and no picture speaks.
      for (const option of [...question.options, ...(question.stimulus ? [question.stimulus] : [])]) {
        expect(option.kind === 'text', where).toBe(false);
        expect(option.speak, where).toBeUndefined();
        expect(option.kind === 'emojiGroup' ? option.caption : undefined, where).toBeUndefined();
      }
      expect(question.options.length, where).toBeGreaterThanOrEqual(2);
      expect(question.options.length, where).toBeLessThanOrEqual(3);
      expect(new Set(question.options.map((option) => JSON.stringify(option))).size, where).toBe(question.options.length);
      expect(check(question, { index: question.answerIndex }), where).toBe(true);
    }
  });

  it('explains itself in Hindi with a picture, has one English line, and a hint that does not say the word', () => {
    for (const question of ALL) {
      const where = `${question.skillId} L${question.level} seed ${question.seed}`;
      const { steps, stepsSay, visual, english, hint } = question.explanation;
      expect(steps.length, where).toBeGreaterThanOrEqual(1);
      expect(steps.length, where).toBeLessThanOrEqual(3);
      expect(stepsSay?.map((say) => (say ? sayText(say) : null)), where).toEqual(steps);
      for (const step of steps) expect(hasDevanagari(step), where).toBe(true);
      expect(visual, where).toBeDefined();
      expect(english && /[A-Za-z]/.test(english) && !hasDevanagari(english), where).toBe(true);
      expect(hint && hint.say && sayLang(hint.say) === 'hi', where).toBe(true);
      expect(hint?.text.includes(String(question.facts.target)), `${where}: the hint says ${String(question.facts.target)}`).toBe(false);
      expect(nudgeFor(question)?.text, where).toBe(hint?.text);
      // The word asked for is said in the explanation: a lesson's "why" and a wrong-answer walk both name it.
      expect(steps.join(' ').includes(String(question.facts.target)), where).toBe(true);
    }
  });

  it('names the word it asks about by its id in the word list, for the listening gate', () => {
    for (const question of ALL) {
      const where = `${question.skillId} seed ${question.seed}`;
      if (question.skillId === 'H-1E10') {
        expect(HINDI_COMMANDS.some((command) => command.id === question.facts.commandId), where).toBe(true);
        expect(question.facts.wordId, where).toBeUndefined();
      } else if (question.skillId === 'H-2E10') {
        expect(question.facts.wordId, where).toBeUndefined();
      } else {
        expect(WORDS.has(String(question.facts.wordId)), `${where}: ${String(question.facts.wordId)}`).toBe(true);
      }
    }
  });

  it('a level-1 skill asks level-1 words (but for the few it says it borrows), and level 2 never goes above level 2', () => {
    for (const question of ALL) {
      if (typeof question.facts.wordId !== 'string') continue;
      const asked = word(question.facts.wordId);
      const top = question.skillId.startsWith('H-1E') ? 1 : 2;
      if (asked.level > top) expect(top === 1 && BORROWED.has(asked.id), `${question.skillId}: ${asked.id} is a level ${asked.level} word`).toBe(true);
    }
  });
});

describe('find the word: H-1E4 to H-1E9, H-2E3, H-2E5, H-2E7, H-2E8', () => {
  it.each(Object.keys(WORD_SKILLS))('%s: three pictures of one kind, the right one is the picture of the word heard', (skillId) => {
    const rule = WORD_SKILLS[skillId];
    if (!rule) throw new Error(skillId);
    for (let level = 1; level <= maxLevel(skillId); level += 1) {
      const targets = new Set<string>();
      for (const question of every(skillId, level)) {
        const where = `${skillId} L${level} seed ${question.seed}`;
        const asked = word(question.facts.wordId);
        targets.add(asked.id);
        expect(question.facts.target, where).toBe(asked.hi);
        const plural = asked.id === 'kapde';
        expect(said(question), where).toBe(rule.ask === 'alone' ? `${asked.hi}।` : rule.ask === 'show' ? `${asked.hi} दिखाओ।` : plural ? `${asked.hi} कहाँ हैं?` : `${asked.hi} कहाँ है?`);
        expect(question.explanation.steps, where).toEqual([rule.ask === 'alone' ? `${asked.hi}।` : plural ? `ये ${asked.hi} हैं।` : `यह ${asked.hi} है।`]);
        expect(question.options, where).toHaveLength(3);
        const offered = ids(question).map(word);
        expect(offered[question.answerIndex]?.id, where).toBe(asked.id);
        // The picture marked is the word's own picture, and the picture in the explanation says the word.
        expect(emojiOf(question.options[question.answerIndex]), where).toBe(asked.emoji);
        expect(question.explanation.visual?.speak, where).toEqual([{ lang: 'hi', text: asked.hi }]);
        offered.forEach((each, i) => {
          expect(each.emoji, `${where}: ${each.id} has no picture`).not.toBeNull();
          expect(emojiOf(question.options[i]), where).toBe(each.emoji);
          expect(rule.themes, `${where}: ${each.id} is ${each.theme}`).toContain(each.theme);
          if (each.id !== asked.id) expect(ALIKE.some(([a, b]) => (a === asked.id && b === each.id) || (b === asked.id && a === each.id)), `${where}: ${each.id} beside ${asked.id}`).toBe(false);
        });
        if (level === 1) expect(FIRST_WORDS[skillId], `${where}: ${offered.map((each) => each.id).join()}`).toEqual(expect.arrayContaining(offered.map((each) => each.id)));
      }
      // Level 1 asks every one of its first words; the top level asks more.
      if (level === 1) expect([...targets].sort()).toEqual([...(FIRST_WORDS[skillId] ?? [])].sort());
      else expect(targets.size).toBeGreaterThan((FIRST_WORDS[skillId] ?? []).length);
    }
  });

  it('"सुनो" is one of the action words, so that skill never shows it on screen or in its hint', () => {
    const questions = [...every('H-1E9', 1), ...every('H-1E9', 2), ...every('H-1E10', 1), ...every('H-1E10', 2)];
    expect(questions.some((question) => question.facts.target === 'सुनो')).toBe(true);
    for (const question of questions) {
      expect(question.prompt.text).toBe('सही चित्र चुनो।');
      for (const asked of every('H-1E9', 2)) expect(question.explanation.hint?.text.includes(String(asked.facts.target))).toBe(false);
    }
  });
});

describe('H-1E10 Do what you hear', () => {
  it('a command with a picture is said; its picture is the answer; the explanation asks the child to do it', () => {
    for (const level of [1, 2] as const) {
      const heard = new Set<string>();
      for (const question of every('H-1E10', level)) {
        const command = HINDI_COMMANDS.find((each) => each.id === question.facts.commandId);
        if (!command) throw new Error(String(question.facts.commandId));
        heard.add(command.id);
        expect(command.level).toBe(1);
        expect(said(question)).toBe(command.hi);
        expect(emojiOf(question.options[question.answerIndex])).toBe(command.emoji);
        expect(question.explanation.steps).toEqual([command.hi, 'अब तुम करो!']);
        const pictures = ids(question).map((id) => HINDI_COMMANDS.find((each) => each.id === id)?.emoji);
        expect(pictures.every((picture) => typeof picture === 'string')).toBe(true);
        expect(new Set(pictures).size).toBe(3);
      }
      expect(heard.size).toBe(level === 1 ? 8 : 21);
    }
  });
});

describe('H-1E11 Big, small and feelings', () => {
  it('levels 1 and 2: बड़ा or छोटा is heard, and only one shape is that size', () => {
    for (const level of [1, 2] as const) {
      const heard = new Set<string>();
      for (const question of every('H-1E11', level)) {
        const asked = String(question.facts.word);
        heard.add(asked);
        expect(said(question)).toBe(`कौन सा ${asked} है?`);
        expect(question.options).toHaveLength(level === 1 ? 2 : 3);
        const sizes = question.options.map((option) => (option.kind === 'shape' ? option.size : ''));
        const wanted = asked === 'बड़ा' ? 'l' : 's';
        expect(sizes.filter((size) => size === wanted)).toHaveLength(1);
        expect(sizes[question.answerIndex]).toBe(wanted);
        expect(sizes.every((size) => size === 'l' || size === 's')).toBe(true);
        // One colour, so only the size (and at level 2 the shape) tells them apart.
        expect(new Set(question.options.map((option) => (option.kind === 'shape' ? option.color : ''))).size).toBe(1);
        const shapes = new Set(question.options.map((option) => (option.kind === 'shape' ? option.shape : '')));
        expect(shapes.size).toBe(level === 1 ? 1 : 3);
      }
      expect([...heard].sort()).toEqual(['छोटा', 'बड़ा']);
    }
  });

  it('level 3: hot, cold, happy, sad and tired, each by its own picture', () => {
    const heard = new Set<string>();
    for (const question of every('H-1E11', 3)) {
      const asked = word(question.facts.wordId);
      heard.add(asked.id);
      expect(asked.theme).toBe('describing');
      expect(emojiOf(question.options[question.answerIndex])).toBe(asked.emoji);
      for (const id of ids(question)) expect(word(id).theme).toBe('describing');
    }
    expect([...heard].sort()).toEqual(['garam', 'khush', 'thaka', 'thanda', 'udaas']);
  });
});

describe('H-1E12 Numbers one to ten', () => {
  const NUMBERS = ['एक', 'दो', 'तीन', 'चार', 'पाँच', 'छह', 'सात', 'आठ', 'नौ', 'दस'];
  it('a number is heard; the groups hold different counts of one thing, and the right group has that many', () => {
    for (const level of [1, 2] as const) {
      const heard = new Set<number>();
      for (const question of every('H-1E12', level)) {
        const n = Number(question.facts.n);
        heard.add(n);
        expect(said(question)).toBe(`${NUMBERS[n - 1]}।`);
        expect(question.facts.wordId).toBe(`n${n}`);
        const counts = question.options.map((option) => (option.kind === 'emojiGroup' ? option.count : 0));
        expect(counts[question.answerIndex]).toBe(n);
        expect(new Set(counts).size).toBe(3);
        expect(new Set(question.options.map((option) => (option.kind === 'emojiGroup' ? option.emoji : ''))).size).toBe(1);
        expect(Math.max(...counts)).toBeLessThanOrEqual(level === 1 ? 5 : 10);
        expect(Math.min(...counts)).toBeGreaterThanOrEqual(1);
        if (level === 2) for (const count of counts) expect(Math.abs(count - n)).toBeLessThanOrEqual(2);
        // The explanation counts up to it aloud.
        if (n > 1) expect(question.explanation.steps[1]).toBe(`${NUMBERS.slice(0, n).join(', ')}।`);
      }
      expect(heard.size).toBe(level === 1 ? 5 : 10);
    }
  });
});

describe('H-1E13 Yes or no', () => {
  it('one picture and "क्या यह ... है?"; a tick and a cross, always in the same places; a wrong name is of the same kind', () => {
    for (const level of [1, 2] as const) {
      let yes = 0;
      for (const question of every('H-1E13', level)) {
        const shown = word(question.facts.shownId);
        const asked = word(question.facts.askedId);
        expect(said(question)).toBe(`क्या यह ${asked.hi} है?`);
        expect(said(question)).toBe(fillFrame(frame('kya-yeh'), { thing: asked.id }).hi);
        expect(emojiOf(question.stimulus)).toBe(shown.emoji);
        expect(question.options.map(emojiOf)).toEqual(['✅', '❌']);
        expect(question.fixedOrder).toBe(true);
        expect(question.answerIndex).toBe(shown.id === asked.id ? 0 : 1);
        if (shown.id === asked.id) {
          yes += 1;
          expect(question.explanation.steps).toEqual([`हाँ, यह ${shown.hi} है।`]);
        } else {
          expect(question.explanation.steps).toEqual([`नहीं, यह ${asked.hi} नहीं है।`, `यह ${shown.hi} है।`]);
          const kind = (each: HindiWord): string => (['home', 'outside', 'nature'].includes(each.theme) ? 'things' : each.theme);
          expect(kind(asked), `${shown.id} asked as ${asked.id}`).toBe(kind(shown));
          expect(ALIKE.some(([a, b]) => (a === asked.id && b === shown.id) || (b === asked.id && a === shown.id))).toBe(false);
        }
        expect(shown.level).toBe(1);
        expect(asked.level).toBe(1);
        if (level === 1) expect(['animals', 'food']).toContain(shown.theme);
      }
      expect(yes).toBeGreaterThan(SEEDS * 0.35);
      expect(yes).toBeLessThan(SEEDS * 0.65);
    }
  });
});

describe('H-1E14 Which one is not...?', () => {
  const FRUIT = ['aam', 'kela', 'seb', 'angoor', 'santara'];
  const holds: Record<string, (each: HindiWord) => boolean> = {
    animals: (each) => each.theme === 'animals',
    colours: (each) => each.theme === 'colours',
    fruit: (each) => FRUIT.includes(each.id),
  };
  const called: Record<string, string> = { animals: 'जानवर', colours: 'रंग', fruit: 'फल' };
  it('two pictures are of the kind named and exactly one is not; a tomato is never set beside fruit', () => {
    for (const level of [1, 2] as const) {
      const kinds = new Set<string>();
      for (const question of every('H-1E14', level)) {
        const kind = String(question.facts.category);
        kinds.add(kind);
        expect(said(question)).toBe(`इनमें से कौन सा ${called[kind]} नहीं है?`);
        const offered = ids(question).map(word);
        const out = offered.filter((each) => !(holds[kind] as (each: HindiWord) => boolean)(each));
        expect(out).toHaveLength(1);
        expect(offered[question.answerIndex]?.id).toBe(out[0]?.id);
        expect(offered.map((each) => each.id)).not.toContain('tamatar');
        offered.forEach((each, i) => expect(emojiOf(question.options[i])).toBe(each.emoji));
        expect(question.explanation.steps[0]).toBe(`${out[0]?.hi} ${called[kind]} नहीं है।`);
      }
      expect([...kinds].sort()).toEqual(level === 1 ? ['animals', 'colours'] : ['animals', 'colours', 'fruit']);
    }
  });
});

describe('H-1E15 First words, all together', () => {
  it('asks level-1 words with three pictures of one kind of thing', () => {
    const kind = (each: HindiWord): string => (['home', 'outside', 'nature'].includes(each.theme) ? 'things' : each.theme);
    for (const level of [1, 2] as const) {
      const kinds = new Set<string>();
      for (const question of every('H-1E15', level)) {
        const offered = ids(question).map(word);
        expect(new Set(offered.map(kind)).size).toBe(1);
        kinds.add(kind(offered[0] as HindiWord));
        for (const each of offered) expect(each.level).toBe(1);
        expect(said(question)).toBe(`${word(question.facts.wordId).hi} कहाँ है?`);
        expect(emojiOf(question.options[question.answerIndex])).toBe(word(question.facts.wordId).emoji);
      }
      expect([...kinds].sort()).toEqual(level === 1 ? ['animals', 'food'] : ['animals', 'body', 'food', 'things']);
    }
  });
});

describe('the sentence skills of level 2: H-2E1, H-2E2, H-2E4, H-2E6', () => {
  interface Made {
    frameId: string;
    fill: Record<string, string>;
  }
  const frames = (question: Question): Made[] => question.facts.frames as unknown as Made[];
  const built = (question: Question): string[] => frames(question).map((each) => fillFrame(frame(each.frameId), each.fill).hi);

  it('every sentence is built from a frame of level 2 or below, and is exactly what is heard', () => {
    for (const skillId of ['H-2E1', 'H-2E2', 'H-2E4', 'H-2E6']) {
      for (let level = 1; level <= maxLevel(skillId); level += 1) {
        for (const question of every(skillId, level)) {
          const where = `${skillId} L${level} seed ${question.seed}`;
          for (const each of frames(question)) expect(FRAMES.find((one) => one.id === each.frameId)?.level, where).toBeLessThanOrEqual(2);
          const heard = said(question);
          for (const sentence of built(question)) expect(heard.includes(sentence), `${where}: ${sentence}`).toBe(true);
          // The answer is named in what is heard, by the very form that is its target.
          expect(wordsIn(heard), where).toContain(String(question.facts.target));
          const answer = word(question.facts.wordId);
          expect(emojiOf(question.options[question.answerIndex]), where).toBe(answer.emoji);
          ids(question).forEach((id, i) => expect(emojiOf(question.options[i]), where).toBe(word(id).emoji));
        }
      }
    }
  });

  it('H-2E1: "I want" at level 1, the polite "please give me" at level 2, and at level 3 one thing not wanted and one wanted', () => {
    for (const question of every('H-2E1', 1)) expect(said(question)).toBe(`मुझे ${word(question.facts.wordId).hi} चाहिए।`);
    const polite = every('H-2E1', 2);
    for (const question of polite) expect(said(question).endsWith(`मुझे ${word(question.facts.wordId).hi} दीजिए।`)).toBe(true);
    expect(polite.some((question) => said(question).includes(','))).toBe(true);
    expect(polite.some((question) => !said(question).includes(','))).toBe(true);
    for (const question of every('H-2E1', 3)) {
      const [no, yes] = frames(question) as [Made, Made];
      expect([no.frameId, yes.frameId]).toEqual(['nahin-chahiye', 'chahiye']);
      expect(yes.fill.thing).toBe(question.facts.wordId);
      // The thing not wanted is one of the pictures, and is not the answer.
      expect(ids(question)).toContain(no.fill.thing);
      expect(no.fill.thing).not.toBe(yes.fill.thing);
      expect(said(question)).toBe(`मुझे ${word(no.fill.thing).hi} नहीं चाहिए। मुझे ${word(yes.fill.thing).hi} चाहिए।`);
    }
  });

  it('H-2E2: "I like"; level 1 is food only; level 3 adds a thing that is not liked, which is one of the pictures', () => {
    for (const question of every('H-2E2', 1)) {
      expect(said(question)).toBe(`मुझे ${word(question.facts.wordId).hi} पसंद है।`);
      for (const id of ids(question)) expect(word(id).theme).toBe('food');
    }
    expect(new Set(every('H-2E2', 2).map((question) => word(question.facts.wordId).theme)).size).toBeGreaterThan(1);
    for (const question of every('H-2E2', 3)) {
      const unliked = word(question.facts.notLiked);
      expect(said(question)).toBe(`मुझे ${word(question.facts.wordId).hi} पसंद है। मुझे ${unliked.hi} पसंद नहीं है।`);
      expect(ids(question)).toContain(unliked.id);
      expect(unliked.id).not.toBe(question.facts.wordId);
    }
  });

  it('H-2E4: "my" takes the form its thing asks for; level 2 adds your and our', () => {
    const forms = new Set<string>();
    for (const question of every('H-2E4', 1)) {
      const thing = word(question.facts.wordId);
      const my = thing.gender === 'f' ? 'मेरी' : 'मेरा';
      expect(said(question)).toBe(`यह ${my} ${thing.hi} है।`);
      forms.add(my);
    }
    expect(forms.size).toBe(2);
    const whose = new Set(every('H-2E4', 2).map((question) => (frames(question)[0] as Made).fill.whose));
    expect([...whose].sort()).toEqual(['aapka', 'hamara', 'mera', 'tumhara']);
  });

  it('H-2E6: level 1 asks for the thing, level 2 for its colour; the colour is heard in the form its thing asks for', () => {
    for (const question of every('H-2E6', 1)) {
      const fill = (frames(question)[0] as Made).fill;
      expect(question.facts.wordId).toBe(fill.thing);
      expect(question.facts.slot).toBe('thing');
      for (const id of ids(question)) expect(word(id).theme).not.toBe('colours');
    }
    const feminine = new Set<string>();
    for (const question of every('H-2E6', 2)) {
      const fill = (frames(question)[0] as Made).fill;
      expect(question.facts.wordId).toBe(fill.colour);
      expect(question.facts.slot).toBe('colour');
      for (const id of ids(question)) expect(word(id).theme).toBe('colours');
      const colour = word(fill.colour);
      const thing = word(fill.thing);
      const form = thing.gender === 'f' && colour.forms ? colour.forms.f.hi : colour.hi;
      expect(question.facts.target).toBe(form);
      expect(said(question)).toBe(`${thing.hi} ${form} है।`);
      if (form !== colour.hi) feminine.add(form);
    }
    expect(feminine.size).toBeGreaterThan(0);
  });

  it('a wrong picture is of the same kind as the right one when the list has enough of that kind', () => {
    const kind = (each: HindiWord): string => (each.theme === 'food' || each.theme === 'animals' ? each.theme : 'things');
    for (const skillId of ['H-2E1', 'H-2E2', 'H-2E4']) {
      const questions = every(skillId, 1);
      // Everything the skill offers at this level, by kind.
      const offered = new Map<string, Set<string>>();
      for (const question of questions) for (const id of ids(question)) offered.set(kind(word(id)), (offered.get(kind(word(id))) ?? new Set<string>()).add(id));
      let mixed = 0;
      for (const question of questions) {
        if (new Set(ids(question).map((id) => kind(word(id)))).size === 1) continue;
        mixed += 1;
        // Kinds are mixed only where the right one's kind has too few others to choose from (a dog and a cat are the
        // only animals among the things a child owns).
        expect((offered.get(kind(word(question.facts.wordId)))?.size ?? 0) - 1, `${skillId}: ${ids(question).join()}`).toBeLessThan(3);
      }
      expect(mixed / questions.length, skillId).toBeLessThan(0.15);
    }
  });
});

describe('H-2E9 Who, what, where', () => {
  it('a sentence, then a question with its question word; the sentence names exactly one of the pictures', () => {
    const WORD: Record<string, string> = { kya: 'क्या', kahaan: 'कहाँ', kaun: 'कौन' };
    const seen: Record<number, Set<string>> = { 1: new Set(), 2: new Set(), 3: new Set() };
    for (const level of [1, 2, 3] as const) {
      for (const question of every('H-2E9', level)) {
        const kind = String(question.facts.question);
        (seen[level] as Set<string>).add(kind);
        const heard = String(question.facts.heard);
        const asked = String(question.facts.asked);
        expect(said(question)).toBe(`${heard} ${asked}`);
        expect(wordsIn(asked)).toContain(WORD[kind]);
        expect(asked.endsWith('?')).toBe(true);
        const named = ids(question).filter((id) => wordsIn(heard).includes(word(id).hi));
        expect(named, `${heard} | ${ids(question).join()}`).toEqual([question.facts.wordId]);
        expect(emojiOf(question.options[question.answerIndex])).toBe(word(question.facts.wordId).emoji);
        // The question is the sentence with its answer swapped for the question word.
        if (kind !== 'kahaan') expect(wordsIn(asked).filter((each) => each !== WORD[kind]).every((each) => wordsIn(heard).includes(each) || kind === 'kaun')).toBe(true);
      }
    }
    expect([...(seen[1] as Set<string>)]).toEqual(['kya']);
    expect([...(seen[2] as Set<string>)]).toEqual(['kahaan']);
    expect([...(seen[3] as Set<string>)].sort()).toEqual(['kahaan', 'kaun', 'kya']);
  });

  it('a girl\'s sentence takes the girl\'s verb, a boy\'s the boy\'s; "who?" is asked in the plain form', () => {
    const girls = ['मीरा', 'गीता', 'सीमा', 'आशा'];
    for (const question of every('H-2E9', 1)) {
      const heard = wordsIn(String(question.facts.heard));
      const girl = girls.includes(heard[0] ?? '');
      expect(/ती$/.test(heard[2] ?? ''), heard.join(' ')).toBe(girl);
      expect(/ता$/.test(heard[2] ?? ''), heard.join(' ')).toBe(!girl);
    }
    for (const question of every('H-2E9', 3).filter((each) => each.facts.question === 'kaun')) {
      const who = word(question.facts.wordId);
      const heard = wordsIn(String(question.facts.heard));
      expect(/ती$/.test(heard[1] ?? ''), heard.join(' ')).toBe(who.gender === 'f');
      expect(/^कौन \S+ता है\?$/.test(String(question.facts.asked)), String(question.facts.asked)).toBe(true);
    }
  });
});

describe('H-2E10 Same or different?', () => {
  it('two words are said: one word twice, or the two words of a long and short pair; the tiles never move', () => {
    for (const level of [1, 2] as const) {
      let same = 0;
      const details = new Set<string>();
      const questions = every('H-2E10', level);
      for (const question of questions) {
        const pair = CONTRASTS.find((each) => each.id === question.facts.pairId);
        if (!pair) throw new Error(String(question.facts.pairId));
        expect(pair.kind).toBe('length');
        expect(pair.level).toBe(2);
        details.add(pair.detail);
        const [one, two] = question.facts.heard as [string, string];
        expect([pair.a.hi, pair.b.hi]).toContain(one);
        expect([pair.a.hi, pair.b.hi]).toContain(two);
        expect(said(question)).toBe(`${one}। ${two}। एक जैसे या अलग?`);
        expect(question.prompt.speak).toHaveLength(3);
        expect(question.fixedOrder).toBe(true);
        expect(question.options.every((option) => option.kind === 'row' && option.children.length === 2)).toBe(true);
        const [sameTile, differentTile] = question.options as [Visual, Visual];
        const twins = (tile: Visual): boolean => tile.kind === 'row' && JSON.stringify(tile.children[0]) === JSON.stringify(tile.children[1]);
        expect(twins(sameTile)).toBe(true);
        expect(twins(differentTile)).toBe(false);
        expect(question.answerIndex).toBe(one === two ? 0 : 1);
        if (one === two) same += 1;
        // When they differ, the explanation says which word is the long one.
        else expect(question.explanation.steps[2]).toBe(`${pair.b.hi} में आवाज़ लंबी है।`);
      }
      expect(same).toBeGreaterThan(questions.length * 0.35);
      expect(same).toBeLessThan(questions.length * 0.65);
      expect([...details].sort()).toEqual(level === 1 ? ['a-aa'] : ['a-aa', 'i-ee', 'u-oo']);
    }
  });
});

describe('H-2E11 Listen to a story', () => {
  it('the whole story is said, then one of its questions; the answer is in the story and the options are the story\'s own', () => {
    for (const level of [1, 2] as const) {
      const asked = new Set<string>();
      for (const question of every('H-2E11', level)) {
        const story = HINDI_STORIES.find((each) => each.id === question.facts.storyId);
        if (!story) throw new Error(String(question.facts.storyId));
        expect(story.level).toBeLessThanOrEqual(2);
        const which = story.questions[Number(question.facts.question)];
        if (!which) throw new Error('no such question');
        asked.add(`${story.id}|${String(question.facts.question)}`);
        expect(question.prompt.speak.map((part) => (typeof part === 'object' && 'lang' in part ? part.text : ''))).toEqual([...story.sentences.map((sentence) => sentence.hi), which.hi]);
        expect([...ids(question)].sort()).toEqual(which.options.map((option) => option.wordId).sort());
        const answer = which.options[which.right];
        expect(question.facts.wordId).toBe(answer.wordId);
        expect(emojiOf(question.options[question.answerIndex])).toBe(answer.emoji);
        // The answer is said in the story, and the explanation repeats the sentence that says it.
        expect(story.sentences.some((sentence) => wordsIn(sentence.hi).includes(answer.hi))).toBe(true);
        expect(story.sentences.map((sentence) => sentence.hi)).toContain(question.explanation.steps[0]);
        expect(wordsIn(question.explanation.steps[0] ?? '')).toContain(answer.hi);
        expect(question.explanation.steps[1]).toBe(`${answer.hi}।`);
        // The picture shown while the story is told is not one of the answers.
        expect(question.stimulus).toBeDefined();
        expect(question.options.map(emojiOf)).not.toContain(emojiOf(question.stimulus));
      }
      expect(asked.size).toBe(level === 1 ? 6 : 10);
    }
  });

  it('the sentence the explanation repeats is the one that answers the question', () => {
    const steps = (storyId: string, which: number): string | undefined => every('H-2E11', 2).find((question) => question.facts.storyId === storyId && question.facts.question === which)?.explanation.steps[0];
    expect(steps('ravi-ki-gend', 1)).toBe('कुत्ता गेंद लाता है।');
    expect(steps('ravi-ki-gend', 0)).toBe('गेंद कुर्सी के नीचे जाती है।');
    expect(steps('meri-billi', 0)).toBe('बिल्ली दूध पीती है।');
    expect(steps('baarish-ka-din', 1)).toBe('मीरा पानी में कूदती है।');
  });
});

describe('levels ramp', () => {
  it.each(NEW)('%s: a higher level asks more, or something harder, than the one before', (skillId) => {
    const top = maxLevel(skillId) as Level;
    const keys = (level: number): Set<string> => new Set(Array.from({ length: 600 }, (_, i) => generateQuestion(skillId, level, i + 1).key));
    for (let level = 2; level <= top; level += 1) {
      const lower = keys(level - 1);
      const upper = keys(level);
      // Not the same questions again: most of a higher level's questions are new.
      expect([...upper].filter((key) => !lower.has(key.replace(`|${level}|`, `|${level - 1}|`))).length / upper.size, `${skillId} level ${level}`).toBeGreaterThan(0.3);
    }
  });
});
