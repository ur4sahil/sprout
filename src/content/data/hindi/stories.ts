// Eight very short stories to listen to (plan section 22: stories by ear), written for Sprout, for levels 1
// to 3. A story is heard, never read: each sentence has a picture to look at while it is said. After it come
// two questions, each with three picture options that are words from words.ts. The English is for grown-ups.
//
// How they are written: present tense, short sentences, nearly every word from words.ts. A grown-up in a
// story takes the respectful plural (नानी खोलती हैं), which is how a child hears it said at home.

import { sayLine } from './lexicon';
import { hindiWord } from './words';

export interface StorySentence {
  hi: string;
  say: string;
  en: string;
  emoji: string;
}

export interface StoryOption {
  wordId: string;
  hi: string;
  emoji: string;
}

export interface StoryQuestion {
  hi: string;
  say: string;
  en: string;
  options: readonly [StoryOption, StoryOption, StoryOption];
  right: 0 | 1 | 2;
}

export interface HindiStory {
  id: string;
  level: 1 | 2 | 3;
  title: { hi: string; say: string; en: string };
  sentences: readonly StorySentence[];
  questions: readonly [StoryQuestion, StoryQuestion];
}

type SentenceRow = [hi: string, en: string, emoji: string];
type QuestionRow = [hi: string, en: string, options: [string, string, string], right: 0 | 1 | 2];

interface Source {
  id: string;
  level: 1 | 2 | 3;
  title: [hi: string, en: string];
  sentences: SentenceRow[];
  questions: [QuestionRow, QuestionRow];
}

