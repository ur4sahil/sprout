// "Say this to someone": one short thing a day for the child to say to a parent or grandparent
// (plan section 22: "a daily 'say this to someone' phrase is shown, not ticked"). Nothing here is scored.
// Every phrase speaks to a grown-up as आप. Where a girl says it differently (करती for करता), `girl` holds
// her words; without `girl` a boy and a girl say the same. `to` says who it is for when the words depend on
// it: a grandmother is asked आप कैसी हैं, a grandfather आप कैसे हैं.

import { sayLine } from './lexicon';
import type { Form, HindiLevel } from './words';

export type PhraseTo = 'anyone' | 'woman' | 'man';

export interface HindiPhrase {
  id: string;
  level: HindiLevel;
  hi: string;
  say: string;
  en: string;
  to: PhraseTo;
  girl?: Form;
}

type Row = [id: string, hi: string, en: string, to?: PhraseTo, girl?: string];

const ROWS: Record<HindiLevel, Row[]> = {
  1: [
    ['hello-dadi', 'नमस्ते, दादी!', 'Hello, Dadi!', 'woman'],
    ['hello-nana', 'नमस्ते, नाना!', 'Hello, Nana!', 'man'],
    ['yes', 'हाँ जी।', 'Yes. (said politely)'],
    ['no-thanks', 'नहीं, धन्यवाद।', 'No, thank you.'],
    ['thanks-ma', 'धन्यवाद, माँ!', 'Thank you, Ma!', 'woman'],
    ['want-water', 'मुझे पानी चाहिए।', 'I want water.'],
    ['hungry', 'मुझे भूख लगी है।', 'I am hungry.'],
    ['thirsty', 'मुझे प्यास लगी है।', 'I am thirsty.'],
    ['give-milk', 'मुझे दूध दीजिए।', 'Please give me milk.'],
    ['what-is-this', 'यह क्या है?', 'What is this?'],
    ['i-am-fine', 'मैं ठीक हूँ।', 'I am fine.'],
    ['sleepy', 'मुझे नींद आ रही है।', 'I am sleepy.'],
    ['more-please', 'और दीजिए।', 'More, please.'],
    ['enough', 'बस, धन्यवाद।', 'That is enough, thank you.'],
    ['ma-look', 'माँ, देखिए!', 'Ma, look!', 'woman'],
  ],
  2: [
    ['dadi-how', 'दादी, आप कैसी हैं?', 'Dadi, how are you?', 'woman'],
    ['nana-how', 'नाना, आप कैसे हैं?', 'Nana, how are you?', 'man'],
    ['like-mango', 'मुझे आम पसंद है।', 'I like mangoes.'],
    ['dont-like', 'मुझे यह पसंद नहीं है।', 'I do not like this.'],
    ['food-good', 'खाना बहुत अच्छा है।', 'The food is very good.'],
    ['full', 'मेरा पेट भर गया।', 'I am full.'],
    ['love-you', 'मैं आपसे प्यार करता हूँ।', 'I love you.', 'anyone', 'मैं आपसे प्यार करती हूँ।'],
    ['see-you', 'फिर मिलेंगे!', 'See you again!'],
    ['lets-play', 'चलिए, खेलते हैं।', "Come, let's play."],
    ['play-with-me', 'मेरे साथ खेलिए।', 'Please play with me.'],
    ['hug-me', 'मुझे गले लगाइए।', 'Please give me a hug.'],
    ['mine', 'यह मेरा है।', 'This is mine.'],
    ['for-you', 'यह आपके लिए है।', 'This is for you.'],
    ['need-help', 'मुझे मदद चाहिए।', 'I need help.'],
    ['may-go-out', 'क्या मैं बाहर जाऊँ?', 'May I go outside?'],
  ],
  3: [
    ['nana-doing', 'नाना, आप क्या कर रहे हैं?', 'Nana, what are you doing?', 'man'],
    ['nani-making', 'नानी, आप क्या बना रही हैं?', 'Nani, what are you making?', 'woman'],
    ['where-book', 'मेरी किताब कहाँ है?', 'Where is my book?'],
    ['whose', 'यह किसका है?', 'Whose is this?'],
    ['what-day', 'आज कौन सा दिन है?', 'What day is it today?'],
    ['where-going', 'हम कहाँ जा रहे हैं?', 'Where are we going?'],
    ['when-papa', 'पापा कब आएँगे?', 'When will Papa come?'],
    ['tell-story', 'मुझे एक कहानी सुनाइए।', 'Please tell me a story.'],
    ['not-understood', 'मुझे यह समझ नहीं आया।', 'I did not understand this.'],
    ['say-again', 'फिर से बोलिए।', 'Please say it again.'],
    ['called-in-hindi', 'इसे हिंदी में क्या कहते हैं?', 'What is this called in Hindi?'],
    ['going-to-sleep', 'अच्छा, मैं सोने जा रहा हूँ।', 'All right, I am going to sleep.', 'anyone', 'अच्छा, मैं सोने जा रही हूँ।'],
    ['feel-cold', 'मुझे ठंड लग रही है।', 'I feel cold.'],
    ['feel-hot', 'मुझे गर्मी लग रही है।', 'I feel hot.'],
    ['tummy-hurts', 'मेरे पेट में दर्द है।', 'My tummy hurts.'],
  ],
  4: [
    ['drank-milk', 'आज मैंने दूध पिया।', 'Today I drank milk.'],
    ['new-word', 'आज मैंने नया शब्द सीखा।', 'Today I learned a new word.'],
    ['made-picture', 'आज मैंने स्कूल में चित्र बनाया।', 'Today I made a picture at school.'],
    ['grown-big', 'मैं बड़ा हो गया हूँ।', 'I have grown big.', 'anyone', 'मैं बड़ी हो गई हूँ।'],
    ['miss-you', 'मुझे आपकी याद आती है।', 'I miss you.'],
    ['dadi-nice', 'दादी, आप बहुत अच्छी हैं।', 'Dadi, you are very nice.', 'woman'],
    ['dada-nice', 'दादा जी, आप बहुत अच्छे हैं।', 'Dada ji, you are very nice.', 'man'],
    ['want-tea', 'क्या आपको चाय चाहिए?', 'Would you like some tea?'],
    ['may-help', 'क्या मैं आपकी मदद करूँ?', 'May I help you?'],
    ['food-ready', 'खाना तैयार है। आइए।', 'The food is ready. Please come.'],
  ],
  5: [
    ['park-tomorrow', 'कल हम पार्क जाएँगे।', 'Tomorrow we will go to the park.'],
    ['fun-at-school', 'आज स्कूल में बहुत मज़ा आया।', 'I had a lot of fun at school today.'],
    ['how-was-day', 'आपका दिन कैसा था?', 'How was your day?'],
    ['childhood-story', 'मुझे अपने बचपन की कहानी सुनाइए।', 'Tell me a story from when you were little.'],
    ['happy-birthday', 'जन्मदिन मुबारक हो!', 'Happy birthday!'],
    ['happy-diwali', 'दीवाली मुबारक हो!', 'Happy Diwali!'],
    ['sorry', 'माफ़ कीजिए।', 'I am sorry.'],
    ['its-all-right', 'कोई बात नहीं।', 'It is all right. (when someone says sorry)'],
    ['where-are-you-going', 'आप कहाँ जा रहे हैं?', 'Where are you going?', 'man'],
    ['may-come-too', 'क्या मैं भी आऊँ?', 'May I come too?'],
  ],
};

const LEVELS: readonly HindiLevel[] = [1, 2, 3, 4, 5];

// Every phrase, easiest first.
export const HINDI_PHRASES: readonly HindiPhrase[] = LEVELS.flatMap((level) =>
  ROWS[level].map(([id, hi, en, to, girl]) => {
    const phrase: HindiPhrase = { id, level, hi, say: sayLine(hi), en, to: to ?? 'anyone' };
    if (girl !== undefined) phrase.girl = { hi: girl, say: sayLine(girl) };
    return phrase;
  }),
);
