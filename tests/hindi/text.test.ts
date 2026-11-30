// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  ANUSVARA,
  BARAKHADI_SIGNS,
  CHANDRABINDU,
  CONSONANT_ROWS,
  CONSONANTS,
  FIRST_SET,
  HALANT,
  LOOK_ALIKES,
  MATRAS,
  NUKTA,
  NUKTA_LETTERS,
  SPECIAL_CONJUNCTS,
  VISARGA,
  VOWELS,
  aksharas,
  barakhadi,
  canonical,
  decodable,
  hasHindi,
  lettersIn,
  matraOf,
  parts,
  sameWord,
  vowelOf,
  withMatra,
} from '../../src/hindi/text';

const N = NUKTA;
const H = HALANT;
const ZWJ = '\u200D';
const ZWNJ = '\u200C';

// Each word with its aksharas, split by hand. The bar marks every place a word may be cut.
const SPLITS: readonly string[] = [
  // plain letters and vowel signs
  'ब|स',
  'न|ल',
  'का|म',
  'क|म|ल',
  'पा|नी',
  'कि|ता|ब',
  'गा|य',
  'कु|र|सी',
  'फू|ल',
  'से|ब',
  'पै|र',
  'तो|ता',
  'कौ|आ',
  'कृ|पा',
  `चि|ड${N}\u093F|या`,
  // vowels standing alone
  'आ|म',
  'इ|म|ली',
  'ई|ख',
  'उ|ल्लू',
  'ऊ|न',
  'ऋ|षि',
  'ए|क',
  'ऐ|न|क',
  'ओ|ख|ली',
  'औ|र|त',
  'भा|ई',
  'आ|इ|ए',
  // anusvara, chandrabindu, visarga
  'हिं|दी',
  'अं|गू|र',
  'सिं|ह',
  'मैं',
  'न|हीं',
  'सं|त|रा',
  'माँ',
  'चाँ|द',
  'आँ|ख',
  'ऊँ|ट',
  'हूँ',
  'पाँ|च',
  'दुः|ख',
  'छः',
  'अ|तः',
  'प्रा|तः',
  // joined letters
  'न|म|स्ते',
  'हि|न्दी',
  'क्ष|मा',
  'प|त्र',
  'ज्ञा|न',
  'श्र|म',
  'प्रे|म',
  'ग|द्दा',
  'वि|द्या|ल|य',
  'स्कू|ल',
  'ब|च्चा',
  'कु|त्ता',
  'म|क्खी',
  'प|त्थ|र',
  'श|क्ति',
  'प्या|र',
  'क्या',
  'अ|च्छा',
  'उ|त्स|व',
  'दृ|श्य',
  'ट्रे|न',
  'ड्र|म',
  'शु|क्रि|या',
  'डॉ|क्ट|र',
  // three consonants in one akshara
  'स्त्री',
  'रा|ष्ट्र',
  'ल|क्ष्मी',
  'सं|स्कृ|त',
  'च|न्द्र',
  // reph: र् drawn as a hook on the next letter
  'ध|र्म',
  'क|र्म',
  'द|र्द',
  'सू|र्य',
  'व|र्षा',
  'आ|शी|र्वा|द',
  // nukta
  `ज${N}|मी|न`,
  `स|फ${N}\u0947|द`,
  `प|ढ${N}|ना`,
  `ल|ड${N}|का`,
  `ब|ड${N}\u0940`,
  `ख${N}\u0941|श`,
  `ल|ड${N}|कि|याँ`,
  // a halant that shows
  `म|हा|न${H}`,
  `वि|द${H}वा|न${H}`,
  // other characters are pieces of their own
  'मे|रा| |ना|म',
  '१|२',
  'रा|म|।',
  'ब|स|!',
];

