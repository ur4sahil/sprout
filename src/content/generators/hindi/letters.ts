import type { Rng } from '../../../engine/rng';
import { makeRng } from '../../../engine/rng';
import type { ItemType, LessonStep, Level, QuestionDraft, Visual } from '../../../engine/types';
import { parts } from '../../../hindi/text';
import type { SkillGenerator } from '../../generator';
import type { LetterWork, PictureWord, ReadWord, SetLine } from './lettersParts';
import { HINTS, TEXT, beats, hintFor, joined, letterTile, letterWork, listed, lookAlike, lookAlikesOf, named, pictureWords, quiet, roman, rowOf, say, soundsNear, startOf, tell, vowelOfSign } from './lettersParts';

// The letters track (plan section 22). Every generator here is made from one letter set of
// src/content/data/hindi/decodable.ts (`setId`), so the sets after the first need only catalogue rows.
// Ten families, in ladder order:
//  1 hear a letter's sound, tap the letter          2 see a letter, tap the picture that starts with it
//  3 match letters to pictures by first sound       4 trace the letters
//  5 the vowel sign: hear it, then build it         6 read an akshara: hear it, then find a picture that starts with it
//  7 build a heard word from akshara tiles          8 read a word, tap its picture
//  9 read a line                                    10 pick the right spelling among look-alikes
// A question that shows a word to read names it in `facts.word` (its words.ts id) or `facts.words`, which the
// listening gate reads (src/app/hindiGate.ts): the generators stay pure and know nothing of the child.

type Maker = (work: LetterWork, level: Level, rng: Rng) => QuestionDraft;

interface Family {
  itemTypes: ItemType[];
  maxLevel: (work: LetterWork) => Level;
  pool?: (work: LetterWork) => Partial<Record<Level, number>>;
  oracle: SkillGenerator['oracle'];
  make: Maker;
}

// The first letters of the set, for the old four beats.
function setBeats(work: LetterWork): LessonStep[] {
  const [a = 'क', b = a, c = b] = work.fresh.length > 0 ? work.fresh : work.letters;
  const word = startWords(1).find((each) => each.letter === a)?.word ?? null;
  const shown: Visual = word ? rowOf(letterTile(a), named(word)) : letterTile(a);
  return beats(
    { text: `यह ${a} है।`, visual: letterTile(a) },
    { text: word ? `${word.hi} शब्द ${a} से शुरू होता है।` : `${a}। यह ${a} है।`, visual: shown },
    { text: 'यह कौन सा अक्षर है?', visual: letterTile(b), reveal: `यह ${b} है।`, revealVisual: letterTile(b) },
    { text: `${a}। ${b}। ${c}।`, visual: rowOf(letterTile(a, 'l'), letterTile(b, 'l'), letterTile(c, 'l')) },
  );
}

function generator(family: Family, skillId: string, setId: string, exampleSeed: number): SkillGenerator {
  const work = letterWork(setId);
  const pool = family.pool?.(work);
  return {
    skillId,
    maxLevel: family.maxLevel(work),
    itemTypes: family.itemTypes,
    lists: ['hindi/decodable', 'hindi/words'],
    ...(pool ? { pool } : {}),
    generate: (level, rng) => family.make(work, level, rng),
    exampleSeed,
    example: () => family.make(work, 1, makeRng(exampleSeed)),
    lesson: () => setBeats(work),
    oracle: family.oracle,
  };
}

// The picture words of the level, each with the taught letter it starts with.
function startWords(level: number): { letter: string; akshara: string; word: PictureWord }[] {
  return pictureWords(level).flatMap((word) => {
    const start = startOf(word.hi);
    return start ? [{ letter: start.letter, akshara: start.akshara, word }] : [];
  });
}

// The letters a level asks about: the set's own at level 1, every letter taught so far after that, the set's own
// coming up more often.
function askedLetters(work: LetterWork, level: Level): string[] {
  const fresh = work.fresh.length > 0 ? work.fresh : work.letters;
  return level === 1 ? [...fresh] : [...work.letters, ...fresh, ...fresh];
}

// ---- 1. Hear the sound, tap the letter ----

