import { hi } from '../../../engine/lang';
import type { Rng } from '../../../engine/rng';
import type { Facts, Level, QuestionDraft, Say, Visual } from '../../../engine/types';
import { contrastsOf } from '../../data/hindi/contrasts';
import type { ContrastPair } from '../../data/hindi/contrasts';
import { NAMES, PLACES, POSSESSIVES, fillFrame, frame, slotOptions } from '../../data/hindi/frames';
import type { Frame } from '../../data/hindi/frames';
import { HINDI_STORIES } from '../../data/hindi/stories';
import type { HindiStory } from '../../data/hindi/stories';
import { hindiWord } from '../../data/hindi/words';
import type { Gender } from '../../data/hindi/words';
import type { SkillGenerator } from '../../generator';
import type { Beat, Clashes, EarWord } from './earParts';
import { HINT_SENTENCE, LISTEN, SHOW_ME, asksWord, beats, clashes, countOf, earGenerator, earWord, earWords, explained, glossOf, spoken, wordQuestion, wordSkill } from './earParts';
import { emojiPicture, line, row } from './parts';

// Hindi level 2, Ear and talk (plan section 22): H-2E1 to H-2E11. Whole sentences now: "I want", "I like", "my",
// colours, question words, long and short vowels, short stories, and the level-2 words of the word list.
// Every sentence with a gap is built by fillFrame (src/content/data/hindi/frames.ts), which gets agreement right.

// ---- Sentences from frames ----

// The words that may fill a frame's `thing` gap and have a picture, at Hindi level 2 or below. "खाना" (food) is
// left out: every food picture is food.
function pictured(frameId: string, slot = 'thing'): EarWord[] {
  return slotOptions(frame(frameId), slot)
    .map((id) => hindiWord(id))
    .filter((word) => word.emoji !== null && word.level <= 2 && word.id !== 'khana')
    .map((word) => earWord(word.id));
}

// Wrong pictures are of the same kind of thing as the right one (food with food, animals with animals, things with
// things) when there are enough of that kind.
const kindOf = (word: EarWord): string => {
  const theme = hindiWord(word.id).theme;
  return theme === 'food' || theme === 'animals' ? theme : 'things';
};
// A balloon, a kite and a doll are toys, so "खिलौना" is never asked beside them. A pen beside a pencil, a lock
// beside a key and a cloud beside rain are too alike.
const ALIKE: Clashes = [['khilauna', 'gudiya'], ['khilauna', 'gubbara'], ['khilauna', 'patang'], ['khilauna', 'gend'], ['kalam', 'pencil'], ['baadal', 'baarish'], ['thali', 'katori'], ['chidiya', 'tota'], ['kapde', 'topi']];

function sameKind(target: EarWord, pool: readonly EarWord[], rng: Rng, count = 2): EarWord[] {
  const fair = pool.filter((each) => each.id !== target.id && each.emoji !== target.emoji && !clashes(ALIKE, each.id, target.id));
  const close = fair.filter((each) => kindOf(each) === kindOf(target));
  return rng.shuffle(close.length >= count ? close : fair).slice(0, count);
}

const filled = (frameId: string, fill: Record<string, string>): { frameId: string; fill: Record<string, string> } => ({ frameId, fill });
const sentenceOf = (made: { frameId: string; fill: Record<string, string> }): string => fillFrame(frame(made.frameId), made.fill).hi;

// One "hear a sentence, tap the thing it names" question. `frames` are the sentences heard, in order; the answer
// fills `slot` of the last one. `extra` is a sentence said after them that is not from a frame.
function frameQuestion(target: EarWord, others: readonly EarWord[], frames: readonly { frameId: string; fill: Record<string, string> }[], english: string, rng: Rng, options: { slot?: string; extra?: string; extraFacts?: Facts; heardAs?: string } = {}): QuestionDraft {
  const sentences = [...frames.map(sentenceOf), ...(options.extra ? [options.extra] : [])];
  return wordQuestion(
    {
      target: options.heardAs ? { ...target, hi: options.heardAs } : target,
      others,
      say: sentences,
      shows: sentences,
      english,
      facts: { ask: 'frame', frames: frames.map((each) => ({ frameId: each.frameId, fill: each.fill })), slot: options.slot ?? 'thing', heard: sentences.join(' '), ...(options.extraFacts ?? {}) },
      hint: HINT_SENTENCE,
    },
    rng,
  );
}

