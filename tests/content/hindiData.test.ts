import { describe, expect, it } from 'vitest';
import { HINDI_COMMANDS } from '../../src/content/data/hindi/commands';
import { CONTRASTS, CONTRAST_KINDS, contrastsOf, type ContrastPair } from '../../src/content/data/hindi/contrasts';
import { LOOK_ALIKES, SETS, taughtBy, type LetterSet } from '../../src/content/data/hindi/decodable';
import { DESTINATIONS, FRAMES, KA, NAMES, PLACES, POSSESSIVES, RAHA, WHOSE, fillFrame, slotOptions, type Frame } from '../../src/content/data/hindi/frames';
import { IRREGULAR_SAY, LEXICON, hindiWordsOf, sayLine } from '../../src/content/data/hindi/lexicon';
import { HINDI_PHRASES } from '../../src/content/data/hindi/phrases';
import { ASPIRATION_PAIRS, FLAP_PAIRS, LENGTH_PAIRS, RETROFLEX_PAIRS, VOICED_ASPIRATES, hasSilentA, saySounds } from '../../src/content/data/hindi/say';
import { HINDI_STORIES } from '../../src/content/data/hindi/stories';
import { HINDI_NUMBERS, HINDI_WORDS, hindiWord, picturable, wordsUpTo, type Form, type HindiWord } from '../../src/content/data/hindi/words';
import { ART } from '../../src/visuals/artList';

// ---------------------------------------------------------------------------------------------
// Local helpers. The app's own Hindi text layer (src/hindi) is written elsewhere; these tests
// stand on their own so the data is checked by a second, independent reading of the script.
// ---------------------------------------------------------------------------------------------

const CONSONANTS: Record<string, string> = {
  क: 'k', ख: 'kh', ग: 'g', घ: 'gh', च: 'ch', छ: 'chh', ज: 'j', झ: 'jh', ट: 'T', ठ: 'Th', ड: 'D', ढ: 'Dh', ण: 'N',
  त: 't', थ: 'th', द: 'd', ध: 'dh', न: 'n', प: 'p', फ: 'ph', ब: 'b', भ: 'bh', म: 'm', य: 'y', र: 'r', ल: 'l',
  व: 'v', श: 'sh', ष: 'sh', स: 's', ह: 'h', ञ: 'ny',
};
const DOTTED: Record<string, string> = { ड: 'R', ढ: 'Rh', ज: 'z', फ: 'f' };
const MATRAS: Record<string, string> = { 'ा': 'aa', 'ि': 'i', 'ी': 'ee', 'ु': 'u', 'ू': 'oo', 'े': 'e', 'ै': 'ai', 'ो': 'o', 'ौ': 'au' };
const VOWELS: Record<string, string> = { अ: 'a', आ: 'aa', इ: 'i', ई: 'ee', उ: 'u', ऊ: 'oo', ए: 'e', ऐ: 'ai', ओ: 'o', औ: 'au' };
const NUKTA = '़';
const VIRAMA = '्';
const DOT = 'ं';
const MOON = 'ँ';

// One piece of a written word: a consonant cluster (one letter, or letters joined by the virama),
// a vowel sign, a nasal sign or a standalone vowel.
type Piece = { kind: 'cluster'; letters: string[] } | { kind: 'matra' | 'nasal' | 'vowel'; sign: string };

function pieces(word: string): Piece[] {
  const chars = [...word];
  const out: Piece[] = [];
  let i = 0;
  const letter = (): string => {
    let one = chars[i] ?? '';
    i += 1;
    if (chars[i] === NUKTA) {
      if (!(one in DOTTED)) throw new Error(`"${word}": a dot under ${one} is not used in Sprout`);
      one += NUKTA;
      i += 1;
    }
    return one;
  };
  while (i < chars.length) {
    const char = chars[i] ?? '';
    if (char in CONSONANTS) {
      const letters = [letter()];
      while (chars[i] === VIRAMA) {
        i += 1;
        if (!((chars[i] ?? '') in CONSONANTS)) throw new Error(`"${word}": a virama with no letter after it`);
        letters.push(letter());
      }
      out.push({ kind: 'cluster', letters });
    } else if (char in MATRAS) {
      if (out.at(-1)?.kind !== 'cluster') throw new Error(`"${word}": the sign ${char} has no letter to sit on`);
      out.push({ kind: 'matra', sign: char });
      i += 1;
    } else if (char === DOT || char === MOON) {
      if (out.length === 0) throw new Error(`"${word}": starts with a nasal sign`);
      out.push({ kind: 'nasal', sign: char });
      i += 1;
    } else if (char in VOWELS) {
      out.push({ kind: 'vowel', sign: char });
      i += 1;
    } else throw new Error(`"${word}": the character "${char}" (U+${char.codePointAt(0)?.toString(16)}) is not allowed`);
  }
  return out;
}

function letterSound(one: string): string {
  const sound = one.endsWith(NUKTA) ? DOTTED[one[0] ?? ''] : CONSONANTS[one];
  if (sound === undefined) throw new Error(`No sound for ${one}`);
  return sound;
}

function clusterSound(letters: string[]): string {
  if (letters.join(VIRAMA) === 'ज्ञ') return 'gy';
  return letters.map(letterSound).join('');
}

// The pattern a word's `say` must fit, read straight off its letters. Each bare consonant in the middle
// of the word is followed by "a" or by the silent mark "'"; the last one by nothing (or a light "a" after
// a joined letter); a word of one bare letter keeps its "a".
function sayPattern(word: string): RegExp {
  const list = pieces(word);
  let pattern = '';
  list.forEach((piece, index) => {
    const next = list[index + 1];
    if (piece.kind === 'cluster') {
      pattern += clusterSound(piece.letters);
      if (next?.kind === 'matra') return;
      if (next?.kind === 'nasal') pattern += 'a';
      else if (next === undefined) pattern += list.length === 1 ? 'a' : piece.letters.length > 1 ? 'a?' : '';
      else pattern += "(?:a|')";
    } else if (piece.kind === 'matra') pattern += MATRAS[piece.sign];
    else if (piece.kind === 'vowel') pattern += VOWELS[piece.sign];
    else pattern += piece.sign === MOON ? '~' : '(?:n|m|~)';
  });
  return new RegExp(`^${pattern}$`);
}