const hearLetter: Family = {
  itemTypes: ['choice'],
  maxLevel: () => 2,
  oracle: 'hindiPick',
  make: (work, level, rng): QuestionDraft => {
    const target = rng.pick(askedLetters(work, level));
    const alike = lookAlikesOf(target, work.letters);
    // Level 1 keeps apart letters that look alike and letters said in nearly the same place. Level 2 offers a taught
    // look-alike on purpose, and any other taught letter beside it.
    const far = work.letters.filter((letter) => letter !== target && !alike.includes(letter) && !soundsNear(letter, target));
    const any = work.letters.filter((letter) => letter !== target && !alike.includes(letter));
    const apart = (pool: readonly string[]): string[] => {
      // Two letters that do not look like each other either.
      const one = rng.pick(pool);
      const rest = pool.filter((letter) => letter !== one && !lookAlike(letter, one));
      return [one, rng.pick(rest.length > 0 ? rest : pool.filter((letter) => letter !== one))];
    };
    const others = level === 1 ? apart(far.length >= 2 ? far : any) : alike.length > 0 ? [rng.pick(alike), rng.pick(any)] : rng.sample(any, 2);
    const offered = rng.shuffle([target, ...others]);
    return {
      type: 'choice',
      mode: 'listen',
      facts: { target, set: work.set.id, beside: [...others].sort(), options: offered },
      prompt: { text: TEXT.listen, speak: say(target) },
      options: offered.map((letter) => letterTile(letter)),
      answerIndex: offered.indexOf(target),
      explanation: tell([`यह ${target} है।`], hintFor(HINTS.letters, offered), `This letter says ${roman(target)}.`, letterTile(target)),
    };
  },
};

// ---- 2. See the letter, tap the picture whose word starts with it ----

// Two pictures whose words start with a sound far from the letter's (or with a vowel), never the same picture twice.
function farPictures(pool: readonly PictureWord[], letter: string, not: readonly string[], rng: Rng): PictureWord[] {
  const far = pool.filter((word) => {
    const start = startOf(word.hi);
    return !not.includes(word.id) && (start === null ? /^[अ-औ]/u.test(word.hi) : !soundsNear(start.letter, letter));
  });
  return rng.sample(far, 2);
}

const startsPicture: Family = {
  itemTypes: ['choice'],
  maxLevel: () => 2,
  oracle: 'hindiStarts',
  make: (work, level, rng): QuestionDraft => {
    // Level 1 keeps to the first words a child hears (Hindi level 1); level 2 takes every picture word of the level.
    const wordLevel = level === 1 ? Math.max(1, work.set.level - 1) : work.set.level;
    const starts = startWords(wordLevel);
    const has = (letter: string): boolean => starts.some((each) => each.letter === letter);
    // A set whose own letters start no picture word (झ ढ ण ष) asks about every letter taught so far.
    const own = askedLetters(work, level).filter(has);
    const letter = rng.pick(own.length > 0 ? own : work.letters.filter(has));
    const target = rng.pick(starts.filter((each) => each.letter === letter)).word;
    const others = farPictures(pictureWords(wordLevel), letter, [target.id], rng);
    const offered = rng.shuffle([target, ...others]);
    return {
      type: 'choice',
      mode: 'look',
      facts: { start: letter, kind: 'letter', word: target.id, set: work.set.id, beside: others.map((word) => word.id).sort(), options: offered.map((word) => word.id) },
      prompt: { text: TEXT.startsWith, speak: say(TEXT.startsWith) },
      stimulus: letterTile(letter),
      options: offered.map((word) => named(word)),
      answerIndex: offered.indexOf(target),
      explanation: tell([`${target.hi}। ${target.hi} शब्द ${letter} से शुरू होता है।`], hintFor(HINTS.pictures, offered.map((word) => word.hi)), `The word for ${target.en} starts with ${roman(letter)}.`, rowOf(letterTile(letter), named(target))),
    };
  },
};

// ---- 3. Match letters to pictures by first sound ----

