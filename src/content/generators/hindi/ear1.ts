import { hi } from '../../../engine/lang';
import type { Rng } from '../../../engine/rng';
import type { Level, QuestionDraft, ShapeName, Visual } from '../../../engine/types';
import { HINDI_COMMANDS } from '../../data/hindi/commands';
import { fillFrame, frame } from '../../data/hindi/frames';
import { hindiWord } from '../../data/hindi/words';
import type { SkillGenerator } from '../../generator';
import type { Beat, Clashes, EarWord } from './earParts';
import { ALONE, CHOOSE, HINT_HAPPENING, HINT_LOOK, LISTEN, WHERE, asksWord, beats, clashes, countOf, earGenerator, earWord, earWords, explained, findWord, othersFor, spoken, wordBeat, wordQuestion, wordSkill } from './earParts';
import { emojiPicture, line } from './parts';

// Hindi level 1, Ear and talk (plan section 22), after the three first skills: H-1E4 to H-1E15. Every one is
// heard and answered by a picture. Level-1 words of the word list, except where a line below says otherwise.

// ---- The word lists. The first words of each are the ones level 1 asks. ----

// A bird, a parrot and a peacock are all birds, so "चिड़िया" is never asked beside the other two.
export const MORE_ANIMALS = ['bhaloo', 'khargosh', 'chooha', 'titli', 'chidiya', 'tota', 'mor', 'bakri'] as const;
const BIRDS: Clashes = [['chidiya', 'tota'], ['chidiya', 'mor']];
// "खाना" (food, a meal) is left out: every other picture here is food too.
export const MORE_FOOD = ['angoor', 'santara', 'gajar', 'aaloo', 'tamatar', 'daal', 'chai', 'mithai'] as const;
// "बच्चा" comes at level 2, and never beside the boy or the girl: they are children too. The man and the woman are
// level-2 words of the word list, asked here because three people are too few to choose among.
export const PEOPLE = ['ladka', 'ladki', 'aadmi', 'aurat', 'bachcha'] as const;
const CHILDREN: Clashes = [['bachcha', 'ladka'], ['bachcha', 'ladki']];
// The tongue, the leg and the finger are level-2 words, asked at this skill's top level. Each is kept apart from
// the part its picture also shows.
export const BODY = ['aankh', 'naak', 'kaan', 'munh', 'haath', 'pair', 'daant', 'jeebh', 'taang', 'ungli'] as const;
const BODY_CLASHES: Clashes = [['munh', 'jeebh'], ['pair', 'taang'], ['haath', 'ungli'], ['munh', 'daant']];
export const THINGS = ['ped', 'phool', 'ghar', 'gend', 'gaadi', 'sooraj', 'chaand', 'tara', 'kitaab'] as const;
// Singing and speaking both show an open mouth; the eating face and the laughing face both smile.
export const ACTIONS = ['v-kha', 'v-pi', 'v-so', 'v-ro', 'v-hans', 'v-daud', 'v-chal', 'v-naach', 'v-ga', 'v-dekh', 'v-sun', 'v-bol', 'v-ruk'] as const;
const ACTION_CLASHES: Clashes = [['v-bol', 'v-ga'], ['v-kha', 'v-hans']];
// Sad and tired are level-2 words, asked with hot, cold and happy at the skill's top level.
export const FEELINGS = ['garam', 'thanda', 'khush', 'udaas', 'thaka'] as const;
export const SIZES = ['bada', 'chhota'] as const;
export const NUMBER_IDS = ['n1', 'n2', 'n3', 'n4', 'n5', 'n6', 'n7', 'n8', 'n9', 'n10'] as const;
// The animals and food of the three first skills, by their word-list pictures.
export const FIRST_ANIMALS = ['billi', 'kutta', 'gaay', 'haathi', 'bandar', 'machhli', 'ghoda', 'sher'] as const;
export const FIRST_FOOD = ['doodh', 'pani', 'kela', 'seb', 'roti', 'anda', 'chaval', 'aam'] as const;