const frameBeat = (word: EarWord, frameId: string, fill: Record<string, string>): Beat => {
  const sentence = sentenceOf(filled(frameId, fill));
  return { ask: sentence, shows: `यह ${word.hi} है।`, picture: spoken(word.picture, word.hi) };
};

// ---- H-2E1 I want: "मुझे पानी चाहिए।" ----
// Levels: मुझे ... चाहिए / the polite मुझे ... दीजिए, sometimes to a grown-up by name / two sentences, one thing not
// wanted and one wanted, and the child taps the one that is wanted.

const WANTED = pictured('chahiye');
const ELDERS = slotOptions(frame('elder-dijiye'), 'elder');

function wantQuestion(level: Level, rng: Rng): QuestionDraft {
  const target = rng.pick(WANTED);
  const others = sameKind(target, WANTED, rng);
  const english = `I want this: ${target.gloss}.`;
  if (level === 1) return frameQuestion(target, others, [filled('chahiye', { thing: target.id })], english, rng);
  if (level === 2) {
    const asked = rng.int(0, 1) === 0 ? filled('dijiye', { thing: target.id }) : filled('elder-dijiye', { elder: rng.pick(ELDERS), thing: target.id });
    return frameQuestion(target, others, [asked], `Please give me this: ${target.gloss}.`, rng);
  }
  // The thing not wanted is one of the pictures.
  const [unwanted] = others as [EarWord, ...EarWord[]];
  return frameQuestion(target, others, [filled('nahin-chahiye', { thing: unwanted.id }), filled('chahiye', { thing: target.id })], `I want this: ${target.gloss}. Not this: ${unwanted.gloss}.`, rng);
}

export const wantGenerator = earGenerator({
  skillId: 'H-2E1',
  maxLevel: 3,
  lists: ['hindi/words', 'hindi/frames'],
  subject: asksWord({ 1: WANTED.length, 2: WANTED.length, 3: WANTED.length }),
  exampleSeed: 2221,
  generate: wantQuestion,
  lesson: () => beats(frameBeat(earWord('pani'), 'chahiye', { thing: 'pani' }), frameBeat(earWord('roti'), 'chahiye', { thing: 'roti' }), frameBeat(earWord('gend'), 'chahiye', { thing: 'gend' })),
});

// ---- H-2E2 I like: "मुझे आम पसंद है।" ----
// Levels: things to eat / everything that can be liked / two sentences, one thing liked and one not liked, and the
// child taps the one that is liked.

const LIKED = pictured('pasand');
const LIKED_FOOD = LIKED.filter((word) => kindOf(word) === 'food');
// "I do not like X." There is no frame for it; the words do not change with the thing named.
export const notLiked = (thing: string): string => `मुझे ${thing} पसंद नहीं है।`;

function likeQuestion(level: Level, rng: Rng): QuestionDraft {
  const pool = level === 1 ? LIKED_FOOD : LIKED;
  const target = rng.pick(pool);
  const others = sameKind(target, pool, rng);
  if (level < 3) return frameQuestion(target, others, [filled('pasand', { thing: target.id })], `I like this: ${target.gloss}.`, rng);
  const [unliked] = others as [EarWord, ...EarWord[]];
  return frameQuestion(target, others, [filled('pasand', { thing: target.id })], `I like this: ${target.gloss}. Not this: ${unliked.gloss}.`, rng, { extra: notLiked(unliked.hi), extraFacts: { notLiked: unliked.id } });
}

export const likeGenerator = earGenerator({
  skillId: 'H-2E2',
  maxLevel: 3,
  lists: ['hindi/words', 'hindi/frames'],
  subject: asksWord({ 1: LIKED_FOOD.length, 2: LIKED.length, 3: LIKED.length }),
  exampleSeed: 2222,
  generate: likeQuestion,
  lesson: () => beats(frameBeat(earWord('aam'), 'pasand', { thing: 'aam' }), frameBeat(earWord('mithai'), 'pasand', { thing: 'mithai' }), frameBeat(earWord('billi'), 'pasand', { thing: 'billi' })),
});

