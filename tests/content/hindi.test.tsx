import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { speakable } from '../../src/items/itemProps';
import ExplanationPanel from '../../src/components/ExplanationPanel';
import { CATALOGUE, CATALOGUE_VERSION, skillById } from '../../src/content/catalogue';
import { COLORS, COLOR_NAMES } from '../../src/content/data/colors';
import { PALETTE, shapeHex } from '../../src/visuals/palette';
import { HINDI_LADDERS, HINDI_LEVELS, HINDI_LEVEL_NAMES, HINDI_TRACKS, HINDI_TRACK_NAMES, hindiCategory, hindiGroup, hindiPlace, hindiRow } from '../../src/content/hindiLevels';
import { gradeOfSkillId, ladderOf, ladderPrerequisite } from '../../src/content/ladders';
import { allGenerators, exampleQuestion, generateQuestion } from '../../src/content/registry';
import { questionKey } from '../../src/engine/canonical';
import { check } from '../../src/engine/check';
import { describeAnswer, sayText } from '../../src/engine/describe';
import { boardOf } from '../../src/engine/awards';
import { hasDevanagari, hi, isHindiText, sayLang } from '../../src/engine/lang';
import type { Level, Question, Say, Visual } from '../../src/engine/types';
import { validateQuestion } from '../../src/engine/validate';
import { ART } from '../../src/visuals/artList';
import { artKey } from '../../src/visuals/Art';
import { openingWords, spokenSteps } from '../../src/audio/stepSay';
import { nudgeFor } from '../../src/app/hints';

// Hindi's first three skills (plan section 22): H-1E1 Find the animal, H-1E2 Find the colour, H-1E3 Find the food.
// Each is a listen skill: hear a Hindi word, tap its picture among three. And the rules a Hindi question is held to.

const SKILLS = ['H-1E1', 'H-1E2', 'H-1E3'];
const SEEDS = 200;
const every = (skillId: string, level: Level): Question[] => Array.from({ length: SEEDS }, (_, i) => generateQuestion(skillId, level, i + 1));
const ALL: Question[] = SKILLS.flatMap((id) => [...every(id, 1), ...every(id, 2)]);

// What each skill's words are, written out again here by hand: the word, and the picture or colour it must sit on.
const WORDS: Record<string, [string, string][]> = {
  'H-1E1': [['बिल्ली', '🐱'], ['कुत्ता', '🐶'], ['गाय', '🐮'], ['हाथी', '🐘'], ['बंदर', '🐵'], ['मछली', '🐟'], ['घोड़ा', '🐴'], ['शेर', '🦁']],
  'H-1E2': [['लाल', 'red'], ['नीला', 'blue'], ['पीला', 'yellow'], ['हरा', 'green'], ['काला', 'black'], ['सफ़ेद', 'white']],
  'H-1E3': [['दूध', '🥛'], ['पानी', '💧'], ['केला', '🍌'], ['सेब', '🍎'], ['रोटी', '🫓'], ['अंडा', '🥚'], ['चावल', '🍚'], ['आम', '🥭']],
};
const FIRST: Record<string, number> = { 'H-1E1': 5, 'H-1E2': 4, 'H-1E3': 5 };
const shownAs = (visual: Visual | undefined): string => (visual?.kind === 'emojiGroup' ? visual.emoji : visual?.kind === 'shape' ? visual.color : '');
const target = (question: Question): string => String(question.facts.target);