const SOURCES: Source[] = [
  {
    id: 'meri-billi',
    level: 1,
    title: ['मेरी बिल्ली', 'My cat'],
    sentences: [
      ['यह मेरी बिल्ली है।', 'This is my cat.', '🐱'],
      ['मेरी बिल्ली सफ़ेद है।', 'My cat is white.', '⚪'],
      ['बिल्ली दूध पीती है।', 'The cat drinks milk.', '🥛'],
      ['बिल्ली कुर्सी पर सोती है।', 'The cat sleeps on the chair.', '🪑'],
      ['मुझे मेरी बिल्ली बहुत पसंद है।', 'I like my cat very much.', '❤️'],
    ],
    questions: [
      ['बिल्ली क्या पीती है?', 'What does the cat drink?', ['doodh', 'pani', 'chai'], 0],
      ['बिल्ली कहाँ सोती है?', 'Where does the cat sleep?', ['palang', 'kursi', 'ped'], 1],
    ],
  },
  {
    id: 'nani-ka-ghar',
    level: 1,
    title: ['नानी का घर', "Nani's house"],
    sentences: [
      ['आज हम नानी के घर जा रहे हैं।', "Today we are going to Nani's house.", '🚗'],
      ['नानी दरवाज़ा खोलती हैं।', 'Nani opens the door.', '🚪'],
      ['नानी मुझे गले लगाती हैं।', 'Nani gives me a hug.', '🤗'],
      ['नानी गरम रोटी देती हैं।', 'Nani gives us a hot roti.', '🫓'],
      ['रोटी बहुत अच्छी है।', 'The roti is very good.', '😋'],
      ['मुझे नानी का घर पसंद है।', "I like Nani's house.", '🏠'],
    ],
    questions: [
      ['नानी क्या खोलती हैं?', 'What does Nani open?', ['khidki', 'dibba', 'darvaza'], 2],
      ['नानी क्या देती हैं?', 'What does Nani give?', ['roti', 'seb', 'doodh'], 0],
    ],
  },
  {
    id: 'bhookha-bandar',
    level: 2,
    title: ['भूखा बंदर', 'The hungry monkey'],
    sentences: [
      ['एक बंदर पेड़ पर बैठा है।', 'A monkey is sitting on a tree.', '🐒'],
      ['बंदर को भूख लगी है।', 'The monkey is hungry.', '😫'],
      ['उसे एक पीला केला दिखता है।', 'He sees a yellow banana.', '🍌'],
      ['बंदर केला खाता है।', 'The monkey eats the banana.', '😋'],
      ['अब बंदर खुश है।', 'Now the monkey is happy.', '😀'],
    ],
    questions: [
      ['बंदर कहाँ बैठा है?', 'Where is the monkey sitting?', ['ghar', 'ped', 'bas'], 1],
      ['बंदर क्या खाता है?', 'What does the monkey eat?', ['seb', 'aam', 'kela'], 2],
    ],
  },
  {
    id: 'baarish-ka-din',
    level: 2,
    title: ['बारिश का दिन', 'A rainy day'],
    sentences: [
      ['आज बादल काले हैं।', 'Today the clouds are black.', '☁️'],
      ['बारिश हो रही है।', 'It is raining.', '🌧️'],
      ['मीरा छाता लेती है।', 'Meera takes an umbrella.', '☂️'],
      ['मीरा पानी में कूदती है।', 'Meera jumps in the water.', '💦'],
      ['उसके जूते गीले हो जाते हैं।', 'Her shoes get wet.', '👟'],
      ['मीरा हँसती है।', 'Meera laughs.', '😄'],
    ],
    questions: [
      ['मीरा क्या लेती है?', 'What does Meera take?', ['chhata', 'topi', 'kitaab'], 0],
      ['मीरा कहाँ कूदती है?', 'Where does Meera jump?', ['palang', 'kursi', 'pani'], 2],
    ],
  },
  {
    id: 'ravi-ki-gend',
    level: 2,
    title: ['रवि की गेंद', "Ravi's ball"],
    sentences: [
      ['रवि के पास एक लाल गेंद है।', 'Ravi has a red ball.', '⚽'],
      ['रवि गेंद फेंकता है।', 'Ravi throws the ball.', '🤾'],
      ['गेंद कुर्सी के नीचे जाती है।', 'The ball goes under the chair.', '🪑'],
      ['कुत्ता दौड़ता है।', 'The dog runs.', '🐕'],
      ['कुत्ता गेंद लाता है।', 'The dog brings the ball.', '🐶'],
      ['रवि कहता है, शाबाश!', 'Ravi says, well done!', '👏'],
    ],
    questions: [
      ['गेंद कहाँ जाती है?', 'Where does the ball go?', ['kursi', 'palang', 'darvaza'], 0],
      ['गेंद कौन लाता है?', 'Who brings the ball?', ['billi', 'bandar', 'kutta'], 2],
    ],
  },
  {
    id: 'dadi-ki-chai',
    level: 3,
    title: ['दादी की चाय', "Dadi's tea"],
    sentences: [
      ['सुबह दादी रसोई में हैं।', 'In the morning Dadi is in the kitchen.', '☀️'],
      ['दादी चाय बनाती हैं।', 'Dadi makes tea.', '🍵'],
      ['अमन दादी के पास आता है।', 'Aman comes to Dadi.', '👦'],
      ['अमन कहता है, दादी, मैं कप लाता हूँ।', 'Aman says, Dadi, I will bring the cups.', '☕'],
      ['दादी चाय पीती हैं और अमन दूध पीता है।', 'Dadi drinks tea and Aman drinks milk.', '🥛'],
      ['दादी कहती हैं, धन्यवाद, बेटा!', 'Dadi says, thank you, my boy!', '😊'],
    ],
    questions: [
      ['दादी क्या बनाती हैं?', 'What does Dadi make?', ['roti', 'chai', 'chaval'], 1],
      ['अमन क्या पीता है?', 'What does Aman drink?', ['pani', 'ras', 'doodh'], 2],
    ],
  },
  {
    id: 'chaand-kahaan-hai',
    level: 3,
    title: ['चाँद कहाँ है?', 'Where is the moon?'],
    sentences: [
      ['रात हो गई है।', 'Night has come.', '🌃'],
      ['गीता खिड़की से बाहर देखती है।', 'From the window, Geeta looks outside.', '🪟'],
      ['आसमान में बहुत सारे तारे हैं।', 'There are lots of stars in the sky.', '⭐'],
      ['पर चाँद कहाँ है?', 'But where is the moon?', '❓'],
      ['चाँद बादल के पीछे है।', 'The moon is behind a cloud.', '☁️'],
      ['बादल जाता है और चाँद दिखता है।', 'The cloud goes away and the moon can be seen.', '🌙'],
    ],
    questions: [
      ['गीता कहाँ से बाहर देखती है?', 'Where does Geeta look out from?', ['darvaza', 'khidki', 'gaadi'], 1],
      ['चाँद किसके पीछे है?', 'What is the moon behind?', ['ped', 'pahaad', 'baadal'], 2],
    ],
  },
  {
    id: 'haathi-aur-chooha',
    level: 3,
    title: ['हाथी और चूहा', 'The elephant and the mouse'],
    sentences: [
      ['एक बड़ा हाथी नदी पर पानी पीता है।', 'A big elephant drinks water at the river.', '🐘'],
      ['एक छोटा चूहा आता है।', 'A small mouse comes along.', '🐭'],
      ['चूहा कहता है, नमस्ते! क्या तुम मेरे दोस्त बनोगे?', 'The mouse says, hello! Will you be my friend?', '👋'],
      ['हाथी कहता है, हाँ!', 'The elephant says, yes!', '😀'],
      ['हाथी चूहे को अपनी पीठ पर बैठाता है।', 'The elephant sits the mouse on his back.', '🐘'],
      ['अब दोनों साथ खेलते हैं।', 'Now the two play together.', '🤝'],
    ],
    questions: [
      ['कौन बड़ा है?', 'Who is big?', ['chooha', 'haathi', 'billi'], 1],
      ['हाथी क्या पीता है?', 'What does the elephant drink?', ['pani', 'doodh', 'chai'], 0],
    ],
  },
];

function option(wordId: string): StoryOption {
  const word = hindiWord(wordId);
  if (word.emoji === null) throw new Error(`"${wordId}" has no picture, so it cannot be a story option`);
  return { wordId, hi: word.hi, emoji: word.emoji };
}

function question([hi, en, options, right]: QuestionRow): StoryQuestion {
  return { hi, say: sayLine(hi), en, options: [option(options[0]), option(options[1]), option(options[2])], right };
}

export const HINDI_STORIES: readonly HindiStory[] = SOURCES.map((source) => ({
  id: source.id,
  level: source.level,
  title: { hi: source.title[0], say: sayLine(source.title[0]), en: source.title[1] },
  sentences: source.sentences.map(([hi, en, emoji]) => ({ hi, say: sayLine(hi), en, emoji })),
  questions: [question(source.questions[0]), question(source.questions[1])],
}));