// ---- H-2E4 Mine and yours: "यह मेरी किताब है।" ----
// The word for "my" changes with the thing owned (मेरा घर, मेरी किताब): heard, never explained.
// Levels: मेरा only / मेरा, तुम्हारा, आपका and हमारा.

const OWNED = pictured('mera');
const WHOSE_ENGLISH: Record<string, string> = { mera: 'mine', tumhara: 'yours', aapka: 'yours', hamara: 'ours' };

function mineQuestion(level: Level, rng: Rng): QuestionDraft {
  const target = rng.pick(OWNED);
  const others = sameKind(target, OWNED, rng);
  const whose = level === 1 ? 'mera' : rng.pick(POSSESSIVES).id;
  return frameQuestion(target, others, [filled('mera', { whose, thing: target.id })], `This is ${WHOSE_ENGLISH[whose] ?? 'mine'}: ${target.gloss}.`, rng);
}

export const mineGenerator = earGenerator({
  skillId: 'H-2E4',
  maxLevel: 2,
  lists: ['hindi/words', 'hindi/frames'],
  subject: asksWord({ 1: OWNED.length, 2: OWNED.length }),
  exampleSeed: 2224,
  generate: mineQuestion,
  lesson: () => beats(frameBeat(earWord('ghar'), 'mera', { whose: 'mera', thing: 'ghar' }), frameBeat(earWord('kitaab'), 'mera', { whose: 'mera', thing: 'kitaab' }), frameBeat(earWord('gend'), 'mera', { whose: 'mera', thing: 'gend' })),
});

// ---- H-2E6 What colour is it? "सेब लाल है।" ----
// The colour word changes with the thing (बिल्ली काली है): heard, never explained.
// Levels: tap the thing that was named / tap its colour.

const COLOUR_FRAME: Frame = frame('colour');
const COLOUR_COMBOS = (COLOUR_FRAME.combos ?? []).map((combo) => ({ thing: earWord(combo.thing ?? ''), colour: earWord(combo.colour ?? '') }));
const COLOUR_THINGS = COLOUR_COMBOS.map((combo) => combo.thing);
const COLOUR_WORDS = earWords(slotOptions(COLOUR_FRAME, 'colour'));

function colourQuestion(level: Level, rng: Rng): QuestionDraft {
  const combo = rng.pick(COLOUR_COMBOS);
  const fill = { thing: combo.thing.id, colour: combo.colour.id };
  const english = `The ${combo.thing.gloss} is ${combo.colour.gloss}.`;
  if (level === 1) return frameQuestion(combo.thing, sameKind(combo.thing, COLOUR_THINGS, rng), [filled('colour', fill)], english, rng);
  // The colour is heard in the form its thing asks for (काली after बिल्ली), and that form is what the child listens for.
  const heardAs = sentenceOf(filled('colour', fill)).split(' ')[1] ?? combo.colour.hi;
  const others = rng.shuffle(COLOUR_WORDS.filter((each) => each.id !== combo.colour.id)).slice(0, 2);
  return frameQuestion(combo.colour, others, [filled('colour', fill)], english, rng, { slot: 'colour', heardAs });
}

export const colourOfGenerator = earGenerator({
  skillId: 'H-2E6',
  maxLevel: 2,
  lists: ['hindi/words', 'hindi/frames'],
  // Level 1 asks for the thing, level 2 for its colour.
  subject: asksWord({ 1: countOf(COLOUR_THINGS.map((word) => word.id)), 2: countOf(COLOUR_COMBOS.map((combo) => combo.colour.id)) }),
  exampleSeed: 2226,
  generate: colourQuestion,
  lesson: () => {
    const one = (thing: string, colour: string): Beat => {
      const sentence = sentenceOf(filled('colour', { thing, colour }));
      return { ask: sentence, shows: sentence, picture: spoken(earWord(thing).picture, earWord(thing).hi) };
    };
    return beats(one('seb', 'laal'), one('kela', 'peela'), one('patta', 'hara'));
  },
});

