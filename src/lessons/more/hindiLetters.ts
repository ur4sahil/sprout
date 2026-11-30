import { hindiGlyph } from '../../content/data/hindi/strokes';
import { hindiWord } from '../../content/data/hindi/words';
import { roman } from '../../content/generators/hindi/lettersParts';
import { hi } from '../../engine/lang';
import type { Level, Question } from '../../engine/types';
import { aksharas } from '../../hindi/text';
import { art, picture, scene, text, turnQuestion } from '../build';
import type { Lesson, LessonPart, Moment, Piece } from '../types';

// Lessons for the Hindi letters track, level 2 (plan section 22): क ब स म प न ल and the long aa sign.
// Everything is said in Hindi and shown in Devanagari and pictures; a moment may carry one English line, which only
// a child in grade 1 or above is shown. The owner's pedagogy: slow, one thing at a time, I do, we do, you do, a
// quick check, a recap. A letter is met in this order: its sound, a picture word that starts with it, how it is
// written (one stroke a moment, the line on top last), then the child's turn.

const show = (m: Moment): LessonPart => ({ kind: 'show', moment: m });
const turn = (question: Question, why: Moment[]): LessonPart => ({ kind: 'turn', turn: { question, why } });

// One moment: a Hindi line written and said the same way, over a scene.
function say(line: string, pieces: Piece[], english?: string): Moment {
  return { say: [hi(line)], text: line, scene: scene(pieces), ...(english ? { english } : {}) };
}

const tile = (id: string, value: string, x: number, y: number, size = 2, lit = false): Piece => ({ id, look: text(value), x, y, w: size, h: size, ...(lit ? { lit: true } : {}) });
const pic = (id: string, emoji: string, x: number, y: number, size = 2, lit = false): Piece => ({ id, look: art(emoji), x, y, w: size, h: size, ...(lit ? { lit: true } : {}) });
const model = (id: string, glyph: string, drawn: number, x = 3.5, y = 0.4, size = 3.4): Piece => ({ id, look: { kind: 'strokes', glyph, drawn }, x, y, w: size, h: size });

const strokesOf = (glyph: string): number => hindiGlyph(glyph)?.strokes.length ?? 0;

// The picture word each first letter is met with: a word a child hears at Hindi level 1.
const MEET: Readonly<Record<string, string>> = { क: 'kela', ब: 'billi', स: 'seb', म: 'machhli', प: 'pani', न: 'naak', ल: 'ladka' };
const meetWord = (letter: string): { hi: string; emoji: string; en: string } => {
  const word = hindiWord(MEET[letter] ?? '');
  return { hi: word.hi, emoji: word.emoji ?? '', en: word.en };
};

// Its sound, then a picture word that starts with it.
function meet(letter: string): Moment[] {
  const word = meetWord(letter);
  return [
    say(`यह ${letter} है।`, [tile(`t-${letter}`, letter, 4, 0.8, 2.2, true)], `This is the letter ${roman(letter)}.`),
    say(`${letter}। ${word.hi}।`, [tile(`t-${letter}`, letter, 2, 0.8, 2.2), pic(`p-${letter}`, word.emoji, 6, 0.9, 2, true)]),
    say(`${word.hi} शब्द ${letter} से शुरू होता है।`, [tile(`t-${letter}`, letter, 2, 0.8, 2.2, true), pic(`p-${letter}`, word.emoji, 6, 0.9, 2)], `The word for ${word.en} starts with ${roman(letter)}.`),
  ];
}

// How it is written: one more stroke in each moment, the line on top last.
function write(letter: string): Moment[] {
  const total = strokesOf(letter);
  const id = `w-${letter}`;
  const out = [say(`देखो, ${letter} ऐसे लिखते हैं।`, [model(id, letter, 0)], `This is how to write ${roman(letter)}.`)];
  for (let drawn = 1; drawn <= total; drawn += 1) {
    const line = drawn === total ? 'सबसे बाद में ऊपर की रेखा।' : drawn === 1 ? 'पहले यह।' : drawn % 2 === 0 ? 'फिर यह।' : 'अब यह।';
    out.push(say(line, [model(id, letter, drawn)], drawn === total ? 'The line on top comes last.' : undefined));
  }
  return out;
}