const matchLetters: Family = {
  itemTypes: ['match'],
  maxLevel: () => 2,
  oracle: 'hindiMatch',
  make: (work, level, rng): QuestionDraft => {
    const wordLevel = level === 1 ? Math.max(1, work.set.level - 1) : work.set.level;
    const starts = startWords(wordLevel);
    const has = (letter: string): boolean => starts.some((each) => each.letter === letter);
    // The set's own letters first, then the others taught so far, when the set's own are too few or too near.
    const usable = [...rng.shuffle([...new Set(askedLetters(work, level))].filter(has)), ...rng.shuffle(work.letters.filter(has))];
    // Three letters said in three different places, so each picture goes with one letter only.
    const letters: string[] = [];
    for (const letter of usable) {
      if (letters.length < 3 && letters.every((chosen) => !soundsNear(chosen, letter))) letters.push(letter);
    }
    const words = letters.map((letter) => rng.pick(starts.filter((each) => each.letter === letter)).word);
    const right = rng.shuffle(words);
    return {
      type: 'match',
      mode: 'look',
      facts: { letters, words: right.map((word) => word.id), set: work.set.id },
      prompt: { text: TEXT.match, speak: say(TEXT.match) },
      left: letters.map((letter) => ({ ...letterTile(letter, 'l'), speak: say(letter) })),
      right: right.map((word) => named(word)),
      answerPairs: letters.map((_, i): [number, number] => [i, right.indexOf(words[i] as PictureWord)]),
      explanation: tell(
        // "शब्द" (the word) is the subject, so the verb is the same whatever the thing's own gender.
        letters.map((letter, i) => `${words[i]?.hi ?? ''} शब्द ${letter} से शुरू होता है।`),
        hintFor(HINTS.pictures, words.map((word) => word.hi)),
        letters.map((letter, i) => `${words[i]?.en ?? ''}: ${roman(letter)}`).join('. ') + '.',
      ),
    };
  },
};

// ---- 4. Trace the letters ----

function traceGlyphs(work: LetterWork, level: Level): string[] {
  const letters = work.fresh.length > 0 ? [...work.fresh] : [...work.letters];
  return level === 1 || work.freshSigns.length === 0 ? letters : [...letters, ...work.freshSigns];
}

const traceLetters: Family = {
  itemTypes: ['trace'],
  maxLevel: (work) => (work.freshSigns.length > 0 ? 2 : 1),
  pool: (work) => {
    const out: Partial<Record<Level, number>> = {};
    for (const level of [1, 2] as const) {
      const size = traceGlyphs(work, level).length;
      if (size < 8 && (level === 1 || work.freshSigns.length > 0)) out[level] = size;
    }
    return out;
  },
  oracle: 'hindiTrace',
  make: (work, level, rng): QuestionDraft => {
    const glyph = rng.pick(traceGlyphs(work, level));
    const sign = work.signs.includes(glyph);
    const name = sign ? `${vowelOfSign(glyph)} की मात्रा` : glyph;
    return {
      type: 'trace',
      mode: 'look',
      facts: { glyph, set: work.set.id },
      prompt: { text: TEXT.trace, speak: say(`${name}। ${TEXT.trace}`) },
      glyph,
      explanation: sign
        ? tell([`${name} अक्षर के बाद लगती है।`], HINTS.trace[0], `Trace the ${roman(joined('क', glyph)).slice(1)} sign.`)
        : tell(['ऊपर की रेखा सबसे बाद में बनती है।'], HINTS.trace[0], `Trace the letter ${roman(glyph)}. The line on top comes last.`),
    };
  },
};

// ---- 5. The vowel sign: hear it, then build it ----

// The sign this set teaches (the first sign taught so far for a set that teaches none).
const signOf = (work: LetterWork): string => work.freshSigns[0] ?? work.signs[0] ?? '';