describe('Hindi\'s levels, tracks and ids', () => {
  it('seven levels with the plan\'s names, and two tracks', () => {
    expect(HINDI_LEVELS).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(HINDI_LEVELS.map((level) => HINDI_LEVEL_NAMES[level])).toEqual(['First words', 'First letters', 'All consonants', 'Vowel signs', 'Sentences', 'Joined letters', 'Stories']);
    expect(HINDI_TRACKS.map((track) => HINDI_TRACK_NAMES[track])).toEqual(['Ear and talk', 'Letters']);
    expect(HINDI_LADDERS).toEqual({ ear: 'hindi-ear', letters: 'hindi-letters' });
  });

  it('a level and track is one category: its code starts the skill ids, and its name heads the page', () => {
    expect(hindiGroup(1, 'ear')).toBe('H-1E');
    expect(hindiGroup(2, 'letters')).toBe('H-2L');
    expect(hindiCategory(1, 'ear')).toBe('1E. First words: Ear and talk');
    expect(hindiCategory(4, 'letters')).toBe('4L. Vowel signs: Letters');
    expect(hindiRow(2, 'letters', 3)).toEqual({ id: 'H-2L3', subject: 'hindi', grade: 'all', category: '2L. First letters: Letters', code: '2L.3', ladder: 'hindi-letters', hindi: { level: 2, track: 'letters' } });
    // Every level and track has a different category, so the page, the stickers and the certificates never merge two.
    const all = HINDI_LEVELS.flatMap((level) => HINDI_TRACKS.map((track) => hindiCategory(level, track)));
    expect(new Set(all).size).toBe(14);
    expect(new Set(all.map((name) => name.split('.')[0])).size).toBe(14);
  });

  it('every Hindi row says where it sits, on the ladder of its track, and no other row does', () => {
    const rows = CATALOGUE.filter((skill) => skill.subject === 'hindi');
    // The three first skills come first; the rest of the ear track (tests/content/hindiEar.test.ts) and the letters
    // track's rows (tests/content/hindiLetters.test.ts) follow them.
    expect(rows.slice(0, 3).map((skill) => skill.id)).toEqual(SKILLS);
    expect(rows.every((skill) => /^H-[1-7][EL][1-9][0-9]*$/.test(skill.id))).toBe(true);
    for (const skill of rows) {
      const place = hindiPlace(skill);
      if (!place) throw new Error(skill.id);
      expect(skill.id.startsWith(hindiGroup(place.level, place.track)), skill.id).toBe(true);
      expect(skill.category).toBe(hindiCategory(place.level, place.track));
      expect(skill.code).toBe(`${skill.id.slice(2, 4)}.${skill.id.slice(4)}`);
      expect(skill.ladder).toBe(HINDI_LADDERS[place.track]);
      expect(ladderOf(skill.id)?.id).toBe(skill.ladder);
      expect(skill.grade).toBe('all');
      expect(gradeOfSkillId(skill.id)).toBe('all');
      expect(boardOf(skill)).toBe('hindi');
      expect(skill.fromGrade).toBeUndefined();
    }
    expect(hindiPlace(skillById('H-1E1') ?? { subject: 'math' })).toEqual({ level: 1, track: 'ear', levelName: 'First words', trackName: 'Ear and talk' });
    for (const skill of CATALOGUE.filter((each) => each.subject !== 'hindi')) {
      expect(hindiPlace(skill), skill.id).toBeNull();
      expect(skill.hindi, skill.id).toBeUndefined();
    }
    // Hindi's rows come after every other subject's.
    expect(CATALOGUE.slice(-rows.length)).toEqual(rows);
    expect(ladderPrerequisite('H-1E1')).toBeNull();
    expect(() => gradeOfSkillId('H-8E1')).toThrow();
    expect(() => gradeOfSkillId('H-1X1')).toThrow();
  });

  it('the catalogue version went up with them', () => {
    expect(CATALOGUE_VERSION).toBe(28);
  });
});

