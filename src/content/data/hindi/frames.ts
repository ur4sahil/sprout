// Sentence frames (plan section 22: "gender, number and postpositions are heard in sentence frames, and
// frames with agreement are asked more often"). Grammar is never taught as a rule: a frame is a sentence
// with gaps, and this file says, as data, which words may go in each gap and which gap decides the form
// of another. `fillFrame` is the one place that builds a sentence, so a generator cannot get agreement wrong.
//
// Agreement in these frames, all of it heard and none of it explained to the child:
// - An adjective that changes (बड़ा) takes ी after a feminine noun and े after more than one masculine noun.
//   An adjective that never changes (लाल) stays as it is.
// - मेरा, तुम्हारा, आपका, हमारा, किसका and का agree with the thing owned, never with the owner.
// - A habitual verb (खाता) and रहा agree with the one who does it: ता, ती, ते and रहा, रही, रहे.
// - मैं takes the speaker's own form: a boy says मैं खाता हूँ, a girl says मैं खाती हूँ. `fillFrame` is told who speaks.
// - A grown-up as the subject takes the respectful plural (दादी खाती हैं). To keep that out of the early frames,
//   only children's names are subjects here; a grown-up appears only as the person spoken to.
// - "On the table", "in the box" are fixed chunks (PLACES): the changed noun inside them (डिब्बे में) is never built.

import { type Form, type Gender, type HindiLevel, type Theme, HINDI_WORDS, hindiWord } from './words';

export type FrameNumber = 'sg' | 'pl';

// A word from a closed list that changes with what it agrees with.
export interface Choice {
  id: string;
  en: string;
  m: Form;
  f: Form;
  mPl: Form;
}

// A fixed chunk said as one piece.
export interface Chunk {
  id: string;
  hi: string;
  say: string;
  en: string;
}

export interface FrameName {
  id: string;
  hi: string;
  say: string;
  en: string;
  gender: Gender;
}

// Children's names for the one who does something. Short, common, and each clearly a boy's or a girl's.
export const NAMES: readonly FrameName[] = [
  { id: 'naman', hi: 'नमन', say: 'na-man', en: 'Naman', gender: 'm' },
  { id: 'ravi', hi: 'रवि', say: 'ra-vi', en: 'Ravi', gender: 'm' },
  { id: 'aman', hi: 'अमन', say: 'a-man', en: 'Aman', gender: 'm' },
  { id: 'kabir', hi: 'कबीर', say: 'ka-beer', en: 'Kabir', gender: 'm' },
  { id: 'meera', hi: 'मीरा', say: 'mee-raa', en: 'Meera', gender: 'f' },
  { id: 'geeta', hi: 'गीता', say: 'gee-taa', en: 'Geeta', gender: 'f' },
  { id: 'seema', hi: 'सीमा', say: 'see-maa', en: 'Seema', gender: 'f' },
  { id: 'asha', hi: 'आशा', say: 'aa-shaa', en: 'Asha', gender: 'f' },
];

const choice = (id: string, en: string, m: [string, string], f: [string, string], mPl: [string, string]): Choice => ({
  id,
  en,
  m: { hi: m[0], say: m[1] },
  f: { hi: f[0], say: f[1] },
  mPl: { hi: mPl[0], say: mPl[1] },
});

// "My", "your", "our": they agree with the thing owned.
export const POSSESSIVES: readonly Choice[] = [
  choice('mera', 'my', ['मेरा', 'me-raa'], ['मेरी', 'me-ree'], ['मेरे', 'me-re']),
  choice('tumhara', 'your (to a child or a friend)', ['तुम्हारा', 'tum-haa-raa'], ['तुम्हारी', 'tum-haa-ree'], ['तुम्हारे', 'tum-haa-re']),
  choice('aapka', 'your (to a grown-up)', ['आपका', "aap'-kaa"], ['आपकी', "aap'-kee"], ['आपके', "aap'-ke"]),
  choice('hamara', 'our', ['हमारा', 'ha-maa-raa'], ['हमारी', 'ha-maa-ree'], ['हमारे', 'ha-maa-re']),
];
export const WHOSE: readonly Choice[] = [choice('kiska', 'whose', ['किसका', "kis'-kaa"], ['किसकी', "kis'-kee"], ['किसके', "kis'-ke"])];
// The "'s" after a name: नमन का, नमन की, नमन के.
export const KA: readonly Choice[] = [choice('ka', "'s", ['का', 'kaa'], ['की', 'kee'], ['के', 'ke'])];
// "-ing" right now: खा रहा है, खा रही है.
export const RAHA: readonly Choice[] = [choice('raha', '-ing (right now)', ['रहा', 'ra-haa'], ['रही', 'ra-hee'], ['रहे', 'ra-he'])];

const chunk = (id: string, hi: string, say: string, en: string): Chunk => ({ id, hi, say, en });

// Where something is. Fixed chunks: a child hears "डिब्बे में" whole, long before meeting डिब्बा's changed form.
export const PLACES: readonly Chunk[] = [
  chunk('mez-par', 'मेज़ पर', 'mez par', 'on the table'),
  chunk('kursi-par', 'कुर्सी पर', 'kur-see par', 'on the chair'),
  chunk('palang-par', 'पलंग पर', 'pa-lang par', 'on the bed'),
  chunk('ped-par', 'पेड़ पर', 'peR par', 'on the tree'),
  chunk('ghar-mein', 'घर में', 'ghar me~', 'at home, in the house'),
  chunk('dibbe-mein', 'डिब्बे में', 'Dib-be me~', 'in the box'),
  chunk('baste-mein', 'बस्ते में', 'bas-te me~', 'in the school bag'),
  chunk('kamre-mein', 'कमरे में', "kam'-re me~", 'in the room'),
  chunk('school-mein', 'स्कूल में', 'skool me~', 'at school'),
  chunk('park-mein', 'पार्क में', 'paark me~', 'in the park'),
  chunk('gaadi-mein', 'गाड़ी में', 'gaa-Ree me~', 'in the car'),
  chunk('palang-ke-neeche', 'पलंग के नीचे', 'pa-lang ke nee-che', 'under the bed'),
  chunk('mez-ke-neeche', 'मेज़ के नीचे', 'mez ke nee-che', 'under the table'),
  chunk('darvaze-ke-paas', 'दरवाज़े के पास', "dar'-vaa-ze ke paas", 'near the door'),
];

// Where someone is going, with no word for "to": मैं स्कूल जा रहा हूँ.
export const DESTINATIONS: readonly Chunk[] = [
  chunk('to-school', 'स्कूल', 'skool', 'to school'),
  chunk('to-ghar', 'घर', 'ghar', 'home'),
  chunk('to-bazaar', 'बाज़ार', 'baa-zaar', 'to the market'),
  chunk('to-park', 'पार्क', 'paark', 'to the park'),
  chunk('to-mandir', 'मंदिर', 'man-dir', 'to the temple'),
];