// ---- H-2E9 Who, what, where: कौन, क्या, कहाँ ----
// One short sentence, then a question about it; the answer is a picture.
// Levels: क्या (what someone eats or drinks) / कहाँ (where an animal is) / कौन (who does it), mixed with the others.

const EATEN = ['kela', 'seb', 'aam', 'roti', 'anda', 'gajar', 'mithai', 'angoor', 'santara', 'tamatar', 'chaval', 'daal', 'aaloo'] as const;
const DRUNK = ['doodh', 'pani', 'chai', 'ras'] as const;
// Where each animal may sensibly be. The place is a fixed chunk (PLACES); its picture is the thing named in it.
const PLACE_THING: Readonly<Record<string, string>> = { 'kursi-par': 'kursi', 'palang-par': 'palang', 'ped-par': 'ped', 'ghar-mein': 'ghar', 'gaadi-mein': 'gaadi' };
const FOUND_AT: Readonly<Record<string, readonly string[]>> = {
  billi: ['kursi-par', 'palang-par', 'ped-par', 'ghar-mein', 'gaadi-mein'],
  kutta: ['kursi-par', 'palang-par', 'ghar-mein', 'gaadi-mein'],
  bandar: ['ped-par', 'ghar-mein', 'gaadi-mein'],
  chooha: ['ghar-mein', 'kursi-par'],
  tota: ['ped-par', 'ghar-mein'],
  chidiya: ['ped-par', 'ghar-mein'],
};
// What each animal may sensibly be said to do.
const DOES: Readonly<Record<string, readonly string[]>> = {
  kutta: ['v-so', 'v-daud', 'v-kha', 'v-kood'],
  billi: ['v-so', 'v-daud', 'v-kha', 'v-kood'],
  bandar: ['v-so', 'v-kha', 'v-kood'],
  ghoda: ['v-so', 'v-daud', 'v-kha', 'v-kood'],
  haathi: ['v-so', 'v-kha'],
  khargosh: ['v-so', 'v-daud', 'v-kha', 'v-kood'],
  bhaloo: ['v-so', 'v-kha'],
  chidiya: ['v-so', 'v-kha', 'v-ga'],
  machhli: ['v-tair'],
  bakri: ['v-so', 'v-kha', 'v-kood'],
};
const DOERS = earWords(Object.keys(DOES));
// Every answer the "what" and the "where" questions have.
const ASKED_WHAT: readonly string[] = [...EATEN, ...DRUNK];
const ASKED_WHERE: readonly string[] = Object.values(PLACE_THING);

function habitual(verbId: string, gender: Gender): string {
  const verb = hindiWord(verbId).verb;
  if (!verb) throw new Error(`"${verbId}" is not a verb`);
  return (gender === 'f' ? verb.habitual.f : verb.habitual.m).hi;
}

function askedQuestion(kind: 'kya' | 'kahaan' | 'kaun', target: EarWord, others: readonly EarWord[], statement: string, question: string, rng: Rng): QuestionDraft {
  return wordQuestion({ target, others, say: [statement, question], shows: [statement, `${target.hi}।`], english: `The answer is ${target.gloss}.`, facts: { ask: 'mentioned', question: kind, heard: statement, asked: question }, hint: HINT_SENTENCE }, rng);
}

function whatQuestion(rng: Rng): QuestionDraft {
  const person = rng.pick(NAMES);
  const drinks = rng.int(0, 3) === 0;
  const pool = earWords(drinks ? DRUNK : EATEN);
  const target = rng.pick(pool);
  const verb = habitual(drinks ? 'v-pi' : 'v-kha', person.gender);
  return askedQuestion('kya', target, rng.shuffle(pool.filter((each) => each.id !== target.id)).slice(0, 2), `${person.hi} ${target.hi} ${verb} है।`, `${person.hi} क्या ${verb} है?`, rng);
}

