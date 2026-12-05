import { CONTRASTS } from '../content/data/hindi/contrasts';
import { sayLine } from '../content/data/hindi/lexicon';
import { hindiWords } from '../engine/lang';
import type { Say } from '../engine/types';
import { HINDI_HINT_EXAMPLE, HINDI_HINT_NUDGE, HINDI_NOT_QUITE, HINDI_PRAISE, MITHU_CHEERS } from './hindiLines';
import type { ContrastKind } from '../content/data/hindi/contrasts';
import { HINDI_WORDS } from '../content/data/hindi/words';
import type { HindiWord } from '../content/data/hindi/words';
import { ANUSVARA, CONSONANTS, FIRST_SET, MATRAS, NUKTA, SPECIAL_CONJUNCTS, VISARGA, VOWELS, canonical, lineWords, withMatra } from '../hindi/text';

// What a parent records (plan section 22: "a parent records the letter sounds, the hard pairs and the core words";
// sentences keep the computer voice). Pure: the same list on every device, so a recording made on one is found on
// every other. Each thing has a stable key the server stores it under:
//
//   hi:letter:<letter>    a letter said the way a Hindi teacher says it ("ka" for क)
//   hi:akshara:<akshara>  a first-set consonant with its long-a sign (का)
//   hi:word:<word>        a word, in its canonical spelling (src/hindi/text.ts)
//   hi:line:<words>       one of Mithu's own lines (hindiLines.ts), its words in canonical spelling, one space
//                         between them and no stops (the owner's choice, Dec 1, 2026: a line the computer voice
//                         cannot say cleanly is recorded by a parent; a recording is played in its place)
//
// The order is the order of use: the first letters, the level 1 words theme by theme, the hard pairs, then the
// level 2 words and the rest of the letters, then Mithu's lines.
//
// Every one of them now has a computer clip, so a parent is asked to record only VOICE_NEEDED (below); a recording
// of anything else on the list is still played in place of the computer voice.

export type RecordingKind = 'letter' | 'akshara' | 'word' | 'line';

export interface RecordingItem {
  key: string;
  kind: RecordingKind;
  hi: string; // shown large, through HindiText
  say: string; // how it is said, in the say scheme: for the grown-up only
  en: string; // what it is or means: for the grown-up only
  group: string; // the heading it belongs under
}

export const letterKey = (letter: string): string => `hi:letter:${canonical(letter)}`;
export const aksharaKey = (akshara: string): string => `hi:akshara:${canonical(akshara)}`;
export const wordKey = (word: string): string => `hi:word:${canonical(word)}`;
// A line by its words, without its stops: "वाह! सही जवाब।" is hi:line:वाह सही जवाब.
export const lineKey = (line: string): string => `hi:line:${lineWords(line)}`;

// How a teacher says each consonant: its sound with a short "a".
const CONSONANT_SAY: Readonly<Record<string, string>> = {
  क: 'ka', ख: 'kha', ग: 'ga', घ: 'gha', ङ: 'nga',
  च: 'cha', छ: 'chha', ज: 'ja', झ: 'jha', ञ: 'nya',
  ट: 'Ta', ठ: 'Tha', ड: 'Da', ढ: 'Dha', ण: 'Na',
  त: 'ta', थ: 'tha', द: 'da', ध: 'dha', न: 'na',
  प: 'pa', फ: 'pha', ब: 'ba', भ: 'bha', म: 'ma',
  य: 'ya', र: 'ra', ल: 'la', व: 'va',
  श: 'sha', ष: 'sha', स: 'sa', ह: 'ha',
};
const VOWEL_SAY: Readonly<Record<string, string>> = { अ: 'a', आ: 'aa', इ: 'i', ई: 'ee', उ: 'u', ऊ: 'oo', ऋ: 'ri', ए: 'e', ऐ: 'ai', ओ: 'o', औ: 'au' };
// क्ष त्र ज्ञ श्र, in the order of SPECIAL_CONJUNCTS.
const CONJUNCT_SAY: readonly string[] = ['ksha', 'tra', 'gya', 'shra'];
// The four dotted letters Sprout writes: ड़ ढ़ ज़ फ़.
const NUKTA_SAY: readonly (readonly [string, string])[] = [['ड', 'Ra'], ['ढ', 'Rha'], ['ज', 'za'], ['फ', 'fa']];

const THEME_NAMES: Readonly<Record<HindiWord['theme'], string>> = {
  family: 'family',
  food: 'food',
  animals: 'animals',
  colours: 'colours',
  body: 'the body',
  home: 'at home',
  outside: 'outside',
  clothes: 'clothes',
  nature: 'nature',
  actions: 'actions',
  describing: 'describing words',
  everyday: 'everyday words',
  question: 'question words',
  numbers: 'numbers',
};
const KIND_NAMES: Readonly<Record<ContrastKind, string>> = {
  length: 'short and long',
  aspiration: 'plain and breathy',
  retroflex: 'teeth and curled back',
  nasal: 'mouth and nose',
  flap: 'the flapped letters',
};

// The long-a sign, the one vowel sign of the first set.
const LONG_A = MATRAS[0]?.matra ?? '';

const letter = (hi: string, say: string, group: string): RecordingItem => ({ key: letterKey(hi), kind: 'letter', hi, say, en: `the letter, said "${say}"`, group });

