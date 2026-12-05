import { makeRng } from '../../../engine/rng';
import type { Level } from '../../../engine/types';
import { hindiWord } from '../../data/hindi/words';
import type { SkillGenerator } from '../../generator';
import type { FindWords, FirstWord } from './parts';
import { emojiPicture, findLesson, findQuestion, swatch } from './parts';

// Hindi level 1, Ear and talk (plan section 22): H-1E1 Find the animal, H-1E2 Find the colour, H-1E3 Find the food.
// Family: hear a Hindi word, tap its picture among three. Listen skills: the screen never shows the word and the
// pictures do not speak. Oracle: hindiWord.
// Level 1 asks the first words of each list; level 2 asks them all.
// The words are the shared Hindi word list's (src/content/data/hindi/words.ts), named here by id and in the order
// these skills have always asked them, so no seed gives a different question. `means` is the plain value each
// option carries (the oracle's answer). The cow and the monkey keep the face pictures these three skills were
// first built with; the word list draws them whole, and the other ear skills use those.

const FACE: Readonly<Record<string, string>> = { gaay: '🐮', bandar: '🐵' };

type Row = readonly [id: string, means: string];

function pictured([id, means]: Row): FirstWord {
  const word = hindiWord(id);
  const emoji = FACE[id] ?? word.emoji;
  if (emoji === null) throw new Error(`"${id}" has no picture`);
  return { word: word.hi, means, picture: emojiPicture(emoji) };
}

const ANIMAL_IDS: readonly Row[] = [['billi', 'cat'], ['kutta', 'dog'], ['gaay', 'cow'], ['haathi', 'elephant'], ['bandar', 'monkey'], ['machhli', 'fish'], ['ghoda', 'horse'], ['sher', 'lion']];
// Each colour's meaning is its name in the colour list (src/content/data/colors.ts), which draws its swatch.
const COLOUR_IDS: readonly Row[] = [['laal', 'red'], ['neela', 'blue'], ['peela', 'yellow'], ['hara', 'green'], ['kala', 'black'], ['safed', 'white']];
const FOOD_IDS: readonly Row[] = [['doodh', 'milk'], ['pani', 'water'], ['kela', 'banana'], ['seb', 'apple'], ['roti', 'roti'], ['anda', 'egg'], ['chaval', 'rice'], ['aam', 'mango']];

const ANIMALS: readonly FirstWord[] = ANIMAL_IDS.map(pictured);
const COLOURS: readonly FirstWord[] = COLOUR_IDS.map(([id, means]) => ({ word: hindiWord(id).hi, means, picture: swatch(means) }));
const FOODS: readonly FirstWord[] = FOOD_IDS.map(pictured);

// The word ids each of the three skills asks, in order, for the listening gate (heard.ts). Their questions name
// the word by its spelling (facts.word), as they always have.
export const FIRST_WORD_IDS: Readonly<Record<string, readonly string[]>> = {
  'H-1E1': ANIMAL_IDS.map(([id]) => id),
  'H-1E2': COLOUR_IDS.map(([id]) => id),
  'H-1E3': FOOD_IDS.map(([id]) => id),
};

// "X कहाँ है?" is "Where is X?"; "यह X है।" is "This is X."
const SETS: Record<'animal' | 'colour' | 'food', FindWords> = {
  animal: { kind: 'animal', words: ANIMALS, ask: (word) => `${word} कहाँ है?`, shows: (word) => `यह ${word} है।`, english: (means) => `This is the ${means}.` },
  colour: { kind: 'colour', words: COLOURS, ask: (word) => `${word} रंग कहाँ है?`, shows: (word) => `यह ${word} रंग है।`, english: (means) => `This is ${means}.` },
  food: { kind: 'food', words: FOODS, ask: (word) => `${word} कहाँ है?`, shows: (word) => `यह ${word} है।`, english: (means) => `This is ${means}.` },
};

// How many of a list's words level 1 asks. Level 2 asks every word.
const FIRST: Record<'animal' | 'colour' | 'food', number> = { animal: 5, colour: 4, food: 5 };

function findGenerator(skillId: string, which: 'animal' | 'colour' | 'food', exampleSeed: number): SkillGenerator {
  const set = SETS[which];
  const pool = (level: Level): readonly FirstWord[] => (level === 1 ? set.words.slice(0, FIRST[which]) : set.words);
  return {
    skillId,
    maxLevel: 2,
    itemTypes: ['choice'],
    lists: [],
    // The word asked comes round only after the others (registry: subjectWindow), whatever pictures stand beside it.
    subject: { of: (facts) => (typeof facts.word === 'string' ? facts.word : null), pool: { 1: pool(1).length, 2: pool(2).length } },
    generate: (level, rng) => findQuestion(set, pool(level), rng),
    exampleSeed,
    example: () => findQuestion(set, pool(1), makeRng(exampleSeed)),
    lesson: () => findLesson(set),
    oracle: 'hindiWord',
  };
}

export const findAnimalGenerator = findGenerator('H-1E1', 'animal', 2201);
export const findColourGenerator = findGenerator('H-1E2', 'colour', 2202);
export const findFoodGenerator = findGenerator('H-1E3', 'food', 2203);