describe('aksharas', () => {
  it('has a table of at least 60 words', () => {
    expect(SPLITS.length).toBeGreaterThanOrEqual(60);
    expect(new Set(SPLITS).size).toBe(SPLITS.length);
  });

  it.each(SPLITS)('%s', (split) => {
    const expected = split.split('|');
    expect(aksharas(expected.join(''))).toEqual(expected);
  });

  it('gives the text back unchanged when joined, whatever its spelling', () => {
    const odd = ['\u0958\u093E', `जा${N}`, `क${H}${ZWJ}ष`, `क${H}${ZWNJ}ष`, 'अ\u093E', 'मँ\u093E', 'hello कमल 12', ''];
    for (const text of [...SPLITS.map((split) => split.split('|').join('')), ...odd]) expect(aksharas(text).join('')).toBe(text);
  });

  it('keeps a joiner inside its akshara: a half letter, and a halant made to show', () => {
    expect(aksharas(`क${H}${ZWJ}`)).toEqual([`क${H}${ZWJ}`]);
    expect(aksharas(`क${H}${ZWJ}ष`)).toEqual([`क${H}${ZWJ}ष`]);
    expect(aksharas(`क${H}${ZWNJ}षा`)).toEqual([`क${H}${ZWNJ}षा`]);
  });

  it('keeps a letter stored whole with its nukta, or with signs typed in two pieces, as one akshara', () => {
    expect(aksharas('\u095Bमीन')).toEqual(['\u095B', 'मी', 'न']);
    expect(aksharas('अ\u093Eम')).toEqual(['अ\u093E', 'म']);
    expect(aksharas('का\u0947')).toEqual(['का\u0947']);
    expect(aksharas(`जा${N}द`)).toEqual([`जा${N}`, 'द']);
  });

  it('keeps a sign with no letter as one piece, for a tile that shows a sign alone', () => {
    expect(aksharas('ा')).toEqual(['ा']);
    expect(aksharas('ि')).toEqual(['ि']);
    expect(aksharas(ANUSVARA)).toEqual([ANUSVARA]);
    expect(aksharas('\u25CC\u093E')).toEqual(['\u25CC', 'ा']);
  });

  it('never cuts between a letter and its sign: no piece of any word starts with a sign', () => {
    const signs = /^[\u0900-\u0903\u093A-\u094F\u0951-\u0957\u0962\u0963\u200C\u200D]/;
    for (const split of SPLITS) for (const piece of aksharas(split.split('|').join(''))) expect(signs.test(piece), piece).toBe(false);
  });
});

describe('parts', () => {
  it('reads a plain consonant and a consonant with a sign', () => {
    expect(parts('क')).toEqual({ consonants: ['क'], bases: ['क'], nukta: false, vowel: null, matra: null, nasal: null, visarga: false, halant: false });
    expect(parts('कि')).toMatchObject({ consonants: ['क'], matra: 'ि' });
    expect(parts('हीं')).toMatchObject({ consonants: ['ह'], matra: 'ी', nasal: ANUSVARA });
    expect(parts('माँ')).toMatchObject({ consonants: ['म'], matra: 'ा', nasal: CHANDRABINDU });
    expect(parts('दुः')).toMatchObject({ consonants: ['द'], matra: 'ु', visarga: true });
  });

  it('reads a cluster in order', () => {
    expect(parts('स्ते')).toMatchObject({ consonants: ['स', 'त'], matra: 'े', halant: false });
    expect(parts('ष्ट्र')).toMatchObject({ consonants: ['ष', 'ट', 'र'], matra: null });
    expect(parts('र्म')).toMatchObject({ consonants: ['र', 'म'] });
  });

  it('reads a nukta letter the same from either spelling', () => {
    const expected = { consonants: [`ज${N}`], bases: ['ज'], nukta: true, matra: 'ा' };
    expect(parts(`ज${N}\u093E`)).toMatchObject(expected);
    expect(parts('\u095B\u093E')).toMatchObject(expected);
  });

  it('reads a vowel standing alone, and a halant that shows', () => {
    expect(parts('आ')).toMatchObject({ consonants: [], vowel: 'आ', matra: null });
    expect(parts('आँ')).toMatchObject({ vowel: 'आ', nasal: CHANDRABINDU });
    expect(parts(`न${H}`)).toMatchObject({ consonants: ['न'], halant: true });
    expect(parts('न')).toMatchObject({ halant: false });
  });
});