const vowelSign: Family = {
  itemTypes: ['choice', 'matraBuilder'],
  maxLevel: () => 2,
  oracle: 'hindiPick',
  make: (work, level, rng): QuestionDraft => {
    const sign = signOf(work);
    const vowel = vowelOfSign(sign);
    const letter = rng.pick(work.letters);
    const withSign = joined(letter, sign);
    if (level === 1) {
      // The same letter with and without the sign, and another letter in the form that was asked for.
      const long = rng.bool();
      const target = long ? withSign : letter;
      const other = rng.pick(work.letters.filter((each) => each !== letter && !soundsNear(each, letter)));
      const third = long ? joined(other, sign) : other;
      const offered = rng.shuffle([letter, withSign, third]);
      return {
        type: 'choice',
        mode: 'listen',
        facts: { target, set: work.set.id, beside: [long ? letter : withSign, third].sort(), options: offered },
        prompt: { text: TEXT.listen, speak: say(target) },
        options: offered.map((each) => letterTile(each)),
        answerIndex: offered.indexOf(target),
        explanation: long
          ? tell([`यह ${target} है।`, `${letter} में ${vowel} की मात्रा लगी है।`], hintFor(HINTS.letters, offered), `This says ${roman(target)}: ${roman(letter)} with the ${roman(target).slice(roman(letter).length - 1)} sign.`, letterTile(target))
          : tell([`यह ${target} है।`, 'इसमें कोई मात्रा नहीं है।'], hintFor(HINTS.letters, offered), `This says ${roman(target)}. It has no sign.`, letterTile(target)),
      };
    }
    const others = rng.sample(work.letters.filter((each) => each !== letter), 2);
    const consonants = rng.shuffle([letter, ...others]);
    return {
      type: 'matraBuilder',
      mode: 'listen',
      facts: { oracle: 'hindiBuild', target: withSign, set: work.set.id, tiles: [...consonants].sort() },
      prompt: { text: TEXT.listenBuild, speak: say(`${withSign} बनाओ।`) },
      consonants,
      matras: [...work.signs],
      answer: withSign,
      explanation: tell([`${letter} और ${vowel} की मात्रा मिलकर ${withSign} बनाते हैं।`], hintFor(HINTS.sign, [withSign]), `${roman(letter)} and the ${roman(withSign).slice(roman(letter).length - 1)} sign make ${roman(withSign)}.`, letterTile(withSign)),
    };
  },
};

// ---- 6. Read the akshara ----

// Every akshara a child can read so far: each taught letter bare, and with each taught sign.
function taughtAksharas(work: LetterWork): string[] {
  return work.letters.flatMap((letter) => [letter, ...work.signs.map((sign) => joined(letter, sign))]);
}

const readAkshara: Family = {
  itemTypes: ['choice'],
  maxLevel: () => 2,
  oracle: 'hindiPick',
  make: (work, level, rng): QuestionDraft => {
    if (level === 1) {
      // Hear one, tap it among three that differ in their letter and share their sign.
      const sign = rng.bool(0.7) ? rng.pick(work.signs) : null;
      const form = (letter: string): string => (sign === null ? letter : joined(letter, sign));
      const letter = rng.pick(work.letters);
      const far = work.letters.filter((each) => each !== letter && !soundsNear(each, letter));
      const others = rng.sample(far, 2).map(form);
      const target = form(letter);
      const offered = rng.shuffle([target, ...others]);
      return {
        type: 'choice',
        mode: 'listen',
        facts: { target, set: work.set.id, beside: [...others].sort(), options: offered },
        prompt: { text: TEXT.listen, speak: say(target) },
        options: offered.map((each) => letterTile(each)),
        answerIndex: offered.indexOf(target),
        explanation: tell([`यह ${target} है।`], hintFor(HINTS.letters, offered), `This says ${roman(target)}.`, letterTile(target)),
      };
    }
    // The other way round: read an akshara, find the picture whose word starts with it.
    const readable = new Set(taughtAksharas(work));
    const starts = startWords(work.set.level).filter((each) => readable.has(each.akshara));
    const target = rng.pick(starts);
    const everyStart = startWords(work.set.level).filter((each) => each.akshara !== target.akshara && each.word.id !== target.word.id);
    // One picture that starts with the same letter and another sign when there is one, and one that starts elsewhere.
    const sameLetter = everyStart.filter((each) => each.letter === target.letter);
    const elsewhere = everyStart.filter((each) => !soundsNear(each.letter, target.letter));
    const first = sameLetter.length > 0 && rng.bool(0.8) ? rng.pick(sameLetter) : rng.pick(elsewhere);
    const second = rng.pick(elsewhere.filter((each) => each.word.id !== first.word.id));
    const offered = rng.shuffle([target.word, first.word, second.word]);
    return {
      type: 'choice',
      mode: 'read',
      facts: { oracle: 'hindiStarts', start: target.akshara, kind: 'akshara', word: target.word.id, read: [target.akshara], set: work.set.id, beside: [first.word.id, second.word.id].sort(), options: offered.map((word) => word.id) },
      prompt: { text: TEXT.startsWithThis, speak: say(TEXT.startsWithThis) },
      stimulus: letterTile(target.akshara),
      options: offered.map((word) => quiet(word.emoji)),
      answerIndex: offered.indexOf(target.word),
      explanation: tell(
        [`यह ${target.akshara} है।`, `${target.word.hi} शब्द ${target.akshara} से शुरू होता है।`],
        hintFor(HINTS.starts, [target.akshara]),
        `This says ${roman(target.akshara)}. The word for ${target.word.en} starts with it.`,
        rowOf(letterTile(target.akshara), named(target.word)),
      ),
    };
  },
};