// The why of a turn whose right answer is one of its options: a line, with that very option on the stage.
function shown(question: Question, lines: readonly string[], more: Piece[] = []): Moment[] {
  const right = question.type === 'choice' ? question.options[question.answerIndex] : undefined;
  const answer: Piece[] = right ? [{ id: 'right', look: picture(right), x: 4, y: 0.8, w: 2.2, h: 2.2, lit: true }] : [];
  return lines.map((line, i) => say(line, i === lines.length - 1 ? [...more, ...answer] : more));
}

const ask = (skillId: string, level: Level, accept: (facts: Record<string, unknown>) => boolean): Question => turnQuestion(skillId, level, accept);
const first = (value: unknown): unknown => (Array.isArray(value) ? value[0] : undefined);

// ---- H-2L1 Hear it, find the letter: क, ब, स ----

function hearLesson(): Lesson {
  const parts: LessonPart[] = [];
  for (const letter of ['क', 'ब', 'स']) {
    parts.push(...meet(letter).map(show));
    // The first of them is also written, a stroke at a time. Every letter is written in the tracing lesson.
    if (letter === 'क') parts.push(...write(letter).map(show));
    const question = ask('H-2L1', 1, (facts) => facts.target === letter);
    parts.push(turn(question, shown(question, [`फिर से सुनो। ${letter}।`, `यह ${letter} है।`])));
  }
  parts.push(show(say('क। ब। स।', [tile('r0', 'क', 1.5, 0.9), tile('r1', 'ब', 4, 0.9), tile('r2', 'स', 6.5, 0.9)])));
  return { parts };
}

// ---- H-2L2 Letter to picture: म, प, न, ल ----

function pictureLesson(): Lesson {
  const parts: LessonPart[] = [];
  for (const letter of ['म', 'प', 'न', 'ल']) {
    parts.push(...meet(letter).map(show));
    if (letter === 'प' || letter === 'ल') {
      const question = ask('H-2L2', 1, (facts) => facts.start === letter);
      const word = hindiWord(String(question.facts.word));
      parts.push(turn(question, [say(`${word.hi}। ${word.hi} शब्द ${letter} से शुरू होता है।`, [tile('why-t', letter, 2, 0.8, 2.2), pic('why-p', word.emoji ?? '', 6, 0.9, 2, true)])]));
    }
  }
  parts.push(show(say('म। प। न। ल।', [tile('r0', 'म', 0.6, 0.9), tile('r1', 'प', 2.9, 0.9), tile('r2', 'न', 5.2, 0.9), tile('r3', 'ल', 7.5, 0.9)])));
  return { parts };
}

// ---- H-2L3 Match letters and pictures ----

function matchWhy(question: Question): Moment[] {
  if (question.type !== 'match') return [];
  const letters = (question.facts.letters as string[]) ?? [];
  const ids = (question.facts.words as string[]) ?? [];
  return question.answerPairs.map(([left, right]) => {
    const word = hindiWord(ids[right] ?? '');
    const letter = letters[left] ?? '';
    return say(`${word.hi} शब्द ${letter} से शुरू होता है।`, [tile(`m-${left}`, letter, 2, 0.8, 2.2, true), pic(`mp-${left}`, word.emoji ?? '', 6, 0.9, 2, true)]);
  });
}

function matchLesson(): Lesson {
  const row = (lit: number): Piece[] => [
    ...['क', 'म', 'ल'].map((letter, i) => tile(`a${i}`, letter, 1 + i * 3, 0.2, 1.6, i === lit)),
    ...['क', 'म', 'ल'].map((letter, i) => pic(`b${i}`, meetWord(letter).emoji, 1 + i * 3, 2.6, 1.6, i === lit)),
  ];
  const parts: LessonPart[] = [show(say('हर अक्षर का एक चित्र है।', row(-1), 'Each letter has a picture.'))];
  ['क', 'म', 'ल'].forEach((letter, i) => parts.push(show(say(`${meetWord(letter).hi} शब्द ${letter} से शुरू होता है।`, row(i)))));
  parts.push(show(say('अब तुम मिलाओ।', row(-1), 'Now you match them.')));
  const one = ask('H-2L3', 1, () => true);
  const two = ask('H-2L3', 1, (facts) => JSON.stringify(facts.letters) !== JSON.stringify(one.facts.letters));
  parts.push(turn(one, matchWhy(one)), show(say('बहुत अच्छे। एक बार और।', row(-1))), turn(two, matchWhy(two)));
  parts.push(show(say('हर चित्र का नाम बोलो। पहली आवाज़ सुनो।', row(-1), 'Say each picture. Listen for its first sound.')));
  return { parts };
}

