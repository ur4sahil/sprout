import type { Oracle } from './types';
import { text } from './types';

// Hindi first words (plan section 22), checked against a list of its own: each word, what kind of thing it names
// and what it means. Typed here by hand, apart from the generators' lists, so a wrong picture beside a word in one
// is caught by the other. A colour's meaning is its English colour name.
const WORDS: Record<string, { kind: 'animal' | 'colour' | 'food'; means: string }> = {
  बिल्ली: { kind: 'animal', means: 'cat' },
  कुत्ता: { kind: 'animal', means: 'dog' },
  गाय: { kind: 'animal', means: 'cow' },
  हाथी: { kind: 'animal', means: 'elephant' },
  बंदर: { kind: 'animal', means: 'monkey' },
  मछली: { kind: 'animal', means: 'fish' },
  घोड़ा: { kind: 'animal', means: 'horse' },
  शेर: { kind: 'animal', means: 'lion' },
  लाल: { kind: 'colour', means: 'red' },
  नीला: { kind: 'colour', means: 'blue' },
  पीला: { kind: 'colour', means: 'yellow' },
  हरा: { kind: 'colour', means: 'green' },
  काला: { kind: 'colour', means: 'black' },
  सफ़ेद: { kind: 'colour', means: 'white' },
  दूध: { kind: 'food', means: 'milk' },
  पानी: { kind: 'food', means: 'water' },
  केला: { kind: 'food', means: 'banana' },
  सेब: { kind: 'food', means: 'apple' },
  रोटी: { kind: 'food', means: 'roti' },
  अंडा: { kind: 'food', means: 'egg' },
  चावल: { kind: 'food', means: 'rice' },
  आम: { kind: 'food', means: 'mango' },
};
// Spellings are compared in one normal form, so a nukta typed as one character or as two is the same word.
const BY_WORD = new Map(Object.entries(WORDS).map(([word, entry]) => [word.normalize('NFC'), entry]));

// The meaning of a Hindi word of the kind named. It must be one of the question's options.
export const hindiWord: Oracle = (facts) => {
  const word = text(facts, 'word');
  const kind = text(facts, 'kind');
  const entry = BY_WORD.get(word.normalize('NFC'));
  if (!entry) throw new Error(`oracle hindiWord: ${word} is not a word it knows`);
  if (entry.kind !== kind) throw new Error(`oracle hindiWord: ${word} is ${entry.kind}, not ${kind}`);
  return { kind: 'value', value: entry.means };
};