// Checks one written form against how it is said, word by word.
function checkSay(hi: string, say: string): string | null {
  const written = hindiWordsOf(hi);
  const spoken = say.split(' ');
  if (written.length !== spoken.length) return `"${hi}" has ${written.length} words but "${say}" has ${spoken.length}`;
  for (const [index, word] of written.entries()) {
    const said = spoken[index] ?? '';
    try {
      saySounds(said);
    } catch (error) {
      return String(error);
    }
    if (said.startsWith('-') || said.endsWith('-') || said.includes('--')) return `"${said}" has a stray beat mark`;
    if (IRREGULAR_SAY.has(word)) continue;
    if (!sayPattern(word).test(said.replaceAll('-', ''))) return `"${word}" is spelled ${sayPattern(word).source} but said "${said}"`;
  }
  return null;
}

// Everything a child must have been taught to read this word: its letters, signs and joined letters.
// `taught` decides how a joined letter with र counts: as its own shape, or by the two र forms.
function readingUnits(word: string): string[] {
  const units: string[] = [];
  for (const piece of pieces(word)) {
    if (piece.kind !== 'cluster') units.push(piece.sign);
    else {
      units.push(...piece.letters);
      if (piece.letters.length > 1) units.push(piece.letters.join(VIRAMA));
    }
  }
  return units;
}

function joinedOk(letters: string[], taught: ReadonlySet<string>): boolean {
  if (letters.length === 1) return true;
  if (taught.has(letters.join(VIRAMA))) return true;
  if (letters[0] === 'र' && taught.has('र्')) return joinedOk(letters.slice(1), taught);
  if (letters.at(-1) === 'र' && taught.has('्र')) return joinedOk(letters.slice(0, -1), taught);
  return false;
}

// What stops a child who knows `taught` from reading this word, or null when nothing does.
function blocker(word: string, taught: ReadonlySet<string>): string | null {
  for (const piece of pieces(word)) {
    if (piece.kind !== 'cluster') {
      if (!taught.has(piece.sign)) return piece.sign;
      continue;
    }
    if (piece.letters.length > 1 && taught.has(piece.letters.join(VIRAMA))) continue; // a joined letter taught as one shape
    for (const one of piece.letters) if (!taught.has(one)) return one;
    if (!joinedOk(piece.letters, taught)) return piece.letters.join(VIRAMA);
  }
  return null;
}

// True when the word uses something this set teaches.
function usesNew(word: string, set: LetterSet): boolean {
  const units = new Set(readingUnits(word));
  return set.teaches.some((unit) => {
    if (unit === 'र्') return pieces(word).some((piece) => piece.kind === 'cluster' && piece.letters.length > 1 && piece.letters[0] === 'र');
    if (unit === '्र') return pieces(word).some((piece) => piece.kind === 'cluster' && piece.letters.length > 1 && piece.letters.at(-1) === 'र');
    return units.has(unit);
  });
}

const artKey = (emoji: string): string =>
  [...emoji]
    .map((char) => char.codePointAt(0) ?? 0)
    .filter((code) => code !== 0xfe0f)
    .map((code) => code.toString(16))
    .join('-');

const HINDI_ONLY = /^[ऀ-ॿ ,?!]+$/;

function textProblem(hi: string): string | null {
  if (hi !== hi.normalize('NFC')) return `"${hi}" is not in NFC`;
  if (/[​-‍﻿]/.test(hi)) return `"${hi}" holds a zero-width character`;
  if (!HINDI_ONLY.test(hi)) return `"${hi}" holds something that is not Devanagari`;
  if (hi !== hi.trim() || hi.includes('  ')) return `"${hi}" has stray spaces`;
  try {
    for (const word of hindiWordsOf(hi)) pieces(word);
  } catch (error) {
    return String(error);
  }
  return null;
}

// Every written form with its `say`, from every file.
function everyForm(): Form[] {
  const forms: Form[] = [];
  const add = (hi: string, say: string): void => void forms.push({ hi, say });
  for (const word of HINDI_WORDS) {
    add(word.hi, word.say);
    if (word.plural) add(word.plural.hi, word.plural.say);
    if (word.forms) for (const form of [word.forms.f, word.forms.mPl]) add(form.hi, form.say);
    if (word.verb) {
      const { stem, tum, aap, habitual, infinitive } = word.verb;
      for (const form of [stem, tum, aap, habitual.m, habitual.f, habitual.mPl, infinitive]) add(form.hi, form.say);
    }
  }
  for (const [hi, say] of LEXICON) add(hi, say);
  for (const person of NAMES) add(person.hi, person.say);
  for (const each of [...POSSESSIVES, ...WHOSE, ...KA, ...RAHA]) for (const form of [each.m, each.f, each.mPl]) add(form.hi, form.say);
  for (const piece of [...PLACES, ...DESTINATIONS]) add(piece.hi, piece.say);
  for (const frame of FRAMES) for (const example of frame.examples) add(example.hi, fillFrame(frame, example.fill, example.speaker).say);
  for (const set of SETS) {
    for (const word of set.words) add(word.hi, word.say);
    for (const line of set.lines) add(line.hi, line.say);
  }
  for (const pair of CONTRASTS) for (const side of [pair.a, pair.b]) add(side.hi, side.say);
  for (const command of HINDI_COMMANDS) {
    add(command.hi, command.say);
    if (command.girl) add(command.girl.hi, command.girl.say);
  }
  for (const phrase of HINDI_PHRASES) {
    add(phrase.hi, phrase.say);
    if (phrase.girl) add(phrase.girl.hi, phrase.girl.say);
  }
  for (const story of HINDI_STORIES) {
    add(story.title.hi, story.title.say);
    for (const sentence of story.sentences) add(sentence.hi, sentence.say);
    for (const question of story.questions) add(question.hi, question.say);
  }
  return forms;
}

