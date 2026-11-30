// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { questionKey } from '../../src/engine/canonical';
import { givesAway } from '../../src/engine/giveaway';
import { hi } from '../../src/engine/lang';
import type { Explanation, Question, Say, Visual } from '../../src/engine/types';
import { validateQuestion } from '../../src/engine/validate';

// Validation is language-aware (plan section 22): Hindi is held to rules of its own where the English ones cannot
// read it, and no English rule is any looser for it.

const picture = (emoji: string): Visual => ({ kind: 'emojiGroup', emoji, count: 1, layout: 'row' });
const word = (value: string, speak?: Say): Visual => ({ kind: 'text', value, size: 'l', ...(speak ? { speak } : {}) });

function stamp<T extends Question>(question: T): T {
  return { ...question, key: questionKey(question.skillId, question.level, question.facts) };
}

const GOOD_EXPLANATION: Explanation = { speak: [hi('यह बिल्ली है।')], steps: ['यह बिल्ली है।'], stepsSay: [[hi('यह बिल्ली है।')]], visual: { ...picture('🐱'), speak: [hi('बिल्ली')] }, hint: { text: 'फिर से सुनो।', say: [hi('फिर से सुनो।')] }, english: 'This is the cat.' };

// A Hindi listen question: hear "बिल्ली कहाँ है?", tap the cat.
function listen(change: { prompt?: Question['prompt']; explanation?: Partial<Explanation>; options?: Visual[]; facts?: Question['facts'] } = {}): Question {
  return stamp({
    skillId: 'H-1E1',
    level: 1,
    seed: 1,
    key: '',
    facts: change.facts ?? { target: 'बिल्ली', word: 'बिल्ली', kind: 'animal', options: ['cat', 'dog', 'cow'] },
    mode: 'listen',
    type: 'choice',
    prompt: change.prompt ?? { text: 'सुनो और चुनो।', speak: [hi('बिल्ली कहाँ है?')] },
    options: change.options ?? [picture('🐱'), picture('🐶'), picture('🐮')],
    answerIndex: 0,
    explanation: { ...GOOD_EXPLANATION, ...change.explanation },
  } as Question);
}

// A Hindi read question: read "बस", tap the bus.
function read(change: { speak?: Say; options?: Visual[]; hint?: Explanation['hint'] } = {}): Question {
  return stamp({
    skillId: 'H-2L1',
    level: 1,
    seed: 1,
    key: '',
    facts: { read: 'बस', word: 'बस', kind: 'thing', options: ['bus', 'tap'] },
    mode: 'read',
    type: 'choice',
    prompt: { text: 'पढ़ो और चुनो।', speak: change.speak ?? [hi('पढ़ो और चुनो।')] },
    stimulus: word('बस'),
    options: change.options ?? [picture('🚌'), picture('🚰')],
    answerIndex: 0,
    explanation: { speak: [hi('यह बस है।')], steps: ['यह बस है।'], stepsSay: [[hi('यह बस है।')]], ...(change.hint ? { hint: change.hint } : {}) },
  } as Question);
}

// An English question, as every question before Hindi was.
function english(change: { prompt?: Question['prompt']; explanation?: Explanation } = {}): Question {
  return stamp({
    skillId: 'T-1',
    level: 1,
    seed: 1,
    key: '',
    facts: { n: 3, options: [2, 3, 4] },
    mode: 'look',
    type: 'choice',
    prompt: change.prompt ?? { text: 'How many are there?', speak: ['How many are there?'] },
    options: [word('2'), word('3'), word('4')],
    answerIndex: 1,
    explanation: change.explanation ?? { speak: ['There are', { number: 3 }, '.'], steps: ['There are 3.'] },
  } as Question);
}

const problems = (question: Question): string[] => validateQuestion(question, { grade: 'all' });
const broken = (question: Question): string[] => [...new Set(problems(question).map((problem) => problem.split(':')[0] ?? ''))].sort();

