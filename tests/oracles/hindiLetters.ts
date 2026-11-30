import { SETS } from '../../src/content/data/hindi/decodable';
import { hindiGlyph } from '../../src/content/data/hindi/strokes';
import { HINDI_WORDS } from '../../src/content/data/hindi/words';
import { aksharas, canonical, decodable, parts, sameWord } from '../../src/hindi/text';
import type { Facts } from '../../src/engine/types';
import type { Oracle } from './types';
import { list, text } from './types';

// The Hindi letters track (plan section 22). Each oracle works its answer out from the Hindi data and the text
// layer alone, never from a generator, and refuses a question that shows a child something not yet taught:
// every letter, akshara, word and line a question holds must be decodable from its letter set.

// What a child has been taught once the set is done, worked out here from the set list.
function taught(facts: Facts): Set<string> {
  const id = text(facts, 'set');
  const out = new Set<string>();
  for (const set of SETS) {
    for (const unit of set.teaches) out.add(unit);
    if (set.id === id) return out;
  }
  throw new Error(`oracle: no letter set "${id}"`);
}

function mustRead(what: string, facts: Facts): void {
  const result = decodable(what, taught(facts));
  if (!result.ok) throw new Error(`oracle: "${what}" needs ${result.missing.join(' ')}, which set ${text(facts, 'set')} has not taught`);
}

function strings(facts: Facts, name: string): string[] {
  return list(facts, name).map((value) => {
    if (typeof value !== 'string') throw new Error(`oracle: facts.${name} holds something that is not text`);
    return value;
  });
}

function wordOf(id: string): string {
  const word = HINDI_WORDS.find((each) => each.id === id);
  if (!word) throw new Error(`oracle: no Hindi word "${id}"`);
  return word.hi;
}

// The one option that passes, as an index. None, or more than one, is a broken question.
function only(options: readonly string[], passes: (option: string) => boolean, what: string): number {
  const right = options.flatMap((option, index) => (passes(option) ? [index] : []));
  if (right.length !== 1) throw new Error(`oracle: ${right.length} options ${what}`);
  return right[0] as number;
}

// Heard, then found among the options: the option written the same way. Every option must be readable, and no two
// may be one spelling.
export const hindiPick: Oracle = (facts) => {
  const target = text(facts, 'target');
  const options = strings(facts, 'options');
  for (const option of options) mustRead(option, facts);
  if (new Set(options.map((option) => canonical(option))).size !== options.length) throw new Error('oracle hindiPick: two options are the same');
  return { kind: 'index', index: only(options, (option) => sameWord(option, target), `are "${target}"`) };
};

// Which picture's word starts with the letter (its first consonant) or with the akshara (its whole first syllable).
function startsWith(word: string, start: string, kind: string): boolean {
  const first = aksharas(canonical(word))[0] ?? '';
  if (kind === 'akshara') return first === canonical(start);
  const made = parts(first);
  return made.consonants.length === 1 && !made.nukta && made.consonants[0] === start;
}

export const hindiStarts: Oracle = (facts) => {
  const start = text(facts, 'start');
  const kind = text(facts, 'kind');
  if (kind !== 'letter' && kind !== 'akshara') throw new Error(`oracle hindiStarts: kind ${kind}`);
  if (typeof facts.set === 'string') mustRead(start, facts);
  const options = strings(facts, 'options');
  return { kind: 'index', index: only(options, (id) => startsWith(wordOf(id), start, kind), `start with ${start}`) };
};

export const hindiMatch: Oracle = (facts) => {
  const letters = strings(facts, 'letters');
  const words = strings(facts, 'words');
  if (typeof facts.set === 'string') for (const letter of letters) mustRead(letter, facts);
  return { kind: 'pairs', pairs: letters.map((letter, i): [number, number] => [i, only(words, (id) => startsWith(wordOf(id), letter, 'letter'), `start with ${letter}`)]) };
};

// A letter or sign to trace: it must be taught, and the app must know how it is written.
export const hindiTrace: Oracle = (facts) => {
  const glyph = text(facts, 'glyph');
  if (!taught(facts).has(glyph)) throw new Error(`oracle hindiTrace: ${glyph} is not taught by set ${text(facts, 'set')}`);
  if (hindiGlyph(glyph) === undefined) throw new Error(`oracle hindiTrace: no strokes for ${glyph}`);
  return { kind: 'value', value: glyph };
};

// A word or an akshara to build: it and every tile must be readable.
export const hindiBuild: Oracle = (facts) => {
  const target = text(facts, 'target');
  mustRead(target, facts);
  for (const tile of strings(facts, 'tiles')) mustRead(tile, facts);
  return { kind: 'value', value: canonical(target) };
};

// A word to read: the picture whose word it is.
export const hindiRead: Oracle = (facts) => {
  const [word] = strings(facts, 'read');
  if (word === undefined) throw new Error('oracle hindiRead: nothing to read');
  mustRead(word, facts);
  return { kind: 'index', index: only(strings(facts, 'options'), (id) => sameWord(wordOf(id), word), `are "${word}"`) };
};

// A line to read. 'picture': the picture of the thing the line is about, its last word. 'same': whether the line
// heard is the line written.
export const hindiLine: Oracle = (facts) => {
  const line = text(facts, 'line');
  mustRead(line, facts);
  if (!SETS.some((set) => set.lines.some((each) => sameWord(each.hi.replace(/[।!?]+$/u, '').trim(), line)))) throw new Error(`oracle hindiLine: "${line}" is not a line of the letter sets`);
  const ask = text(facts, 'ask');
  if (ask === 'same') {
    mustRead(text(facts, 'heard'), facts);
    return { kind: 'value', value: sameWord(text(facts, 'heard'), line) ? 'yes' : 'no' };
  }
  if (ask !== 'picture') throw new Error(`oracle hindiLine: ask ${ask}`);
  const words = line.split(/[\s,]+/u).filter((word) => word.length > 0);
  const last = words[words.length - 1] ?? '';
  const options = strings(facts, 'options');
  // No other picture may show a word of the line.
  for (const id of options) if (!sameWord(wordOf(id), last) && words.some((word) => sameWord(wordOf(id), word))) throw new Error(`oracle hindiLine: the picture of ${id} is in the line too`);
  return { kind: 'index', index: only(options, (id) => sameWord(wordOf(id), last), `are "${last}"`) };
};

// The right spelling of a word, among spellings that look like it.
export const hindiSpell: Oracle = (facts) => {
  const word = wordOf(text(facts, 'word'));
  const options = strings(facts, 'options');
  for (const option of options) mustRead(option, facts);
  return { kind: 'index', index: only(options, (option) => sameWord(option, word), `spell "${word}"`) };
};

export const HINDI_LETTERS = { hindiPick, hindiStarts, hindiMatch, hindiTrace, hindiBuild, hindiRead, hindiLine, hindiSpell };
