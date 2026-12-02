// How every word used in a Hindi sentence in this folder is said: one hand-checked `say` for each written
// word, kept in one place, so a sentence's `say` is put together word by word and the same word is never
// said two ways. No rule guesses a pronunciation: a word that is not listed here, in words.ts or in
// frames.ts stops the build of the sentence with an error.

import { FIXED_SAY, KA, NAMES, PLACES, DESTINATIONS, POSSESSIVES, RAHA, WHOSE } from './frames';
import { HINDI_WORDS } from './words';

// Words of the phrases, commands, stories and decodable lines that are not headwords in words.ts.
const EXTRA: Readonly<Record<string, string>> = {
  // small words
  का: 'kaa',
  की: 'kee',
  के: 'ke',
  को: 'ko',
  से: 'se',
  में: 'me~',
  पर: 'par',
  तक: 'tak',
  ने: 'ne',
  तो: 'to',
  ही: 'hee',
  जी: 'jee',
  मत: 'mat',
  न: 'na',
  सा: 'saa',
  सी: 'see',
  सब: 'sab',
  कुछ: 'kuchh',
  एक: 'ek',
  इस: 'is',
  उस: 'us',
  जब: 'jab',
  तब: 'tab',
  अगर: 'a-gar',
  लिए: 'li-e',
  बाद: 'baad',
  पहले: 'peh-le',
  सारे: 'saa-re',
  दोनों: 'do-no~',
  अपनी: "ap'-nee",
  अपना: "ap'-naa",
  अपने: "ap'-ne",
  // pronouns
  तू: 'too',
  वे: 've',
  मुझे: 'mu-jhe',
  मुझसे: "mujh'-se",
  मैंने: 'mai~-ne',
  हमें: 'ha-me~',
  उसे: 'u-se',
  उसका: "us'-kaa",
  उसकी: "us'-kee",
  उसके: "us'-ke",
  आपसे: "aap'-se",
  आपको: "aap'-ko",
  तुम्हें: 'tum-he~',
  किसकी: "kis'-kee",
  किसके: "kis'-ke",
  मेरी: 'me-ree',
  मेरे: 'me-re',
  कैसा: 'kai-saa',
  कैसी: 'kai-see',
  // "to be"
  हूँ: 'hoo~',
  हैं: 'hai~',
  हो: 'ho',
  था: 'thaa',
  थी: 'thee',
  थे: 'the',
  थीं: 'thee~',
  // verb forms and other words of the commands, phrases and stories
  खड़े: 'kha-Re',
  खड़ी: 'kha-Ree',
  ताली: 'taa-lee',
  बजाओ: 'ba-jaa-o',
  घूमो: 'ghoo-mo',
  बंद: 'band',
  हिलाओ: 'hi-laa-o',
  मुड़ो: 'mu-Ro',
  चुप: 'chup',
  ज़ोर: 'zor',
  दिखाओ: 'di-khaa-o',
  गले: 'ga-le',
  लगाओ: 'la-gaa-o',
  लगाइए: 'la-gaa-i-e',
  लगाती: 'la-gaa-tee',
  लगी: 'la-gee',
  लग: 'lag',
  भूख: 'bhookh',
  प्यास: 'pyaas',
  नींद: 'nee~d',
  भर: 'bhar',
  गया: 'ga-yaa',
  गई: 'ga-ee',
  आया: 'aa-yaa',
  प्यार: 'pyaar',
  मिलेंगे: 'mi-le~-ge',
  मदद: 'ma-dad',
  जाऊँ: 'jaa-oo~',
  आऊँ: 'aa-oo~',
  करूँ: 'ka-roo~',
  आएँगे: 'aa-e~-ge',
  जाएँगे: 'jaa-e~-ge',
  बनोगे: 'ba-no-ge',
  कहानी: 'ka-haa-nee',
  सुनाइए: 'su-naa-i-e',
  समझ: 'sa-majh',
  इसे: 'i-se',
  हिंदी: 'hin-dee',
  कहते: "keh'-te",
  कहता: "keh'-taa",
  कहती: "keh'-tee",
  सोने: 'so-ne',
  ठंड: 'ThanD',
  गर्मी: 'gar-mee',
  दर्द: 'dard',
  पिया: 'pi-yaa',
  सीखा: 'see-khaa',
  बनाया: 'ba-naa-yaa',
  बैठा: 'bai-Thaa',
  बैठाता: 'bai-Thaa-taa',
  दिखता: "dikh'-taa",
  शब्द: 'shabd',
  चित्र: 'chi-tra',
  याद: 'yaad',
  तैयार: 'tai-yaar',
  मज़ा: 'ma-zaa',
  बचपन: "bach'-pan",
  जन्मदिन: "janm'-din",
  मुबारक: 'mu-baa-rak',
  दीवाली: 'dee-vaa-lee',
  माफ़: 'maaf',
  कोई: 'ko-ee',
  बात: 'baat',
  शाबाश: 'shaa-baash',
  सुबह: 'su-bah',
  रसोई: 'ra-so-ee',
  // Mithu's Hindi lines (src/audio/hindiLines.ts), said on the recording page (recordingList.ts)
  बिलकुल: "bil'-kul",
  सही: 'sa-hee',
  बढ़िया: 'ba-Rhi-yaa',
  वाह: 'vaah',
  जवाब: 'ja-vaab',
  तुमने: "tum'-ne",
  सुना: 'su-naa',
  यही: 'ya-hee',
  ऐसे: 'ai-se',
  ऐसा: 'ai-saa',
  रहो: 'ra-ho',
};

