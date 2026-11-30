import { makeRng } from '../../../engine/rng';
import type { Level } from '../../../engine/types';
import type { SkillGenerator } from '../../generator';
import type { FindWords, FirstWord } from './parts';
import { emojiPicture, findLesson, findQuestion, swatch } from './parts';

// Hindi level 1, Ear and talk (plan section 22): H-1E1 Find the animal, H-1E2 Find the colour, H-1E3 Find the food.
// Family: hear a Hindi word, tap its picture among three. Listen skills: the screen never shows the word and the
// pictures do not speak. Oracle: hindiWord.
// Level 1 asks the first words of each list; level 2 asks them all.
// The words live here for now; a later phase moves them to the shared Hindi word lists.

const animal = (word: string, means: string, emoji: string): FirstWord => ({ word, means, picture: emojiPicture(emoji) });

const ANIMALS: readonly FirstWord[] = [
  animal('बिल्ली', 'cat', '🐱'),
  animal('कुत्ता', 'dog', '🐶'),
  animal('गाय', 'cow', '🐮'),
  animal('हाथी', 'elephant', '🐘'),
  animal('बंदर', 'monkey', '🐵'),
  animal('मछली', 'fish', '🐟'),
  animal('घोड़ा', 'horse', '🐴'),
  animal('शेर', 'lion', '🦁'),
];

// Each colour's meaning is its name in the colour list (src/content/data/colors.ts), which draws its swatch.
const colour = (word: string, means: string): FirstWord => ({ word, means, picture: swatch(means) });

const COLOURS: readonly FirstWord[] = [colour('लाल', 'red'), colour('नीला', 'blue'), colour('पीला', 'yellow'), colour('हरा', 'green'), colour('काला', 'black'), colour('सफ़ेद', 'white')];

const FOODS: readonly FirstWord[] = [
  animal('दूध', 'milk', '🥛'),
  animal('पानी', 'water', '💧'),
  animal('केला', 'banana', '🍌'),
  animal('सेब', 'apple', '🍎'),
  animal('रोटी', 'roti', '🫓'),
  animal('अंडा', 'egg', '🥚'),
  animal('चावल', 'rice', '🍚'),
  animal('आम', 'mango', '🥭'),
];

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