describe('canonical', () => {
  // Each pair looks the same on screen and is stored differently.
  const SAME: readonly (readonly [string, string])[] = [
    // nukta letters stored whole, or as letter + nukta
    ['\u0958', `क${N}`],
    ['\u0959', `ख${N}`],
    ['\u095A', `ग${N}`],
    ['\u095B', `ज${N}`],
    ['\u095C', `ड${N}`],
    ['\u095D', `ढ${N}`],
    ['\u095E', `फ${N}`],
    ['\u095Bमीन', `ज${N}मीन`],
    ['प\u095Dना', `पढ${N}ना`],
    // a nukta typed after the vowel sign
    [`जा${N}`, `ज${N}\u093E`],
    // vowels and signs typed in two pieces
    ['अ\u093E', 'आ'],
    ['अ\u094B', 'ओ'],
    ['अ\u094C', 'औ'],
    ['अ\u0949', 'ऑ'],
    ['आ\u0947', 'ओ'],
    ['आ\u0948', 'औ'],
    ['आ\u0945', 'ऑ'],
    ['अ\u093E\u0947', 'ओ'],
    ['ए\u0947', 'ऐ'],
    ['उ\u0941', 'ऊ'],
    ['का\u0947', 'को'],
    ['का\u0948', 'कौ'],
    ['का\u0945', 'कॉ'],
    ['के\u0947', 'कै'],
    ['अ\u093Eम', 'आम'],
    // invisible joiners
    [`क${H}${ZWJ}ष`, `क${H}ष`],
    [`क${H}${ZWNJ}ष`, `क${H}ष`],
    [`न${ZWNJ}म${ZWJ}स्ते`, 'नमस्ते'],
    // a nasal mark typed before the vowel sign
    [`म${CHANDRABINDU}\u093E`, 'माँ'],
    [`ह${ANUSVARA}\u0940`, 'हीं'],
  ];

  it.each(SAME)('%j and %j are one spelling', (a, b) => {
    expect(a).not.toBe(b);
    expect(canonical(a)).toBe(canonical(b));
    expect(sameWord(a, b)).toBe(true);
  });

  it('spells a nukta letter as letter + nukta, never the whole code point', () => {
    for (const whole of ['\u0958', '\u0959', '\u095A', '\u095B', '\u095C', '\u095D', '\u095E', '\u095F']) {
      const spelled = canonical(whole);
      expect(Array.from(spelled)).toHaveLength(2);
      expect(spelled.endsWith(N)).toBe(true);
    }
  });

  it('changes nothing in a word already spelled the usual way, and is stable', () => {
    for (const split of SPLITS) {
      const word = split.split('|').join('');
      expect(canonical(word)).toBe(word);
      expect(canonical(canonical(word))).toBe(canonical(word));
    }
    for (const [a] of SAME) expect(canonical(canonical(a))).toBe(canonical(a));
  });

  it('keeps different words different', () => {
    const different: readonly (readonly [string, string])[] = [
      ['ज', `ज${N}`],
      ['बल', 'वल'],
      ['घर', 'धर'],
      ['कम', 'काम'],
      ['दिन', 'दीन'],
      ['हिंदी', 'हिन्दी'],
      ['माँ', 'मां'],
      ['कमल', 'कलम'],
      [`क${H}ष`, 'कष'],
    ];
    for (const [a, b] of different) expect(canonical(a), `${a} ${b}`).not.toBe(canonical(b));
  });
});