function whereQuestion(rng: Rng): QuestionDraft {
  const animal = earWord(rng.pick(Object.keys(FOUND_AT)));
  const placeId = rng.pick(FOUND_AT[animal.id] ?? []);
  const place = PLACES.find((each) => each.id === placeId);
  if (!place) throw new Error(`No place "${placeId}"`);
  const target = earWord(PLACE_THING[placeId] ?? '');
  const others = rng.shuffle(earWords(Object.values(PLACE_THING)).filter((each) => each.id !== target.id)).slice(0, 2);
  return askedQuestion('kahaan', target, others, `${animal.hi} ${place.hi} है।`, `${animal.hi} कहाँ है?`, rng);
}

function whoQuestion(rng: Rng): QuestionDraft {
  const target = rng.pick(DOERS);
  const verbId = rng.pick(DOES[target.id] ?? []);
  const gender = hindiWord(target.id).gender ?? 'm';
  // "Who?" is asked in the plain form (कौन सोता है?), whoever the answer turns out to be.
  return askedQuestion('kaun', target, rng.shuffle(DOERS.filter((each) => each.id !== target.id)).slice(0, 2), `${target.hi} ${habitual(verbId, gender)} है।`, `कौन ${habitual(verbId, 'm')} है?`, rng);
}

export const questionWordsGenerator = earGenerator({
  skillId: 'H-2E9',
  maxLevel: 3,
  lists: ['hindi/words', 'hindi/frames'],
  // The answer: what is eaten or drunk, the place, who does it.
  subject: asksWord({ 1: countOf(ASKED_WHAT), 2: countOf(ASKED_WHERE), 3: countOf([...ASKED_WHAT, ...ASKED_WHERE, ...Object.keys(DOES)]) }),
  exampleSeed: 2229,
  generate: (level, rng) => {
    if (level === 1) return whatQuestion(rng);
    if (level === 2) return whereQuestion(rng);
    const roll = rng.int(0, 3);
    return roll === 0 ? whatQuestion(rng) : roll === 1 ? whereQuestion(rng) : whoQuestion(rng);
  },
  lesson: () => {
    const eats = habitual('v-kha', 'f');
    const sleeps = habitual('v-so', 'm');
    const apple = earWord('seb');
    const chair = earWord('kursi');
    const dog = earWord('kutta');
    return beats(
      { ask: `मीरा ${apple.hi} ${eats} है। मीरा क्या ${eats} है?`, shows: `${apple.hi}।`, picture: spoken(apple.picture, apple.hi) },
      { ask: `बिल्ली कुर्सी पर है। बिल्ली कहाँ है?`, shows: `${chair.hi} पर।`, picture: spoken(chair.picture, chair.hi) },
      { ask: `${dog.hi} ${sleeps} है। कौन ${sleeps} है?`, shows: `${dog.hi}।`, picture: spoken(dog.picture, dog.hi) },
    );
  },
});

// ---- H-2E10 Same or different? Long and short vowels by ear ----
// Two words are said, one after the other: a pair that differs only in the length of one vowel (कम, काम), or one
// word said twice. The child taps "the same" (two matching shapes) or "different" (two shapes that differ). The two
// tiles are always in the same places. Only one of these pairs has a picture for both words, so the words are
// heard, not shown. Levels: a and aa / every length pair.

const LENGTH_PAIRS = contrastsOf('length');
const SHORT_A = LENGTH_PAIRS.filter((pair) => pair.detail === 'a-aa');
const dot = (shape: 'circle' | 'square', color: string): Visual => ({ kind: 'shape', shape, color, size: 's', rotation: 0 });
export const SAME_TILE: Visual = row(dot('circle', 'blue'), dot('circle', 'blue'));
export const DIFFERENT_TILE: Visual = row(dot('circle', 'blue'), dot('square', 'orange'));
const SAME_OR_NOT = 'एक जैसे या अलग?'; // "The same, or different?"
const HINT_LENGTH = line('दोनों को फिर से सुनो। आवाज़ छोटी है या लंबी?'); // "Listen to both again. Is the sound short or long?"
type Side = 'a' | 'b';