export const moreAnimalsGenerator = wordSkill({ skillId: 'H-1E4', ids: MORE_ANIMALS, first: 5, wording: WHERE, avoid: BIRDS, exampleSeed: 2204 });
export const moreFoodGenerator = wordSkill({ skillId: 'H-1E5', ids: MORE_FOOD, first: 5, wording: WHERE, exampleSeed: 2205 });
export const bodyGenerator = wordSkill({ skillId: 'H-1E6', ids: BODY, first: 5, second: 7, wording: WHERE, avoid: BODY_CLASHES, exampleSeed: 2206 });
export const thingsGenerator = wordSkill({ skillId: 'H-1E7', ids: THINGS, first: 5, wording: WHERE, exampleSeed: 2207 });
export const peopleGenerator = wordSkill({ skillId: 'H-1E8', ids: PEOPLE, first: 4, wording: WHERE, avoid: CHILDREN, exampleSeed: 2208 });
// "सुनो" is one of the words asked, so the screen says "choose the right picture" and the hint names no action.
export const actionsGenerator = wordSkill({ skillId: 'H-1E9', ids: ACTIONS, first: 6, wording: ALONE, avoid: ACTION_CLASHES, text: CHOOSE, hint: HINT_HAPPENING, exampleSeed: 2209 });

// ---- H-1E10 Do what you hear: commands to act out ----
// The child hears a command and taps its picture. Acting it out is asked for by the explanation and the lesson,
// and is never judged. Level 1: eight commands for the hands, the face and the body; level 2: all with a picture.

export const COMMAND_IDS = ['clap', 'wave', 'hands-up', 'touch-nose', 'touch-ear', 'touch-feet', 'laugh', 'sleep', 'stand', 'look-up', 'look-down', 'turn-round', 'close-eyes', 'open-eyes', 'open-mouth', 'run', 'stop', 'drink-water', 'dance', 'sing', 'wash-hands'] as const;
const COMMAND_CLASHES: Clashes = [['clap', 'hands-up'], ['wave', 'hands-up'], ['close-eyes', 'sleep'], ['open-mouth', 'laugh'], ['open-mouth', 'sing']];
const NOW_YOU = 'अब तुम करो!'; // "Now you do it!"

// A command as a thing to find: its words without the full stop, and its picture.
function commandWord(id: string): EarWord {
  const command = HINDI_COMMANDS.find((each) => each.id === id);
  if (!command) throw new Error(`No command "${id}"`);
  if (command.emoji === null) throw new Error(`The command "${id}" has no picture`);
  return { id, hi: command.hi.replace(/।$/, ''), gloss: command.en, emoji: command.emoji, picture: emojiPicture(command.emoji) };
}

const COMMANDS: readonly EarWord[] = COMMAND_IDS.map(commandWord);
const FIRST_COMMANDS = 8; // how many of them level 1 asks

function commandQuestion(pool: readonly EarWord[], rng: Rng): QuestionDraft {
  const target = rng.pick(pool);
  const others = othersFor(target, pool, rng, COMMAND_CLASHES);
  const said = `${target.hi}।`;
  // A command is not a word of the word list: its id is named as a command's.
  return wordQuestion({ target, others, say: [said], shows: [said, NOW_YOU], english: `It means: ${target.gloss}`, facts: { ask: 'command', said }, text: CHOOSE, hint: HINT_HAPPENING, idFact: 'commandId' }, rng);
}

const commandBeat = (command: EarWord): Beat => ({ ask: `${command.hi}।`, shows: `${command.hi}। ${NOW_YOU}`, picture: spoken(command.picture, `${command.hi}।`) });

export const commandsGenerator = earGenerator({
  skillId: 'H-1E10',
  maxLevel: 2,
  lists: ['hindi/commands'],
  subject: asksWord({ 1: FIRST_COMMANDS, 2: COMMANDS.length }, 'commandId'),
  exampleSeed: 2210,
  generate: (level, rng) => commandQuestion(level === 1 ? COMMANDS.slice(0, FIRST_COMMANDS) : COMMANDS, rng),
  lesson: () => {
    const [a, b, c] = COMMANDS as [EarWord, EarWord, EarWord, ...EarWord[]];
    return beats(commandBeat(a), commandBeat(b), commandBeat(c));
  },
});

// ---- H-1E11 Big, small and how it feels: describing words ----
// Levels: बड़ा or छोटा, one big and one small of the same shape / one of the size asked for among two of the other
// size / गरम, ठंडा, खुश, उदास, थका by their pictures.

