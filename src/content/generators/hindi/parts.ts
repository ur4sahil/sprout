import { hi } from '../../../engine/lang';
import type { Rng } from '../../../engine/rng';
import type { Explanation, LessonStep, QuestionDraft, Say, Visual } from '../../../engine/types';

// Pieces the Hindi generators share (plan section 22). Everything a child hears or reads here is Hindi, written in
// Devanagari: speech is the typed part hi('...'), so it goes to the Hindi voice and never to an English one, and
// nothing is written in English letters. The one English line is `explanation.english`, which only a child in
// grade 1 or above may be shown.

// One thing a first word names: the Hindi word, its meaning in English (the plain value its option carries in
// facts.options, and the oracle's answer), and its picture.
export interface FirstWord {
  word: string; // 'बिल्ली'
  means: string; // 'cat'
  picture: Visual; // drawn without a spoken label; `said` adds the label
}

// One picture, silent: an option in a listen question never speaks.
export function emojiPicture(emoji: string): Visual {
  return { kind: 'emojiGroup', emoji, count: 1, layout: 'row' };
}

// A round swatch of one colour from the colour list.
export function swatch(color: string): Visual {
  return { kind: 'shape', shape: 'circle', color, size: 'm', rotation: 0 };
}

// The picture with its Hindi word as its spoken label, for an explanation or a lesson: a tap says the word.
export function said(item: FirstWord): Visual {
  return { ...item.picture, speak: [hi(item.word)] };
}

export function row(...children: Visual[]): Visual {
  return { kind: 'row', children };
}

// A Hindi line written and said the same way.
export function line(text: string): { text: string; say: Say } {
  return { text, say: [hi(text)] };
}

// What is shown on a listen question. It never names the word asked for: the voice does.
export const LISTEN_TEXT = 'सुनो और चुनो।'; // "Listen and choose."
export const LISTEN_HINT = line('फिर से सुनो। हर चित्र को ध्यान से देखो।'); // "Listen again. Look closely at each picture."

// "Hear a word, tap its picture among three": the question every first-words skill asks.
// `ask(word)` is the spoken question ("बिल्ली कहाँ है?"); `shows(word)` the line of the explanation ("यह बिल्ली है।");
// `english(means)` the English line for a child in grade 1 or above.
export interface FindWords {
  kind: string; // what the words name, for the oracle: 'animal', 'colour', 'food'
  words: readonly FirstWord[];
  ask: (word: string) => string;
  shows: (word: string) => string;
  english: (means: string) => string;
}

export function explain(set: FindWords, item: FirstWord): Explanation {
  const shown = line(set.shows(item.word));
  return { speak: shown.say, steps: [shown.text], stepsSay: [shown.say], visual: said(item), hint: { text: LISTEN_HINT.text, say: LISTEN_HINT.say }, english: set.english(item.means) };
}

export function findQuestion(set: FindWords, pool: readonly FirstWord[], rng: Rng): QuestionDraft {
  const target = rng.pick(pool);
  const others = rng.shuffle(pool.filter((item) => item.word !== target.word)).slice(0, 2);
  const offered = rng.shuffle([target, ...others]);
  return {
    type: 'choice',
    mode: 'listen',
    // `beside` names the two wrong pictures, so two questions on one word with different pictures are different questions.
    facts: { target: target.word, word: target.word, kind: set.kind, beside: others.map((item) => item.means).sort(), options: offered.map((item) => item.means) },
    prompt: { text: LISTEN_TEXT, speak: [hi(set.ask(target.word))] },
    options: offered.map((item) => item.picture),
    answerIndex: offered.indexOf(target),
    explanation: explain(set, target),
  };
}

// The four beats of a first-words lesson, all in Hindi: meet one word, see a question answered, try one, hear the
// words again.
export function findLesson(set: FindWords): LessonStep[] {
  const [first, second, third] = set.words as readonly [FirstWord, FirstWord, FirstWord, ...FirstWord[]];
  const see = line(set.shows(first.word));
  const asked = line(set.ask(second.word));
  const answered = line(set.shows(second.word));
  const tryIt = line(set.ask(third.word));
  const reveal = line(set.shows(third.word));
  const again = [first, second, third].map((item) => `${item.word}।`).join(' ');
  return [
    { beat: 'see', text: see.text, speak: see.say, visual: said(first) },
    { beat: 'watch', text: `${asked.text} ${answered.text}`, speak: [...asked.say, ...answered.say], visual: row(said(second), said(first)) },
    { beat: 'try', text: tryIt.text, speak: tryIt.say, visual: row(said(first), said(third)), reveal: { text: reveal.text, speak: reveal.say, visual: said(third) } },
    { beat: 'remember', text: again, speak: [first, second, third].map((item) => hi(`${item.word}।`)), visual: row(said(first), said(second), said(third)) },
  ];
}