function sameQuestion(pairs: readonly ContrastPair[], rng: Rng): QuestionDraft {
  const pair = rng.pick(pairs);
  const first: Side = rng.pick(['a', 'b']);
  const second: Side = rng.int(0, 1) === 0 ? first : first === 'a' ? 'b' : 'a';
  const same = first === second;
  const [one, two] = [pair[first], pair[second]];
  const heard = `${one.hi}। ${two.hi}।`;
  // In every length pair `b` is the long one.
  const lines = same ? [heard, 'दोनों एक जैसे हैं।'] : [heard, 'ये अलग हैं।', `${pair.b.hi} में आवाज़ लंबी है।`];
  const said: Say = [hi(`${one.hi}।`), hi(`${two.hi}।`), hi(SAME_OR_NOT)];
  return {
    type: 'choice',
    mode: 'listen',
    fixedOrder: true,
    facts: { ask: 'same', pairId: pair.id, first, second, heard: [one.hi, two.hi], target: two.hi, options: ['same', 'different'] },
    prompt: { text: LISTEN, speak: said },
    options: [SAME_TILE, DIFFERENT_TILE],
    answerIndex: same ? 0 : 1,
    explanation: explained(lines, same ? SAME_TILE : DIFFERENT_TILE, same ? `It is one word, said twice: ${glossOf(one.en)}.` : `They are two words: "${glossOf(one.en)}" and "${glossOf(two.en)}".`, HINT_LENGTH),
  };
}

export const sameOrDifferentGenerator = earGenerator({
  skillId: 'H-2E10',
  maxLevel: 2,
  lists: ['hindi/contrasts'],
  exampleSeed: 2230,
  generate: (level, rng) => sameQuestion(level === 1 ? SHORT_A : LENGTH_PAIRS, rng),
  lesson: () => {
    const [pair] = SHORT_A as [ContrastPair, ...ContrastPair[]];
    return beats(
      { ask: `${pair.a.hi}। ${pair.a.hi}।`, shows: 'दोनों एक जैसे हैं।', picture: SAME_TILE },
      { ask: `${pair.a.hi}। ${pair.b.hi}।`, shows: 'ये अलग हैं।', picture: DIFFERENT_TILE },
      { ask: `${pair.b.hi}। ${pair.b.hi}।`, shows: 'दोनों एक जैसे हैं।', picture: SAME_TILE },
    );
  },
});

// ---- H-2E11 Listen to a story ----
// A very short story is said, sentence by sentence, then one question about it; the answer is a picture. The first
// picture of the story is shown while it is told. Levels: the first three stories (the two level-1 stories and the
// first level-2 one: two stories give too few questions for a printed sheet) / all five stories of levels 1 and 2.

const STORIES = HINDI_STORIES.filter((story) => story.level <= 2);
const storiesAt = (level: Level): HindiStory[] => (level === 1 ? STORIES.slice(0, 3) : STORIES);
const wordsIn = (text: string): string[] => text.split(/[\s,।?!]+/).filter((word) => word.length > 0);

// The sentence of the story that answers the question: one that names the answer, and shares the most words with
// the question.
export function answeringSentence(story: HindiStory, question: 0 | 1): string {
  const asked = story.questions[question];
  const answer = asked.options[asked.right].hi;
  const askedWords = new Set(wordsIn(asked.hi));
  const naming = story.sentences.filter((sentence) => wordsIn(sentence.hi).includes(answer));
  const best = [...naming].sort((a, b) => wordsIn(b.hi).filter((word) => askedWords.has(word)).length - wordsIn(a.hi).filter((word) => askedWords.has(word)).length)[0];
  if (!best) throw new Error(`The story "${story.id}" never names the answer to question ${question + 1}`);
  return best.hi;
}

function storyQuestion(level: Level, rng: Rng): QuestionDraft {
  const story = rng.pick(storiesAt(level));
  const which: 0 | 1 = rng.pick([0, 1]);
  const asked = story.questions[which];
  const target = earWord(asked.options[asked.right].wordId);
  const others = asked.options.filter((_, i) => i !== asked.right).map((option) => earWord(option.wordId));
  const first = story.sentences[0];
  const draft = wordQuestion(
    {
      target,
      others,
      say: [...story.sentences.map((sentence) => sentence.hi), asked.hi],
      shows: [answeringSentence(story, which), `${target.hi}।`],
      english: `${asked.en} ${target.gloss.charAt(0).toUpperCase()}${target.gloss.slice(1)}.`,
      facts: { ask: 'story', storyId: story.id, question: which },
      hint: HINT_SENTENCE,
    },
    rng,
  );
  return first ? { ...draft, stimulus: emojiPicture(first.emoji) } : draft;
}