describe('the three first skills', () => {
  it('are built, named, and listen skills of two levels', () => {
    expect(SKILLS.map((id) => skillById(id)?.name)).toEqual(['Find the animal', 'Find the colour', 'Find the food']);
    for (const id of SKILLS) {
      const generator = allGenerators().find((each) => each.skillId === id);
      expect(generator?.maxLevel).toBe(2);
      expect(generator?.oracle).toBe('hindiWord');
      expect(skillById(id)).toMatchObject({ maxLevel: 2, itemTypes: ['choice'], version: 1 });
    }
    for (const question of ALL) {
      expect(question.type).toBe('choice');
      expect(question.mode).toBe('listen');
    }
  });

  it('every question is valid, and marks the picture of the word asked for', () => {
    for (const question of ALL) {
      expect(validateQuestion(question, { grade: 'all', oracle: 'hindiWord' }), `${question.skillId} ${question.seed}`).toEqual([]);
      if (question.type !== 'choice') throw new Error('not a choice');
      expect(question.options).toHaveLength(3);
      const pair = (WORDS[question.skillId] ?? []).find(([word]) => word === target(question));
      if (!pair) throw new Error(`${question.skillId}: ${target(question)} is not one of its words`);
      expect(shownAs(question.options[question.answerIndex]), `${target(question)}`).toBe(pair[1]);
      expect(check(question, { index: question.answerIndex })).toBe(true);
      // The other two pictures are other words of the same list, and all three differ.
      const shown = question.options.map(shownAs);
      expect(new Set(shown).size).toBe(3);
      for (const each of shown) expect((WORDS[question.skillId] ?? []).some(([, picture]) => picture === each)).toBe(true);
      expect(question.key).toBe(questionKey(question.skillId, question.level, question.facts));
    }
  });

  it('level 1 asks the first words of each list; level 2 asks every word', () => {
    for (const id of SKILLS) {
      const words = (WORDS[id] ?? []).map(([word]) => word);
      const first = words.slice(0, FIRST[id]);
      expect(new Set(every(id, 1).map(target)), `${id} level 1`).toEqual(new Set(first));
      expect(new Set(every(id, 2).map(target)), `${id} level 2`).toEqual(new Set(words));
      // At level 1 the wrong pictures are from the first words too: nothing not yet met is on screen.
      const firstPictures = new Set((WORDS[id] ?? []).slice(0, FIRST[id]).map(([, picture]) => picture));
      for (const question of every(id, 1)) if (question.type === 'choice') for (const option of question.options) expect(firstPictures.has(shownAs(option))).toBe(true);
    }
  });

  it('every word is written in one normal spelling, and every picture exists', () => {
    for (const id of SKILLS) {
      for (const [word, picture] of WORDS[id] ?? []) {
        expect(word.normalize('NFC'), word).toBe(word);
        expect(isHindiText(word), word).toBe(true);
        if (id === 'H-1E2') expect(shapeHex(picture), picture).toMatch(/^#[0-9A-Fa-f]{6}$/);
        else expect(ART.has(artKey(picture)), `${word} ${picture}`).toBe(true);
      }
    }
    for (const question of ALL) expect(target(question).normalize('NFC')).toBe(target(question));
  });

  it('white is a swatch only: the colour names the other skills pick from are as they were', () => {
    expect(COLOR_NAMES).toEqual(['red', 'blue', 'yellow', 'green', 'orange', 'purple', 'pink', 'brown', 'black']);
    expect(Object.keys(COLORS)).not.toContain('white');
    expect(shapeHex('white')).toBe(PALETTE.paper);
    for (const name of COLOR_NAMES) expect(shapeHex(name)).toBe(COLORS[name]);
    // Each swatch is its own colour: six different ones.
    expect(new Set(['red', 'blue', 'yellow', 'green', 'black', 'white'].map(shapeHex)).size).toBe(6);
  });
});

describe('what a child hears and sees', () => {
  it('the question is asked in Hindi, by name, and the screen never shows the word', () => {
    const asks: Record<string, (word: string) => string> = { 'H-1E1': (word) => `${word} कहाँ है?`, 'H-1E2': (word) => `${word} रंग कहाँ है?`, 'H-1E3': (word) => `${word} कहाँ है?` };
    for (const question of ALL) {
      expect(sayLang(question.prompt.speak)).toBe('hi');
      expect(question.prompt.speak).toEqual([hi((asks[question.skillId] as (word: string) => string)(target(question)))]);
      expect(question.prompt.text).toBe('सुनो और चुनो।');
      expect(question.prompt.text.includes(target(question))).toBe(false);
    }
  });

  it('the pictures do not speak, nothing printed names the word, and no English letter is shown', () => {
    for (const question of ALL) {
      if (question.type !== 'choice') throw new Error('not a choice');
      for (const option of question.options) {
        expect(option.speak).toBeUndefined();
        expect(speakable(question, option.speak)).toBeNull();
      }
      for (const text of [question.prompt.text, ...question.explanation.steps, question.explanation.hint?.text ?? '']) expect(text, text).not.toMatch(/[A-Za-z]/);
    }
  });

  it('the explanation is one short Hindi line with the picture, said in Hindi; the picture says its word when tapped', () => {
    const shows: Record<string, (word: string) => string> = { 'H-1E1': (word) => `यह ${word} है।`, 'H-1E2': (word) => `यह ${word} रंग है।`, 'H-1E3': (word) => `यह ${word} है।` };
    for (const question of ALL) {
      const line = (shows[question.skillId] as (word: string) => string)(target(question));
      expect(question.explanation.steps).toEqual([line]);
      expect(question.explanation.speak).toEqual([hi(line)]);
      expect(spokenSteps(question)).toEqual([[hi(line)]]);
      // After a miss Mithu opens in Hindi too ("try again"), then says the step: the whole line is one language.
      expect(openingWords(question)).toEqual([hi('चलो, फिर से देखते हैं।'), hi(line)]);
      const picture = question.explanation.visual;
      expect(picture?.speak).toEqual([hi(target(question))]);
      if (question.type === 'choice') expect(shownAs(picture)).toBe(shownAs(question.options[question.answerIndex]));
    }
  });

  it('every question has a hint, in Hindi, that does not name the word', () => {
    for (const question of ALL) {
      const hint = question.explanation.hint;
      if (!hint?.say) throw new Error('no hint');
      expect(sayLang(hint.say)).toBe('hi');
      expect(sayText(hint.say)).toBe(hint.text);
      expect(hint.text.includes(target(question))).toBe(false);
      expect(nudgeFor(question)).toEqual({ text: hint.text, say: hint.say });
    }
  });

  it('the one English line is for a child in grade 1 or above, and says what the word means', () => {
    const question = generateQuestion('H-1E1', 1, 3);
    expect(question.explanation.english).toMatch(/^This is the [a-z]+\.$/);
    expect(generateQuestion('H-1E2', 1, 3).explanation.english).toMatch(/^This is [a-z]+\.$/);
    for (const each of ALL) {
      expect(each.explanation.english).toBeDefined();
      expect(hasDevanagari(each.explanation.english ?? '')).toBe(false);
    }
    const wrong = { index: question.type === 'choice' ? (question.answerIndex + 1) % 3 : 0 };
    const shown = (grade: 'PK' | 'K' | '1' | '3' | undefined): string | null => {
      const { unmount } = render(<ExplanationPanel question={question} response={wrong} onDone={() => undefined} onSpeak={() => undefined} grade={grade} />);
      const note = document.querySelector('[data-step-note]')?.textContent ?? null;
      unmount();
      return note;
    };
    expect(shown('PK')).toBeNull();
    expect(shown('K')).toBeNull();
    expect(shown(undefined)).toBeNull();
    expect(shown('1')).toBe(question.explanation.english);
    expect(shown('3')).toBe(question.explanation.english);
  });

  it('the English line is never said: "Hear again" says the Hindi step', () => {
    const question = generateQuestion('H-1E3', 2, 9);
    const onSpeak = vi.fn<(say: Say) => void>();
    render(<ExplanationPanel question={question} response={{ index: question.type === 'choice' ? (question.answerIndex + 1) % 3 : 0 }} onDone={() => undefined} onSpeak={onSpeak} grade="2" />);
    fireEvent.click(screen.getByRole('button', { name: /Hear again/ }));
    expect(onSpeak).toHaveBeenCalledTimes(1);
    expect(sayLang(onSpeak.mock.calls[0]?.[0] ?? [])).toBe('hi');
  });

  it('the answer is described in plain words for the question log', () => {
    const question = generateQuestion('H-1E2', 2, 4);
    expect(describeAnswer(question)).toMatch(/^(red|blue|yellow|green|black|white) circle$/);
  });

  it('the example and the lesson are Hindi too: four beats, each said in Hindi, each picture saying its word', () => {
    for (const id of SKILLS) {
      const example = exampleQuestion(id);
      expect(validateQuestion(example, { grade: 'all', oracle: 'hindiWord' })).toEqual([]);
      const lesson = allGenerators().find((each) => each.skillId === id)?.lesson() ?? [];
      expect(lesson.map((step) => step.beat)).toEqual(['see', 'watch', 'try', 'remember']);
      for (const step of lesson) {
        expect(sayLang(step.speak), `${id} ${step.beat}`).toBe('hi');
        expect(step.text, step.text).not.toMatch(/[A-Za-z]/);
        for (const part of step.speak) if (typeof part === 'object' && 'lang' in part) expect(isHindiText(part.text), part.text).toBe(true);
        if (step.reveal) expect(sayLang(step.reveal.speak)).toBe('hi');
      }
    }
  });
});