// What decides a form: another gap of the frame (by its name), or the child who is speaking.
export type AgreeWith = string;
export const SPEAKER = 'speaker';

export type Slot =
  // A noun from words.ts. `ids` lists the nouns, or `themes` (with a top level) takes every noun in them.
  | { take: 'noun'; number: FrameNumber; ids?: readonly string[]; themes?: readonly Theme[]; maxLevel?: HindiLevel }
  // An adjective from words.ts in the form its noun asks for.
  | { take: 'adjective'; agree: AgreeWith; ids: readonly string[] }
  // A verb from words.ts. `habitual` needs `agree`; the other forms never change.
  | { take: 'verb'; form: 'stem' | 'tum' | 'aap' | 'habitual'; agree?: AgreeWith; ids: readonly string[] }
  // A child's name from NAMES (all of them unless `ids` is given).
  | { take: 'name'; ids?: readonly string[] }
  // A grown-up spoken to by a family word (दादी, ...).
  | { take: 'elder'; ids: readonly string[] }
  // Any word from words.ts that never changes (a number).
  | { take: 'word'; ids: readonly string[] }
  // One of a closed list that agrees (POSSESSIVES, WHOSE, KA, RAHA).
  | { take: 'choice'; options: readonly Choice[]; agree: AgreeWith }
  // A fixed chunk (PLACES, DESTINATIONS).
  | { take: 'chunk'; options: readonly Chunk[]; ids?: readonly string[] };

export interface FrameExample {
  fill: Record<string, string>; // gap name to the id that fills it
  speaker?: Gender; // for a frame with `speaker: true`
  hi: string;
  en: string;
}

export interface Frame {
  id: string;
  level: HindiLevel;
  pattern: string; // Hindi with gaps in braces: 'यह {thing} है।'
  en: string; // the same in English, for grown-up pages
  slots: Record<string, Slot>;
  // Fills that make sense together ("हाथी बड़ा", never "दूध लंबा"). When a frame has combos, a generator
  // takes one of them and fills any gap the combo does not name freely.
  combos?: readonly Record<string, string>[];
  speaker?: true; // the sentence changes with who says it (मैं ... हूँ)
  agreement: boolean; // true when a form in it depends on gender or number: asked more often
  examples: readonly FrameExample[];
}

// Nouns that are already "more than one" and cannot go where one thing is named.
const ALWAYS_PLURAL: ReadonlySet<string> = new Set(['kapde']);

const ELDERS = ['maa', 'papa', 'dada', 'dadi', 'nana', 'nani', 'mama', 'mausi', 'chacha', 'bua'] as const;
const NAMEABLE: readonly Theme[] = ['food', 'animals', 'body', 'home', 'outside', 'clothes', 'nature'];
const WANTED = ['pani', 'doodh', 'roti', 'daal', 'chaval', 'khana', 'aam', 'kela', 'seb', 'angoor', 'santara', 'mithai', 'chai', 'ras', 'biskut', 'anda', 'kitaab', 'gend', 'pencil', 'chammach', 'thali', 'gubbara', 'khilauna', 'chhata', 'topi', 'sabun'] as const;
const LIKED = ['aam', 'kela', 'seb', 'angoor', 'santara', 'tarbooj', 'roti', 'daal', 'chaval', 'doodh', 'mithai', 'laddoo', 'kutta', 'billi', 'ghoda', 'haathi', 'titli', 'machhli', 'tota', 'baarish', 'chaand', 'phool', 'gudiya', 'patang', 'gubbara', 'kitaab'] as const;
const OWNED = ['ghar', 'kitaab', 'gend', 'gudiya', 'khilauna', 'kursi', 'thali', 'topi', 'joota', 'chhata', 'pencil', 'gaadi', 'cycle', 'patang', 'kutta', 'billi', 'bhai', 'behen', 'dost', 'haath', 'naak', 'chaabi', 'ghadi'] as const;
const HAD = ['kitaab', 'gend', 'gudiya', 'khilauna', 'gubbara', 'patang', 'pencil', 'chhata', 'topi', 'basta', 'cycle', 'kutta', 'billi', 'chaabi', 'ghadi', 'seb', 'kela', 'phool'] as const;
const FOUND = ['kitaab', 'gend', 'gudiya', 'khilauna', 'joota', 'topi', 'chaabi', 'pencil', 'chhata', 'basta', 'billi', 'kutta', 'chashma', 'thali', 'ghadi', 'phone'] as const;
const DOING = ['v-so', 'v-ro', 'v-hans', 'v-daud', 'v-naach', 'v-ga', 'v-khel', 'v-kood', 'v-tair', 'v-padh', 'v-likh', 'v-naha'] as const;
const DOING_NOW = [...DOING, 'v-kha', 'v-aa', 'v-ja'] as const;
const COUNTED = ['kela', 'santara', 'anda', 'aam', 'seb', 'roti', 'laddoo', 'kitaab', 'kutta', 'billi', 'ghoda', 'tota', 'chooha', 'titli', 'machhli', 'haathi', 'bandar', 'gend', 'gubbara', 'joota', 'moza', 'tara', 'phool', 'patta', 'chaabi', 'kursi', 'gaadi', 'topi', 'ped', 'khilauna', 'bachcha', 'ladka', 'ladki', 'patang', 'dibba', 'pencil'] as const;
const COUNTS = ['n2', 'n3', 'n4', 'n5', 'n6', 'n7', 'n8', 'n9', 'n10'] as const;