const SIZE_SHAPES: readonly ShapeName[] = ['circle', 'square', 'triangle', 'star', 'heart'];
const SIZE_COLOURS = ['red', 'blue', 'green', 'orange', 'purple'] as const;
type SizeId = (typeof SIZES)[number];
const SIZE_MEANS: Record<SizeId, 'big' | 'small'> = { bada: 'big', chhota: 'small' };
const sized = (shape: ShapeName, color: string, size: 'big' | 'small'): Visual => ({ kind: 'shape', shape, color, size: size === 'big' ? 'l' : 's', rotation: 0 });
const HINT_SIZE = line('हर चित्र को देखो। कौन सा अलग है?'); // "Look at each picture. Which one is different?"
const HINT_TWO = line('दोनों चित्रों को ध्यान से देखो।'); // "Look closely at both pictures."

function sizeQuestion(level: Level, rng: Rng): QuestionDraft {
  const id = rng.pick(SIZES);
  const word = hindiWord(id);
  const asked = SIZE_MEANS[id];
  const other = asked === 'big' ? 'small' : 'big';
  const color = rng.pick(SIZE_COLOURS);
  const shapes = rng.shuffle(SIZE_SHAPES);
  const [first, second, third] = shapes as [ShapeName, ShapeName, ShapeName, ...ShapeName[]];
  // Level 1: the same shape twice, big and small. Level 2: three different shapes, only one of the size asked for.
  const shown: { shape: ShapeName; size: 'big' | 'small' }[] = level === 1 ? [{ shape: first, size: asked }, { shape: first, size: other }] : [{ shape: first, size: asked }, { shape: second, size: other }, { shape: third, size: other }];
  const offered = rng.shuffle(shown);
  const right = sized(first, color, asked);
  return {
    type: 'choice',
    mode: 'listen',
    facts: { ask: 'size', word: word.hi, wordId: id, target: word.hi, color, shape: first, ...(level === 1 ? {} : { beside: [second, third].sort() }), options: offered.map((each) => each.size) },
    prompt: { text: LISTEN, speak: [hi(`कौन सा ${word.hi} है?`)] }, // "Which one is big?"
    options: offered.map((each) => sized(each.shape, color, each.size)),
    answerIndex: offered.findIndex((each) => each.size === asked),
    explanation: explained([`यह ${word.hi} है।`], spoken(right, word.hi), `It means ${asked}.`, level === 1 ? HINT_TWO : HINT_SIZE),
  };
}

const FEELING_WORDS = earWords(FEELINGS);

export const describingGenerator = earGenerator({
  skillId: 'H-1E11',
  maxLevel: 3,
  lists: ['hindi/words'],
  // Only the feelings of level 3: बड़ा and छोटा are two words, and held apart they would simply take turns.
  subject: { of: (facts) => (facts.ask === 'word' && typeof facts.wordId === 'string' ? facts.wordId : null), pool: { 3: FEELING_WORDS.length } },
  exampleSeed: 2211,
  generate: (level, rng) => (level === 3 ? findWord(FEELING_WORDS, ALONE, rng) : sizeQuestion(level, rng)),
  lesson: () => {
    const big = hindiWord('bada').hi;
    const small = hindiWord('chhota').hi;
    const one = (word: string, size: 'big' | 'small'): Beat => ({ ask: `कौन सा ${word} है?`, shows: `यह ${word} है।`, picture: spoken(sized('circle', 'blue', size), word) });
    return beats(one(big, 'big'), one(small, 'small'), { ...one(big, 'big'), picture: spoken(sized('star', 'orange', 'big'), big) });
  },
});

// ---- H-1E12 Count what you hear: the numbers one to ten ----
// The child hears a number and taps the group with that many. Level 1: one to five; level 2: one to ten, among
// groups one or two away.