function firstLetters(): RecordingItem[] {
  const consonants = FIRST_SET.filter((unit) => CONSONANT_SAY[unit] !== undefined);
  return [
    ...consonants.map((hi) => letter(hi, CONSONANT_SAY[hi] ?? '', 'First letters')),
    ...consonants.map((hi): RecordingItem => {
      const say = `${(CONSONANT_SAY[hi] ?? '').slice(0, -1)}aa`;
      const akshara = withMatra(hi, LONG_A);
      return { key: aksharaKey(akshara), kind: 'akshara', hi: akshara, say, en: `${hi} with its long "aa" sign`, group: 'First letters' };
    }),
  ];
}

function otherLetters(): RecordingItem[] {
  const first = new Set(FIRST_SET);
  return [
    ...VOWELS.filter((hi) => VOWEL_SAY[hi] !== undefined).map((hi) => letter(hi, VOWEL_SAY[hi] ?? '', 'Vowels')),
    letter(`अ${ANUSVARA}`, 'an', 'Vowels'),
    letter(`अ${VISARGA}`, 'ah', 'Vowels'),
    ...CONSONANTS.filter((hi) => !first.has(hi)).map((hi) => letter(hi, CONSONANT_SAY[hi] ?? '', 'The other consonants')),
    ...SPECIAL_CONJUNCTS.map((hi, i) => letter(hi, CONJUNCT_SAY[i] ?? '', 'Joined letters')),
    ...NUKTA_SAY.map(([base, say]) => letter(base + NUKTA, say, 'Dotted letters')),
  ];
}

function wordsOf(level: 1 | 2): RecordingItem[] {
  const themes = [...new Set(HINDI_WORDS.map((word) => word.theme))];
  return themes.flatMap((theme) =>
    HINDI_WORDS.filter((word) => word.level === level && word.theme === theme).map((word): RecordingItem => ({ key: wordKey(word.hi), kind: 'word', hi: word.hi, say: word.say, en: word.en, group: `Level ${level} words: ${THEME_NAMES[theme]}` })),
  );
}

function pairWords(): RecordingItem[] {
  return CONTRASTS.flatMap((pair) => [pair.a, pair.b].map((side): RecordingItem => ({ key: wordKey(side.hi), kind: 'word', hi: side.hi, say: side.say, en: side.en, group: `Hard pairs: ${KIND_NAMES[pair.kind]}` })));
}

// Mithu's own lines, with what each means.
const LINE_MEANINGS: readonly (readonly [Say, string])[] = [
  ...HINDI_PRAISE.map((say, i) => [say, ['Well done!', 'Very good!', 'Exactly right!', 'Excellent!', 'Wow! The right answer.'][i] ?? ''] as const),
  ...MITHU_CHEERS.map((say, i) => [say, ['Wow! You heard it right.', "Well done! That's it.", 'Your ears are very sharp!', 'Very good! Keep listening like this.', 'Wow! That was fun.'][i] ?? ''] as const),
  [HINDI_NOT_QUITE, 'Come, let us look again.'],
  [HINDI_HINT_NUDGE, 'Listen to this.'],
  [HINDI_HINT_EXAMPLE, 'Look at another one just like it.'],
];

function mithuLines(): RecordingItem[] {
  return LINE_MEANINGS.map(([say, en]): RecordingItem => {
    const hi = hindiWords(say);
    return { key: lineKey(hi), kind: 'line', hi, say: sayLine(hi), en, group: "Mithu's lines" };
  });
}

function build(): RecordingItem[] {
  const seen = new Set<string>();
  const out: RecordingItem[] = [];
  // A word listed twice (a level 1 word that is also one of a hard pair) is recorded once, where it comes first.
  for (const item of [...firstLetters(), ...wordsOf(1), ...pairWords(), ...wordsOf(2), ...otherLetters(), ...mithuLines()]) {
    if (seen.has(item.key)) continue;
    seen.add(item.key);
    out.push(item);
  }
  return out;
}

// Everything a parent records, most useful first.
export const RECORDING_LIST: readonly RecordingItem[] = build();

const BY_KEY: ReadonlyMap<string, RecordingItem> = new Map(RECORDING_LIST.map((item) => [item.key, item]));

export function recordingItem(key: string): RecordingItem | undefined {
  return BY_KEY.get(key);
}

// How many of the list a family has recorded.
export function recordedCount(recorded: ReadonlySet<string> | ReadonlyMap<string, unknown>): number {
  return RECORDING_LIST.filter((item) => recorded.has(item.key)).length;
}

// The words no computer voice says acceptably, so a parent is asked to record them (the owner's decision, Dec 5,
// 2026: "just ask me for the 2 left and remove the rest"). Every other line has a computer clip (Chatterbox, Kokoro
// or Piper, or the device voice the owner approved). Add a key here when another one turns out badly; each must be
// a key of RECORDING_LIST (tested). A recording covers the word with or without a closing stop.
export const VOICE_NEEDED: readonly string[] = [
  wordKey('मुँह'), // mouth
  wordKey('ऊँट'), // camel
];

// The VOICE_NEEDED things, in that order.
export function voiceNeededItems(): RecordingItem[] {
  return VOICE_NEEDED.flatMap((key) => {
    const item = BY_KEY.get(key);
    return item ? [item] : [];
  });
}

// The VOICE_NEEDED things the family has not recorded yet.
export function voiceNeededLeft(recorded: ReadonlySet<string> | ReadonlyMap<string, unknown>): RecordingItem[] {
  return voiceNeededItems().filter((item) => !recorded.has(item.key));
}
