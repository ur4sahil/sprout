import { hi, showsHindi } from '../../../engine/lang';
import type { Explanation, LessonStep, Say, Visual } from '../../../engine/types';
import { CONSONANTS, MATRAS, aksharas, canonical, parts, withMatra } from '../../../hindi/text';
import type { LetterSet } from '../../data/hindi/decodable';
import { LOOK_ALIKES, SETS, taughtBy } from '../../data/hindi/decodable';
import { HINDI_WORDS, hindiWord } from '../../data/hindi/words';

// What the letters-track generators share (plan section 22). Everything is worked out from one letter set of
// src/content/data/hindi/decodable.ts, so a later set needs only catalogue rows: the letters and signs taught so
// far, the words a child can read with them, the set's lines, and the picture words that start with each letter.
// A child sees Devanagari and pictures only; the one English line is `explanation.english`.

// The long aa sign, the first vowel sign taught. Taken from the list, so no sign stands alone in this file.
export const AA_SIGN: string = MATRAS.find((each) => each.vowel === 'आ')?.matra ?? '';
const SIGNS: readonly string[] = MATRAS.map((each) => each.matra);

// A word with a picture: its id in words.ts, how it is written and its picture.
export interface PictureWord {
  id: string;
  hi: string;
  emoji: string;
  en: string;
}

// A word a child can read with the letters taught so far. `id` is its words.ts id when it has one (the listening
// gate reads it); `emoji` its picture when it has one; `fresh` when it belongs to this very set.
export interface ReadWord {
  hi: string;
  en: string;
  id: string | null;
  emoji: string | null;
  fresh: boolean;
  parts: string[]; // its aksharas, in one spelling
}

export interface SetLine {
  hi: string; // as written, without the full stop at its end
  en: string;
  words: string[];
}

export interface LetterWork {
  set: LetterSet;
  taught: ReadonlySet<string>;
  letters: readonly string[]; // every consonant taught so far, in teaching order
  fresh: readonly string[]; // this set's consonants
  signs: readonly string[]; // every vowel sign taught so far
  freshSigns: readonly string[];
  words: readonly ReadWord[]; // every decodable word so far, this set's last
  lines: readonly SetLine[]; // this set's lines
}