describe('sameWord', () => {
  it('takes the standard variants: chandrabindu or anusvara, a half nasal or an anusvara', () => {
    const variants: readonly (readonly [string, string])[] = [
      ['हिंदी', 'हिन्दी'],
      ['माँ', 'मां'],
      ['हूँ', 'हूं'],
      ['गंगा', 'गङ्गा'],
      ['चंचल', 'चञ्चल'],
      ['ठंडा', 'ठण्डा'],
      ['संत', 'सन्त'],
      ['लंबा', 'लम्बा'],
      ['चंद्र', 'चन्द्र'],
    ];
    for (const [a, b] of variants) {
      expect(sameWord(a, b), `${a} ${b}`).toBe(true);
      expect(sameWord(b, a), `${b} ${a}`).toBe(true);
    }
  });

  it('refuses a different word', () => {
    const different: readonly (readonly [string, string])[] = [
      ['ज', `ज${N}`],
      ['फल', `फ${N}ल`],
      ['बल', 'वल'],
      ['कम', 'काम'],
      ['कमल', 'कमला'],
      ['अन्न', 'अंन'], // a doubled nasal is never an anusvara
      ['सम्मान', 'संमान'],
      ['बस', 'बस्ता'],
      ['हिंदी', 'हिदी'],
    ];
    for (const [a, b] of different) expect(sameWord(a, b), `${a} ${b}`).toBe(false);
  });
});

describe('lettersIn', () => {
  it('lists each unit once, in the order it appears', () => {
    expect(lettersIn('बस')).toEqual(['ब', 'स']);
    expect(lettersIn('काका')).toEqual(['क', 'ा']);
    expect(lettersIn('किताब')).toEqual(['क', 'ि', 'त', 'ा', 'ब']);
    expect(lettersIn('माँ')).toEqual(['म', 'ा', CHANDRABINDU]);
    expect(lettersIn('दुःख')).toEqual(['द', 'ु', VISARGA, 'ख']);
    expect(lettersIn('आम')).toEqual(['आ', 'म']);
  });

  it('names a joined pair beside its two consonants', () => {
    expect(lettersIn('नमस्ते')).toEqual(['न', 'म', 'स', `स${H}त`, 'त', 'े']);
    expect(lettersIn('धर्म')).toEqual(['ध', 'र', `र${H}म`, 'म']);
    expect(lettersIn('क्षत्रिय')).toEqual(['क', `क${H}ष`, 'ष', 'त', `त${H}र`, 'र', 'ि', 'य']);
    expect(lettersIn('स्त्री')).toEqual(['स', `स${H}त`, 'त', `त${H}र`, 'र', 'ी']);
  });

  it('treats a nukta letter as its own unit, from either spelling', () => {
    expect(lettersIn(`ज${N}मीन`)).toEqual([`ज${N}`, 'म', 'ी', 'न']);
    expect(lettersIn('\u095Bमीन')).toEqual([`ज${N}`, 'म', 'ी', 'न']);
  });

  it('names a halant that shows, and leaves out spaces and punctuation', () => {
    expect(lettersIn(`महान${H}`)).toEqual(['म', 'ह', 'ा', 'न', H]);
    expect(lettersIn('बस। नल!')).toEqual(['ब', 'स', 'न', 'ल']);
    expect(lettersIn('बस २ a')).toEqual(['ब', 'स', '२', 'a']);
  });
});