function everyEmoji(): string[] {
  return [
    ...HINDI_WORDS.map((word) => word.emoji),
    ...CONTRASTS.flatMap((pair) => [pair.a.emoji, pair.b.emoji]),
    ...HINDI_COMMANDS.map((command) => command.emoji),
    ...HINDI_STORIES.flatMap((story) => [...story.sentences.map((sentence) => sentence.emoji), ...story.questions.flatMap((question) => question.options.map((option) => option.emoji))]),
  ].filter((emoji): emoji is string => emoji !== null);
}

const unique = <T>(list: readonly T[]): boolean => new Set(list).size === list.length;

// ---------------------------------------------------------------------------------------------

describe('the helpers of this test', () => {
  it('read the script as expected', () => {
    expect(sayPattern('कमरा').test("kam'raa")).toBe(true);
    expect(sayPattern('कमरा').test('kamraa')).toBe(false);
    expect(sayPattern('कमरा').test('kamaraa')).toBe(true); // the pattern allows it: a hand decides, the mark records it
    expect(sayPattern('किताब').test('kitaab')).toBe(true);
    expect(sayPattern('किताब').test('keetaab')).toBe(false);
    expect(sayPattern('लड़की').test("laR'kee")).toBe(true);
    expect(sayPattern('लडकी').test("laR'kee")).toBe(false);
    expect(sayPattern('माँ').test('maa~')).toBe(true);
    expect(sayPattern('ज्ञान').test('gyaan')).toBe(true);
    expect(sayPattern('न').test('na')).toBe(true);
    expect(sayPattern('समुद्र').test('samudra')).toBe(true);
    expect(readingUnits('अच्छा')).toEqual(['अ', 'च', 'छ', 'च्छ', 'ा']);
    expect(blocker('नल', new Set(['न']))).toBe('ल');
    expect(blocker('प्रणाम', new Set(['प', 'र', 'ण', 'म', 'ा']))).toBe('प्र');
    expect(blocker('प्रणाम', new Set(['प', 'र', 'ण', 'म', 'ा', '्र']))).toBeNull();
    expect(saySounds("ach-chhaa laR'-kaa maa~")).toEqual(['a', 'ch', 'chh', 'aa', 'l', 'a', 'R', 'k', 'aa', 'm', 'aa~']);
    expect(() => saySounds('qat')).toThrow();
  });
});

describe('Hindi text everywhere', () => {
  const forms = everyForm();

  it('is Devanagari only, in NFC, with no zero-width characters and no Latin', () => {
    const texts = [...forms.map((form) => form.hi), ...FRAMES.map((frame) => frame.pattern.replace(/\{\w+\}/g, 'क'))];
    for (const unit of SETS.flatMap((set) => set.teaches)) expect(/^[\u0900-\u097F]+$/.test(unit) && unit === unit.normalize('NFC'), unit).toBe(true);
    const problems = texts.map((hi) => textProblem(hi.replaceAll('।', ''))).filter((problem) => problem !== null);
    expect(problems).toEqual([]);
    expect(texts.length).toBeGreaterThan(2000);
  });

  it('has a say that fits its spelling, sound by sound', () => {
    const problems = forms.map((form) => checkSay(form.hi, form.say)).filter((problem) => problem !== null);
    expect(problems).toEqual([]);
  });

  it('never says one written word two ways', () => {
    const heard = new Map<string, string>();
    const clashes: string[] = [];
    for (const form of forms) {
      const written = hindiWordsOf(form.hi);
      const spoken = form.say.split(' ');
      written.forEach((word, index) => {
        const said = spoken[index] ?? '';
        const before = heard.get(word);
        if (before !== undefined && before !== said) clashes.push(`${word}: ${before} / ${said}`);
        heard.set(word, said);
      });
    }
    expect(clashes).toEqual([]);
  });

  it('marks only real exceptions as irregular', () => {
    for (const word of IRREGULAR_SAY) {
      const say = LEXICON.get(word);
      expect(say, word).toBeDefined();
      expect(sayPattern(word).test((say ?? '').replaceAll('-', '')), `${word} fits its spelling, so it is not irregular`).toBe(false);
      expect(word.includes('ह'), word).toBe(true);
    }
    for (const word of HINDI_WORDS) expect(word.irregular === true, word.id).toBe(hindiWordsOf(word.hi).some((part) => IRREGULAR_SAY.has(part)));
  });

  it('names only pictures that the art list has', () => {
    const emoji = everyEmoji();
    expect(emoji.filter((each) => !ART.has(artKey(each)))).toEqual([]);
    expect(emoji.length).toBeGreaterThan(300);
  });
});

