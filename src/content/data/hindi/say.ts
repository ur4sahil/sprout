// How a Hindi word is said, written in plain letters (plan section 22: "every Hindi word carries
// its gender, its picture and a hand-checked pronunciation; no schwa rule is run in the app").
// Every `say` in this folder is written by hand in this one scheme. It is for the app (to compare
// sounds, count beats, pick the right recording) and for grown-up pages. A child never sees it.
//
// The scheme
// - A word is written beat by beat (syllable by syllable) with "-" between beats: "paa-nee" (पानी).
//   Words in a phrase are separated by one space. Sentence marks are left out.
// - Vowels. Short: a (अ, the vowel inside a bare consonant), i (इ), u (उ).
//   Long: aa (आ), ee (ई), oo (ऊ), e (ए), ai (ऐ), o (ओ), au (औ). Short and long never share a spelling:
//   "din" (दिन) against "deen" (दीन), "kam" (कम) against "kaam" (काम).
// - A vowel said through the nose has "~" straight after it: "maa~" (माँ), "hai~" (हैं), "nee~d" (नींद).
//   The dot (ं) after a short vowel and before a consonant is the plain n or m that is heard:
//   "ban-dar" (बंदर), "lam-baa" (लंबा), "rang" (रंग, said as in "sung"). After a long vowel it is "~".
// - Consonants. A breathy (aspirated) consonant ends in h: kh gh chh jh Th Dh th dh ph bh.
//   Plain: k g ch j T D t d p b. So "ch" is च and "chh" is छ.
//   A capital letter is said with the tongue curled back (retroflex): T Th D Dh N (ट ठ ड ढ ण),
//   and the flaps R (ड़) and Rh (ढ़). Small t th d dh n are said with the tongue on the teeth (त थ द ध न).
//   The rest: m y r l v sh (श and ष) s h, and z (ज़), f (फ़). ज्ञ is "gy". क्ष is "ksh".
// - The silent a. A bare consonant at the end of a word has no "a" ("kam" for कम): that is always so and is
//   not marked. A bare consonant in the middle of a word whose "a" is NOT said is marked with "'" after
//   it: "laR'-kaa" (लड़का), "kam'-raa" (कमरा), "sun'-taa" (सुनता). Every bare consonant in the middle of a word
//   is therefore followed either by "a" or by "'": nothing is left to a rule.
//   A word that ends in a bare joined letter may keep a light "a": "sa-mu-dra" (समुद्र).
// - A few everyday words are not said as they are spelled (यह "yeh", वह "voh", बहन "be-hen", शहर "she-her",
//   छह "chheh"): an "a" beside ह is said like the e of "bed". Those entries are marked `irregular: true`
//   (in the decodable lists: `sight: true`) and their `say` is what is heard.
//
// tests/content/hindiData.test.ts rebuilds every `say` from its Devanagari spelling and fails when the two
// disagree, so a slip in a matra, a nukta or a half letter is caught.

// The sounds of the scheme, longest first, so a reader can take them off the front of a beat.
export const SAY_CONSONANTS: readonly string[] = [
  'chh', 'kh', 'gh', 'ch', 'jh', 'Th', 'Dh', 'th', 'dh', 'ph', 'bh', 'sh', 'Rh',
  'k', 'g', 'j', 'T', 'D', 'N', 't', 'd', 'n', 'p', 'b', 'm', 'y', 'r', 'l', 'v', 's', 'h', 'R', 'z', 'f',
];
export const SAY_VOWELS: readonly string[] = ['aa', 'ee', 'oo', 'ai', 'au', 'a', 'i', 'u', 'e', 'o'];

// The pairs of sounds each kind of hard contrast turns on (contrasts.ts).
export const LENGTH_PAIRS: readonly (readonly [string, string])[] = [['a', 'aa'], ['i', 'ee'], ['u', 'oo']];
export const ASPIRATION_PAIRS: readonly (readonly [string, string])[] = [
  ['k', 'kh'], ['ch', 'chh'], ['T', 'Th'], ['t', 'th'], ['p', 'ph'],
  ['g', 'gh'], ['j', 'jh'], ['D', 'Dh'], ['d', 'dh'], ['b', 'bh'],
];
export const VOICED_ASPIRATES: readonly string[] = ['gh', 'jh', 'Dh', 'dh', 'bh'];
export const RETROFLEX_PAIRS: readonly (readonly [string, string])[] = [['t', 'T'], ['th', 'Th'], ['d', 'D'], ['dh', 'Dh'], ['n', 'N']];
export const FLAP_PAIRS: readonly (readonly [string, string])[] = [['r', 'R'], ['D', 'R'], ['R', 'Rh']];

const SOUNDS: readonly string[] = [...SAY_CONSONANTS, ...SAY_VOWELS];

// One word's (or phrase's) sounds in order: "laR'-kaa" gives l, a, R, k, aa. A nasal vowel keeps its
// "~" ("aa~"). The silent-a mark is left out. Throws on anything that is not in the scheme.
export function saySounds(say: string): string[] {
  const sounds: string[] = [];
  for (const beat of say.split(/[\s-]+/).filter((part) => part !== '')) {
    let rest = beat.replaceAll("'", '');
    while (rest !== '') {
      const sound = SOUNDS.find((each) => rest.startsWith(each));
      if (sound === undefined) throw new Error(`"${say}" is not in the say scheme at "${rest}"`);
      rest = rest.slice(sound.length);
      if (rest.startsWith('~')) {
        sounds.push(`${sound}~`);
        rest = rest.slice(1);
      } else sounds.push(sound);
    }
  }
  return sounds;
}

// True when the word has a bare consonant in the middle whose "a" is not said.
export function hasSilentA(say: string): boolean {
  return say.includes("'");
}