export const FRAMES: readonly Frame[] = [
  {
    id: 'yeh-hai',
    level: 1,
    pattern: 'यह {thing} है।',
    en: 'This is a {thing}.',
    slots: { thing: { take: 'noun', number: 'sg', themes: NAMEABLE, maxLevel: 1 } },
    agreement: false,
    examples: [
      { fill: { thing: 'kela' }, hi: 'यह केला है।', en: 'This is a banana.' },
      { fill: { thing: 'billi' }, hi: 'यह बिल्ली है।', en: 'This is a cat.' },
      { fill: { thing: 'naak' }, hi: 'यह नाक है।', en: 'This is a nose.' },
    ],
  },
  {
    id: 'voh-hai',
    level: 1,
    pattern: 'वह {thing} है।',
    en: 'That is a {thing}.',
    slots: { thing: { take: 'noun', number: 'sg', themes: ['animals', 'nature', 'outside'], maxLevel: 1 } },
    agreement: false,
    examples: [
      { fill: { thing: 'chaand' }, hi: 'वह चाँद है।', en: 'That is the moon.' },
      { fill: { thing: 'haathi' }, hi: 'वह हाथी है।', en: 'That is an elephant.' },
      { fill: { thing: 'gaadi' }, hi: 'वह गाड़ी है।', en: 'That is a car.' },
    ],
  },
  {
    id: 'kya-yeh',
    level: 1,
    pattern: 'क्या यह {thing} है?',
    en: 'Is this a {thing}?',
    slots: { thing: { take: 'noun', number: 'sg', themes: NAMEABLE, maxLevel: 1 } },
    agreement: false,
    examples: [
      { fill: { thing: 'seb' }, hi: 'क्या यह सेब है?', en: 'Is this an apple?' },
      { fill: { thing: 'gaay' }, hi: 'क्या यह गाय है?', en: 'Is this a cow?' },
      { fill: { thing: 'ghar' }, hi: 'क्या यह घर है?', en: 'Is this a house?' },
    ],
  },
  {
    id: 'chahiye',
    level: 2,
    pattern: 'मुझे {thing} चाहिए।',
    en: 'I want {thing}.',
    slots: { thing: { take: 'noun', number: 'sg', ids: WANTED } },
    agreement: false,
    examples: [
      { fill: { thing: 'pani' }, hi: 'मुझे पानी चाहिए।', en: 'I want water.' },
      { fill: { thing: 'roti' }, hi: 'मुझे रोटी चाहिए।', en: 'I want a roti.' },
      { fill: { thing: 'gend' }, hi: 'मुझे गेंद चाहिए।', en: 'I want the ball.' },
    ],
  },
  {
    id: 'nahin-chahiye',
    level: 2,
    pattern: 'मुझे {thing} नहीं चाहिए।',
    en: 'I do not want {thing}.',
    slots: { thing: { take: 'noun', number: 'sg', ids: WANTED } },
    agreement: false,
    examples: [
      { fill: { thing: 'doodh' }, hi: 'मुझे दूध नहीं चाहिए।', en: 'I do not want milk.' },
      { fill: { thing: 'topi' }, hi: 'मुझे टोपी नहीं चाहिए।', en: 'I do not want a cap.' },
      { fill: { thing: 'anda' }, hi: 'मुझे अंडा नहीं चाहिए।', en: 'I do not want an egg.' },
    ],
  },
  {
    id: 'pasand',
    level: 2,
    pattern: 'मुझे {thing} पसंद है।',
    en: 'I like {thing}.',
    slots: { thing: { take: 'noun', number: 'sg', ids: LIKED } },
    agreement: false,
    examples: [
      { fill: { thing: 'aam' }, hi: 'मुझे आम पसंद है।', en: 'I like mango.' },
      { fill: { thing: 'mithai' }, hi: 'मुझे मिठाई पसंद है।', en: 'I like sweets.' },
      { fill: { thing: 'baarish' }, hi: 'मुझे बारिश पसंद है।', en: 'I like rain.' },
    ],
  },
  {
    id: 'dijiye',
    level: 2,
    pattern: 'मुझे {thing} दीजिए।',
    en: 'Please give me {thing}. (to a grown-up)',
    slots: { thing: { take: 'noun', number: 'sg', ids: WANTED } },
    agreement: false,
    examples: [
      { fill: { thing: 'pani' }, hi: 'मुझे पानी दीजिए।', en: 'Please give me water.' },
      { fill: { thing: 'chammach' }, hi: 'मुझे चम्मच दीजिए।', en: 'Please give me a spoon.' },
      { fill: { thing: 'kitaab' }, hi: 'मुझे किताब दीजिए।', en: 'Please give me the book.' },
    ],
  },
  {
    id: 'elder-dijiye',
    level: 2,
    pattern: '{elder}, मुझे {thing} दीजिए।',
    en: '{elder}, please give me {thing}.',
    slots: { elder: { take: 'elder', ids: ELDERS }, thing: { take: 'noun', number: 'sg', ids: WANTED } },
    agreement: false,
    examples: [
      { fill: { elder: 'dadi', thing: 'roti' }, hi: 'दादी, मुझे रोटी दीजिए।', en: 'Dadi, please give me a roti.' },
      { fill: { elder: 'nana', thing: 'aam' }, hi: 'नाना, मुझे आम दीजिए।', en: 'Nana, please give me a mango.' },
      { fill: { elder: 'maa', thing: 'doodh' }, hi: 'माँ, मुझे दूध दीजिए।', en: 'Ma, please give me milk.' },
    ],
  },
  {
    id: 'mera',
    level: 2,
    pattern: 'यह {whose} {thing} है।',
    en: 'This is {whose} {thing}.',
    slots: { whose: { take: 'choice', options: POSSESSIVES, agree: 'thing' }, thing: { take: 'noun', number: 'sg', ids: OWNED } },
    agreement: true,
    examples: [
      { fill: { whose: 'mera', thing: 'ghar' }, hi: 'यह मेरा घर है।', en: 'This is my house.' },
      { fill: { whose: 'mera', thing: 'kitaab' }, hi: 'यह मेरी किताब है।', en: 'This is my book.' },
      { fill: { whose: 'aapka', thing: 'chaabi' }, hi: 'यह आपकी चाबी है।', en: 'This is your key. (to a grown-up)' },
      { fill: { whose: 'tumhara', thing: 'joota' }, hi: 'यह तुम्हारा जूता है।', en: 'This is your shoe.' },
      { fill: { whose: 'hamara', thing: 'gaadi' }, hi: 'यह हमारी गाड़ी है।', en: 'This is our car.' },
    ],
  },
  {
    id: 'colour',
    level: 2,
    pattern: '{thing} {colour} है।',
    en: 'The {thing} is {colour}.',
    slots: {
      thing: { take: 'noun', number: 'sg', ids: ['seb', 'kela', 'gaadi', 'patta', 'doodh', 'gajar', 'billi', 'chidiya', 'topi', 'gend', 'phool', 'bhaloo', 'kutta', 'gaay', 'titli', 'chhata', 'tota', 'mendhak', 'tamatar', 'neemboo'] },
      colour: { take: 'adjective', agree: 'thing', ids: ['laal', 'neela', 'peela', 'hara', 'kala', 'safed', 'narangi', 'gulabi', 'bhoora'] },
    },
    combos: [
      { thing: 'seb', colour: 'laal' },
      { thing: 'tamatar', colour: 'laal' },
      { thing: 'gaadi', colour: 'laal' },
      { thing: 'gend', colour: 'laal' },
      { thing: 'kela', colour: 'peela' },
      { thing: 'neemboo', colour: 'peela' },
      { thing: 'topi', colour: 'peela' },
      { thing: 'titli', colour: 'peela' },
      { thing: 'patta', colour: 'hara' },
      { thing: 'tota', colour: 'hara' },
      { thing: 'mendhak', colour: 'hara' },
      { thing: 'doodh', colour: 'safed' },
      { thing: 'gaay', colour: 'safed' },
      { thing: 'gajar', colour: 'narangi' },
      { thing: 'billi', colour: 'kala' },
      { thing: 'kutta', colour: 'kala' },
      { thing: 'chhata', colour: 'kala' },
      { thing: 'chidiya', colour: 'neela' },
      { thing: 'phool', colour: 'gulabi' },
      { thing: 'bhaloo', colour: 'bhoora' },
    ],
    agreement: true,
    examples: [
      { fill: { thing: 'seb', colour: 'laal' }, hi: 'सेब लाल है।', en: 'The apple is red.' },
      { fill: { thing: 'kela', colour: 'peela' }, hi: 'केला पीला है।', en: 'The banana is yellow.' },
      { fill: { thing: 'titli', colour: 'peela' }, hi: 'तितली पीली है।', en: 'The butterfly is yellow.' },
      { fill: { thing: 'billi', colour: 'kala' }, hi: 'बिल्ली काली है।', en: 'The cat is black.' },
      { fill: { thing: 'gaadi', colour: 'laal' }, hi: 'गाड़ी लाल है।', en: 'The car is red.' },
    ],
  },
  {
    id: 'kahaan',
    level: 3,
    pattern: '{thing} कहाँ है?',
    en: 'Where is the {thing}?',
    slots: { thing: { take: 'noun', number: 'sg', ids: FOUND } },
    agreement: false,
    examples: [
      { fill: { thing: 'gend' }, hi: 'गेंद कहाँ है?', en: 'Where is the ball?' },
      { fill: { thing: 'joota' }, hi: 'जूता कहाँ है?', en: 'Where is the shoe?' },
      { fill: { thing: 'billi' }, hi: 'बिल्ली कहाँ है?', en: 'Where is the cat?' },
    ],
  },
  {
    id: 'kiska',
    level: 3,
    pattern: 'यह {whose} {thing} है?',
    en: 'Whose {thing} is this?',
    slots: { whose: { take: 'choice', options: WHOSE, agree: 'thing' }, thing: { take: 'noun', number: 'sg', ids: OWNED } },
    agreement: true,
    examples: [
      { fill: { whose: 'kiska', thing: 'joota' }, hi: 'यह किसका जूता है?', en: 'Whose shoe is this?' },
      { fill: { whose: 'kiska', thing: 'kitaab' }, hi: 'यह किसकी किताब है?', en: 'Whose book is this?' },
      { fill: { whose: 'kiska', thing: 'topi' }, hi: 'यह किसकी टोपी है?', en: 'Whose cap is this?' },
    ],
  },
  {
    id: 'describe',
    level: 3,
    pattern: '{thing} {quality} है।',
    en: 'The {thing} is {quality}.',
    slots: {
      thing: { take: 'noun', number: 'sg', ids: ['haathi', 'chooha', 'chai', 'pani', 'mithai', 'neemboo', 'mirch', 'roti', 'sadak', 'ghar', 'kitaab', 'gaadi', 'thali', 'topi', 'khidki', 'kursi', 'barf', 'phool', 'dibba', 'basta', 'bachcha', 'ladki', 'pahaad', 'katori', 'chidiya', 'doodh', 'khana', 'aam', 'saanp'] },
      quality: { take: 'adjective', agree: 'thing', ids: ['bada', 'chhota', 'garam', 'thanda', 'meetha', 'khatta', 'teekha', 'lamba', 'naya', 'tez', 'khaali', 'sundar', 'bhaari', 'khush', 'ooncha', 'achchha'] },
    },
    combos: [
      { thing: 'haathi', quality: 'bada' },
      { thing: 'ghar', quality: 'bada' },
      { thing: 'khidki', quality: 'bada' },
      { thing: 'chooha', quality: 'chhota' },
      { thing: 'chidiya', quality: 'chhota' },
      { thing: 'kursi', quality: 'chhota' },
      { thing: 'chai', quality: 'garam' },
      { thing: 'roti', quality: 'garam' },
      { thing: 'doodh', quality: 'garam' },
      { thing: 'pani', quality: 'thanda' },
      { thing: 'barf', quality: 'thanda' },
      { thing: 'mithai', quality: 'meetha' },
      { thing: 'aam', quality: 'meetha' },
      { thing: 'neemboo', quality: 'khatta' },
      { thing: 'mirch', quality: 'teekha' },
      { thing: 'sadak', quality: 'lamba' },
      { thing: 'saanp', quality: 'lamba' },
      { thing: 'kitaab', quality: 'naya' },
      { thing: 'topi', quality: 'naya' },
      { thing: 'gaadi', quality: 'tez' },
      { thing: 'thali', quality: 'khaali' },
      { thing: 'katori', quality: 'khaali' },
      { thing: 'phool', quality: 'sundar' },
      { thing: 'dibba', quality: 'bhaari' },
      { thing: 'basta', quality: 'bhaari' },
      { thing: 'bachcha', quality: 'khush' },
      { thing: 'ladki', quality: 'khush' },
      { thing: 'pahaad', quality: 'ooncha' },
      { thing: 'khana', quality: 'achchha' },
    ],
    agreement: true,
    examples: [
      { fill: { thing: 'haathi', quality: 'bada' }, hi: 'हाथी बड़ा है।', en: 'The elephant is big.' },
      { fill: { thing: 'khidki', quality: 'bada' }, hi: 'खिड़की बड़ी है।', en: 'The window is big.' },
      { fill: { thing: 'chai', quality: 'garam' }, hi: 'चाय गरम है।', en: 'The tea is hot.' },
      { fill: { thing: 'mithai', quality: 'meetha' }, hi: 'मिठाई मीठी है।', en: 'The sweet is sweet.' },
      { fill: { thing: 'kitaab', quality: 'naya' }, hi: 'किताब नई है।', en: 'The book is new.' },
      { fill: { thing: 'pani', quality: 'thanda' }, hi: 'पानी ठंडा है।', en: 'The water is cold.' },
    ],
  },
  {
    id: 'describing-thing',
    level: 3,
    pattern: 'यह {quality} {thing} है।',
    en: 'This is a {quality} {thing}.',
    slots: {
      quality: { take: 'adjective', agree: 'thing', ids: ['bada', 'chhota', 'naya', 'laal', 'peela', 'garam', 'meetha', 'lamba', 'kala', 'safed', 'sundar', 'hara', 'thanda', 'neela'] },
      thing: { take: 'noun', number: 'sg', ids: ['ghar', 'chooha', 'joota', 'gaadi', 'kela', 'roti', 'aam', 'saanp', 'kutta', 'billi', 'titli', 'bachcha', 'kitaab', 'tota', 'haathi', 'pani', 'chidiya'] },
    },
    combos: [
      { quality: 'bada', thing: 'ghar' },
      { quality: 'bada', thing: 'haathi' },
      { quality: 'chhota', thing: 'chooha' },
      { quality: 'chhota', thing: 'bachcha' },
      { quality: 'naya', thing: 'joota' },
      { quality: 'naya', thing: 'kitaab' },
      { quality: 'laal', thing: 'gaadi' },
      { quality: 'peela', thing: 'kela' },
      { quality: 'garam', thing: 'roti' },
      { quality: 'meetha', thing: 'aam' },
      { quality: 'lamba', thing: 'saanp' },
      { quality: 'kala', thing: 'kutta' },
      { quality: 'safed', thing: 'billi' },
      { quality: 'sundar', thing: 'titli' },
      { quality: 'hara', thing: 'tota' },
      { quality: 'thanda', thing: 'pani' },
      { quality: 'neela', thing: 'chidiya' },
    ],
    agreement: true,
    examples: [
      { fill: { quality: 'bada', thing: 'ghar' }, hi: 'यह बड़ा घर है।', en: 'This is a big house.' },
      { fill: { quality: 'naya', thing: 'kitaab' }, hi: 'यह नई किताब है।', en: 'This is a new book.' },
      { fill: { quality: 'neela', thing: 'chidiya' }, hi: 'यह नीली चिड़िया है।', en: 'This is a blue bird.' },
      { fill: { quality: 'laal', thing: 'gaadi' }, hi: 'यह लाल गाड़ी है।', en: 'This is a red car.' },
    ],
  },
  {
    id: 'mere-paas',
    level: 3,
    pattern: 'मेरे पास {thing} है।',
    en: 'I have a {thing}.',
    slots: { thing: { take: 'noun', number: 'sg', ids: HAD } },
    agreement: false,
    examples: [
      { fill: { thing: 'gend' }, hi: 'मेरे पास गेंद है।', en: 'I have a ball.' },
      { fill: { thing: 'kutta' }, hi: 'मेरे पास कुत्ता है।', en: 'I have a dog.' },
      { fill: { thing: 'patang' }, hi: 'मेरे पास पतंग है।', en: 'I have a kite.' },
    ],
  },
  {
    id: 'place',
    level: 3,
    pattern: '{thing} {place} है।',
    en: 'The {thing} is {place}.',
    slots: {
      thing: { take: 'noun', number: 'sg', ids: ['kitaab', 'billi', 'gend', 'chidiya', 'pencil', 'khilauna', 'kutta', 'bandar', 'chaabi', 'thali', 'joota', 'gudiya', 'seb', 'basta'] },
      place: { take: 'chunk', options: PLACES },
    },
    combos: [
      { thing: 'kitaab', place: 'mez-par' },
      { thing: 'chaabi', place: 'mez-par' },
      { thing: 'thali', place: 'mez-par' },
      { thing: 'billi', place: 'kursi-par' },
      { thing: 'basta', place: 'kursi-par' },
      { thing: 'gudiya', place: 'palang-par' },
      { thing: 'gend', place: 'palang-ke-neeche' },
      { thing: 'joota', place: 'palang-ke-neeche' },
      { thing: 'billi', place: 'mez-ke-neeche' },
      { thing: 'chidiya', place: 'ped-par' },
      { thing: 'bandar', place: 'ped-par' },
      { thing: 'pencil', place: 'baste-mein' },
      { thing: 'kitaab', place: 'baste-mein' },
      { thing: 'khilauna', place: 'dibbe-mein' },
      { thing: 'seb', place: 'dibbe-mein' },
      { thing: 'kutta', place: 'darvaze-ke-paas' },
      { thing: 'kutta', place: 'ghar-mein' },
      { thing: 'gend', place: 'gaadi-mein' },
    ],
    agreement: false,
    examples: [
      { fill: { thing: 'kitaab', place: 'mez-par' }, hi: 'किताब मेज़ पर है।', en: 'The book is on the table.' },
      { fill: { thing: 'gend', place: 'palang-ke-neeche' }, hi: 'गेंद पलंग के नीचे है।', en: 'The ball is under the bed.' },
      { fill: { thing: 'khilauna', place: 'dibbe-mein' }, hi: 'खिलौना डिब्बे में है।', en: 'The toy is in the box.' },
      { fill: { thing: 'bandar', place: 'ped-par' }, hi: 'बंदर पेड़ पर है।', en: 'The monkey is on the tree.' },
    ],
  },
  {
    id: 'habitual',
    level: 4,
    pattern: '{who} {doing} है।',
    en: '{who} {doing}s.',
    slots: { who: { take: 'name' }, doing: { take: 'verb', form: 'habitual', agree: 'who', ids: DOING } },
    agreement: true,
    examples: [
      { fill: { who: 'naman', doing: 'v-daud' }, hi: 'नमन दौड़ता है।', en: 'Naman runs.' },
      { fill: { who: 'meera', doing: 'v-daud' }, hi: 'मीरा दौड़ती है।', en: 'Meera runs.' },
      { fill: { who: 'geeta', doing: 'v-ga' }, hi: 'गीता गाती है।', en: 'Geeta sings.' },
      { fill: { who: 'ravi', doing: 'v-hans' }, hi: 'रवि हँसता है।', en: 'Ravi laughs.' },
    ],
  },
  {
    id: 'main-habitual',
    level: 4,
    pattern: 'मैं {doing} हूँ।',
    en: 'I {doing}.',
    slots: { doing: { take: 'verb', form: 'habitual', agree: SPEAKER, ids: DOING } },
    speaker: true,
    agreement: true,
    examples: [
      { fill: { doing: 'v-khel' }, speaker: 'm', hi: 'मैं खेलता हूँ।', en: 'I play. (a boy speaking)' },
      { fill: { doing: 'v-khel' }, speaker: 'f', hi: 'मैं खेलती हूँ।', en: 'I play. (a girl speaking)' },
      { fill: { doing: 'v-padh' }, speaker: 'f', hi: 'मैं पढ़ती हूँ।', en: 'I read. (a girl speaking)' },
      { fill: { doing: 'v-naach' }, speaker: 'm', hi: 'मैं नाचता हूँ।', en: 'I dance. (a boy speaking)' },
    ],
  },
  {
    id: 'object',
    level: 4,
    pattern: '{who} {thing} {doing} है।',
    en: '{who} {doing}s {thing}.',
    slots: {
      who: { take: 'name' },
      thing: { take: 'noun', number: 'sg', ids: ['kela', 'roti', 'aam', 'seb', 'khana', 'doodh', 'pani', 'ras', 'chai', 'kitaab', 'gend', 'haath', 'darvaza', 'khidki', 'chaval'] },
      doing: { take: 'verb', form: 'habitual', agree: 'who', ids: ['v-kha', 'v-pi', 'v-padh', 'v-phenk', 'v-pakad', 'v-dho', 'v-khol', 'v-paka'] },
    },
    combos: [
      { thing: 'kela', doing: 'v-kha' },
      { thing: 'roti', doing: 'v-kha' },
      { thing: 'aam', doing: 'v-kha' },
      { thing: 'seb', doing: 'v-kha' },
      { thing: 'khana', doing: 'v-kha' },
      { thing: 'doodh', doing: 'v-pi' },
      { thing: 'pani', doing: 'v-pi' },
      { thing: 'ras', doing: 'v-pi' },
      { thing: 'kitaab', doing: 'v-padh' },
      { thing: 'gend', doing: 'v-phenk' },
      { thing: 'gend', doing: 'v-pakad' },
      { thing: 'haath', doing: 'v-dho' },
      { thing: 'darvaza', doing: 'v-khol' },
      { thing: 'khidki', doing: 'v-khol' },
      { thing: 'chaval', doing: 'v-paka' },
    ],
    agreement: true,
    examples: [
      { fill: { who: 'aman', thing: 'kela', doing: 'v-kha' }, hi: 'अमन केला खाता है।', en: 'Aman eats a banana.' },
      { fill: { who: 'seema', thing: 'doodh', doing: 'v-pi' }, hi: 'सीमा दूध पीती है।', en: 'Seema drinks milk.' },
      { fill: { who: 'asha', thing: 'kitaab', doing: 'v-padh' }, hi: 'आशा किताब पढ़ती है।', en: 'Asha reads a book.' },
      { fill: { who: 'kabir', thing: 'gend', doing: 'v-phenk' }, hi: 'कबीर गेंद फेंकता है।', en: 'Kabir throws the ball.' },
    ],
  },
  {
    id: 'polite',
    level: 4,
    pattern: '{elder}, {doing}।',
    en: '{elder}, please {doing}.',
    slots: { elder: { take: 'elder', ids: ELDERS }, doing: { take: 'verb', form: 'aap', ids: ['v-baith', 'v-aa', 'v-kha', 'v-dekh', 'v-sun', 'v-chal', 'v-ga'] } },
    agreement: false,
    examples: [
      { fill: { elder: 'dadi', doing: 'v-baith' }, hi: 'दादी, बैठिए।', en: 'Dadi, please sit.' },
      { fill: { elder: 'nana', doing: 'v-dekh' }, hi: 'नाना, देखिए।', en: 'Nana, please look.' },
      { fill: { elder: 'papa', doing: 'v-aa' }, hi: 'पापा, आइए।', en: 'Papa, please come.' },
    ],
  },
  {
    id: 'name-ka',
    level: 4,
    pattern: '{who} {ka} {thing} {quality} है।',
    en: "{who}'s {thing} is {quality}.",
    slots: {
      who: { take: 'name' },
      ka: { take: 'choice', options: KA, agree: 'thing' },
      thing: { take: 'noun', number: 'sg', ids: ['gudiya', 'gend', 'kitaab', 'joota', 'topi', 'kutta', 'billi', 'gaadi', 'basta', 'ghar'] },
      quality: { take: 'adjective', agree: 'thing', ids: ['chhota', 'laal', 'naya', 'peela', 'kala', 'safed', 'tez', 'bhaari', 'bada'] },
    },
    combos: [
      { ka: 'ka', thing: 'gudiya', quality: 'chhota' },
      { ka: 'ka', thing: 'gend', quality: 'laal' },
      { ka: 'ka', thing: 'kitaab', quality: 'naya' },
      { ka: 'ka', thing: 'joota', quality: 'naya' },
      { ka: 'ka', thing: 'topi', quality: 'peela' },
      { ka: 'ka', thing: 'kutta', quality: 'kala' },
      { ka: 'ka', thing: 'billi', quality: 'safed' },
      { ka: 'ka', thing: 'gaadi', quality: 'tez' },
      { ka: 'ka', thing: 'basta', quality: 'bhaari' },
      { ka: 'ka', thing: 'ghar', quality: 'bada' },
    ],
    agreement: true,
    examples: [
      { fill: { who: 'meera', ka: 'ka', thing: 'gudiya', quality: 'chhota' }, hi: 'मीरा की गुड़िया छोटी है।', en: "Meera's doll is small." },
      { fill: { who: 'ravi', ka: 'ka', thing: 'kutta', quality: 'kala' }, hi: 'रवि का कुत्ता काला है।', en: "Ravi's dog is black." },
      { fill: { who: 'geeta', ka: 'ka', thing: 'ghar', quality: 'bada' }, hi: 'गीता का घर बड़ा है।', en: "Geeta's house is big." },
      { fill: { who: 'naman', ka: 'ka', thing: 'topi', quality: 'peela' }, hi: 'नमन की टोपी पीली है।', en: "Naman's cap is yellow." },
    ],
  },
  {
    id: 'progressive',
    level: 4,
    pattern: '{who} {doing} {raha} है।',
    en: '{who} is {doing}ing.',
    slots: { who: { take: 'name' }, doing: { take: 'verb', form: 'stem', ids: DOING_NOW }, raha: { take: 'choice', options: RAHA, agree: 'who' } },
    agreement: true,
    examples: [
      { fill: { who: 'kabir', doing: 'v-so', raha: 'raha' }, hi: 'कबीर सो रहा है।', en: 'Kabir is sleeping.' },
      { fill: { who: 'asha', doing: 'v-kha', raha: 'raha' }, hi: 'आशा खा रही है।', en: 'Asha is eating.' },
      { fill: { who: 'seema', doing: 'v-khel', raha: 'raha' }, hi: 'सीमा खेल रही है।', en: 'Seema is playing.' },
      { fill: { who: 'aman', doing: 'v-aa', raha: 'raha' }, hi: 'अमन आ रहा है।', en: 'Aman is coming.' },
    ],
  },
  {
    id: 'ye-hain',
    level: 5,
    pattern: 'ये {things} हैं।',
    en: 'These are {things}.',
    slots: { things: { take: 'noun', number: 'pl', ids: COUNTED } },
    agreement: false,
    examples: [
      { fill: { things: 'kela' }, hi: 'ये केले हैं।', en: 'These are bananas.' },
      { fill: { things: 'kitaab' }, hi: 'ये किताबें हैं।', en: 'These are books.' },
      { fill: { things: 'titli' }, hi: 'ये तितलियाँ हैं।', en: 'These are butterflies.' },
    ],
  },
  {
    id: 'count',
    level: 5,
    pattern: '{count} {things} हैं।',
    en: 'There are {count} {things}.',
    slots: { count: { take: 'word', ids: COUNTS }, things: { take: 'noun', number: 'pl', ids: COUNTED } },
    agreement: false,
    examples: [
      { fill: { count: 'n2', things: 'kela' }, hi: 'दो केले हैं।', en: 'There are two bananas.' },
      { fill: { count: 'n5', things: 'roti' }, hi: 'पाँच रोटियाँ हैं।', en: 'There are five rotis.' },
      { fill: { count: 'n3', things: 'ped' }, hi: 'तीन पेड़ हैं।', en: 'There are three trees.' },
    ],
  },
  {
    id: 'mere-paas-count',
    level: 5,
    pattern: 'मेरे पास {count} {things} हैं।',
    en: 'I have {count} {things}.',
    slots: { count: { take: 'word', ids: COUNTS }, things: { take: 'noun', number: 'pl', ids: ['kitaab', 'gend', 'gubbara', 'khilauna', 'pencil', 'laddoo', 'kela', 'seb', 'aam', 'topi', 'patang', 'chaabi', 'joota', 'moza', 'phool'] } },
    agreement: false,
    examples: [
      { fill: { count: 'n4', things: 'gubbara' }, hi: 'मेरे पास चार गुब्बारे हैं।', en: 'I have four balloons.' },
      { fill: { count: 'n2', things: 'kitaab' }, hi: 'मेरे पास दो किताबें हैं।', en: 'I have two books.' },
      { fill: { count: 'n10', things: 'laddoo' }, hi: 'मेरे पास दस लड्डू हैं।', en: 'I have ten laddoos.' },
    ],
  },
  {
    id: 'plural-describe',
    level: 5,
    pattern: '{things} {quality} हैं।',
    en: 'The {things} are {quality}.',
    slots: {
      things: { take: 'noun', number: 'pl', ids: ['kela', 'santara', 'roti', 'kitaab', 'kutta', 'tara', 'joota', 'patta', 'billi', 'gubbara', 'phool', 'titli', 'ghoda', 'bachcha', 'ladki', 'anda', 'gend', 'gaadi'] },
      quality: { take: 'adjective', agree: 'things', ids: ['peela', 'meetha', 'garam', 'naya', 'bada', 'chhota', 'hara', 'safed', 'laal', 'sundar', 'tez', 'khush'] },
    },
    combos: [
      { things: 'kela', quality: 'peela' },
      { things: 'santara', quality: 'meetha' },
      { things: 'roti', quality: 'garam' },
      { things: 'kitaab', quality: 'naya' },
      { things: 'kutta', quality: 'bada' },
      { things: 'tara', quality: 'chhota' },
      { things: 'joota', quality: 'naya' },
      { things: 'patta', quality: 'hara' },
      { things: 'billi', quality: 'safed' },
      { things: 'gubbara', quality: 'laal' },
      { things: 'phool', quality: 'sundar' },
      { things: 'titli', quality: 'peela' },
      { things: 'ghoda', quality: 'tez' },
      { things: 'bachcha', quality: 'khush' },
      { things: 'ladki', quality: 'khush' },
      { things: 'anda', quality: 'safed' },
      { things: 'gend', quality: 'chhota' },
      { things: 'gaadi', quality: 'laal' },
    ],
    agreement: true,
    examples: [
      { fill: { things: 'kela', quality: 'peela' }, hi: 'केले पीले हैं।', en: 'The bananas are yellow.' },
      { fill: { things: 'kitaab', quality: 'naya' }, hi: 'किताबें नई हैं।', en: 'The books are new.' },
      { fill: { things: 'titli', quality: 'peela' }, hi: 'तितलियाँ पीली हैं।', en: 'The butterflies are yellow.' },
      { fill: { things: 'joota', quality: 'naya' }, hi: 'जूते नए हैं।', en: 'The shoes are new.' },
      { fill: { things: 'roti', quality: 'garam' }, hi: 'रोटियाँ गरम हैं।', en: 'The rotis are hot.' },
    ],
  },
  {
    id: 'who-place',
    level: 5,
    pattern: '{who} {place} है।',
    en: '{who} is {place}.',
    slots: { who: { take: 'name' }, place: { take: 'chunk', options: PLACES, ids: ['ghar-mein', 'school-mein', 'park-mein', 'kamre-mein', 'gaadi-mein'] } },
    agreement: false,
    examples: [
      { fill: { who: 'naman', place: 'ghar-mein' }, hi: 'नमन घर में है।', en: 'Naman is at home.' },
      { fill: { who: 'geeta', place: 'school-mein' }, hi: 'गीता स्कूल में है।', en: 'Geeta is at school.' },
      { fill: { who: 'kabir', place: 'park-mein' }, hi: 'कबीर पार्क में है।', en: 'Kabir is in the park.' },
    ],
  },
  {
    id: 'going',
    level: 5,
    pattern: 'मैं {where} जा {raha} हूँ।',
    en: 'I am going {where}.',
    slots: { where: { take: 'chunk', options: DESTINATIONS }, raha: { take: 'choice', options: RAHA, agree: SPEAKER } },
    speaker: true,
    agreement: true,
    examples: [
      { fill: { where: 'to-school', raha: 'raha' }, speaker: 'm', hi: 'मैं स्कूल जा रहा हूँ।', en: 'I am going to school. (a boy speaking)' },
      { fill: { where: 'to-school', raha: 'raha' }, speaker: 'f', hi: 'मैं स्कूल जा रही हूँ।', en: 'I am going to school. (a girl speaking)' },
      { fill: { where: 'to-park', raha: 'raha' }, speaker: 'f', hi: 'मैं पार्क जा रही हूँ।', en: 'I am going to the park. (a girl speaking)' },
    ],
  },
  {
    id: 'two-liked',
    level: 5,
    pattern: 'मुझे {thing} और {other} पसंद हैं।',
    en: 'I like {thing} and {other}.',
    slots: {
      thing: { take: 'noun', number: 'sg', ids: ['roti', 'aam', 'doodh', 'kutta', 'seb', 'chai', 'daal', 'phool', 'laddoo'] },
      other: { take: 'noun', number: 'sg', ids: ['daal', 'kela', 'biskut', 'billi', 'angoor', 'chaval', 'titli', 'kheer'] },
    },
    combos: [
      { thing: 'roti', other: 'daal' },
      { thing: 'aam', other: 'kela' },
      { thing: 'doodh', other: 'biskut' },
      { thing: 'kutta', other: 'billi' },
      { thing: 'seb', other: 'angoor' },
      { thing: 'chai', other: 'biskut' },
      { thing: 'daal', other: 'chaval' },
      { thing: 'phool', other: 'titli' },
      { thing: 'laddoo', other: 'kheer' },
    ],
    agreement: true,
    examples: [
      { fill: { thing: 'roti', other: 'daal' }, hi: 'मुझे रोटी और दाल पसंद हैं।', en: 'I like roti and dal.' },
      { fill: { thing: 'kutta', other: 'billi' }, hi: 'मुझे कुत्ता और बिल्ली पसंद हैं।', en: 'I like the dog and the cat.' },
      { fill: { thing: 'aam', other: 'kela' }, hi: 'मुझे आम और केला पसंद हैं।', en: 'I like mango and banana.' },
    ],
  },
  {
    id: 'aapko-chahiye',
    level: 5,
    pattern: 'क्या आपको {thing} चाहिए?',
    en: 'Would you like {thing}? (to a grown-up)',
    slots: { thing: { take: 'noun', number: 'sg', ids: ['chai', 'pani', 'doodh', 'roti', 'khana', 'mithai', 'chammach', 'chashma', 'kitaab', 'chhata', 'kursi'] } },
    agreement: false,
    examples: [
      { fill: { thing: 'chai' }, hi: 'क्या आपको चाय चाहिए?', en: 'Would you like tea?' },
      { fill: { thing: 'pani' }, hi: 'क्या आपको पानी चाहिए?', en: 'Would you like water?' },
      { fill: { thing: 'chashma' }, hi: 'क्या आपको चश्मा चाहिए?', en: 'Do you need your glasses?' },
    ],
  },
];