// ---- H-2L4 Trace the letters: म, प, न, ल ----

function traceLesson(): Lesson {
  const parts: LessonPart[] = [];
  for (const letter of ['म', 'प', 'न', 'ल']) {
    parts.push(...write(letter).map(show));
    const question = ask('H-2L4', 1, (facts) => facts.glyph === letter);
    parts.push(turn(question, [say('बिंदु से शुरू करो और तीर के साथ चलो।', [model(`w-${letter}`, letter, strokesOf(letter))], 'Start at the dot and follow the arrow.')]));
  }
  parts.push(show(say('ऊपर की रेखा हमेशा सबसे बाद में।', [tile('r0', 'म', 0.6, 0.9), tile('r1', 'प', 2.9, 0.9), tile('r2', 'न', 5.2, 0.9), tile('r3', 'ल', 7.5, 0.9)], 'The line on top always comes last.')));
  return { parts };
}

// ---- H-2L5 The long aa sign ----

// A letter, its sign and what they make: क and the sign, then का.
function joinScene(letter: string, made: string, sign: string, step: 0 | 1 | 2): Piece[] {
  const pieces: Piece[] = [tile('j-letter', letter, 1, 0.8, 2.2, step === 0)];
  if (step >= 1) pieces.push({ id: 'j-sign', look: { kind: 'strokes', glyph: sign, drawn: strokesOf(sign) }, x: 3.6, y: 0.6, w: 2.4, h: 2.4, lit: step === 1 });
  if (step >= 2) pieces.push(tile('j-arrow', '→', 6, 1.2, 1.2), tile('j-made', made, 7.3, 0.8, 2.2, true));
  return pieces;
}

function signLesson(): Lesson {
  const sign = hindiGlyphOf('का');
  const parts: LessonPart[] = [
    show(say('यह क है।', joinScene('क', 'का', sign, 0), 'This is ka.')),
    show(say('यह आ की मात्रा है।', joinScene('क', 'का', sign, 1), 'This is the aa sign.')),
    show(say('क में आ की मात्रा लगी, तो का बना।', joinScene('क', 'का', sign, 2), 'ka with the aa sign makes kaa.')),
    show(say('क की आवाज़ छोटी है।', [tile('s0', 'क', 2, 0.8, 2.2, true), tile('s1', 'का', 6, 0.8, 2.2)], 'ka is a short sound.')),
    show(say('का की आवाज़ लंबी है।', [tile('s0', 'क', 2, 0.8, 2.2), tile('s1', 'का', 6, 0.8, 2.2, true)], 'kaa is a long sound.')),
  ];
  const heard = ask('H-2L5', 1, (facts) => facts.target === 'का');
  parts.push(turn(heard, shown(heard, ['फिर से सुनो। का।', 'क में आ की मात्रा लगी है। यह का है।'])));
  parts.push(show(say('अब म देखो।', joinScene('म', 'मा', sign, 0))), show(say('म में आ की मात्रा लगी, तो मा बना।', joinScene('म', 'मा', sign, 2), 'ma with the aa sign makes maa.')));
  const built = ask('H-2L5', 2, (facts) => facts.target === 'मा');
  parts.push(turn(built, [say('म और आ की मात्रा मिलकर मा बनाते हैं।', joinScene('म', 'मा', sign, 2))]));
  parts.push(show(say('मात्रा लगी, तो आवाज़ लंबी हो गई।', [tile('s0', 'का', 2, 0.8, 2.2), tile('s1', 'मा', 6, 0.8, 2.2)], 'With the sign, the sound is long.')));
  return { parts };
}

// The vowel sign of an akshara: the stroke data's key for it.
function hindiGlyphOf(akshara: string): string {
  return [...akshara.normalize('NFC')].slice(1).join('');
}

// ---- H-2L6 Read the sound ----

