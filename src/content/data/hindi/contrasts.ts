// The hard pairs (plan section 22: long and short vowels by ear at level 2, क/ख प/फ त/थ at level 3,
// त/ट द/ड at level 4): pairs of real words that differ in exactly one sound, for "which one did you hear?".
// In every pair `a` has the plain sound and `b` the one an English ear has to learn:
// short then long, plain then breathy, teeth then curled-back, mouth then nose, र (or ड़) then ड़ (or ढ़).
// The test checks, by the `say` of each word, that a pair differs in that one sound and in nothing else.
//
// ड़ against ड: ड starts words and ड़ never does, so no everyday pair of words differs only in those two.
// The flap is therefore set against र, the sound an English-speaking child puts in its place, and against ढ़.

import { HINDI_WORDS } from './words';

export type ContrastKind = 'length' | 'aspiration' | 'retroflex' | 'nasal' | 'flap';
export type ContrastDetail =
  | 'a-aa'
  | 'i-ee'
  | 'u-oo'
  | 'voiceless' // क/ख च/छ ट/ठ त/थ प/फ: the easier breathy sounds
  | 'voiced' // ग/घ ज/झ ड/ढ द/ध ब/भ: the harder ones, which English has nothing like
  | 'dental-retroflex'
  | 'oral-nasal'
  | 'r-flap' // र against ड़
  | 'flap-breathy'; // ड़ against ढ़

export interface ContrastWord {
  hi: string;
  say: string;
  en: string;
  emoji: string | null; // a picture when one shows the word; otherwise the word is only heard and explained
  wordId?: string;
}

export interface ContrastPair {
  id: string;
  kind: ContrastKind;
  detail: ContrastDetail;
  level: 2 | 3 | 4 | 5; // the level whose ear track asks it
  a: ContrastWord;
  b: ContrastWord;
}

type Side = [hi: string, say: string, en: string, emoji?: string];
type PairRow = [detail: ContrastDetail, a: Side, b: Side];