// ---- 7. Build the word from tiles ----

// The set's own words of two aksharas or more; the ones with a picture when there are enough of them.
function ownWords(work: LetterWork, pictured: boolean, most = 9): ReadWord[] {
  const own = work.words.filter((word) => word.fresh && word.parts.length >= 2 && word.parts.length <= most);
  const drawn = own.filter((word) => word.emoji !== null);
  return pictured && drawn.length >= 4 ? drawn : own;
}

// An akshara with the sign put on or taken off, or null when it is not a plain letter with or without that sign.
function toggled(akshara: string, sign: string): string | null {
  const made = parts(akshara);
  const letter = made.consonants[0];
  if (made.consonants.length !== 1 || letter === undefined || made.nukta || made.nasal !== null || made.visarga || made.halant) return null;
  if (made.matra === null) return joined(letter, sign);
  return made.matra === sign ? letter : null;
}

// Two tiles the word does not need: a part of the word with its sign changed, and another letter.
function spareTiles(work: LetterWork, word: ReadWord, rng: Rng): string[] {
  const sign = signOf(work);
  const changed = rng.shuffle(word.parts.flatMap((part) => toggled(part, sign) ?? [])).filter((tile) => !word.parts.includes(tile));
  const used = new Set(word.parts.map((part) => parts(part).consonants[0] ?? ''));
  const letters = rng.shuffle(work.letters.filter((letter) => !used.has(letter)));
  const others = letters.flatMap((letter) => [letter, joined(letter, sign)]).filter((tile) => !word.parts.includes(tile));
  const spare: string[] = [];
  for (const tile of [...changed.slice(0, 1), ...rng.shuffle(others.slice(0, 4)), ...changed.slice(1), ...others.slice(4)]) {
    if (spare.length < 2 && !spare.includes(tile)) spare.push(tile);
  }
  return spare;
}

const buildWord: Family = {
  itemTypes: ['aksharaTiles'],
  maxLevel: () => 3,
  oracle: 'hindiBuild',
  make: (work, level, rng): QuestionDraft => {
    // Level 1: short words with a picture. Level 2: every word with a picture. Level 3: any word of the set, heard.
    const words = level === 1 ? ownWords(work, true, 2) : level === 2 ? ownWords(work, true) : ownWords(work, false);
    const word = rng.pick(words);
    const bank = rng.shuffle([...word.parts, ...spareTiles(work, word, rng)]);
    return {
      type: 'aksharaTiles',
      mode: 'listen',
      facts: { target: word.hi, ...(word.id === null ? {} : { word: word.id }), set: work.set.id, tiles: [...bank].sort() },
      prompt: { text: TEXT.listenBuild, speak: say(`${word.hi}। यह शब्द बनाओ।`) },
      ...(word.emoji === null ? {} : { stimulus: quiet(word.emoji) }),
      slots: word.parts.length,
      bank,
      answer: word.hi,
      explanation: tell([`${listed(word.parts)} मिलकर ${word.hi} बनाते हैं।`], hintFor(HINTS.build, [word.hi]), `This word means ${word.en}.`, letterTile(word.hi)),
    };
  },
};

// ---- 8. Read the word, tap its picture ----

// Every decodable word so far that has a picture. The set's own come up more often.
function drawnWords(work: LetterWork): ReadWord[] {
  return work.words.filter((word) => word.emoji !== null && word.id !== null);
}

const firstLetter = (word: ReadWord): string => parts(word.parts[0] ?? '').consonants[0] ?? '';