function soundLesson(): Lesson {
  const pair = (bare: string, long: string, lit: 0 | 1): Piece[] => [tile('q0', bare, 2, 0.8, 2.2, lit === 0), tile('q1', long, 6, 0.8, 2.2, lit === 1)];
  const parts: LessonPart[] = [
    show(say('यह ब है।', pair('ब', 'बा', 0), 'This says ba.')),
    show(say('ब में आ की मात्रा लगी, तो बा बना।', pair('ब', 'बा', 1), 'With the aa sign it says baa.')),
    show(say('यह न है।', pair('न', 'ना', 0))),
    show(say('और यह ना है।', pair('न', 'ना', 1))),
  ];
  const heard = ask('H-2L6', 1, (facts) => facts.target === 'बा');
  parts.push(turn(heard, shown(heard, ['फिर से सुनो। बा।', 'यह बा है।'])));
  parts.push(show(say('नाक। नाक शब्द ना से शुरू होता है।', [tile('q1', 'ना', 2, 0.8, 2.2, true), pic('q2', hindiWord('naak').emoji ?? '', 6, 0.9, 2)], 'The word for nose starts with naa.')));
  const read = ask('H-2L6', 2, (facts) => facts.start === 'का');
  const word = hindiWord(String(read.facts.word));
  parts.push(turn(read, shown(read, ['यह का है।', `${word.hi} शब्द का से शुरू होता है।`], [tile('why-t', 'का', 0.8, 0.8, 2.2)])));
  parts.push(show(say('बा। ना। का।', [tile('r0', 'बा', 1.2, 0.9), tile('r1', 'ना', 4, 0.9), tile('r2', 'का', 6.8, 0.9)])));
  return { parts };
}

// ---- H-2L7 Build the word ----

// A word's tiles side by side, then the word itself.
function blend(prefix: string, pieces: readonly string[], word: string, emoji: string | null, step: 'parts' | 'word', lit = -1): Piece[] {
  const out: Piece[] = pieces.map((each, i) => tile(`${prefix}${i}`, each, 0.8 + i * 2.1, 0.9, 1.9, i === lit));
  if (step === 'word') out.push(tile(`${prefix}arrow`, '→', 0.8 + pieces.length * 2.1, 1.3, 1), tile(`${prefix}word`, word, 2 + pieces.length * 2.1, 0.9, 1.9 + pieces.length * 0.5, true));
  if (emoji) out.push(pic(`${prefix}pic`, emoji, 4, 3.6, 1.8));
  return out;
}

function buildLesson(): Lesson {
  const bus = hindiWord('bas').emoji;
  const ear = hindiWord('kaan').emoji;
  const parts: LessonPart[] = [
    show(say('बस।', [pic('bpic', bus ?? '', 4, 1, 2.4, true)], 'Bus.')),
    show(say('धीरे धीरे बोलो। ब। स।', blend('b', ['ब', 'स'], 'बस', bus, 'parts'), 'Say it slowly.')),
    show(say('ब और स मिलकर बस बनाते हैं।', blend('b', ['ब', 'स'], 'बस', bus, 'word'))),
    show(say('अब कान। का। न।', blend('k', ['का', 'न'], 'कान', ear, 'parts'))),
    show(say('का और न मिलकर कान बनाते हैं।', blend('k', ['का', 'न'], 'कान', ear, 'word'))),
  ];
  for (const target of ['कप', 'नाक']) {
    const question = ask('H-2L7', 1, (facts) => facts.target === target);
    const ordered = aksharas(target);
    parts.push(turn(question, [say(`${ordered.join(' और ')} मिलकर ${target} बनाते हैं।`, blend('y', ordered, target, null, 'word'))]));
  }
  parts.push(show(say('पहले सुनो, फिर अक्षर जोड़ो।', blend('b', ['ब', 'स'], 'बस', bus, 'word'), 'Listen first, then join the letters.')));
  return { parts };
}

// ---- H-2L8 Read the word ----

function readLesson(): Lesson {
  const bus = hindiWord('bas').emoji;
  const ear = hindiWord('kaan').emoji;
  const parts: LessonPart[] = [
    show(say('हर अक्षर की आवाज़ बोलो।', blend('b', ['ब', 'स'], 'बस', null, 'parts'), "Say each letter's sound.")),
    show(say('ब।', blend('b', ['ब', 'स'], 'बस', null, 'parts', 0))),
    show(say('स।', blend('b', ['ब', 'स'], 'बस', null, 'parts', 1))),
    show(say('अब मिलाकर पढ़ो। बस।', blend('b', ['ब', 'स'], 'बस', bus, 'word'), 'Now read them together.')),
    show(say('का।', blend('k', ['का', 'न'], 'कान', null, 'parts', 0))),
    show(say('न।', blend('k', ['का', 'न'], 'कान', null, 'parts', 1))),
    show(say('मिलाकर पढ़ो। कान।', blend('k', ['का', 'न'], 'कान', ear, 'word'))),
  ];
  for (const target of ['कप', 'नाक']) {
    const question = ask('H-2L8', 1, (facts) => first(facts.read) === target);
    parts.push(turn(question, shown(question, [`यह शब्द ${target} है।`], [tile('why-w', target, 0.8, 0.8, 2.6)])));
  }
  parts.push(show(say('पहले हर अक्षर, फिर पूरा शब्द।', blend('b', ['ब', 'स'], 'बस', bus, 'word'), 'First each letter, then the whole word.')));
  return { parts };
}