const NUMBERS = NUMBER_IDS.map((id) => hindiWord(id).hi);
const COUNTED = ['🍎', '🍌', '⭐', '🌸', '⚽', '🎈'] as const;
const group = (emoji: string, count: number): Visual => ({ kind: 'emojiGroup', emoji, count, layout: count > 5 ? 'grid5' : 'row' });
// The group with a small count under each thing and its number word as its spoken label, for an explanation.
const counted = (emoji: string, count: number, word: string): Visual => ({ kind: 'emojiGroup', emoji, count, layout: count > 5 ? 'grid5' : 'row', numbered: true, speak: [hi(word)] });
const HINT_COUNT = line('हर चित्र में गिनो।'); // "Count in each picture."

function numberWord(n: number): string {
  const word = NUMBERS[n - 1];
  if (word === undefined) throw new Error(`No number word for ${n}`);
  return word;
}

function countQuestion(level: Level, rng: Rng): QuestionDraft {
  const top = level === 1 ? 5 : 10;
  const n = rng.int(1, top);
  const near = Array.from({ length: top }, (_, i) => i + 1).filter((value) => value !== n && (level === 1 || Math.abs(value - n) <= 2));
  const others = rng.shuffle(near).slice(0, 2);
  const offered = rng.shuffle([n, ...others]);
  const emoji = rng.pick(COUNTED);
  const word = numberWord(n);
  // Counting up to it, said and shown: "एक, दो, तीन।"
  const counting = `${NUMBERS.slice(0, n).join(', ')}।`;
  return {
    type: 'choice',
    mode: 'listen',
    facts: { ask: 'count', n, word, wordId: `n${n}`, target: word, emoji, beside: [...others].sort((a, b) => a - b), options: offered },
    prompt: { text: LISTEN, speak: [hi(`${word}।`)] },
    options: offered.map((count) => group(emoji, count)),
    answerIndex: offered.indexOf(n),
    explanation: explained(n === 1 ? [`${word}।`] : [`${word}।`, counting], counted(emoji, n, word), `It means ${ENGLISH_NUMBERS[n - 1] ?? ''}.`, HINT_COUNT),
  };
}

const ENGLISH_NUMBERS = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'] as const;

export const numbersGenerator = earGenerator({
  skillId: 'H-1E12',
  maxLevel: 2,
  lists: ['hindi/words'],
  subject: asksWord({ 1: 5, 2: NUMBER_IDS.length }),
  exampleSeed: 2212,
  generate: countQuestion,
  lesson: () => {
    const one = (n: number, emoji: string): Beat => ({ ask: `${numberWord(n)}।`, shows: `${NUMBERS.slice(0, n).join(', ')}।`, picture: counted(emoji, n, numberWord(n)) });
    return beats(one(2, '🍎'), one(3, '⭐'), one(4, '⚽'));
  },
});

// ---- H-1E13 Yes or no: "क्या यह बिल्ली है?" ----
// One picture and a question about it; the child taps the tick for हाँ or the cross for नहीं. The two tiles are
// always in the same places. Level 1: the animals and food of the first skills; level 2: every level-1 thing with
// a picture. A wrong name is always of the same kind of thing, and never one the picture could also be called.

const YES: Visual = emojiPicture('✅');
const NO: Visual = emojiPicture('❌');
const KYA_YEH = frame('kya-yeh');
// Each list is one kind of thing: a "no" question names another word of the picture's own list.
const YES_NO_LISTS: readonly (readonly string[])[] = [FIRST_ANIMALS, FIRST_FOOD, MORE_ANIMALS, MORE_FOOD, BODY.slice(0, 7), THINGS];
const YES_NO_CLASHES: Clashes = [...BIRDS, ...BODY_CLASHES];
const HINT_YES_NO = line('चित्र को ध्यान से देखो। फिर से सुनो।'); // "Look closely at the picture. Listen again."