// How the fixed words of the patterns are said (say.ts).
export const FIXED_SAY: Readonly<Record<string, string>> = {
  यह: 'yeh',
  वह: 'voh',
  ये: 'ye',
  है: 'hai',
  हैं: 'hai~',
  हूँ: 'hoo~',
  क्या: 'kyaa',
  मुझे: 'mu-jhe',
  चाहिए: 'chaa-hi-e',
  नहीं: 'na-hee~',
  पसंद: 'pa-sand',
  दीजिए: 'dee-ji-e',
  कहाँ: 'ka-haa~',
  मेरे: 'me-re',
  पास: 'paas',
  मैं: 'mai~',
  जा: 'jaa',
  और: 'aur',
  आपको: "aap'-ko",
};

interface Agreement {
  gender: Gender;
  number: FrameNumber;
}

function slotOf(frame: Frame, name: string): Slot {
  const slot = frame.slots[name];
  if (!slot) throw new Error(`Frame "${frame.id}" has no gap "${name}"`);
  return slot;
}

function idOf(frame: Frame, fill: Record<string, string>, name: string): string {
  const id = fill[name];
  if (id === undefined) throw new Error(`Frame "${frame.id}": the gap "${name}" is not filled`);
  return id;
}

function byId<T extends { id: string }>(list: readonly T[], id: string, what: string): T {
  const found = list.find((each) => each.id === id);
  if (!found) throw new Error(`No ${what} "${id}"`);
  return found;
}