// ---- H-2L9 Read the line ----

function lineLesson(): Lesson {
  const bus = hindiWord('bas').emoji ?? '';
  const words = (lit: number): Piece[] => [tile('l0', 'लाल', 1, 0.8, 2.6, lit === 0), tile('l1', 'बस', 4.4, 0.8, 2.2, lit === 1)];
  const parts: LessonPart[] = [
    show(say('एक एक शब्द पढ़ो।', words(-1), 'Read one word at a time.')),
    show(say('लाल।', words(0), 'Red.')),
    show(say('बस।', words(1), 'Bus.')),
    show(say('लाल बस।', [...words(-1), pic('lpic', bus, 7.4, 0.9, 2, true)], 'A red bus.')),
  ];
  const drawn = ask('H-2L9', 1, (facts) => facts.line === 'लाल कमल');
  parts.push(turn(drawn, shown(drawn, ['लाल। कमल।', 'यहाँ लाल कमल लिखा है।'], [tile('why-l', 'लाल कमल', 0.4, 0.9, 3.2)])));
  parts.push(show(say('अब पढ़ो और सुनो। क्या दोनों एक जैसे हैं?', words(-1), 'Now read and listen. Are they the same?')));
  const same = ask('H-2L9', 2, (facts) => facts.line === 'काका का कप' && facts.heard === facts.line);
  parts.push(turn(same, shown(same, ['काका। का। कप।', 'हाँ, यही लिखा है।'], [tile('why-l', 'काका का कप', 0.2, 0.9, 3.6)])));
  parts.push(show(say('हर शब्द पढ़ो, फिर पूरी बात।', [...words(-1), pic('lpic', bus, 7.4, 0.9, 2)], 'Read each word, then the whole line.')));
  return { parts };
}

// ---- H-2L10 Pick the right spelling ----

function spellLesson(): Lesson {
  const pair = (lit: 0 | 1 | -1): Piece[] => [tile('c0', 'कम', 1.4, 0.8, 2.6, lit === 0), tile('c1', 'काम', 5.6, 0.8, 2.6, lit === 1)];
  const parts: LessonPart[] = [
    show(say('ये दो शब्द एक जैसे दिखते हैं।', pair(-1), 'These two words look alike.')),
    show(say('यह कम है।', pair(0), 'This says kam.')),
    show(say('यह काम है।', pair(1), 'This says kaam.')),
    show(say('आ की मात्रा से आवाज़ लंबी हो जाती है।', pair(1), 'The aa sign makes the sound long.')),
  ];
  const drawn = ask('H-2L10', 1, (facts) => facts.spell === 'कान');
  parts.push(turn(drawn, shown(drawn, ['का। न।', 'सही शब्द कान है।'])));
  parts.push(show(say('अब सुनो और सही शब्द चुनो।', pair(-1), 'Now listen and choose the right word.')));
  const heard = ask('H-2L10', 2, (facts) => facts.target === 'काम');
  parts.push(turn(heard, shown(heard, ['फिर से सुनो। काम।', 'सही शब्द काम है।'])));
  parts.push(show(say('मात्रा को ध्यान से देखो।', pair(-1), 'Look closely at the sign.')));
  return { parts };
}

export const LESSONS: Readonly<Record<string, () => Lesson>> = {
  'H-2L1': hearLesson,
  'H-2L2': pictureLesson,
  'H-2L3': matchLesson,
  'H-2L4': traceLesson,
  'H-2L5': signLesson,
  'H-2L6': soundLesson,
  'H-2L7': buildLesson,
  'H-2L8': readLesson,
  'H-2L9': lineLesson,
  'H-2L10': spellLesson,
};