const readWord: Family = {
  itemTypes: ['choice'],
  maxLevel: () => 2,
  oracle: 'hindiRead',
  make: (work, level, rng): QuestionDraft => {
    const drawn = drawnWords(work);
    const own = drawn.filter((word) => word.fresh);
    const short = own.filter((word) => word.parts.length <= 2);
    const targets = level === 1 && short.length >= 3 ? short : own.length >= 3 ? own : drawn;
    const target = rng.pick(targets);
    const rest = drawn.filter((word) => word.hi !== target.hi);
    // Level 1: pictures of words that start with another letter. Level 2: one that starts the same way, when there is one.
    const apart = rest.filter((word) => firstLetter(word) !== firstLetter(target));
    const alike = rest.filter((word) => firstLetter(word) === firstLetter(target));
    const first = level === 2 && alike.length > 0 ? rng.pick(alike) : rng.pick(apart.length >= 2 ? apart : rest);
    const second = rng.pick((apart.length >= 2 ? apart : rest).filter((word) => word.hi !== first.hi));
    const offered = rng.shuffle([target, first, second]);
    return {
      type: 'choice',
      mode: 'read',
      facts: { word: target.id ?? '', read: [target.hi], set: work.set.id, beside: [first.id ?? '', second.id ?? ''].sort(), options: offered.map((word) => word.id ?? '') },
      prompt: { text: TEXT.readWord, speak: say(TEXT.readWord) },
      stimulus: letterTile(target.hi),
      options: offered.map((word) => quiet(word.emoji ?? '')),
      answerIndex: offered.indexOf(target),
      explanation: tell([`यह शब्द ${target.hi} है।`], hintFor(HINTS.read, [target.hi]), `This word means ${target.en}.`, named({ hi: target.hi, emoji: target.emoji ?? '' })),
    };
  },
};

// ---- 9. Read a line ----

// The set's lines whose last word has a picture: the line is about that thing.
function drawnLines(work: LetterWork): { line: SetLine; word: ReadWord }[] {
  return work.lines.flatMap((line) => {
    const last = line.words[line.words.length - 1];
    const word = drawnWords(work).find((each) => each.hi === last);
    return word ? [{ line, word }] : [];
  });
}

// The words.ts ids of the words of a line that have one, for the listening gate: { words: [...] }, or nothing.
function lineIds(work: LetterWork, line: SetLine): { words?: string[] } {
  const ids = [...new Set(line.words.flatMap((written) => work.words.find((word) => word.hi === written)?.id ?? []))].sort();
  return ids.length > 0 ? { words: ids } : {};
}

function sameLine(work: LetterWork, rng: Rng): QuestionDraft {
  const line = rng.pick(work.lines);
  const same = rng.bool();
  // What is heard when it is not the line: the same words with the last one changed for another line's last word.
  const last = line.words[line.words.length - 1] ?? '';
  const lasts = [...new Set(work.lines.map((each) => each.words[each.words.length - 1] ?? ''))].filter((word) => word !== last && word.length > 0);
  const heard = same ? line.hi : `${line.hi.slice(0, line.hi.length - last.length)}${rng.pick(lasts)}`;
  return {
    type: 'choice',
    mode: 'look',
    fixedOrder: true,
    facts: { oracle: 'hindiLine', ask: 'same', line: line.hi, heard, ...lineIds(work, line), set: work.set.id, options: ['yes', 'no'] },
    prompt: { text: TEXT.sameLine, speak: say(`${heard}। क्या यही लिखा है?`) },
    stimulus: letterTile(line.hi, 'l'),
    options: [quiet('✅'), quiet('❌')],
    answerIndex: same ? 0 : 1,
    explanation: tell([`यहाँ ${line.hi} लिखा है।`, same ? 'हाँ, यही लिखा है।' : `तुमने ${heard} सुना।`], hintFor(HINTS.written, line.words), `It says: ${line.en}.`, letterTile(line.hi, 'l')),
  };
}

const readLine: Family = {
  itemTypes: ['choice'],
  maxLevel: () => 2,
  oracle: 'hindiLine',
  make: (work, level, rng): QuestionDraft => {
    const drawn = drawnLines(work);
    if (level === 2 || drawn.length === 0) return sameLine(work, rng);
    const target = rng.pick(drawn);
    const others = rng.sample(drawnWords(work).filter((word) => !target.line.words.includes(word.hi)), 2);
    const offered = rng.shuffle([target.word, ...others]);
    return {
      type: 'choice',
      mode: 'read',
      facts: { ask: 'picture', line: target.line.hi, read: [target.line.hi], ...lineIds(work, target.line), set: work.set.id, beside: others.map((word) => word.id ?? '').sort(), options: offered.map((word) => word.id ?? '') },
      prompt: { text: TEXT.readLine, speak: say(TEXT.readLine) },
      stimulus: letterTile(target.line.hi, 'l'),
      options: offered.map((word) => quiet(word.emoji ?? '')),
      answerIndex: offered.indexOf(target.word),
      explanation: tell([`यहाँ ${target.line.hi} लिखा है।`], hintFor(HINTS.line, target.line.words), `It says: ${target.line.en}.`, named({ hi: target.word.hi, emoji: target.word.emoji ?? '' })),
    };
  },
};