describe('decodable, with the first letters taught', () => {
  const READABLE = ['बस', 'नल', 'काम', 'नाम', 'कब', 'सब', 'कल', 'कम', 'पल', 'मन', 'बाल', 'माल', 'कान', 'पास', 'नाना', 'मामा', 'काका', 'बाबा', 'पापा', 'काला', 'कमल', 'सलाम', 'मकान', 'नाना का नल।', 'मामा, बस ला!'];

  it.each(READABLE)('%s can be read', (text) => {
    expect(decodable(text, FIRST_SET)).toEqual({ ok: true, missing: [] });
  });

  it('names what a word still needs', () => {
    expect(decodable('किताब', FIRST_SET)).toEqual({ ok: false, missing: ['ि', 'त'] });
    expect(decodable('पानी', FIRST_SET)).toEqual({ ok: false, missing: ['ी'] });
    expect(decodable('बस्ता', FIRST_SET)).toEqual({ ok: false, missing: [`स${H}त`, 'त'] });
    expect(decodable('काम आ', FIRST_SET)).toEqual({ ok: false, missing: ['आ'] });
    expect(decodable('माँ', FIRST_SET)).toEqual({ ok: false, missing: [CHANDRABINDU] });
    expect(decodable('बस bus', FIRST_SET)).toEqual({ ok: false, missing: ['b', 'u', 's'] });
    expect(decodable('नाना का घर', FIRST_SET)).toEqual({ ok: false, missing: ['घ', 'र'] });
  });

  it('wants a joined pair taught as a pair, and a nukta letter as itself', () => {
    expect(decodable('बस्ता', [...FIRST_SET, 'त']).missing).toEqual([`स${H}त`]);
    expect(decodable('बस्ता', [...FIRST_SET, 'त', `स${H}त`]).ok).toBe(true);
    expect(decodable(`ज${N}मीन`, ['ज', 'म', 'न', 'ी']).missing).toEqual([`ज${N}`]);
    expect(decodable(`ज${N}मीन`, ['\u095B', 'म', 'न', 'ी']).ok).toBe(true);
  });

  it('with nothing taught, nothing can be read; with nothing to read, all is well', () => {
    expect(decodable('बस', []).ok).toBe(false);
    expect(decodable('', []).ok).toBe(true);
    expect(decodable(' । ', []).ok).toBe(true);
  });
});

describe('vowel signs and barakhadi', () => {
  it('barakhadi gives the twelve forms', () => {
    expect(barakhadi('क')).toEqual(['क', 'का', 'कि', 'की', 'कु', 'कू', 'के', 'कै', 'को', 'कौ', 'कं', 'कः']);
    expect(barakhadi('म')).toEqual(['म', 'मा', 'मि', 'मी', 'मु', 'मू', 'मे', 'मै', 'मो', 'मौ', 'मं', 'मः']);
    expect(barakhadi(`ज${N}`)[2]).toBe(`ज${N}\u093F`);
    expect(barakhadi(`क${H}ष`)[1]).toBe(`क${H}षा`);
    expect(BARAKHADI_SIGNS).toHaveLength(12);
  });

  it('every barakhadi form of every consonant is one akshara that reads back', () => {
    for (const consonant of [...CONSONANTS, ...NUKTA_LETTERS, ...SPECIAL_CONJUNCTS]) {
      barakhadi(consonant).forEach((form, index) => {
        expect(aksharas(form), form).toEqual([form]);
        expect(parts(form).consonants.join(H), form).toBe(consonant);
        if (index > 0 && index < 10) expect(matraOf(form), form).toBe(BARAKHADI_SIGNS[index]);
      });
    }
  });

  it('withMatra joins as one string, and replaces a sign already there', () => {
    expect(withMatra('क', 'ि')).toBe('कि');
    expect(Array.from(withMatra('क', 'ि'))).toEqual(['क', 'ि']); // stored after, drawn before
    expect(withMatra('की', 'ा')).toBe('का');
    expect(withMatra('कां', 'े')).toBe('के');
    expect(withMatra(`क${H}`, 'ा')).toBe('का');
    expect(withMatra('क', '')).toBe('क');
    expect(withMatra('\u095B', 'ा')).toBe(`ज${N}\u093E`);
    expect(withMatra('म', CHANDRABINDU)).toBe('मँ');
  });

  it('matraOf and vowelOf pair each sign with its vowel', () => {
    expect(matraOf('की')).toBe('ी');
    expect(matraOf('ई')).toBe('ी');
    expect(matraOf('स्ते')).toBe('े');
    expect(matraOf('क')).toBe('');
    expect(matraOf('अ')).toBe('');
    expect(vowelOf('')).toBe('अ');
    for (const { matra, vowel } of MATRAS) {
      expect(vowelOf(matra)).toBe(vowel);
      expect(matraOf(vowel)).toBe(matra);
      expect(matraOf(withMatra('क', matra))).toBe(matra);
    }
  });
});

