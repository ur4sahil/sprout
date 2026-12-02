// The Hindi text layer (plan section 22). Pure functions: no React, no storage, no randomness.
//
// Hindi is written in aksharas (orthographic syllables): a consonant, or a cluster of consonants joined by
// halants, with at most one vowel sign and its nasal marks; or a vowel standing alone with its marks. An akshara
// is the smallest piece of Hindi text the app may ever draw, style, or put on a tile by itself: the shaper joins
// and reorders everything inside it (कि is stored क + U+093F and drawn U+093F first; र् + म is drawn as a hook on म).
//
// Everything here works by Unicode code point. It does not use Intl.Segmenter, whose answer for conjuncts
// depends on the iPad's system version.

export const HALANT = '\u094D';
export const NUKTA = '\u093C';
export const ANUSVARA = '\u0902'; // U+0902
export const CHANDRABINDU = '\u0901'; // U+0901
export const VISARGA = '\u0903'; // U+0903
const ZWNJ = '\u200C';
const ZWJ = '\u200D';

// ---------------------------------------------------------------------------------------------------------
// The letters

export type Place = 'velar' | 'palatal' | 'retroflex' | 'dental' | 'labial' | 'semivowel' | 'sibilant';

// The consonants in varnamala order, a row for each place of articulation. In the first five rows the columns
// are: plain, breathy, voiced, voiced breathy, nasal.
export const CONSONANT_ROWS: readonly { place: Place; letters: readonly string[] }[] = [
  { place: 'velar', letters: ['क', 'ख', 'ग', 'घ', 'ङ'] },
  { place: 'palatal', letters: ['च', 'छ', 'ज', 'झ', 'ञ'] },
  { place: 'retroflex', letters: ['ट', 'ठ', 'ड', 'ढ', 'ण'] },
  { place: 'dental', letters: ['त', 'थ', 'द', 'ध', 'न'] },
  { place: 'labial', letters: ['प', 'फ', 'ब', 'भ', 'म'] },
  { place: 'semivowel', letters: ['य', 'र', 'ल', 'व'] },
  { place: 'sibilant', letters: ['श', 'ष', 'स', 'ह'] },
];

export const CONSONANTS: readonly string[] = CONSONANT_ROWS.flatMap((row) => row.letters);

// The letters with a dot below, always spelled consonant + nukta (the form Unicode recommends).
export const NUKTA_LETTERS: readonly string[] = ['क', 'ख', 'ग', 'ज', 'ड', 'ढ', 'फ'].map((letter) => letter + NUKTA);

// The four joined letters taught as letters of their own.
export const SPECIAL_CONJUNCTS: readonly string[] = [`क${HALANT}ष`, `त${HALANT}र`, `ज${HALANT}ञ`, `श${HALANT}र`];

// The vowels standing alone, in order. ऑ is the vowel of borrowed words (डॉक्टर).
export const VOWELS: readonly string[] = ['अ', 'आ', 'इ', 'ई', 'उ', 'ऊ', 'ऋ', 'ए', 'ऐ', 'ओ', 'औ', 'ऑ'];

// Each vowel sign with the vowel it writes. अ has no sign: a bare consonant already says it.
export const MATRAS: readonly { matra: string; vowel: string }[] = [
  { matra: 'ा', vowel: 'आ' },
  { matra: 'ि', vowel: 'इ' },
  { matra: 'ी', vowel: 'ई' },
  { matra: 'ु', vowel: 'उ' },
  { matra: 'ू', vowel: 'ऊ' },
  { matra: 'ृ', vowel: 'ऋ' },
  { matra: 'े', vowel: 'ए' },
  { matra: 'ै', vowel: 'ऐ' },
  { matra: 'ो', vowel: 'ओ' },
  { matra: 'ौ', vowel: 'औ' },
  { matra: 'ॉ', vowel: 'ऑ' },
];

// What follows the consonant in each of the twelve barakhadi forms: क का कि की कु कू के कै को कौ कं कः.
export const BARAKHADI_SIGNS: readonly string[] = ['', 'ा', 'ि', 'ी', 'ु', 'ू', 'े', 'ै', 'ो', 'ौ', ANUSVARA, VISARGA];

// The first letters taught (plan section 22, level 2): seven consonants and one vowel sign.
export const FIRST_SET: readonly string[] = ['क', 'ब', 'स', 'म', 'प', 'न', 'ल', 'ा'];

