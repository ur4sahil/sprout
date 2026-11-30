import { HINDI_COMMANDS } from '../../src/content/data/hindi/commands';
import { CONTRASTS } from '../../src/content/data/hindi/contrasts';
import { fillFrame, frame } from '../../src/content/data/hindi/frames';
import { HINDI_STORIES } from '../../src/content/data/hindi/stories';
import { HINDI_WORDS } from '../../src/content/data/hindi/words';
import type { HindiWord } from '../../src/content/data/hindi/words';
import type { Facts } from '../../src/engine/types';
import type { Oracle, OracleAnswer } from './types';
import { list, num, text } from './types';

// The ear track of Hindi levels 1 and 2 (plan section 22). `facts.ask` names what was asked; the answer is worked
// out again here from the Hindi data lists (the word list, the commands, the frames, the hard pairs, the stories)
// and from a few short lists typed by hand below, never from what the generator marked. Each ask also checks that
// what the child HEARS (the Hindi in the facts) is the Hindi of the thing the facts name, so a question that says
// one word and marks another is caught.

const nfc = (value: string): string => value.normalize('NFC');
const BY_ID = new Map(HINDI_WORDS.map((word) => [word.id, word]));

function word(id: unknown): HindiWord {
  const found = typeof id === 'string' ? BY_ID.get(id) : undefined;
  if (!found) throw new Error(`oracle hindiEar: "${String(id)}" is not a word of the word list`);
  return found;
}

// A word that may be an answer picture: it has a picture of its own.
function pictured(id: unknown): HindiWord {
  const found = word(id);
  if (found.emoji === null) throw new Error(`oracle hindiEar: "${found.id}" has no picture`);
  return found;
}

function options(facts: Facts): string[] {
  return list(facts, 'options').map((value) => {
    if (typeof value !== 'string') throw new Error('oracle hindiEar: an option is not an id');
    return value;
  });
}

// Every picture offered is a different picture.
function differentPictures(ids: readonly string[]): void {
  const pictures = ids.map((id) => pictured(id).emoji);
  if (new Set(pictures).size !== pictures.length) throw new Error(`oracle hindiEar: two options share a picture: ${ids.join(', ')}`);
}

function wordsOf(sentence: string): string[] {
  return nfc(sentence)
    .split(/[\s,।?!]+/)
    .filter((each) => each.length > 0);
}

// The numbers one to ten, typed here by hand.
const NUMBER_WORDS = ['एक', 'दो', 'तीन', 'चार', 'पाँच', 'छह', 'सात', 'आठ', 'नौ', 'दस'];
// Big and small.
const SIZE_WORDS: Record<string, string> = { बड़ा: 'big', छोटा: 'small' };
// What each kind of thing is called, and which words are of that kind. Fruit is typed by hand: the word list files
// fruit under food.
const FRUIT = new Set(['aam', 'kela', 'seb', 'angoor', 'santara', 'tarbooj']);
const KINDS: Record<string, { called: string; holds: (item: HindiWord) => boolean }> = {
  animals: { called: 'जानवर', holds: (item) => item.theme === 'animals' },
  colours: { called: 'रंग', holds: (item) => item.theme === 'colours' && item.id !== 'rang' },
  fruit: { called: 'फल', holds: (item) => FRUIT.has(item.id) },
};
// The question word each question kind is asked with.
const QUESTION_WORDS: Record<string, string> = { kya: 'क्या', kahaan: 'कहाँ', kaun: 'कौन' };

const value = (answer: string | number): OracleAnswer => ({ kind: 'value', value: answer });