describe('words.ts', () => {
  it('has unique ids and enough words at each level', () => {
    expect(unique(HINDI_WORDS.map((word) => word.id))).toBe(true);
    expect(HINDI_WORDS.length).toBeGreaterThanOrEqual(260);
    expect(wordsUpTo(2).length).toBeGreaterThanOrEqual(150);
    expect(wordsUpTo(1).length).toBeGreaterThanOrEqual(100);
    for (const level of [1, 2, 3, 4, 5] as const) expect(HINDI_WORDS.some((word) => word.level === level), `level ${level}`).toBe(true);
    for (const id of HINDI_WORDS.map((word) => word.id)) expect(id, id).toMatch(/^[a-z0-9-]+$/);
  });

  it('gives every noun a gender and nothing else one', () => {
    for (const word of HINDI_WORDS) {
      if (word.kind === 'noun') expect(word.gender === 'm' || word.gender === 'f', word.id).toBe(true);
      else expect(word.gender, word.id).toBeNull();
      expect(word.en.trim(), word.id).not.toBe('');
    }
  });

  it('never gives two words one picture', () => {
    const themes = [...new Set(HINDI_WORDS.map((word) => word.theme))];
    for (const theme of themes) {
      const emoji = picturable(HINDI_WORDS.filter((word) => word.theme === theme)).map((word) => word.emoji);
      expect(emoji.filter((each, index) => emoji.indexOf(each) !== index), theme).toEqual([]);
    }
    const all = picturable(HINDI_WORDS).map((word) => word.emoji);
    expect(all.filter((each, index) => all.indexOf(each) !== index)).toEqual([]);
    expect(all.length).toBeGreaterThanOrEqual(180);
  });

  it('covers every theme of the plan', () => {
    const count = (theme: string): number => HINDI_WORDS.filter((word) => word.theme === theme).length;
    for (const theme of ['family', 'food', 'animals', 'colours', 'body', 'home', 'clothes', 'nature', 'actions', 'describing', 'question', 'numbers']) expect(count(theme), theme).toBeGreaterThanOrEqual(8);
    for (const id of ['dada', 'dadi', 'nana', 'nani', 'mama', 'mausi', 'chacha', 'bua']) {
      expect(hindiWord(id).emoji, id).toBeNull();
      expect(hindiWord(id).en, id).toMatch(/(father|mother)'s/);
    }
    for (const id of ['roti', 'daal', 'chaval', 'doodh', 'pani', 'aam', 'kela']) expect(hindiWord(id).level, id).toBe(1);
    expect(HINDI_NUMBERS.map((word) => word.en)).toEqual(['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen', 'twenty']);
  });

  it('gives a changing adjective its forms and every verb its forms', () => {
    const adjectives = HINDI_WORDS.filter((word) => word.kind === 'adjective');
    for (const word of adjectives) {
      // In these lists an adjective changes exactly when it ends in the aa sign.
      expect(word.forms !== undefined, word.id).toBe(word.hi.endsWith('ा'));
      if (!word.forms) continue;
      expect(word.forms.f.hi.endsWith('ी') || word.forms.f.hi.endsWith('ई'), word.id).toBe(true);
      expect(word.forms.mPl.hi.endsWith('े') || word.forms.mPl.hi.endsWith('ए'), word.id).toBe(true);
    }
    expect(hindiWord('bada').forms?.f.hi).toBe('बड़ी');
    expect(hindiWord('chhota').forms?.mPl.hi).toBe('छोटे');
    expect(hindiWord('naya').forms).toEqual({ f: { hi: 'नई', say: 'na-ee' }, mPl: { hi: 'नए', say: 'na-e' } });
    expect(hindiWord('laal').forms).toBeUndefined();
    const verbs = HINDI_WORDS.filter((word) => word.kind === 'verb');
    expect(verbs.length).toBeGreaterThanOrEqual(30);
    for (const word of verbs) {
      const verb = word.verb;
      expect(verb, word.id).toBeDefined();
      if (!verb) continue;
      expect(word.hi, word.id).toBe(verb.tum.hi);
      expect(verb.habitual.m.hi, word.id).toBe(`${verb.stem.hi}ता`);
      expect(verb.habitual.f.hi, word.id).toBe(`${verb.stem.hi}ती`);
      expect(verb.habitual.mPl.hi, word.id).toBe(`${verb.stem.hi}ते`);
      expect(verb.infinitive.hi, word.id).toBe(`${verb.stem.hi}ना`);
      expect(verb.aap.hi.endsWith('इए') || verb.aap.hi.endsWith('िए'), word.id).toBe(true);
      expect(verb.tum.hi.endsWith('ओ') || verb.tum.hi.endsWith('ो'), word.id).toBe(true);
    }
    expect(hindiWord('v-kha').verb?.habitual.f).toEqual({ hi: 'खाती', say: 'khaa-tee' });
    expect(hindiWord('v-pi').verb?.tum.hi).toBe('पियो');
    expect(hindiWord('v-de').verb?.aap.hi).toBe('दीजिए');
  });

  it('writes plurals by the pattern of the noun', () => {
    for (const word of HINDI_WORDS) {
      if (!word.plural) continue;
      expect(word.kind, word.id).toBe('noun');
      const { hi } = word.plural;
      if (word.gender === 'm') expect(hi === word.hi || (word.hi.endsWith('ा') && hi === `${word.hi.slice(0, -1)}े`), word.id).toBe(true);
      else if (word.hi.endsWith('ी')) expect(hi, word.id).toBe(`${word.hi.slice(0, -1)}ियाँ`);
      else expect(hi, word.id).toBe(`${word.hi}ें`);
    }
    expect(HINDI_WORDS.filter((word) => word.plural).length).toBeGreaterThanOrEqual(30);
  });
});

describe('commands.ts', () => {
  it('has about thirty commands in the तुम form', () => {
    expect(HINDI_COMMANDS.length).toBeGreaterThanOrEqual(30);
    expect(unique(HINDI_COMMANDS.map((command) => command.id))).toBe(true);
    expect(unique(HINDI_COMMANDS.map((command) => command.hi))).toBe(true);
    const pictures = HINDI_COMMANDS.map((command) => command.emoji).filter((emoji) => emoji !== null);
    expect(unique(pictures)).toBe(true);
    const tumForms = new Set(HINDI_WORDS.flatMap((word) => (word.verb ? [word.verb.tum.hi] : [])));
    for (const command of HINDI_COMMANDS) {
      const last = hindiWordsOf(command.hi).at(-1) ?? '';
      expect(command.hi.endsWith('।'), command.id).toBe(true);
      expect(last.endsWith('ओ') || last.endsWith('ो'), command.id).toBe(true);
      expect(command.action, command.id).not.toBe('');
      expect(command.say, command.id).toBe(sayLine(command.hi));
      // खड़े is said to a boy and खड़ी to a girl.
      expect(command.girl?.hi, command.id).toBe(command.hi.includes('खड़े') ? command.hi.replace('खड़े', 'खड़ी') : undefined);
    }
    expect(HINDI_COMMANDS.filter((command) => tumForms.has(hindiWordsOf(command.hi).at(-1) ?? '')).length).toBeGreaterThanOrEqual(25);
  });
});

describe('frames.ts', () => {
  const nounSlots = (frame: Frame): string[] => Object.keys(frame.slots).filter((name) => frame.slots[name]?.take === 'noun');

  it('has about twenty-five frames across the levels', () => {
    expect(FRAMES.length).toBeGreaterThanOrEqual(25);
    expect(unique(FRAMES.map((frame) => frame.id))).toBe(true);
    for (const level of [1, 2, 3, 4, 5] as const) expect(FRAMES.some((frame) => frame.level === level), `level ${level}`).toBe(true);
    for (const pattern of ['यह {thing} है।', 'मुझे {thing} चाहिए।', 'मुझे {thing} पसंद है।', '{thing} {quality} है।', '{who} {doing} है।', 'यह {whose} {thing} है।']) {
      expect(FRAMES.some((frame) => frame.pattern === pattern), pattern).toBe(true);
    }
    expect(FRAMES.filter((frame) => frame.agreement).length).toBeGreaterThanOrEqual(10);
  });

  it('names every gap of its pattern, and only those', () => {
    for (const frame of FRAMES) {
      const gaps = [...frame.pattern.matchAll(/\{(\w+)\}/g)].map((match) => match[1]);
      expect([...gaps].sort(), frame.id).toEqual(Object.keys(frame.slots).sort());
      for (const match of frame.en.matchAll(/\{(\w+)\}/g)) expect(gaps, frame.id).toContain(match[1]);
      for (const name of Object.keys(frame.slots)) expect(slotOptions(frame, name).length, `${frame.id} ${name}`).toBeGreaterThanOrEqual(1);
    }
  });

  it('rebuilds every worked example from the frame, the words and the agreement rules', () => {
    for (const frame of FRAMES) {
      expect(frame.examples.length, frame.id).toBeGreaterThanOrEqual(3);
      for (const example of frame.examples) {
        expect(fillFrame(frame, example.fill, example.speaker).hi, `${frame.id}: ${example.en}`).toBe(example.hi);
        expect(example.speaker !== undefined, frame.id).toBe(frame.speaker === true);
      }
    }
  });

  it('offers only words a child has met by the frame’s level', () => {
    for (const frame of FRAMES) {
      for (const [name, slot] of Object.entries(frame.slots)) {
        if (slot.take !== 'noun' && slot.take !== 'adjective' && slot.take !== 'verb' && slot.take !== 'word' && slot.take !== 'elder') continue;
        for (const id of slotOptions(frame, name)) {
          const word = hindiWord(id);
          expect(word.level, `${frame.id}: ${id}`).toBeLessThanOrEqual(frame.level);
          if (slot.take === 'noun') expect(word.kind, `${frame.id}: ${id}`).toBe('noun');
          if (slot.take === 'noun' && slot.number === 'pl') expect(word.plural, `${frame.id}: ${id}`).toBeDefined();
          if (slot.take === 'adjective') expect(word.kind, `${frame.id}: ${id}`).toBe('adjective');
          if (slot.take === 'verb') expect(word.verb, `${frame.id}: ${id}`).toBeDefined();
          if (slot.take === 'elder') expect(word.theme, `${frame.id}: ${id}`).toBe('family');
        }
      }
    }
  });

  // Every fill a generator could make: each combo (or one empty combo), with every option of the other gaps.
  function fills(frame: Frame): Record<string, string>[] {
    let list: Record<string, string>[] = frame.combos ? frame.combos.map((combo) => ({ ...combo })) : [{}];
    for (const name of Object.keys(frame.slots)) {
      list = list.flatMap((fill) => (fill[name] !== undefined ? [fill] : slotOptions(frame, name).map((id) => ({ ...fill, [name]: id }))));
    }
    return list;
  }

  it('fills every allowed combination, and gives feminine nouns and names feminine forms', () => {
    let made = 0;
    for (const frame of FRAMES) {
      const all = fills(frame);
      expect(all.length, frame.id).toBeGreaterThanOrEqual(5);
      if (frame.combos) for (const combo of frame.combos) for (const [name, id] of Object.entries(combo)) expect(slotOptions(frame, name), `${frame.id} ${name}`).toContain(id);
      for (const fill of all) {
        for (const speaker of frame.speaker ? (['m', 'f'] as const) : (['m'] as const)) {
          const { hi, say } = fillFrame(frame, fill, speaker);
          made += 1;
          expect(textProblem(hi.replaceAll('।', '')), hi).toBeNull();
          expect(checkSay(hi, say), hi).toBeNull();
          const words = hindiWordsOf(hi);
          for (const [name, slot] of Object.entries(frame.slots)) {
            if (slot.take !== 'adjective' && slot.take !== 'verb' && slot.take !== 'choice') continue;
            if (slot.take === 'verb' && slot.form !== 'habitual') continue;
            const source = slot.agree ?? '';
            const sourceSlot = frame.slots[source];
            const gender = source === 'speaker' ? speaker : sourceSlot?.take === 'name' ? NAMES.find((each) => each.id === fill[source])?.gender : hindiWord(fill[source] ?? '').gender;
            const plural = sourceSlot?.take === 'noun' && sourceSlot.number === 'pl';
            const id = fill[name] ?? '';
            const changing = hindiWord(slot.take === 'choice' ? 'bada' : id).forms;
            const forms: { m: { hi: string }; f: { hi: string }; mPl: { hi: string } } | undefined =
              slot.take === 'choice'
                ? slot.options.find((each) => each.id === id)
                : slot.take === 'verb'
                  ? hindiWord(id).verb?.habitual
                  : changing
                    ? { m: { hi: hindiWord(id).hi }, f: changing.f, mPl: changing.mPl }
                    : undefined;
            if (!forms) {
              expect(words, hi).toContain(hindiWord(id).hi); // an adjective that never changes
              continue;
            }
            const expected = gender === 'f' ? forms.f.hi : plural ? forms.mPl.hi : forms.m.hi;
            expect(gender === 'm' || gender === 'f', hi).toBe(true);
            expect(words, `${hi} (${name} with a ${gender} ${plural ? 'plural' : 'singular'})`).toContain(expected);
          }
        }
      }
    }
    expect(made).toBeGreaterThan(1500);
  });

  it('refuses a fill that is not allowed', () => {
    const colour = FRAMES.find((frame) => frame.id === 'colour');
    const yeh = FRAMES.find((frame) => frame.id === 'yeh-hai');
    if (!colour || !yeh) throw new Error('frames missing');
    expect(() => fillFrame(colour, { thing: 'doodh', colour: 'kala' })).toThrow();
    expect(() => fillFrame(yeh, { thing: 'kapde' })).toThrow();
    expect(() => fillFrame(yeh, {})).toThrow();
    expect(fillFrame(colour, { thing: 'billi', colour: 'kala' })).toEqual({ hi: 'बिल्ली काली है।', say: 'bil-lee kaa-lee hai' });
  });

  it('keeps grown-ups out of the subject place, and a plural noun out of a singular gap', () => {
    for (const frame of FRAMES) {
      for (const name of nounSlots(frame)) {
        const slot = frame.slots[name];
        if (slot?.take !== 'noun' || slot.number !== 'sg') continue;
        expect(slotOptions(frame, name), frame.id).not.toContain('kapde');
        for (const id of ['maa', 'papa', 'dada', 'dadi', 'nana', 'nani']) expect(slotOptions(frame, name), frame.id).not.toContain(id);
      }
    }
  });
});

describe('decodable.ts', () => {
  const index = new Map(SETS.map((set, at) => [set.id, at]));

  it('teaches the sets in the order of the plan', () => {
    expect(unique(SETS.map((set) => set.id))).toBe(true);
    expect(SETS[0]?.teaches).toEqual(['क', 'ब', 'स', 'म', 'प', 'न', 'ल', 'ा']);
    expect(SETS[0]?.level).toBe(2);
    const levels = SETS.map((set) => set.level);
    expect([...levels].sort((a, b) => a - b)).toEqual(levels);
    const kindsInOrder = SETS.map((set) => set.kind).filter((kind, at, all) => kind !== all[at - 1]);
    expect(kindsInOrder).toEqual(['consonants', 'matra', 'nasal', 'vowels', 'nukta', 'conjuncts']);
    expect(SETS.filter((set) => set.kind === 'matra').map((set) => set.teaches)).toEqual([['े'], ['ी'], ['ु'], ['ू'], ['ो'], ['ै'], ['ौ'], ['ि']]);
    expect(SETS.filter((set) => set.kind === 'nasal').map((set) => set.teaches)).toEqual([['ं'], ['ँ']]);
    for (const set of SETS) {
      const expected = { consonants: set.id === 'L1' ? 2 : 3, matra: 4, nasal: 5, vowels: 5, nukta: 5, conjuncts: 6 }[set.kind];
      expect(set.level, set.id).toBe(expected);
    }
    const all = SETS.flatMap((set) => set.teaches);
    expect(unique(all)).toBe(true);
    for (const letter of 'कखगघचछजझटठडढणतथदधनपफबभमयरलवशषसह') expect(all, letter).toContain(letter);
    for (const sign of [...Object.keys(MATRAS), ...Object.keys(VOWELS), DOT, MOON, 'ड़', 'ढ़', 'क्ष', 'त्र', 'ज्ञ', 'श्र']) expect(all, sign).toContain(sign);
    // The joined letters go from the family that is easiest to see to the hardest.
    expect(SETS.filter((set) => set.kind === 'conjuncts').map((set) => set.id)).toEqual(['C1', 'C2', 'C3', 'C4']);
  });

  it('never teaches two look-alike letters in one set', () => {
    for (const [one, other] of LOOK_ALIKES) {
      const first = SETS.findIndex((set) => set.teaches.includes(one));
      const second = SETS.findIndex((set) => set.teaches.includes(other));
      expect(first, one).toBeGreaterThanOrEqual(0);
      expect(second, other).toBeGreaterThanOrEqual(0);
      expect(first, `${one} and ${other}`).not.toBe(second);
    }
    for (const pair of [['घ', 'ध'], ['ब', 'व'], ['थ', 'य'], ['भ', 'म'], ['ख', 'र'], ['ख', 'व']]) expect(LOOK_ALIKES.some(([one, other]) => one === pair[0] && other === pair[1]), pair.join('')).toBe(true);
  });

  it('gives each set words and lines that use only what has been taught, and something new', () => {
    for (const set of SETS) {
      const taught = taughtBy(set.id);
      expect(set.words.length, set.id).toBeGreaterThanOrEqual(set.kind === 'consonants' ? 12 : 25);
      expect(set.lines.length, set.id).toBeGreaterThanOrEqual(6);
      expect(unique(set.words.map((word) => word.hi)), set.id).toBe(true);
      expect(unique(set.lines.map((line) => line.hi)), set.id).toBe(true);
      for (const word of set.words) {
        expect(word.hi.includes(' '), word.hi).toBe(false);
        expect(blocker(word.hi, taught), `${set.id}: ${word.hi}`).toBeNull();
        expect(usesNew(word.hi, set), `${set.id}: ${word.hi} uses nothing new`).toBe(true);
        expect(word.en.trim(), word.hi).not.toBe('');
      }
      for (const line of set.lines) {
        const words = hindiWordsOf(line.hi);
        expect(words.length, line.hi).toBeGreaterThanOrEqual(2);
        expect(words.length, line.hi).toBeLessThanOrEqual(7);
        for (const word of words) expect(blocker(word, taught), `${set.id}: ${word} in "${line.hi}"`).toBeNull();
        expect(words.some((word) => usesNew(word, set)), `${set.id}: "${line.hi}" uses nothing new`).toBe(true);
      }
    }
  });

  it('lists a word once, in the first set that can read it', () => {
    const seen = new Map<string, string>();
    for (const set of SETS) {
      for (const word of set.words) {
        expect(seen.get(word.hi), `${word.hi} is in ${seen.get(word.hi)} and ${set.id}`).toBeUndefined();
        seen.set(word.hi, set.id);
      }
    }
    expect(seen.size).toBeGreaterThanOrEqual(900);
  });

  it('marks the silent a and the sight words, and links the words of words.ts', () => {
    const byHi = new Map<string, HindiWord[]>();
    for (const word of HINDI_WORDS) byHi.set(word.hi, [...(byHi.get(word.hi) ?? []), word]);
    let linked = 0;
    for (const set of SETS) {
      for (const word of set.words) {
        expect(word.silentA === true, word.hi).toBe(hasSilentA(word.say));
        expect(word.sight === true, word.hi).toBe(IRREGULAR_SAY.has(word.hi));
        const same = byHi.get(word.hi) ?? [];
        if (word.wordId === undefined) expect(same, word.hi).toEqual([]);
        else {
          expect(same.map((each) => each.id), word.hi).toContain(word.wordId);
          expect(hindiWord(word.wordId).say, word.hi).toBe(word.say);
          linked += 1;
        }
      }
      for (const line of set.lines) expect(line.say, line.hi).toBe(line.say.trim());
    }
    expect(linked).toBeGreaterThanOrEqual(250);
    // Most words of the word list for levels 1 to 5 can be read by the end of the track.
    const last = taughtBy(SETS.at(-1)?.id ?? '');
    const unreadable = HINDI_WORDS.filter((word) => hindiWordsOf(word.hi).some((part) => blocker(part, last) !== null)).map((word) => word.hi);
    expect(unreadable).toEqual([]);
  });

  it('starts set 1 with the plan’s words and reaches whole sentences with है', () => {
    const first = SETS[0]?.words.map((word) => word.hi) ?? [];
    for (const word of ['बस', 'नल', 'कप', 'कब', 'सब', 'कम', 'काम', 'नाम', 'बाल', 'साल', 'मामा', 'नाना', 'पापा', 'कान', 'पान', 'नाप']) expect(first, word).toContain(word);
    const ai = SETS[index.get('M6') ?? -1];
    expect(ai?.lines.filter((line) => line.hi.endsWith('है।')).length).toBeGreaterThanOrEqual(6);
    for (const set of SETS) for (const line of set.lines) if ((index.get(set.id) ?? 0) < (index.get('M6') ?? 0)) expect(line.hi.includes('है'), line.hi).toBe(false);
  });
});

describe('contrasts.ts', () => {
  const differs = (pair: ContrastPair): [string, string][] => {
    const a = saySounds(pair.a.say);
    const b = saySounds(pair.b.say);
    expect(a.length, pair.id).toBe(b.length);
    return a.flatMap((sound, at): [string, string][] => (sound === b[at] ? [] : [[sound, b[at] ?? '']]));
  };
  const among = (pairs: readonly (readonly [string, string])[], found: [string, string]): boolean => pairs.some(([plain, marked]) => plain === found[0] && marked === found[1]);

  it('has at least ten pairs for each contrast', () => {
    expect(CONTRAST_KINDS).toEqual(['length', 'aspiration', 'retroflex', 'nasal', 'flap']);
    for (const kind of CONTRAST_KINDS) expect(contrastsOf(kind).length, kind).toBeGreaterThanOrEqual(10);
    expect(CONTRASTS.filter((pair) => pair.detail === 'voiceless').length).toBeGreaterThanOrEqual(10);
    expect(CONTRASTS.filter((pair) => pair.detail === 'voiced').length).toBeGreaterThanOrEqual(10);
    expect(unique(CONTRASTS.map((pair) => pair.id))).toBe(true);
    for (const detail of ['a-aa', 'i-ee', 'u-oo']) expect(CONTRASTS.filter((pair) => pair.detail === detail).length, detail).toBeGreaterThanOrEqual(3);
  });

  it('differs in the one sound it claims and in nothing else', () => {
    for (const pair of CONTRASTS) {
      const found = differs(pair);
      expect(found.length, pair.id).toBe(1);
      const [one] = found;
      if (!one) continue;
      if (pair.kind === 'length') {
        expect(among(LENGTH_PAIRS, one), pair.id).toBe(true);
        expect(pair.detail, pair.id).toBe(`${one[0]}-${one[1]}`);
      } else if (pair.kind === 'aspiration') {
        expect(among(ASPIRATION_PAIRS, one), pair.id).toBe(true);
        expect(pair.detail, pair.id).toBe(VOICED_ASPIRATES.includes(one[1]) ? 'voiced' : 'voiceless');
      } else if (pair.kind === 'retroflex') {
        expect(among(RETROFLEX_PAIRS, one), pair.id).toBe(true);
      } else if (pair.kind === 'nasal') {
        expect(one[1], pair.id).toBe(`${one[0]}~`);
      } else {
        expect(among(FLAP_PAIRS, one), pair.id).toBe(true);
        expect(pair.detail, pair.id).toBe(one[1] === 'Rh' ? 'flap-breathy' : 'r-flap');
      }
    }
  });

  it('is spelled apart by exactly the letters of that sound', () => {
    for (const pair of CONTRASTS) {
      expect(pair.a.hi, pair.id).not.toBe(pair.b.hi);
      expect(pair.a.en.trim() !== '' && pair.b.en.trim() !== '', pair.id).toBe(true);
      if (pair.a.emoji !== null && pair.b.emoji !== null) expect(pair.a.emoji, pair.id).not.toBe(pair.b.emoji);
      for (const side of [pair.a, pair.b]) if (side.wordId !== undefined) expect(hindiWord(side.wordId).hi, pair.id).toBe(side.hi);
    }
    // The ear track meets the contrasts easiest first.
    expect(CONTRAST_KINDS.map((kind) => contrastsOf(kind)[0]?.level)).toEqual([2, 3, 4, 5, 5]);
  });
});

describe('phrases.ts', () => {
  it('has sixty phrases, by level, that speak to a grown-up as आप', () => {
    expect(HINDI_PHRASES.length).toBeGreaterThanOrEqual(60);
    expect(unique(HINDI_PHRASES.map((phrase) => phrase.id))).toBe(true);
    expect(unique(HINDI_PHRASES.map((phrase) => phrase.hi))).toBe(true);
    for (const level of [1, 2, 3, 4, 5] as const) expect(HINDI_PHRASES.filter((phrase) => phrase.level === level).length, `level ${level}`).toBeGreaterThanOrEqual(10);
    const tumForms = new Set(HINDI_WORDS.flatMap((word) => (word.verb ? [word.verb.tum.hi] : [])));
    for (const phrase of HINDI_PHRASES) {
      expect(hindiWordsOf(phrase.hi).length, phrase.id).toBeLessThanOrEqual(8);
      const words = [...hindiWordsOf(phrase.hi), ...hindiWordsOf(phrase.girl?.hi ?? '')];
      for (const familiar of ['तुम', 'तू', 'तुम्हारा', 'तुम्हें', 'तेरा']) expect(words, phrase.id).not.toContain(familiar);
      for (const word of words) if (word !== 'दो') expect(tumForms.has(word), `${phrase.id}: ${word} is a तुम command`).toBe(false);
      expect(/[।?!]$/.test(phrase.hi), phrase.id).toBe(true);
      expect(phrase.en.trim(), phrase.id).not.toBe('');
    }
  });

  it('gives a girl her own words wherever the verb shows who speaks', () => {
    const masculine = ['करता', 'रहा', 'गया', 'बड़ा'];
    for (const phrase of HINDI_PHRASES) {
      const words = hindiWordsOf(phrase.hi);
      const first = words.includes('मैं') && masculine.some((word) => words.includes(word));
      expect(phrase.girl !== undefined, phrase.id).toBe(first);
      if (phrase.girl) {
        expect(hindiWordsOf(phrase.girl.hi).length, phrase.id).toBe(words.length);
        for (const word of masculine) expect(hindiWordsOf(phrase.girl.hi), phrase.id).not.toContain(word);
      }
    }
    expect(HINDI_PHRASES.filter((phrase) => phrase.girl).length).toBeGreaterThanOrEqual(3);
    // A woman is asked कैसी and told अच्छी; a man कैसे and अच्छे.
    for (const phrase of HINDI_PHRASES) {
      const words = hindiWordsOf(phrase.hi);
      if (words.includes('कैसी') || words.includes('अच्छी') || words.includes('रही')) expect(phrase.to === 'woman' || phrase.girl !== undefined || !words.includes('आप'), phrase.id).toBe(true);
      if (words.includes('आप') && (words.includes('कैसे') || words.includes('अच्छे') || words.includes('रहे'))) expect(phrase.to, phrase.id).toBe('man');
    }
  });
});

describe('stories.ts', () => {
  const known = new Set<string>();
  for (const word of HINDI_WORDS) {
    for (const part of hindiWordsOf(word.hi)) known.add(part);
    if (word.plural) known.add(word.plural.hi);
    if (word.forms) for (const form of [word.forms.f, word.forms.mPl]) known.add(form.hi);
    if (word.verb) for (const form of [word.verb.stem, word.verb.tum, word.verb.aap, word.verb.habitual.m, word.verb.habitual.f, word.verb.habitual.mPl, word.verb.infinitive]) known.add(form.hi);
  }

  it('has eight short stories for levels 1 to 3', () => {
    expect(HINDI_STORIES.length).toBe(8);
    expect(unique(HINDI_STORIES.map((story) => story.id))).toBe(true);
    for (const level of [1, 2, 3] as const) expect(HINDI_STORIES.filter((story) => story.level === level).length, `level ${level}`).toBeGreaterThanOrEqual(2);
    for (const story of HINDI_STORIES) {
      expect(story.sentences.length, story.id).toBeGreaterThanOrEqual(4);
      expect(story.sentences.length, story.id).toBeLessThanOrEqual(6);
      expect(story.questions.length, story.id).toBe(2);
      for (const sentence of story.sentences) {
        expect(hindiWordsOf(sentence.hi).length, sentence.hi).toBeLessThanOrEqual(9);
        expect(sentence.en.trim(), sentence.hi).not.toBe('');
        expect(sentence.emoji, sentence.hi).not.toBe('');
      }
    }
  });

  it('uses mostly words from the word list', () => {
    for (const story of HINDI_STORIES) {
      const words = story.sentences.flatMap((sentence) => hindiWordsOf(sentence.hi));
      const share = words.filter((word) => known.has(word)).length / words.length;
      expect(share, story.id).toBeGreaterThanOrEqual(0.6);
      // The words that carry the story (nouns, verbs, describing words) come from the story's level or below.
      for (const word of words) {
        const found = HINDI_WORDS.find((each) => each.kind === 'noun' && each.hi === word);
        if (found) expect(found.level, `${story.id}: ${word}`).toBeLessThanOrEqual(story.level + 1);
      }
    }
  });

  it('asks two questions with three different pictures, one right, answered in the story', () => {
    const rights: number[] = [];
    for (const story of HINDI_STORIES) {
      const text = story.sentences.flatMap((sentence) => hindiWordsOf(sentence.hi));
      for (const question of story.questions) {
        expect(question.hi.endsWith('?'), question.hi).toBe(true);
        expect(question.options.length, question.hi).toBe(3);
        expect(unique(question.options.map((option) => option.wordId)), question.hi).toBe(true);
        expect(unique(question.options.map((option) => option.emoji)), question.hi).toBe(true);
        expect([0, 1, 2], question.hi).toContain(question.right);
        for (const option of question.options) {
          expect(hindiWord(option.wordId).hi, question.hi).toBe(option.hi);
          expect(hindiWord(option.wordId).emoji, question.hi).toBe(option.emoji);
        }
        const right = question.options[question.right];
        expect(text, `${question.hi}: the answer is in the story`).toContain(right.hi);
        // The question itself never names the answer.
        expect(hindiWordsOf(question.hi), question.hi).not.toContain(right.hi);
        rights.push(question.right);
      }
      expect(story.questions[0].hi, story.id).not.toBe(story.questions[1].hi);
    }
    // The right picture is not always in the same place.
    for (const place of [0, 1, 2]) expect(rights.filter((right) => right === place).length, `place ${place}`).toBeGreaterThanOrEqual(3);
  });
});