// Words said differently from their spelling (say.ts): an "a" beside ह is said like the e of "bed".
// Their `say` is what is heard, so it cannot be checked against the letters.
export const IRREGULAR_SAY: ReadonlySet<string> = new Set(['यह', 'वह', 'बहन', 'शहर', 'शहद', 'छह', 'गिलहरी', 'पहले', 'कहते', 'कहता', 'कहती']);

function register(map: Map<string, string>, hi: string, say: string): void {
  const hiWords = hi.split(' ');
  const sayWords = say.split(' ');
  if (hiWords.length !== sayWords.length) throw new Error(`"${hi}" and "${say}" do not have the same number of words`);
  hiWords.forEach((word, index) => {
    const spoken = sayWords[index];
    if (spoken === undefined) return;
    const known = map.get(word);
    if (known !== undefined && known !== spoken) throw new Error(`"${word}" is said two ways: "${known}" and "${spoken}"`);
    map.set(word, spoken);
  });
}

function build(): Map<string, string> {
  const map = new Map<string, string>();
  for (const word of HINDI_WORDS) {
    register(map, word.hi, word.say);
    if (word.plural) register(map, word.plural.hi, word.plural.say);
    if (word.forms) for (const form of [word.forms.f, word.forms.mPl]) register(map, form.hi, form.say);
    if (word.verb) {
      const { stem, tum, aap, habitual, infinitive } = word.verb;
      for (const form of [stem, tum, aap, habitual.m, habitual.f, habitual.mPl, infinitive]) register(map, form.hi, form.say);
    }
  }
  for (const person of NAMES) register(map, person.hi, person.say);
  for (const each of [...POSSESSIVES, ...WHOSE, ...KA, ...RAHA]) for (const form of [each.m, each.f, each.mPl]) register(map, form.hi, form.say);
  for (const piece of [...PLACES, ...DESTINATIONS]) register(map, piece.hi, piece.say);
  for (const [hi, say] of Object.entries(FIXED_SAY)) register(map, hi, say);
  for (const [hi, say] of Object.entries(EXTRA)) register(map, hi, say);
  return map;
}

// Every written word this folder knows how to say.
export const LEXICON: ReadonlyMap<string, string> = build();

const MARKS = /[,।?!]/g;

// The written words of a sentence, without its marks.
export function hindiWordsOf(hi: string): string[] {
  return hi.replace(MARKS, ' ').split(' ').filter((word) => word !== '');
}

// How a sentence is said, word by word. `more` adds words (a decodable set's own list) to the lexicon.
export function sayLine(hi: string, more?: ReadonlyMap<string, string>): string {
  return hindiWordsOf(hi)
    .map((word) => {
      const say = more?.get(word) ?? LEXICON.get(word);
      if (say === undefined) throw new Error(`No say for "${word}" in "${hi}"`);
      return say;
    })
    .join(' ');
}