// Letters a child mixes up by shape. Taught apart, then reviewed together.
export const LOOK_ALIKES: readonly (readonly string[])[] = [
  ['घ', 'ध'],
  ['ब', 'व'],
  ['थ', 'य'],
  ['भ', 'म'],
  ['प', 'ष'],
  ['म', 'स'],
  ['ड', 'ङ'],
  ['ट', 'ठ'],
  ['द', 'ढ'],
  ['उ', 'ऊ'],
  ['ए', 'ऐ'],
];

// ---------------------------------------------------------------------------------------------------------
// What each code point is

const code = (ch: string): number => ch.codePointAt(0) ?? 0;

function isConsonant(ch: string | undefined): boolean {
  if (ch === undefined) return false;
  const c = code(ch);
  return (c >= 0x0915 && c <= 0x0939) || (c >= 0x0958 && c <= 0x095f) || (c >= 0x0978 && c <= 0x097f);
}

function isVowel(ch: string | undefined): boolean {
  if (ch === undefined) return false;
  const c = code(ch);
  return (c >= 0x0904 && c <= 0x0914) || c === 0x0960 || c === 0x0961 || (c >= 0x0972 && c <= 0x0977);
}

function isMatra(ch: string | undefined): boolean {
  if (ch === undefined) return false;
  const c = code(ch);
  return c === 0x093a || c === 0x093b || (c >= 0x093e && c <= 0x094c) || c === 0x094e || c === 0x094f || (c >= 0x0955 && c <= 0x0957) || c === 0x0962 || c === 0x0963;
}

// Chandrabindu, anusvara, visarga, and the Vedic accents, which sit on a finished syllable.
function isMark(ch: string | undefined): boolean {
  if (ch === undefined) return false;
  const c = code(ch);
  return (c >= 0x0900 && c <= 0x0903) || (c >= 0x0951 && c <= 0x0954);
}

const isJoiner = (ch: string | undefined): boolean => ch === ZWJ || ch === ZWNJ;

// Anything that cannot start a syllable: it belongs to the letter before it.
const isCombining = (ch: string | undefined): boolean => isMatra(ch) || isMark(ch) || ch === NUKTA || ch === HALANT || isJoiner(ch);

// True when the text holds at least one Devanagari character.
export function hasHindi(text: string): boolean {
  return /[\u0900-\u097F]/.test(text);
}

// ---------------------------------------------------------------------------------------------------------
// Splitting

// Split text into aksharas. Joining the result gives the text back unchanged, whatever its spelling.
// A space, a digit, a danda or any other character is a piece of its own.
//
//   consonant nukta? (halant joiner? consonant nukta?)*  then  halant joiner?  |  matra* mark*
//   vowel matra* mark*
export function aksharas(text: string): string[] {
  const chars = Array.from(text);
  const out: string[] = [];
  let i = 0;
  while (i < chars.length) {
    let j = i + 1;
    if (isConsonant(chars[i])) {
      if (chars[j] === NUKTA) j += 1;
      let closed = false; // ends in a halant that joins nothing: the cluster is over
      while (chars[j] === HALANT) {
        let k = j + 1;
        if (isJoiner(chars[k])) k += 1;
        if (isConsonant(chars[k])) {
          j = k + 1;
          if (chars[j] === NUKTA) j += 1;
        } else {
          j = k;
          closed = true;
        }
      }
      if (!closed) {
        while (isMatra(chars[j]) || chars[j] === NUKTA) j += 1;
        while (isMark(chars[j])) j += 1;
      }
    } else if (isVowel(chars[i])) {
      while (isMatra(chars[j])) j += 1;
      while (isMark(chars[j])) j += 1;
    } else if (isCombining(chars[i])) {
      // A sign with no letter before it (a matra shown by itself on a tile): keep the run together.
      while (isCombining(chars[j])) j += 1;
    }
    out.push(chars.slice(i, j).join(''));
    i = j;
  }
  return out;
}

export interface AksharaParts {
  // The consonants in order, each as the letter a child is taught: with its nukta when it has one (ज़).
  consonants: string[];
  // The same consonants without any nukta.
  bases: string[];
  // True when any consonant carries a nukta.
  nukta: boolean;
  // A vowel standing alone (आ), or null.
  vowel: string | null;
  // The vowel sign (U+093E), or null for the unwritten अ.
  matra: string | null;
  // Anusvara or chandrabindu, or null.
  nasal: string | null;
  visarga: boolean;
  // True when the akshara ends in a halant: its last consonant has no vowel (the न् of महान्).
  halant: boolean;
}