function yesNoQuestion(level: Level, rng: Rng): QuestionDraft {
  const list = earWords(rng.pick(level === 1 ? YES_NO_LISTS.slice(0, 2) : YES_NO_LISTS));
  const shown = rng.pick(list);
  const yes = rng.int(0, 1) === 0;
  const asked = yes ? shown : rng.pick(list.filter((each) => each.id !== shown.id && !clashes(YES_NO_CLASHES, each.id, shown.id)));
  const said = fillFrame(KYA_YEH, { thing: asked.id }).hi;
  return {
    type: 'choice',
    mode: 'listen',
    fixedOrder: true,
    facts: { ask: 'yesNo', shownId: shown.id, askedId: asked.id, wordId: asked.id, target: asked.hi, said, options: ['yes', 'no'] },
    prompt: { text: LISTEN, speak: [hi(said)] },
    stimulus: shown.picture,
    options: [YES, NO],
    answerIndex: yes ? 0 : 1,
    explanation: explained(
      yes ? [`हाँ, यह ${shown.hi} है।`] : [`नहीं, यह ${asked.hi} नहीं है।`, `यह ${shown.hi} है।`],
      spoken(shown.picture, shown.hi),
      yes ? `Yes. The picture is "${shown.gloss}".` : `No. The picture is "${shown.gloss}", not "${asked.gloss}".`,
      HINT_YES_NO,
    ),
  };
}

export const yesNoGenerator = earGenerator({
  skillId: 'H-1E13',
  maxLevel: 2,
  lists: ['hindi/words', 'hindi/frames'],
  // The word asked about: "क्या यह बिल्ली है?" is not asked twice running, whatever picture it is asked of.
  subject: asksWord({ 1: countOf(YES_NO_LISTS.slice(0, 2).flat()), 2: countOf(YES_NO_LISTS.flat()) }),
  exampleSeed: 2213,
  generate: yesNoQuestion,
  lesson: () => {
    const cat = earWord('billi');
    const dog = earWord('kutta');
    const banana = earWord('kela');
    const ask = (word: EarWord): string => fillFrame(KYA_YEH, { thing: word.id }).hi;
    return beats(
      { ask: ask(cat), shows: `हाँ, यह ${cat.hi} है।`, picture: spoken(cat.picture, cat.hi) },
      { ask: ask(cat), shows: `नहीं, यह ${dog.hi} है।`, picture: spoken(dog.picture, dog.hi) },
      { ask: ask(banana), shows: `हाँ, यह ${banana.hi} है।`, picture: spoken(banana.picture, banana.hi) },
    );
  },
});

// ---- H-1E14 Which one is not...? ----
// Three pictures and a kind of thing named in Hindi: "इनमें से कौन सा जानवर नहीं है?" ("Which of these is not an animal?") Two pictures are of that kind; the
// child taps the one that is not. Level 1: animals and colours; level 2: fruit too, asked half the time (it is the
// new kind, and the closest call: a carrot is not a fruit). जानवर and फल are level-2 words, heard here as the name
// of a group.

export interface OddKind {
  id: 'animals' | 'colours' | 'fruit';
  wordId: string; // the word for the kind
  members: readonly string[];
  odd: readonly string[]; // what the odd one may be
  english: string;
}
const COLOUR_IDS = ['laal', 'neela', 'peela', 'hara', 'kala', 'safed'] as const;
export const FRUIT = ['aam', 'kela', 'seb', 'angoor', 'santara'] as const;
// Never a tomato beside the fruit: a grown-up may well call it one.
const NOT_FRUIT = ['roti', 'anda', 'doodh', 'chai', 'mithai', 'chaval', 'daal', 'gajar', 'aaloo'] as const;
export const ODD_KINDS: readonly OddKind[] = [
  { id: 'animals', wordId: 'janvar', members: [...FIRST_ANIMALS, ...MORE_ANIMALS], odd: [...FIRST_FOOD, ...THINGS], english: 'an animal' },
  { id: 'colours', wordId: 'rang', members: COLOUR_IDS, odd: [...FIRST_ANIMALS, ...FIRST_FOOD], english: 'a colour' },
  { id: 'fruit', wordId: 'phal', members: FRUIT, odd: [...NOT_FRUIT, ...FIRST_ANIMALS], english: 'a fruit' },
];