export const hindiEar: Oracle = (facts) => {
  const ask = text(facts, 'ask');
  switch (ask) {
    // A word is heard; its picture is the answer.
    case 'word': {
      const asked = pictured(facts.wordId);
      if (nfc(asked.hi) !== nfc(text(facts, 'word'))) throw new Error(`oracle hindiEar: "${asked.id}" is written ${asked.hi}, but ${text(facts, 'word')} is heard`);
      differentPictures(options(facts));
      return value(asked.id);
    }
    // A command is heard; its picture is the answer.
    case 'command': {
      const command = HINDI_COMMANDS.find((each) => each.id === facts.commandId);
      if (!command) throw new Error(`oracle hindiEar: no command "${String(facts.commandId)}"`);
      if (nfc(command.hi) !== nfc(text(facts, 'said'))) throw new Error(`oracle hindiEar: the command "${command.id}" is ${command.hi}, but ${text(facts, 'said')} is heard`);
      const pictures = options(facts).map((id) => HINDI_COMMANDS.find((each) => each.id === id)?.emoji ?? null);
      if (pictures.includes(null) || new Set(pictures).size !== pictures.length) throw new Error('oracle hindiEar: a command option has no picture, or two share one');
      return value(command.id);
    }
    // बड़ा or छोटा is heard; the options are sizes.
    case 'size': {
      const size = SIZE_WORDS[nfc(text(facts, 'word'))];
      if (!size) throw new Error(`oracle hindiEar: ${text(facts, 'word')} is not a size word`);
      if (nfc(word(facts.wordId).hi) !== nfc(text(facts, 'word'))) throw new Error('oracle hindiEar: the size word and its id disagree');
      return value(size);
    }
    // A number is heard; the options are counts.
    case 'count': {
      const n = NUMBER_WORDS.indexOf(nfc(text(facts, 'word'))) + 1;
      if (n === 0) throw new Error(`oracle hindiEar: ${text(facts, 'word')} is not a number from one to ten`);
      if (n !== num(facts, 'n')) throw new Error(`oracle hindiEar: ${text(facts, 'word')} is ${n}, not ${num(facts, 'n')}`);
      if (nfc(word(facts.wordId).hi) !== nfc(text(facts, 'word'))) throw new Error('oracle hindiEar: the number word and its id disagree');
      return value(n);
    }
    // "क्या यह बिल्ली है?" about one picture.
    case 'yesNo': {
      const shown = pictured(facts.shownId);
      const asked = pictured(facts.askedId);
      if (nfc(text(facts, 'said')) !== nfc(`क्या यह ${asked.hi} है?`)) throw new Error(`oracle hindiEar: the question heard does not ask about ${asked.hi}`);
      return value(shown.id === asked.id ? 'yes' : 'no');
    }
    // "कौन सा जानवर नहीं है?": the one option that is not of the kind named.
    case 'odd': {
      const kind = KINDS[text(facts, 'category')];
      if (!kind) throw new Error(`oracle hindiEar: no kind "${text(facts, 'category')}"`);
      if (nfc(text(facts, 'word')) !== nfc(kind.called) || nfc(word(facts.wordId).hi) !== nfc(kind.called)) throw new Error(`oracle hindiEar: the kind heard is not ${kind.called}`);
      const offered = options(facts);
      differentPictures(offered);
      const out = offered.filter((id) => !kind.holds(pictured(id)));
      if (out.length !== 1) throw new Error(`oracle hindiEar: ${out.length} options are not ${kind.called}`);
      return value(out[0] ?? '');
    }
    // One or two sentences from frames; the answer fills `slot` of the one sentence that does not say "not".
    case 'frame': {
      const frames = list(facts, 'frames').map((each) => {
        if (each === null || typeof each !== 'object' || Array.isArray(each)) throw new Error('oracle hindiEar: a frame is not named');
        const fill = each.fill;
        if (typeof each.frameId !== 'string' || fill === undefined || typeof fill !== 'object' || Array.isArray(fill)) throw new Error('oracle hindiEar: a frame is not named');
        const filled = Object.fromEntries(Object.entries(fill).map(([gap, id]) => [gap, String(id)]));
        return { frameId: each.frameId, fill: filled, hi: fillFrame(frame(each.frameId), filled).hi };
      });
      const sentences = frames.map((each) => each.hi);
      // "I do not like X." is not a frame: built here from the word's own spelling.
      if (facts.notLiked !== undefined) sentences.push(`मुझे ${pictured(facts.notLiked).hi} पसंद नहीं है।`);
      if (nfc(sentences.join(' ')) !== nfc(text(facts, 'heard'))) throw new Error(`oracle hindiEar: the sentences heard are not the frames named: ${text(facts, 'heard')}`);
      const wanted = frames.filter((each) => each.frameId !== 'nahin-chahiye');
      const answer = wanted[0]?.fill[text(facts, 'slot')];
      if (wanted.length !== 1 || answer === undefined) throw new Error('oracle hindiEar: no one sentence gives the answer');
      const offered = options(facts);
      differentPictures(offered);
      // No other option is named by the sentence that gives the answer.
      const heard = wordsOf(wanted[0]?.hi ?? '');
      const also = offered.filter((id) => id !== answer && heard.includes(nfc(pictured(id).hi)));
      if (also.length > 0) throw new Error(`oracle hindiEar: the sentence also names ${also.join(', ')}`);
      return value(pictured(answer).id);
    }
    // A sentence and a question about it: the answer is the one option the sentence names.
    case 'mentioned': {
      const heard = wordsOf(text(facts, 'heard'));
      const questionWord = QUESTION_WORDS[text(facts, 'question')];
      if (!questionWord || !wordsOf(text(facts, 'asked')).includes(questionWord)) throw new Error('oracle hindiEar: the question is not asked with its question word');
      const offered = options(facts);
      differentPictures(offered);
      const named = offered.filter((id) => heard.includes(nfc(pictured(id).hi)));
      if (named.length !== 1) throw new Error(`oracle hindiEar: the sentence names ${named.length} of the options`);
      return value(named[0] ?? '');
    }
    // Two words said one after the other: the same word twice, or the two words of a length pair.
    case 'same': {
      const pair = CONTRASTS.find((each) => each.id === facts.pairId);
      if (!pair || pair.kind !== 'length') throw new Error(`oracle hindiEar: "${String(facts.pairId)}" is not a long and short pair`);
      const side = (name: string): 'a' | 'b' => {
        const which = text(facts, name);
        if (which !== 'a' && which !== 'b') throw new Error(`oracle hindiEar: facts.${name} is not a side of the pair`);
        return which;
      };
      const [first, second] = [side('first'), side('second')];
      const heard = list(facts, 'heard');
      if (heard.length !== 2 || heard[0] !== pair[first].hi || heard[1] !== pair[second].hi) throw new Error('oracle hindiEar: the two words heard are not the sides named');
      return value(heard[0] === heard[1] ? 'same' : 'different');
    }
    // A story and one of its two questions.
    case 'story': {
      const story = HINDI_STORIES.find((each) => each.id === facts.storyId);
      const asked = story?.questions[num(facts, 'question')];
      if (!story || !asked) throw new Error(`oracle hindiEar: no story question "${String(facts.storyId)}" ${String(facts.question)}`);
      const offered = options(facts);
      differentPictures(offered);
      if ([...offered].sort().join() !== asked.options.map((option) => option.wordId).sort().join()) throw new Error('oracle hindiEar: the options are not the story question\'s own');
      const answer = pictured(asked.options[asked.right].wordId);
      // The story itself must say the answer.
      if (!story.sentences.some((sentence) => wordsOf(sentence.hi).includes(nfc(answer.hi)))) throw new Error(`oracle hindiEar: the story never says ${answer.hi}`);
      return value(answer.id);
    }
    default:
      throw new Error(`oracle hindiEar: it does not know the ask "${ask}"`);
  }
};