// What one akshara is made of. Read from its canonical spelling.
export function parts(akshara: string): AksharaParts {
  const chars = Array.from(canonical(akshara));
  const result: AksharaParts = { consonants: [], bases: [], nukta: false, vowel: null, matra: null, nasal: null, visarga: false, halant: false };
  for (let i = 0; i < chars.length; i += 1) {
    const ch = chars[i] as string;
    if (isConsonant(ch)) {
      const dotted = chars[i + 1] === NUKTA;
      result.bases.push(ch);
      result.consonants.push(dotted ? ch + NUKTA : ch);
      if (dotted) result.nukta = true;
    } else if (isVowel(ch)) result.vowel = ch;
    else if (isMatra(ch)) result.matra = ch;
    else if (ch === ANUSVARA || ch === CHANDRABINDU) result.nasal = ch;
    else if (ch === VISARGA) result.visarga = true;
  }
  result.halant = chars[chars.length - 1] === HALANT;
  return result;
}

// ---------------------------------------------------------------------------------------------------------
// One spelling

// The eight letters Unicode also encodes whole. NFC already splits them; the list is here so the rule does not
// rest on that alone.
const WHOLE_NUKTA: Readonly<Record<string, string>> = {
  '\u0958': 'क' + NUKTA,
  '\u0959': 'ख' + NUKTA,
  '\u095A': 'ग' + NUKTA,
  '\u095B': 'ज' + NUKTA,
  '\u095C': 'ड' + NUKTA,
  '\u095D': 'ढ' + NUKTA,
  '\u095E': 'फ' + NUKTA,
  '\u095F': 'य' + NUKTA,
};

// Vowels and vowel signs typed in two pieces that look the same as one (Unicode's "do not use" table).
const SPLIT_VOWELS: readonly (readonly [string, string])[] = [
  ['अ\u093E', 'आ'],
  ['अ\u0949', 'ऑ'],
  ['अ\u094B', 'ओ'],
  ['अ\u094C', 'औ'],
  ['आ\u0945', 'ऑ'],
  ['आ\u0947', 'ओ'],
  ['आ\u0948', 'औ'],
  ['ए\u0945', 'ऍ'],
  ['ए\u0947', 'ऐ'],
  ['उ\u0941', 'ऊ'],
  ['\u093E\u0945', 'ॉ'],
  ['\u093E\u0947', 'ो'],
  ['\u093E\u0948', 'ौ'],
  ['\u0947\u0947', 'ै'],
];

const MATRA_RUN = '[\\u093A\\u093B\\u093E-\\u094C\\u094E\\u094F\\u0955-\\u0957\\u0962\\u0963]+';
const NUKTA_AFTER_MATRA = new RegExp(`(${MATRA_RUN})${NUKTA}`, 'g');
const MARK_BEFORE_MATRA = new RegExp(`([\\u0901-\\u0903]+)(${MATRA_RUN})`, 'g');
const VISARGA_BEFORE_NASAL = /\u0903([\u0901\u0902])/g;

const splitNukta = (text: string): string => text.normalize('NFC').replace(/[\u0958-\u095F]/g, (ch) => WHOLE_NUKTA[ch] ?? ch);

// The one spelling used to compare Hindi text. Two strings that look the same on screen but are stored
// differently come out equal: nukta letters stored whole or as letter + nukta, vowels typed in two pieces,
// invisible joiners, and signs typed in the wrong order. It never changes what a reader sees.
export function canonical(text: string): string {
  let s = splitNukta(text.replace(/[\u200C\u200D]/g, ''));
  // A nukta belongs straight after its consonant, and nasal marks after the vowel sign.
  s = splitNukta(s.replace(NUKTA_AFTER_MATRA, `${NUKTA}$1`));
  s = s.replace(MARK_BEFORE_MATRA, '$2$1');
  for (let before = ''; before !== s; ) {
    before = s;
    for (const [split, whole] of SPLIT_VOWELS) s = s.split(split).join(whole);
  }
  return s.replace(VISARGA_BEFORE_NASAL, `$1${VISARGA}`);
}

// A nasal before a stop of its own row may be written as a half letter or as an anusvara (हिन्दी, हिंदी).
// Never before another nasal: अन्न and सम्मान have one spelling.
const HALF_NASALS: readonly RegExp[] = [
  new RegExp(`ङ${HALANT}(?=[कखगघ])`, 'g'),
  new RegExp(`ञ${HALANT}(?=[चछजझ])`, 'g'),
  new RegExp(`ण${HALANT}(?=[टठडढ])`, 'g'),
  new RegExp(`न${HALANT}(?=[तथदध])`, 'g'),
  new RegExp(`म${HALANT}(?=[पफबभ])`, 'g'),
];