function oddQuestion(level: Level, rng: Rng): QuestionDraft {
  const [animals, colours, fruit] = ODD_KINDS as [OddKind, OddKind, OddKind];
  const kind = rng.pick(level === 1 ? [animals, colours] : [animals, colours, fruit, fruit]);
  const named = hindiWord(kind.wordId).hi;
  const [one, two] = rng.sample(earWords(kind.members), 2) as [EarWord, EarWord];
  const odd = earWord(rng.pick(kind.odd));
  const offered = rng.shuffle([one, two, odd]);
  return {
    type: 'choice',
    mode: 'listen',
    facts: { ask: 'odd', category: kind.id, word: named, wordId: kind.wordId, target: named, odd: odd.id, members: [one.id, two.id].sort(), options: offered.map((each) => each.id) },
    prompt: { text: LISTEN, speak: [hi(`इनमें से कौन सा ${named} नहीं है?`)] },
    options: offered.map((each) => each.picture),
    answerIndex: offered.indexOf(odd),
    explanation: explained([`${odd.hi} ${named} नहीं है।`, `${one.hi} और ${two.hi} ${named} हैं।`], spoken(odd.picture, odd.hi), `"${odd.gloss}" is not ${kind.english}.`, HINT_SIZE),
  };
}

export const oddOneGenerator = earGenerator({
  skillId: 'H-1E14',
  maxLevel: 2,
  lists: ['hindi/words'],
  exampleSeed: 2214,
  generate: oddQuestion,
  lesson: () => {
    const animal = hindiWord('janvar').hi;
    const colour = hindiWord('rang').hi;
    const cat = earWord('billi');
    const roti = earWord('roti');
    const dog = earWord('kutta');
    return beats(
      { ask: `इनमें से कौन सा ${animal} नहीं है?`, shows: `${cat.hi} ${animal} है।`, picture: spoken(cat.picture, cat.hi) },
      { ask: `इनमें से कौन सा ${animal} नहीं है?`, shows: `${roti.hi} ${animal} नहीं है।`, picture: spoken(roti.picture, roti.hi) },
      { ask: `इनमें से कौन सा ${colour} नहीं है?`, shows: `${dog.hi} ${colour} नहीं है।`, picture: spoken(dog.picture, dog.hi) },
    );
  },
});

// ---- H-1E15 First words, all together ----
// Every level-1 word with a picture, asked as in the first skills, with wrong pictures of the same kind of thing.
// Level 1: the animals and food of the first skills; level 2: every list.

const ALL_LISTS: readonly { ids: readonly string[]; avoid: Clashes }[] = [
  { ids: FIRST_ANIMALS, avoid: [] },
  { ids: FIRST_FOOD, avoid: [] },
  { ids: MORE_ANIMALS, avoid: BIRDS },
  { ids: MORE_FOOD, avoid: [] },
  { ids: BODY.slice(0, 7), avoid: BODY_CLASHES },
  { ids: THINGS, avoid: [] },
];

export const allTogetherGenerator = earGenerator({
  skillId: 'H-1E15',
  maxLevel: 2,
  lists: ['hindi/words'],
  subject: asksWord({ 1: countOf(ALL_LISTS.slice(0, 2).flatMap((list) => list.ids)), 2: countOf(ALL_LISTS.flatMap((list) => list.ids)) }),
  exampleSeed: 2215,
  generate: (level, rng) => {
    const list = rng.pick(level === 1 ? ALL_LISTS.slice(0, 2) : ALL_LISTS);
    return findWord(earWords(list.ids), WHERE, rng, { avoid: list.avoid, hint: HINT_LOOK });
  },
  lesson: () => beats(wordBeat(earWord('haathi'), WHERE), wordBeat(earWord('aam'), WHERE), wordBeat(earWord('chaand'), WHERE)),
});

export const EAR1_GENERATORS: readonly SkillGenerator[] = [moreAnimalsGenerator, moreFoodGenerator, bodyGenerator, thingsGenerator, peopleGenerator, actionsGenerator, commandsGenerator, describingGenerator, numbersGenerator, yesNoGenerator, oddOneGenerator, allTogetherGenerator];

// The words each of these skills teaches, for the listening gate (heard.ts): a skill passed by ear passes its words.
// The yes-or-no, odd-one-out and all-together skills teach no words of their own.
export const EAR1_WORD_IDS: Readonly<Record<string, readonly string[]>> = {
  'H-1E4': MORE_ANIMALS,
  'H-1E5': MORE_FOOD,
  'H-1E6': BODY,
  'H-1E7': THINGS,
  'H-1E8': PEOPLE,
  'H-1E9': ACTIONS,
  'H-1E11': [...SIZES, ...FEELINGS],
  'H-1E12': NUMBER_IDS,
};