describe('a Hindi question', () => {
  it('passes when everything a child hears is a Hindi part and everything shown is Devanagari', () => {
    expect(problems(listen())).toEqual([]);
    expect(problems(read())).toEqual([]);
  });

  it('rule 1: a Hindi part holds Devanagari words only, with numbers spelled out', () => {
    expect(broken(listen({ prompt: { text: 'सुनो और चुनो।', speak: [{ lang: 'hi', text: 'billi kahan hai?' }] } }))).toContain('1');
    expect(broken(listen({ prompt: { text: 'सुनो और चुनो।', speak: [{ lang: 'hi', text: 'बिल्ली cat' }] } }))).toContain('1');
    expect(broken(listen({ prompt: { text: 'सुनो और चुनो।', speak: [{ lang: 'hi', text: '' }] } }))).toContain('1');
    expect(broken(listen({ prompt: { text: 'सुनो और चुनो।', speak: [{ lang: 'hi', text: '३ बिल्ली' }] } }))).toContain('1');
    expect(broken(listen({ prompt: { text: 'सुनो और चुनो।', speak: [{ lang: 'hi', text: '3 बिल्ली' }] } }))).toContain('1');
    expect(broken(listen({ prompt: { text: 'सुनो और चुनो।', speak: [{ lang: 'fr', text: 'बिल्ली' } as never] } }))).toContain('1');
  });

  it('rule 1: Hindi is never written as plain words, which an English voice would read', () => {
    const found = problems(listen({ prompt: { text: 'सुनो और चुनो।', speak: ['बिल्ली कहाँ है?'] } }));
    expect(found.some((problem) => problem.startsWith('1:') && problem.includes('English voice'))).toBe(true);
    // In an English question too.
    expect(broken(english({ prompt: { text: 'Where is the cat?', speak: ['Where is the बिल्ली?'] } }))).toContain('1');
    // And on a picture's spoken label.
    expect(broken(listen({ explanation: { visual: { ...picture('🐱'), speak: ['बिल्ली'] } } }))).toContain('1');
  });

  it('rule 1: a line of speech is one language', () => {
    const found = problems(listen({ explanation: { speak: ['This is', hi('बिल्ली')] } }));
    expect(found.some((problem) => problem.startsWith('1:') && problem.includes('mixes Hindi and English'))).toBe(true);
    expect(broken(listen({ explanation: { stepsSay: [['Look.', hi('यह बिल्ली है।')]] } }))).toContain('1');
  });

  it('rule 14: the on-screen line of a listen question never shows the Hindi word asked for, whole or inside another', () => {
    expect(broken(listen({ prompt: { text: 'बिल्ली कहाँ है?', speak: [hi('बिल्ली कहाँ है?')] } }))).toContain('14');
    // With an ending on it, it still shows the word.
    expect(broken(listen({ prompt: { text: 'बिल्लीयाँ चुनो।', speak: [hi('बिल्ली कहाँ है?')] } }))).toContain('14');
    // A nukta typed as one character or as two is the same word.
    const safed = 'स\u092B\u093Cेद'; // fa and a nukta: two characters
    const oneCharacter = 'स\u095Eेद'; // the same letter as one character
    expect(oneCharacter).not.toBe(safed);
    const colour = { target: safed, word: safed, kind: 'colour', options: ['white', 'red', 'blue'] };
    expect(broken(listen({ facts: colour, prompt: { text: `${oneCharacter} रंग चुनो।`, speak: [hi(`${safed} रंग कहाँ है?`)] } }))).toContain('14');
    // Printed under a picture is on screen too.
    expect(broken(listen({ options: [{ ...picture('🐱'), kind: 'emojiGroup', caption: 'बिल्ली' } as Visual, picture('🐶'), picture('🐮')] }))).toContain('14');
    // The pictures of a listen question do not speak, in any language.
    expect(broken(listen({ options: [{ ...picture('🐱'), speak: [hi('बिल्ली')] }, picture('🐶'), picture('🐮')] }))).toContain('14');
    expect(broken(listen())).not.toContain('14');
  });

  it('rule 15: a Hindi word to be read is never said in the prompt, nor on tap', () => {
    expect(broken(read({ speak: [hi('बस कहाँ है?')] }))).toContain('15');
    expect(broken(read({ options: [word('बस', [hi('बस')]), picture('🚰')] }))).toContain('15');
    expect(broken(read())).not.toContain('15');
  });

  it('rule 18: a step or hint written in Hindi is said in Hindi by its own entry, and a hint never names the word', () => {
    expect(broken(listen({ explanation: { stepsSay: undefined } }))).toContain('18');
    expect(broken(listen({ explanation: { stepsSay: [null] } }))).toContain('18');
    // English speech for a Hindi step is refused: it would be English read over Hindi words.
    const found = problems(listen({ explanation: { stepsSay: [['This is the cat.']] } }));
    expect(found.some((problem) => problem.startsWith('18:') && problem.includes('in Hindi'))).toBe(true);
    expect(broken(listen({ explanation: { hint: { text: 'फिर से सुनो।' } } }))).toContain('18');
    expect(broken(listen({ explanation: { hint: { text: 'फिर से सुनो।', say: ['Listen again.'] } } }))).toContain('18');
    // The hint gives the listen target away.
    expect(broken(listen({ explanation: { hint: { text: 'बिल्ली को देखो।', say: [hi('बिल्ली को देखो।')] } } }))).toContain('18');
    expect(givesAway(listen(), 'बिल्ली को देखो।', 'बिल्ली को देखो।')).toBe(true);
    expect(givesAway(listen(), 'फिर से सुनो।', 'फिर से सुनो।')).toBe(false);
    // A read question's hint must not say the word to be read.
    expect(givesAway(read(), 'यह बस है।', 'यह बस है।')).toBe(true);
    expect(givesAway(read(), 'ध्यान से पढ़ो।', 'ध्यान से पढ़ो।')).toBe(false);
    expect(broken(read({ hint: { text: 'बस को देखो।', say: [hi('बस को देखो।')] } }))).toContain('18');
  });

  it('rule 20: shows a child no English letters, explains itself in Hindi, and keeps its one English line apart', () => {
    expect(broken(listen({ prompt: { text: 'Listen and choose.', speak: [hi('बिल्ली कहाँ है?')] } }))).toContain('20');
    expect(broken(listen({ explanation: { steps: ['यह cat है।'] } }))).toContain('20');
    expect(broken(listen({ explanation: { hint: { text: 'Listen again. फिर से सुनो।', say: [hi('फिर से सुनो।')] } } }))).toContain('20');
    expect(broken(listen({ explanation: { speak: ['This is the cat.'] } }))).toContain('20');
    expect(broken(listen({ explanation: { english: ' ' } }))).toContain('20');
    expect(broken(listen({ explanation: { english: 'यह बिल्ली है।' } }))).toContain('20');
    // The English line is optional.
    const whole = listen();
    const without = Object.fromEntries(Object.entries(whole.explanation).filter(([name]) => name !== 'english')) as unknown as Explanation;
    expect(without.english).toBeUndefined();
    expect(problems(stamp({ ...whole, explanation: without }))).toEqual([]);
  });
});

describe('an English question is held to exactly the rules it was', () => {
  it('still passes', () => {
    expect(problems(english())).toEqual([]);
  });

  it('may not carry the Hindi-only English line', () => {
    expect(broken(english({ explanation: { speak: ['There are', { number: 3 }, '.'], steps: ['There are 3.'], english: 'There are three.' } }))).toEqual(['20']);
  });

  it('still refuses digits and symbols in plain words, and an English step that cannot be read', () => {
    expect(broken(english({ prompt: { text: 'How many?', speak: ['How many are 3?'] } }))).toContain('1');
    expect(broken(english({ explanation: { speak: ['It is more.'], steps: ['It is 50% more.'] } }))).toContain('18');
  });

  it('a listen target in English is still looked for as a whole word only', () => {
    const cat = (text: string): Question =>
      stamp({ ...english({ prompt: { text, speak: ['Find the cat.'] } }), mode: 'listen', facts: { target: 'cat', n: 3, options: [2, 3, 4] } } as Question);
    expect(broken(cat('Listen. Find the cat.'))).toContain('14');
    expect(broken(cat('Listen. Find the catch.'))).not.toContain('14');
  });
});
