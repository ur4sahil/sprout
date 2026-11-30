// What the two Hindi answer components are given and report. They are typed here, beside the text layer, until
// the engine gains Hindi question types; the shapes follow the engine's `tiles` question so the wiring is direct.

// Build a word from akshara tiles. Each bank entry is one whole akshara (का, स्ते, र्म); `slots` is how many the
// word has. To mark: `sameWord(response.tiles.join(''), answer)` from `src/hindi/text.ts`.
export interface AksharaTilesQuestion {
  slots: number;
  bank: string[];
}

// Make one akshara from a consonant and a sign. `consonants` are consonants or joined clusters (क, ज़, क्ष);
// `matras` are vowel signs, or an anusvara, chandrabindu or visarga, never ''. The answer is `[consonant, sign]`:
// to mark, `sameWord(withMatra(tiles[0], tiles[1]), answer)`.
export interface MatraBuilderQuestion {
  consonants: string[];
  matras: string[];
}

// Both report the engine's own `tiles` response, in canonical spelling.
export interface HindiTilesResponse {
  tiles: string[];
}

export interface HindiItemProps<Q> {
  question: Q;
  disabled: boolean; // inputs lock on submit
  // The child's answer so far, or null while it is not yet complete.
  onChange: (response: HindiTilesResponse | null) => void;
  // True once this answer has been marked right: the component plays its own small celebration.
  right?: boolean;
}