function loose(text: string): string {
  let s = canonical(text).split(CHANDRABINDU).join(ANUSVARA);
  for (const half of HALF_NASALS) s = s.replace(half, ANUSVARA);
  return s;
}

// True when two spellings are the same word for marking an answer: the same canonical spelling, or one that
// differs only by the standard variants, chandrabindu for anusvara (माँ, मां) and an anusvara for a half nasal.
export function sameWord(a: string, b: string): boolean {
  return loose(a) === loose(b);
}

// ---------------------------------------------------------------------------------------------------------
// What a word needs

// The teachable units a word needs, in the order they first appear, each once:
// - each consonant (a nukta letter is its own unit: ज़ needs ज़, not ज);
// - each vowel sign, and each vowel standing alone;
// - anusvara, chandrabindu, visarga, and a halant that shows;
// - each joined pair, written first + halant + second (क्ष, र्म), beside its two consonants;
// - any other character that is not a space or punctuation (a digit, an English letter), as itself.
// Units are in canonical spelling.
export function lettersIn(text: string): string[] {
  const units = new Set<string>();
  for (const akshara of aksharas(canonical(text))) {
    if (!hasHindi(akshara)) {
      if (!/^[\s\p{P}]*$/u.test(akshara)) units.add(akshara);
      continue;
    }
    if (/^[।॥]$/.test(akshara)) continue; // danda
    const p = parts(akshara);
    if (p.consonants.length === 0 && p.vowel === null && p.matra === null && p.nasal === null && !p.visarga && !p.halant) {
      units.add(akshara); // a Hindi digit or sign
      continue;
    }
    p.consonants.forEach((consonant, index) => {
      units.add(consonant);
      const next = p.consonants[index + 1];
      if (next !== undefined) units.add(consonant + HALANT + next);
    });
    if (p.vowel !== null) units.add(p.vowel);
    if (p.matra !== null) units.add(p.matra);
    if (p.nasal !== null) units.add(p.nasal);
    if (p.visarga) units.add(VISARGA);
    if (p.halant) units.add(HALANT);
  }
  return [...units];
}

export interface Decodable {
  ok: boolean;
  // The units the text needs that have not been taught, in the order they appear. Empty when ok.
  missing: string[];
}

// The decodability oracle (plan section 22): can a child who has learned `taught` read every word of `text`?
// `taught` holds units as `lettersIn` names them; a joined pair must be taught as a pair.
export function decodable(text: string, taught: Iterable<string>): Decodable {
  const known = new Set(Array.from(taught, canonical));
  const missing = lettersIn(text).filter((unit) => !known.has(unit));
  return { ok: missing.length === 0, missing };
}

// ---------------------------------------------------------------------------------------------------------
// Vowel signs

const SIGN_OF_VOWEL = new Map(MATRAS.map(({ matra, vowel }) => [vowel, matra]));
const VOWEL_OF_SIGN = new Map(MATRAS.map(({ matra, vowel }) => [matra, vowel]));

// The vowel sign an akshara carries: U+0940 for की and for ई, and '' for क and अ, whose vowel is not written.
export function matraOf(akshara: string): string {
  const p = parts(akshara);
  if (p.matra !== null) return p.matra;
  return p.vowel === null ? '' : (SIGN_OF_VOWEL.get(p.vowel) ?? '');
}

// The vowel a sign writes (U+093E gives आ), and अ for no sign.
export function vowelOf(matra: string): string {
  return matra === '' ? 'अ' : (VOWEL_OF_SIGN.get(canonical(matra)) ?? '');
}

const TRAILING_SIGNS = new RegExp(`(?:${MATRA_RUN}|[\\u0901-\\u0903${HALANT}])+$`);

// A consonant (or a joined cluster) with a vowel sign: क + U+093F gives कि, as one string for the shaper to draw.
// Any sign the consonant already carries is replaced. '' gives the bare consonant. The sign may also be an
// anusvara or a visarga, for the last two barakhadi forms.
export function withMatra(consonant: string, matra: string): string {
  return canonical(canonical(consonant).replace(TRAILING_SIGNS, '') + matra);
}

// The twelve forms of a consonant: क का कि की कु कू के कै को कौ कं कः.
export function barakhadi(consonant: string): string[] {
  return BARAKHADI_SIGNS.map((sign) => withMatra(consonant, sign));
}

// A line of speech by its words alone, for naming it: its stops taken out, one space between words, each word in
// canonical spelling ("वाह! सही जवाब।" gives "वाह सही जवाब").
export function lineWords(line: string): string {
  return canonical(line.replace(/[,.!?\u0964\u0965-]+/g, ' ').replace(/\s+/g, ' ').trim());
}