const ROWS: Record<ContrastKind, { level: ContrastPair['level']; pairs: PairRow[] }> = {
  length: {
    level: 2,
    pairs: [
      ['a-aa', ['कम', 'kam', 'less, few'], ['काम', 'kaam', 'work']],
      ['a-aa', ['बल', 'bal', 'strength', '💪'], ['बाल', 'baal', 'hair']],
      ['a-aa', ['नम', 'nam', 'damp'], ['नाम', 'naam', 'name']],
      ['a-aa', ['हर', 'har', 'every'], ['हार', 'haar', 'necklace', '📿']],
      ['a-aa', ['जल', 'jal', 'water (in prayers and books)'], ['जाल', 'jaal', 'net', '🕸️']],
      ['a-aa', ['दल', 'dal', 'team, group'], ['दाल', 'daal', 'dal (lentils)', '🍲']],
      ['a-aa', ['कर', 'kar', 'do'], ['कार', 'kaar', 'car', '🚗']],
      ['a-aa', ['दम', 'dam', 'breath; strength'], ['दाम', 'daam', 'price']],
      ['i-ee', ['दिन', 'din', 'day'], ['दीन', 'deen', 'poor, humble (in books)']],
      ['i-ee', ['मिल', 'mil', 'meet; be found'], ['मील', 'meel', 'mile']],
      ['i-ee', ['पिता', 'pi-taa', 'father', '👨'], ['पीता', 'pee-taa', 'drinks (he)', '🥤']],
      ['u-oo', ['धुल', 'dhul', 'get washed'], ['धूल', 'dhool', 'dust']],
      ['u-oo', ['सुना', 'su-naa', 'heard'], ['सूना', 'soo-naa', 'empty and lonely']],
      ['u-oo', ['उन', 'un', 'those (as in "to those")'], ['ऊन', 'oon', 'wool', '🧶']],
    ],
  },
  aspiration: {
    level: 3,
    pairs: [
      ['voiceless', ['पल', 'pal', 'moment'], ['फल', 'phal', 'fruit']],
      ['voiceless', ['कान', 'kaan', 'ear', '👂'], ['खान', 'khaan', 'mine (where coal is dug)', '⛏️']],
      ['voiceless', ['काली', 'kaa-lee', 'black (with a feminine word)', '⚫'], ['खाली', 'khaa-lee', 'empty']],
      ['voiceless', ['ताली', 'taa-lee', 'clap', '👏'], ['थाली', 'thaa-lee', 'plate', '🍽️']],
      ['voiceless', ['सात', 'saat', 'seven'], ['साथ', 'saath', 'together, with']],
      ['voiceless', ['काट', 'kaaT', 'cut', '✂️'], ['काठ', 'kaaTh', 'wood', '🪵']],
      ['voiceless', ['पीट', 'peeT', 'beat (a drum)'], ['पीठ', 'peeTh', 'back']],
      ['voiceless', ['चाल', 'chaal', 'the way someone walks; a move'], ['छाल', 'chhaal', 'bark (of a tree)']],
      ['voiceless', ['कोना', 'ko-naa', 'corner'], ['खोना', 'kho-naa', 'to lose']],
      ['voiceless', ['कील', 'keel', 'nail (for a hammer)'], ['खील', 'kheel', 'puffed rice']],
      ['voiceless', ['तक', 'tak', 'until, up to'], ['थक', 'thak', 'get tired', '🥱']],
      ['voiceless', ['कड़ा', 'ka-Raa', 'hard; a thick bangle'], ['खड़ा', 'kha-Raa', 'standing', '🧍']],
      ['voiced', ['बात', 'baat', 'talk; a thing said', '💬'], ['भात', 'bhaat', 'cooked rice', '🍚']],
      ['voiced', ['बाग', 'baag', 'garden'], ['भाग', 'bhaag', 'run', '🏃']],
      ['voiced', ['बालू', 'baa-loo', 'sand', '🏖️'], ['भालू', 'bhaa-loo', 'bear', '🐻']],
      ['voiced', ['बोला', 'bo-laa', 'said (he)'], ['भोला', 'bho-laa', 'innocent, simple']],
      ['voiced', ['बार', 'baar', 'time (as in "three times")'], ['भार', 'bhaar', 'weight, load']],
      ['voiced', ['गोल', 'gol', 'round'], ['घोल', 'ghol', 'something stirred into water']],
      ['voiced', ['गिर', 'gir', 'fall'], ['घिर', 'ghir', 'be surrounded']],
      ['voiced', ['दो', 'do', 'two; give'], ['धो', 'dho', 'wash']],
      ['voiced', ['दान', 'daan', 'a gift to someone in need'], ['धान', 'dhaan', 'paddy (rice plant)', '🌾']],
      ['voiced', ['डाल', 'Daal', 'branch; put in'], ['ढाल', 'Dhaal', 'shield', '🛡️']],
      ['voiced', ['डोल', 'Dol', 'a bucket for a well'], ['ढोल', 'Dhol', 'drum', '🥁']],
      ['voiced', ['जड़', 'jaR', 'root'], ['झड़', 'jhaR', 'fall off (as leaves do)']],
    ],
  },
  retroflex: {
    level: 4,
    pairs: [
      ['dental-retroflex', ['दाल', 'daal', 'dal (lentils)', '🍲'], ['डाल', 'Daal', 'branch; put in']],
      ['dental-retroflex', ['ताल', 'taal', 'the beat (in music); a pond'], ['टाल', 'Taal', 'put off']],
      ['dental-retroflex', ['तीन', 'teen', 'three'], ['टीन', 'Teen', 'tin', '🥫']],
      ['dental-retroflex', ['दर', 'dar', 'rate, price'], ['डर', 'Dar', 'fear', '😨']],
      ['dental-retroflex', ['तब', 'tab', 'then'], ['टब', 'Tab', 'tub', '🛁']],
      ['dental-retroflex', ['मोती', 'mo-tee', 'pearl'], ['मोटी', 'mo-Tee', 'fat, thick (with a feminine word)']],
      ['dental-retroflex', ['आता', 'aa-taa', 'comes (he)'], ['आटा', 'aa-Taa', 'flour (for rotis)']],
      ['dental-retroflex', ['साथ', 'saath', 'together, with'], ['साठ', 'saaTh', 'sixty']],
      ['dental-retroflex', ['काता', 'kaa-taa', 'spun (thread)'], ['काटा', 'kaa-Taa', 'cut; bit']],
      ['dental-retroflex', ['बात', 'baat', 'talk; a thing said', '💬'], ['बाट', 'baaT', 'a weight (for scales)']],
      ['dental-retroflex', ['ताला', 'taa-laa', 'lock', '🔒'], ['टाला', 'Taa-laa', 'put off (did)']],
      ['dental-retroflex', ['बाती', 'baa-tee', 'wick (of a lamp)'], ['बाटी', 'baa-Tee', 'baati (a baked ball of dough)']],
    ],
  },
  nasal: {
    level: 5,
    pairs: [
      ['oral-nasal', ['है', 'hai', 'is'], ['हैं', 'hai~', 'are']],
      ['oral-nasal', ['थी', 'thee', 'was (she)'], ['थीं', 'thee~', 'were (they, all feminine)']],
      ['oral-nasal', ['गई', 'ga-ee', 'went (she)'], ['गईं', 'ga-ee~', 'went (they, all feminine)']],
      ['oral-nasal', ['कहा', 'ka-haa', 'said'], ['कहाँ', 'ka-haa~', 'where']],
      ['oral-nasal', ['पूछ', 'poochh', 'ask'], ['पूँछ', 'poo~chh', 'tail']],
      ['oral-nasal', ['सास', 'saas', 'mother-in-law'], ['साँस', 'saa~s', 'breath']],
      ['oral-nasal', ['बास', 'baas', 'a smell'], ['बाँस', 'baa~s', 'bamboo', '🎋']],
      ['oral-nasal', ['काटा', 'kaa-Taa', 'cut; bit'], ['काँटा', 'kaa~-Taa', 'thorn; fork']],
      ['oral-nasal', ['गोद', 'god', 'lap'], ['गोंद', 'go~d', 'glue']],
      ['oral-nasal', ['आधी', 'aa-dhee', 'half (with a feminine word)'], ['आँधी', 'aa~-dhee', 'dust storm', '🌪️']],
      ['oral-nasal', ['बाट', 'baaT', 'a weight (for scales)'], ['बाँट', 'baa~T', 'share out']],
      ['oral-nasal', ['दे', 'de', 'give'], ['दें', 'de~', 'please give; shall give']],
      ['oral-nasal', ['सवार', 'sa-vaar', 'rider', '🏇'], ['सँवार', 'sa~-vaar', 'make neat']],
    ],
  },
  flap: {
    level: 5,
    pairs: [
      ['r-flap', ['पर', 'par', 'on'], ['पड़', 'paR', 'fall; lie']],
      ['r-flap', ['मोर', 'mor', 'peacock', '🦚'], ['मोड़', 'moR', 'a turn, a bend']],
      ['r-flap', ['सारी', 'saa-ree', 'all, whole (with a feminine word)'], ['साड़ी', 'saa-Ree', 'sari', '🥻']],
      ['r-flap', ['परी', 'pa-ree', 'fairy', '🧚'], ['पड़ी', 'pa-Ree', 'lying there (she, it)']],
      ['r-flap', ['बार', 'baar', 'time (as in "three times")'], ['बाड़', 'baaR', 'fence']],
      ['r-flap', ['कोरा', 'ko-raa', 'blank, unused'], ['कोड़ा', 'ko-Raa', 'whip']],
      ['r-flap', ['छोर', 'chhor', 'end, edge'], ['छोड़', 'chhoR', 'leave, let go']],
      ['r-flap', ['खरा', 'kha-raa', 'true, pure'], ['खड़ा', 'kha-Raa', 'standing', '🧍']],
      ['r-flap', ['दौर', 'daur', 'a round, a turn'], ['दौड़', 'dauR', 'run; a race', '🏃']],
      ['r-flap', ['नारा', 'naa-raa', 'slogan'], ['नाड़ा', 'naa-Raa', 'drawstring']],
      ['r-flap', ['तार', 'taar', 'wire'], ['ताड़', 'taaR', 'palm tree', '🌴']],
      ['flap-breathy', ['पड़', 'paR', 'fall; lie'], ['पढ़', 'paRh', 'read, study', '📖']],
      ['flap-breathy', ['कड़ी', 'ka-Ree', 'a link (of a chain)', '🔗'], ['कढ़ी', 'ka-Rhee', 'kadhi (a yoghurt curry)']],
    ],
  },
};

function wordIdFor(hi: string): string | undefined {
  const same = HINDI_WORDS.filter((word) => word.hi === hi);
  return (same.find((word) => word.kind !== 'verb') ?? same[0])?.id;
}

function side([hi, say, en, emoji]: Side): ContrastWord {
  const word: ContrastWord = { hi, say, en, emoji: emoji ?? null };
  const wordId = wordIdFor(hi);
  if (wordId !== undefined) word.wordId = wordId;
  return word;
}

export const CONTRAST_KINDS = Object.keys(ROWS) as ContrastKind[];

// Every pair, in the order the ear track meets the contrasts: length, breath, tongue, nose, flap.
export const CONTRASTS: readonly ContrastPair[] = CONTRAST_KINDS.flatMap((kind) =>
  ROWS[kind].pairs.map(([detail, a, b]) => ({ id: `${kind}-${a[0]}-${b[0]}`, kind, detail, level: ROWS[kind].level, a: side(a), b: side(b) })),
);

export function contrastsOf(kind: ContrastKind): ContrastPair[] {
  return CONTRASTS.filter((pair) => pair.kind === kind);
}
