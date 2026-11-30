// The facts each Hindi oracle reads (plan section 22; see ORACLE_FACTS in types.ts).
// hindiWord: a Hindi word heard or read (facts.word, in Devanagari) and what kind of thing it names (facts.kind:
// animal, colour or food). The oracle answers with the word's meaning in English, which must be one of facts.options.
// hindiEar: every ear-track question after the three first skills. facts.ask names what was asked ('word', 'command',
// 'size', 'count', 'yesNo', 'odd', 'frame', 'mentioned', 'same', 'story'); the oracle reads the facts that ask needs
// and answers from the Hindi data lists.
export const FACTS = { hindiWord: ['word', 'kind'], hindiEar: ['ask'] } as const satisfies Record<string, readonly string[]>;