// The ids that may fill a gap.
export function slotOptions(frame: Frame, name: string): string[] {
  const slot = slotOf(frame, name);
  switch (slot.take) {
    case 'noun': {
      if (slot.ids) return [...slot.ids];
      const themes = slot.themes ?? [];
      const top = slot.maxLevel ?? 5;
      return HINDI_WORDS.filter((word) => word.kind === 'noun' && themes.includes(word.theme) && word.level <= top && !ALWAYS_PLURAL.has(word.id)).map((word) => word.id);
    }
    case 'name':
      return slot.ids ? [...slot.ids] : NAMES.map((each) => each.id);
    case 'choice':
      return slot.options.map((each) => each.id);
    case 'chunk':
      return slot.ids ? [...slot.ids] : slot.options.map((each) => each.id);
    default:
      return [...slot.ids];
  }
}

function agreementOf(frame: Frame, fill: Record<string, string>, source: AgreeWith, speaker: Gender): Agreement {
  if (source === SPEAKER) return { gender: speaker, number: 'sg' };
  const slot = slotOf(frame, source);
  const id = idOf(frame, fill, source);
  if (slot.take === 'name') return { gender: byId(NAMES, id, 'name').gender, number: 'sg' };
  if (slot.take === 'noun') {
    const gender = hindiWord(id).gender;
    if (gender === null) throw new Error(`"${id}" has no gender`);
    return { gender, number: slot.number };
  }
  throw new Error(`Frame "${frame.id}": nothing can agree with the gap "${source}"`);
}