describe('the letter lists', () => {
  const single = (text: string): boolean => Array.from(text).length === 1;

  it('33 consonants in varnamala order, in seven rows', () => {
    expect(CONSONANTS).toHaveLength(33);
    expect(new Set(CONSONANTS).size).toBe(33);
    expect(CONSONANTS.join('')).toBe('कखगघङचछजझञटठडढणतथदधनपफबभमयरलवशषसह');
    expect(CONSONANT_ROWS.map((row) => row.place)).toEqual(['velar', 'palatal', 'retroflex', 'dental', 'labial', 'semivowel', 'sibilant']);
    expect(CONSONANT_ROWS.map((row) => row.letters.length)).toEqual([5, 5, 5, 5, 5, 4, 4]);
    for (const letter of CONSONANTS) {
      expect(single(letter)).toBe(true);
      expect(parts(letter).consonants).toEqual([letter]);
    }
  });

  it('vowels and their signs', () => {
    expect(VOWELS.slice(0, 11).join('')).toBe('अआइईउऊऋएऐओऔ');
    for (const vowel of VOWELS) {
      expect(single(vowel)).toBe(true);
      expect(parts(vowel).vowel).toBe(vowel);
    }
    expect(MATRAS.map((entry) => entry.vowel)).toEqual(VOWELS.filter((vowel) => vowel !== 'अ'));
    for (const { matra } of MATRAS) {
      expect(single(matra)).toBe(true);
      expect(parts(`क${matra}`).matra).toBe(matra);
    }
  });

  it('nukta letters are letter + nukta, and the special conjuncts are pairs', () => {
    expect(NUKTA_LETTERS).toHaveLength(7);
    for (const letter of NUKTA_LETTERS) {
      expect(Array.from(letter)[1]).toBe(N);
      expect(canonical(letter)).toBe(letter);
    }
    expect(SPECIAL_CONJUNCTS).toHaveLength(4);
    for (const conjunct of SPECIAL_CONJUNCTS) {
      expect(aksharas(conjunct)).toEqual([conjunct]);
      expect(parts(conjunct).consonants).toHaveLength(2);
    }
  });

  it('the first set is the plan\'s: seven consonants and one sign', () => {
    expect(FIRST_SET).toEqual(['क', 'ब', 'स', 'म', 'प', 'न', 'ल', 'ा']);
    expect(FIRST_SET.filter((unit) => CONSONANTS.includes(unit))).toHaveLength(7);
  });

  it('look-alike groups hold known letters, and the plan\'s pairs are there', () => {
    const letters = [...CONSONANTS, ...VOWELS];
    for (const group of LOOK_ALIKES) {
      expect(group.length).toBeGreaterThanOrEqual(2);
      expect(new Set(group).size).toBe(group.length);
      for (const letter of group) expect(letters, letter).toContain(letter);
    }
    const has = (a: string, b: string): boolean => LOOK_ALIKES.some((group) => group.includes(a) && group.includes(b));
    expect(has('घ', 'ध')).toBe(true);
    expect(has('ब', 'व')).toBe(true);
    expect(has('थ', 'य')).toBe(true);
    expect(has('भ', 'म')).toBe(true);
  });

  it('hasHindi', () => {
    expect(hasHindi('कमल')).toBe(true);
    expect(hasHindi('cat 12')).toBe(false);
  });
});

// The source file spells its own Hindi by hand. A letter stored the other way there would break every comparison.
describe('the text layer\'s own spelling', () => {
  it('every constant is already canonical', () => {
    const all = [...CONSONANTS, ...NUKTA_LETTERS, ...SPECIAL_CONJUNCTS, ...VOWELS, ...MATRAS.flatMap((entry) => [entry.matra, entry.vowel]), ...FIRST_SET, ...LOOK_ALIKES.flat(), ...BARAKHADI_SIGNS];
    for (const text of all) expect(canonical(text), text).toBe(text);
  });
});
