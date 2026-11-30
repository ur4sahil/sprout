// The facts each oracle of the Hindi letters track reads (plan section 22; see ORACLE_FACTS in types.ts).
// `set` is the letter set of src/content/data/hindi/decodable.ts the question belongs to: every oracle checks that
// what the child must read is decodable from the letters taught by that set.
// hindiPick: something heard (facts.target: a letter, an akshara or a word) to find among facts.options.
// hindiStarts: a letter or an akshara (facts.start, facts.kind 'letter' or 'akshara') and pictures named by their
//   words.ts ids (facts.options): which word starts with it.
// hindiMatch: letters (facts.letters) and picture words by id (facts.words): which word starts with which letter.
// hindiTrace: a letter or sign to trace (facts.glyph).
// hindiBuild: a word or an akshara to build (facts.target) from tiles (facts.tiles).
// hindiRead: a word to read (facts.read) and pictures by word id (facts.options).
// hindiLine: a line to read (facts.line); facts.ask 'picture' (pictures by word id) or 'same' (was it facts.heard).
// hindiSpell: a word by its id (facts.word) and spellings to choose from (facts.options).
export const FACTS = {
  hindiPick: ['target', 'set', 'options'],
  hindiStarts: ['start', 'kind', 'options'],
  hindiMatch: ['letters', 'words'],
  hindiTrace: ['glyph', 'set'],
  hindiBuild: ['target', 'set', 'tiles'],
  hindiRead: ['read', 'options', 'set'],
  hindiLine: ['ask', 'line', 'set', 'options'],
  hindiSpell: ['word', 'options', 'set'],
} as const satisfies Record<string, readonly string[]>;