// Feminine takes the ी form whether one or many; masculine takes े only for more than one.
function agreeing(forms: { m: Form; f: Form; mPl: Form }, with_: Agreement): Form {
  if (with_.gender === 'f') return forms.f;
  return with_.number === 'pl' ? forms.mPl : forms.m;
}

function slotForm(frame: Frame, fill: Record<string, string>, name: string, speaker: Gender): Form {
  const slot = slotOf(frame, name);
  const id = idOf(frame, fill, name);
  switch (slot.take) {
    case 'noun': {
      const word = hindiWord(id);
      if (word.kind !== 'noun') throw new Error(`"${id}" is not a noun`);
      if (slot.number === 'sg') return { hi: word.hi, say: word.say };
      if (!word.plural) throw new Error(`"${id}" has no plural that is safe in a frame`);
      return word.plural;
    }
    case 'adjective': {
      const word = hindiWord(id);
      if (word.kind !== 'adjective') throw new Error(`"${id}" is not an adjective`);
      const base = { hi: word.hi, say: word.say };
      return word.forms ? agreeing({ m: base, ...word.forms }, agreementOf(frame, fill, slot.agree, speaker)) : base;
    }
    case 'verb': {
      const verb = hindiWord(id).verb;
      if (!verb) throw new Error(`"${id}" is not a verb`);
      if (slot.form !== 'habitual') return verb[slot.form];
      if (!slot.agree) throw new Error(`Frame "${frame.id}": the habitual verb in "${name}" must agree with something`);
      return agreeing(verb.habitual, agreementOf(frame, fill, slot.agree, speaker));
    }
    case 'name': {
      const person = byId(NAMES, id, 'name');
      return { hi: person.hi, say: person.say };
    }
    case 'elder':
    case 'word': {
      const word = hindiWord(id);
      return { hi: word.hi, say: word.say };
    }
    case 'choice':
      return agreeing(byId(slot.options, id, 'choice'), agreementOf(frame, fill, slot.agree, speaker));
    case 'chunk': {
      const piece = byId(slot.options, id, 'chunk');
      return { hi: piece.hi, say: piece.say };
    }
  }
}