const tidy = (meaning: string): string => (meaning.split(/[;,(]/)[0] ?? meaning).trim();

function readWord(word: LetterSet['words'][number], fresh: boolean): ReadWord {
  const known = word.wordId === undefined ? null : hindiWord(word.wordId);
  return { hi: canonical(word.hi), en: tidy(word.en), id: known?.id ?? null, emoji: known?.emoji ?? null, fresh, parts: aksharas(canonical(word.hi)) };
}

const WORK = new Map<string, LetterWork>();

// Everything the generators need from one letter set and the sets before it.
export function letterWork(setId: string): LetterWork {
  const made = WORK.get(setId);
  if (made) return made;
  const at = SETS.findIndex((each) => each.id === setId);
  const set = SETS[at];
  if (!set) throw new Error(`No letter set "${setId}"`);
  const before = SETS.slice(0, at);
  const units = [...before, set].flatMap((each) => each.teaches);
  const work: LetterWork = {
    set,
    taught: taughtBy(setId),
    letters: units.filter((unit) => CONSONANTS.includes(unit)),
    fresh: set.teaches.filter((unit) => CONSONANTS.includes(unit)),
    signs: units.filter((unit) => SIGNS.includes(unit)),
    freshSigns: set.teaches.filter((unit) => SIGNS.includes(unit)),
    // A sight word is not said as it is spelled, so it is never one to sound out.
    words: [...before.flatMap((each) => each.words.filter((word) => !word.sight).map((word) => readWord(word, false))), ...set.words.filter((word) => !word.sight).map((word) => readWord(word, true))],
    lines: set.lines.map((line) => {
      const bare = line.hi.replace(/[।!?]+$/u, '').trim();
      return { hi: bare, en: line.en, words: bare.split(/[\s,]+/u).filter((word) => word.length > 0) };
    }),
  };
  WORK.set(setId, work);
  return work;
}

// ---- Picture words by the letter they start with ----

// The first akshara of a word and its one consonant, or null when it starts with a vowel, a joined letter or a
// dotted letter: such a word is never a "starts with" picture.
export function startOf(word: string): { akshara: string; letter: string } | null {
  const first = aksharas(canonical(word))[0];
  if (first === undefined) return null;
  const made = parts(first);
  const letter = made.consonants[0];
  if (made.consonants.length !== 1 || letter === undefined || made.nukta || made.halant) return null;
  return { akshara: first, letter };
}

// The picture words a child of this Hindi level knows by ear: nouns and colours with a picture, up to the level.
export function pictureWords(level: number): PictureWord[] {
  return HINDI_WORDS.filter((word) => word.level <= level && word.emoji !== null && (word.kind === 'noun' || word.theme === 'colours')).map((word) => ({ id: word.id, hi: canonical(word.hi), emoji: word.emoji ?? '', en: tidy(word.en) }));
}

// The row a consonant sits in: letters of one row are said in nearly the same place (क ख ग घ), so two words that
// start with letters of one row are never offered against each other in a first-sound question.
const ROW_OF = new Map<string, number>();
[
  ['क', 'ख', 'ग', 'घ', 'ङ'],
  ['च', 'छ', 'ज', 'झ', 'ञ'],
  ['ट', 'ठ', 'ड', 'ढ', 'ण', 'त', 'थ', 'द', 'ध', 'न'],
  ['प', 'फ', 'ब', 'भ', 'म', 'व'],
  ['स', 'श', 'ष'],
  ['र', 'ल'],
  ['य'],
  ['ह'],
].forEach((row, index) => row.forEach((letter) => ROW_OF.set(letter, index)));

export function soundsNear(one: string, two: string): boolean {
  return one === two || (ROW_OF.get(one) !== undefined && ROW_OF.get(one) === ROW_OF.get(two));
}

// ---- Look-alikes ----

export function lookAlike(one: string, two: string): boolean {
  return LOOK_ALIKES.some(([a, b]) => (a === one && b === two) || (a === two && b === one));
}

// The taught letters that look like this one.
export function lookAlikesOf(letter: string, taught: readonly string[]): string[] {
  return taught.filter((other) => lookAlike(letter, other));
}

// ---- How a letter is named in the one English line ----

const ROMAN: Readonly<Record<string, string>> = {
  क: 'ka', ख: 'kha', ग: 'ga', घ: 'gha', ङ: 'nga', च: 'cha', छ: 'chha', ज: 'ja', झ: 'jha', ञ: 'nya',
  ट: 'Ta', ठ: 'Tha', ड: 'Da', ढ: 'Dha', ण: 'Na', त: 'ta', थ: 'tha', द: 'da', ध: 'dha', न: 'na',
  प: 'pa', फ: 'pha', ब: 'ba', भ: 'bha', म: 'ma', य: 'ya', र: 'ra', ल: 'la', व: 'va', श: 'sha', ष: 'sha', स: 'sa', ह: 'ha',
};
const ROMAN_SIGN: Readonly<Record<string, string>> = { आ: 'aa', इ: 'i', ई: 'ee', उ: 'u', ऊ: 'oo', ए: 'e', ऐ: 'ai', ओ: 'o', औ: 'au' };

// 'ka' for क, 'kaa' for का: for the English line only.
export function roman(akshara: string): string {
  const made = parts(akshara);
  const base = ROMAN[made.consonants[0] ?? ''] ?? '';
  if (made.matra === null) return base;
  const vowel = MATRAS.find((each) => each.matra === made.matra)?.vowel ?? '';
  return base.slice(0, -1) + (ROMAN_SIGN[vowel] ?? 'a');
}

// The vowel a sign writes, as a letter: आ for the aa sign. A sign is never written alone in a sentence.
export function vowelOfSign(sign: string): string {
  return MATRAS.find((each) => each.matra === sign)?.vowel ?? '';
}

// ---- Pictures and lines ----

export function letterTile(text: string, size: 'm' | 'l' | 'xl' = 'xl'): Visual {
  return { kind: 'text', value: text, size };
}

// One picture, silent.
export function quiet(emoji: string): Visual {
  return { kind: 'emojiGroup', emoji, count: 1, layout: 'row' };
}

// One picture that says its Hindi word when tapped.
export function named(word: { hi: string; emoji: string }): Visual {
  return { kind: 'emojiGroup', emoji: word.emoji, count: 1, layout: 'row', speak: [hi(word.hi)] };
}

export function rowOf(...children: Visual[]): Visual {
  return { kind: 'row', children };
}

export function say(text: string): Say {
  return [hi(text)];
}

// An explanation whose lines are written and said the same way, in Hindi. `english` is the one English line.
export function tell(lines: readonly string[], hint: string, english: string, visual?: Visual): Explanation {
  return {
    speak: say(lines[0] ?? ''),
    steps: [...lines],
    stepsSay: lines.map((line) => say(line)),
    hint: { text: hint, say: say(hint) },
    english,
    ...(visual ? { visual } : {}),
  };
}

// "क, ब और म": a list as it is said.
export function listed(items: readonly string[]): string {
  if (items.length <= 1) return items.join('');
  return `${items.slice(0, -1).join(', ')} और ${items[items.length - 1] ?? ''}`;
}

// What the screen shows on each kind of question. A listen line never names what is asked for: the voice does.
export const TEXT = {
  listen: 'सुनो और चुनो।', // Listen and choose.
  listenBuild: 'सुनो और बनाओ।', // Listen and make it.
  startsWith: 'किस चित्र का नाम इस अक्षर से शुरू होता है?', // Which picture's name starts with this letter?
  // Whose name starts with this? (No word of its own stands for an akshara a child may be reading, such as का.)
  startsWithThis: 'इससे किसका नाम शुरू होता है?',
  match: 'हर अक्षर को उसके चित्र से मिलाओ।', // Match each letter to its picture.
  trace: 'इस पर उँगली फेरो।', // Run your finger over this.
  readWord: 'शब्द पढ़ो और उसका चित्र चुनो।', // Read the word and choose its picture.
  readLine: 'पढ़ो और सही चित्र चुनो।', // Read, and choose the right picture.
  sameLine: 'पढ़ो और सुनो। क्या यही लिखा है?', // Read and listen. Is this what is written?
  spell: 'चित्र देखो और सही शब्द चुनो।', // Look at the picture and choose the right word.
} as const;

// Each hint in two wordings. A hint must never hold the answer, and a short Hindi word can sit inside a longer one
// (हल inside पहले), so `hintFor` takes the first wording that holds none of the words it must not show.
export const HINTS = {
  // Listen again. Look closely at each letter. / Listen once more. Look at the letters with care.
  letters: ['फिर से सुनो। हर अक्षर को ध्यान से देखो।', 'दोबारा सुनो। अक्षर ध्यान से देखो।'],
  // Touch each picture and hear its name. / Touch a picture to hear its name.
  pictures: ['हर चित्र को छुओ और उसका नाम सुनो।', 'चित्र छूकर उसका नाम सुनो।'],
  // Start at the dot and go along with the arrow.
  trace: ['बिंदु से शुरू करो और तीर के साथ चलो।'],
  // Say it slowly. Which sound comes first? / Say the word bit by bit. Listen to each sound.
  build: ['धीरे धीरे बोलो। पहले कौन सी आवाज़ आती है?', 'शब्द को रुक रुककर बोलो। हर आवाज़ सुनो।'],
  // Say each letter's sound, then read them together. / Read the letters one by one, then together.
  read: ['हर अक्षर की आवाज़ बोलो, फिर मिलाकर पढ़ो।', 'अक्षर एक एक करके पढ़ो, फिर साथ में।'],
  // Read one word at a time. / Touch each word with your finger and read it.
  line: ['एक एक शब्द पढ़ो।', 'हर शब्द को उँगली से छुओ और पढ़ो।'],
  // Read the written words one by one. / Read slowly, one word, then the next.
  written: ['लिखे हुए शब्द एक एक करके पढ़ो।', 'धीरे पढ़ो। एक शब्द, फिर अगला।'],
  // Listen again. Look closely at each word. / Listen once more. Look at the sign with care.
  listenWords: ['फिर से सुनो। हर शब्द को ध्यान से देखो।', 'दोबारा सुनो। मात्रा को ध्यान से देखो।'],
  // Read each word slowly. Where is the long sound? / Read slowly. Where is the sign?
  spell: ['हर शब्द को धीरे धीरे पढ़ो। लंबी आवाज़ कहाँ है?', 'धीरे पढ़ो। मात्रा कहाँ लगी है?'],
  // Say the letter's sound. Then think whose name starts that way. / Read it, then say each picture's name.
  starts: ['अक्षर की आवाज़ बोलो। फिर सोचो, किसका नाम ऐसे शुरू होता है।', 'इसे पढ़ो। फिर हर चित्र को देखकर सोचो।'],
  // First choose the letter, then the sign.
  sign: ['पहले अक्षर चुनो, फिर मात्रा।', 'अक्षर चुनो। फिर मात्रा लगाओ।'],
} as const;

// The first wording of a hint that shows none of `avoid` (the answer, the word to read, the words of a line).
export function hintFor(wordings: readonly string[], avoid: readonly string[]): string {
  return wordings.find((wording) => avoid.every((word) => !showsHindi(wording, word))) ?? wordings[wordings.length - 1] ?? '';
}

// ---- The old four beats, which every generator still carries ----

export function beats(see: { text: string; visual: Visual }, watch: { text: string; visual: Visual }, tryIt: { text: string; visual: Visual; reveal: string; revealVisual: Visual }, remember: { text: string; visual: Visual }): LessonStep[] {
  return [
    { beat: 'see', text: see.text, speak: say(see.text), visual: see.visual },
    { beat: 'watch', text: watch.text, speak: say(watch.text), visual: watch.visual },
    { beat: 'try', text: tryIt.text, speak: say(tryIt.text), visual: tryIt.visual, reveal: { text: tryIt.reveal, speak: say(tryIt.reveal), visual: tryIt.revealVisual } },
    { beat: 'remember', text: remember.text, speak: say(remember.text), visual: remember.visual },
  ];
}

// A letter with its sign, as one akshara.
export function joined(letter: string, sign: string): string {
  return withMatra(letter, sign);
}