// ---- 10. Pick the right spelling ----

// Spellings that look like the word: the sign put on or taken off one akshara, or two.
export function lookAlikeSpellings(word: ReadWord, sign: string): string[] {
  const out = new Set<string>();
  const swap = (at: readonly number[]): void => {
    const made = word.parts.map((part, i) => (at.includes(i) ? toggled(part, sign) : part));
    if (made.every((part): part is string => part !== null)) out.add(made.join(''));
  };
  word.parts.forEach((_, i) => {
    swap([i]);
    word.parts.forEach((__, j) => {
      if (j > i) swap([i, j]);
    });
  });
  out.delete(word.hi);
  return [...out];
}

const pickSpelling: Family = {
  itemTypes: ['choice'],
  maxLevel: () => 2,
  oracle: 'hindiSpell',
  make: (work, level, rng): QuestionDraft => {
    const sign = signOf(work);
    const usable = (word: ReadWord): boolean => lookAlikeSpellings(word, sign).length >= 2;
    // Level 1: a picture, and three spellings. Level 2: a heard word, any word of the set.
    const words = (level === 1 ? ownWords(work, true) : ownWords(work, false)).filter(usable);
    const word = rng.pick(words);
    const others = rng.sample(lookAlikeSpellings(word, sign), 2);
    const offered = rng.shuffle([word.hi, ...others]);
    const base = { set: work.set.id, beside: [...others].sort(), options: offered, ...(word.id === null ? {} : { word: word.id }) };
    const options = offered.map((each) => letterTile(each, 'l'));
    const answerIndex = offered.indexOf(word.hi);
    if (level === 1 && word.emoji !== null) {
      return {
        type: 'choice',
        mode: 'read',
        facts: { ...base, spell: word.hi, read: [word.hi] },
        prompt: { text: TEXT.spell, speak: say(TEXT.spell) },
        stimulus: quiet(word.emoji),
        options,
        answerIndex,
        explanation: tell([`सही शब्द ${word.hi} है।`], hintFor(HINTS.spell, offered), `This is how the word for ${word.en} is written.`, letterTile(word.hi)),
      };
    }
    return {
      type: 'choice',
      mode: 'listen',
      facts: { ...base, oracle: 'hindiPick', target: word.hi },
      prompt: { text: TEXT.listen, speak: say(word.hi) },
      options,
      answerIndex,
      explanation: tell([`सही शब्द ${word.hi} है।`], hintFor(HINTS.listenWords, offered), `This word means ${word.en}.`, letterTile(word.hi)),
    };
  },
};

// The ten families, in ladder order. A set that teaches no sign has no skill 5.
export const LETTER_FAMILIES = { hearLetter, startsPicture, matchLetters, traceLetters, vowelSign, readAkshara, buildWord, readWord, readLine, pickSpelling } as const;
export type LetterFamily = keyof typeof LETTER_FAMILIES;

export function lettersGenerator(family: LetterFamily, skillId: string, setId: string, exampleSeed: number): SkillGenerator {
  return generator(LETTER_FAMILIES[family], skillId, setId, exampleSeed);
}

// Level 2, the first letters (set L1): H-2L1 to H-2L10.
export const LETTERS_2: readonly SkillGenerator[] = [
  lettersGenerator('hearLetter', 'H-2L1', 'L1', 2301),
  lettersGenerator('startsPicture', 'H-2L2', 'L1', 2302),
  lettersGenerator('matchLetters', 'H-2L3', 'L1', 2303),
  lettersGenerator('traceLetters', 'H-2L4', 'L1', 2304),
  lettersGenerator('vowelSign', 'H-2L5', 'L1', 2305),
  lettersGenerator('readAkshara', 'H-2L6', 'L1', 2306),
  lettersGenerator('buildWord', 'H-2L7', 'L1', 2307),
  lettersGenerator('readWord', 'H-2L8', 'L1', 2308),
  lettersGenerator('readLine', 'H-2L9', 'L1', 2309),
  lettersGenerator('pickSpelling', 'H-2L10', 'L1', 2310),
];
