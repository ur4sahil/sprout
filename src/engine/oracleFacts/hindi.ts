// The facts each Hindi oracle reads (plan section 22; see ORACLE_FACTS in types.ts).
// hindiWord: a Hindi word heard or read (facts.word, in Devanagari) and what kind of thing it names (facts.kind:
// animal, colour or food). The oracle answers with the word's meaning in English, which must be one of facts.options.
export const FACTS = { hindiWord: ['word', 'kind'] } as const satisfies Record<string, readonly string[]>;