const GAP = /\{(\w+)\}/;
const MARKS = /[,।?!]/g;

// The sentence a frame makes with these fills, and how it is said. `speaker` is the child's own gender and
// matters only for a frame with `speaker: true`. Throws on a missing fill, an id the gap does not allow, or a
// fill that goes against the frame's combos.
export function fillFrame(frame: Frame, fill: Record<string, string>, speaker: Gender = 'm'): Form {
  for (const name of Object.keys(frame.slots)) {
    if (!slotOptions(frame, name).includes(idOf(frame, fill, name))) throw new Error(`Frame "${frame.id}": "${fill[name]}" cannot fill "${name}"`);
  }
  if (frame.combos && !frame.combos.some((combo) => Object.entries(combo).every(([name, id]) => fill[name] === id))) {
    throw new Error(`Frame "${frame.id}": these words do not go together`);
  }
  const hi: string[] = [];
  const say: string[] = [];
  for (const token of frame.pattern.split(' ')) {
    const gap = GAP.exec(token);
    if (gap?.[1] !== undefined) {
      const form = slotForm(frame, fill, gap[1], speaker);
      hi.push(token.replace(GAP, form.hi));
      say.push(form.say);
    } else {
      const fixed = FIXED_SAY[token.replace(MARKS, '')];
      if (fixed === undefined) throw new Error(`Frame "${frame.id}": no say for "${token}"`);
      hi.push(token);
      say.push(fixed);
    }
  }
  return { hi: hi.join(' '), say: say.join(' ') };
}

export function frame(id: string): Frame {
  return byId(FRAMES, id, 'frame');
}