export const storiesGenerator = earGenerator({
  skillId: 'H-2E11',
  maxLevel: 2,
  pool: { 1: 6 },
  lists: ['hindi/stories', 'hindi/words'],
  exampleSeed: 2231,
  generate: storyQuestion,
  lesson: () => {
    const [story] = HINDI_STORIES as [HindiStory, ...HindiStory[]];
    const milk = earWord('doodh');
    const chair = earWord('kursi');
    const [first] = story.sentences as [HindiStory['sentences'][number], ...HindiStory['sentences']];
    return beats(
      { ask: first.hi, shows: first.hi, picture: spoken(emojiPicture(first.emoji), story.title.hi) },
      { ask: story.questions[0].hi, shows: answeringSentence(story, 0), picture: spoken(milk.picture, milk.hi) },
      { ask: story.questions[1].hi, shows: answeringSentence(story, 1), picture: spoken(chair.picture, chair.hi) },
    );
  },
});

// ---- The level-2 words of the word list, asked with "दिखाओ" ("show me") ----

export const HOME_THINGS = ['darvaza', 'khidki', 'kursi', 'palang', 'ghadi', 'chaabi', 'batti', 'thali', 'cup', 'chammach', 'sabun', 'tala', 'katori', 'kalam', 'pencil', 'phone', 'khilauna', 'gudiya', 'gubbara', 'patang', 'chhata', 'dibba'] as const;
export const OUTDOORS = ['joota', 'topi', 'school', 'bas', 'cycle', 'baadal', 'kapde', 'railgadi', 'park', 'baarish', 'patta', 'aag', 'raat'] as const;
export const ANIMALS_2 = ['saanp', 'mendhak', 'murga', 'battakh', 'oont', 'baagh', 'hiran', 'ulloo', 'kachhua', 'cheenti', 'gadha', 'kabootar'] as const;
// A horse beside a donkey, and a duck or a pigeon beside a rooster, are told apart; no clash is needed there.
export const FOOD_2 = ['tarbooj', 'neemboo', 'biskut', 'ras', 'pyaaz', 'namak', 'makkhan'] as const;

export const homeThingsGenerator = wordSkill({ skillId: 'H-2E3', ids: HOME_THINGS, first: 8, second: 14, wording: SHOW_ME, avoid: ALIKE, exampleSeed: 2223 });
export const outdoorsGenerator = wordSkill({ skillId: 'H-2E5', ids: OUTDOORS, first: 6, wording: SHOW_ME, avoid: ALIKE, exampleSeed: 2225 });
export const animals2Generator = wordSkill({ skillId: 'H-2E7', ids: ANIMALS_2, first: 6, wording: SHOW_ME, exampleSeed: 2227 });
export const food2Generator = wordSkill({ skillId: 'H-2E8', ids: FOOD_2, first: 4, wording: SHOW_ME, exampleSeed: 2228 });

export const EAR2_GENERATORS: readonly SkillGenerator[] = [wantGenerator, likeGenerator, homeThingsGenerator, mineGenerator, outdoorsGenerator, colourOfGenerator, animals2Generator, food2Generator, questionWordsGenerator, sameOrDifferentGenerator, storiesGenerator];

// The words each of these skills teaches, for the listening gate (heard.ts). The sentence skills teach the words
// their sentences name; the rest are counted answer by answer.
export const EAR2_WORD_IDS: Readonly<Record<string, readonly string[]>> = {
  'H-2E1': WANTED.map((word) => word.id),
  'H-2E2': LIKED.map((word) => word.id),
  'H-2E3': HOME_THINGS,
  'H-2E4': OWNED.map((word) => word.id),
  'H-2E5': OUTDOORS,
  'H-2E7': ANIMALS_2,
  'H-2E8': FOOD_2,
};
