import { HINDI_COMMANDS } from '../../content/data/hindi/commands';
import { fillFrame, frame } from '../../content/data/hindi/frames';
import { hindiWord } from '../../content/data/hindi/words';
import { hi } from '../../engine/lang';
import type { Level, Question, Visual } from '../../engine/types';
import { moment, picture, scene, set, turnQuestion } from '../build';
import type { Lesson, LessonPart, Moment, Piece, Scene } from '../types';

// Lessons that teach for Hindi's ear track, levels 1 and 2 (plan sections 16 and 22). Mithu says every word, in
// Hindi; the screen shows pictures and the Hindi line under the stage. Each lesson is written for a five-year-old:
// a reason to listen, each thing shown and named slowly and named again, the child says them with Mithu, a turn,
// more things, another turn, and every word once more at the end. Nothing here is written in English letters.
//
// A lesson never tells the child off and never speaks to the child as a boy or as a girl: it uses "we" and plain
// commands (सुनो, बोलो), which are the same for both.

const show = (m: Moment): LessonPart => ({ kind: 'show', moment: m });
const said = (line: string, from: Scene): LessonPart => show(moment([hi(line)], line, from));

// One thing the lesson shows: its picture, the lines that name it (said one after another), and the short form
// said together with Mithu and again at the end.
interface Item {
  visual: Visual;
  lines: readonly string[];
  again: string;
}

interface Plan {
  skillId: string;
  open: readonly string[]; // why we are here, and what we will hear
  items: readonly Item[]; // four or five; the first three are met before the first turn
  together?: string; // "say it with me" (or "do it with me")
  turns: readonly [TurnPick, TurnPick];
  close?: readonly string[];
}

interface TurnPick {
  level: Level;
  accept: (facts: Record<string, unknown>) => boolean;
}

const HELLO = 'नमस्ते! आओ, मेरे साथ सुनो।'; // "Hello! Come, listen with me."
const LISTEN_WELL = 'ध्यान से सुनो।'; // "Listen closely."
const SAY_WITH_ME = 'अब मेरे साथ बोलो।'; // "Now say it with me."
const DO_WITH_ME = 'अब मेरे साथ करो।'; // "Now do it with me."
const YOUR_TURN = 'अब तुम्हारी बारी है।'; // "Now it is your turn."
const SOME_MORE = 'बहुत अच्छे! अब कुछ और सुनो।'; // "Very good! Now hear some more."
const ONCE_MORE = 'एक बार और। ध्यान से सुनो और चुनो।'; // "Once more. Listen closely and choose."
const ALL_AGAIN = 'शाबाश! अब सब कुछ एक बार फिर।'; // "Well done! Now everything once again."
const TELL_AT_HOME = 'ये शब्द घर पर सबको सुनाना।'; // "Say these words to everyone at home."
const SAY_AT_HOME = 'घर पर भी ऐसे ही बोलना।'; // "Say it just like this at home too."
const WELL_DONE = 'बहुत बढ़िया! अब खेलने की बारी है।'; // "Very good! Now it is time to play."

// The items in a row across the stage, every one in view from the start.
function stage(items: readonly Item[]): Scene {
  const step = 9.4 / items.length;
  const size = Math.min(2, step - 0.3);
  return scene(items.map((item, i): Piece => ({ id: `item${i}`, look: picture(item.visual), x: 0.3 + i * step + (step - size) / 2, y: 1.2, w: size, h: size, dim: true })));
}

// One item picked out, the rest faded back.
function lit(from: Scene, index: number): Scene {
  return { ...from, pieces: from.pieces.map((piece) => (piece.id === `item${index}` ? { ...piece, lit: true, dim: undefined } : { ...piece, lit: undefined, dim: true })) };
}

const calmed = (from: Scene): Scene => ({ ...from, pieces: from.pieces.map((piece) => ({ ...piece, lit: undefined, dim: undefined })) });

// After a miss: the question's own pictures (the picture asked about, when there is one), the right one picked out,
// and the explanation said line by line.
function why(question: Question): Moment[] {
  if (question.type !== 'choice') throw new Error(`${question.skillId} is not a choice`);
  const options = question.options;
  const step = 9 / options.length;
  const pieces: Piece[] = question.stimulus
    ? [{ id: 'asked', look: picture(question.stimulus), x: 4, y: 1.2, w: 2, h: 2, lit: true }]
    : options.map((option, i): Piece => ({ id: `option${i}`, look: picture(option), x: 0.5 + i * step + (step - 2) / 2, y: 1.2, w: 2, h: 2 }));
  const from = question.stimulus ? scene(pieces) : set(set(scene(pieces), options.map((_, i) => `option${i}`), { dim: true }), [`option${question.answerIndex}`], { lit: true, dim: undefined });
  const says = question.explanation.stepsSay ?? [];
  return question.explanation.steps.map((text, i) => moment(says[i] ?? [hi(text)], text, from));
}

function turn(pick: TurnPick, skillId: string): LessonPart {
  const question = turnQuestion(skillId, pick.level, pick.accept);
  return { kind: 'turn', turn: { question, why: why(question) } };
}

function build(plan: Plan): Lesson {
  const start = stage(plan.items);
  const meet = (index: number): LessonPart[] => (plan.items[index]?.lines ?? []).map((text) => said(text, lit(start, index)));
  const first = [0, 1, 2].filter((index) => index < plan.items.length);
  const rest = plan.items.map((_, index) => index).filter((index) => index > 2);
  return {
    parts: [
      said(HELLO, start),
      ...plan.open.map((text) => said(text, start)),
      said(LISTEN_WELL, start),
      ...first.flatMap(meet),
      said(plan.together ?? SAY_WITH_ME, calmed(start)),
      ...first.map((index) => said(plan.items[index]?.again ?? '', lit(start, index))),
      said(YOUR_TURN, calmed(start)),
      turn(plan.turns[0], plan.skillId),
      said(SOME_MORE, start),
      ...rest.flatMap(meet),
      said(ONCE_MORE, calmed(start)),
      turn(plan.turns[1], plan.skillId),
      said(ALL_AGAIN, calmed(start)),
      ...plan.items.map((item, index) => said(item.again, lit(start, index))),
      ...(plan.close ?? [TELL_AT_HOME, WELL_DONE]).map((text) => said(text, calmed(start))),
    ],
  };
}

// ---- Pictures and words ----

const emoji = (value: string): Visual => ({ kind: 'emojiGroup', emoji: value, count: 1, layout: 'row' });
const swatch = (color: string): Visual => ({ kind: 'shape', shape: 'circle', color, size: 'm', rotation: 0 });
const pair = (...children: Visual[]): Visual => ({ kind: 'row', children });

function word(id: string): { hi: string; visual: Visual } {
  const found = hindiWord(id);
  if (found.emoji === null) throw new Error(`"${id}" has no picture`);
  return { hi: found.hi, visual: emoji(found.emoji) };
}

// "यह बिल्ली है।" then "बिल्ली।": a thing named in a sentence, then by itself.
function named(id: string, visual: Visual = word(id).visual): Item {
  const text = hindiWord(id).hi;
  return { visual, lines: [`यह ${text} है।`, `${text}।`], again: `${text}।` };
}

// A word said by itself, twice in different ways: "खाओ।" then "खाओ! अब तुम करो।"
function done(text: string, visual: Visual): Item {
  return { visual, lines: [`${text}।`, 'अब तुम करो!'], again: `${text}।` };
}

const asksWord = (id: string) => (facts: Record<string, unknown>): boolean => facts.wordId === id || facts.commandId === id;
// The three first skills name the word asked for by its spelling.
const asksSpelling = (id: string) => (facts: Record<string, unknown>): boolean => facts.word === hindiWord(id).hi;

function wordLesson(skillId: string, open: readonly string[], ids: readonly string[], turns: readonly [string, string], options: { levels?: readonly [Level, Level]; spelling?: boolean; visuals?: Readonly<Record<string, Visual>> } = {}): () => Lesson {
  const asks = options.spelling ? asksSpelling : asksWord;
  const levels = options.levels ?? [1, 1];
  return () =>
    build({
      skillId,
      open,
      items: ids.map((id) => named(id, options.visuals?.[id])),
      turns: [
        { level: levels[0], accept: asks(turns[0]) },
        { level: levels[1], accept: asks(turns[1]) },
      ],
    });
}

function command(id: string): { hi: string; visual: Visual } {
  const found = HINDI_COMMANDS.find((each) => each.id === id);
  if (!found || found.emoji === null) throw new Error(`No command with a picture: "${id}"`);
  return { hi: found.hi.replace(/।$/, ''), visual: emoji(found.emoji) };
}

const sentence = (frameId: string, fill: Record<string, string>): string => fillFrame(frame(frameId), fill).hi;

// A sentence about a thing, then the thing by itself: "मुझे पानी चाहिए।" then "यह पानी है।"
function inSentence(frameId: string, fill: Record<string, string>, id: string, visual: Visual = word(id).visual): Item {
  const text = sentence(frameId, fill);
  return { visual, lines: [text, `यह ${word(id).hi} है।`], again: text };
}

const sized = (shape: 'circle' | 'star', color: string, size: 'l' | 's'): Visual => ({ kind: 'shape', shape, color, size, rotation: 0 });
const BIG = hindiWord('bada').hi;
const SMALL = hindiWord('chhota').hi;
const NUMBERS = ['n1', 'n2', 'n3', 'n4', 'n5'].map((id) => hindiWord(id).hi);
const counted = (count: number): Visual => ({ kind: 'emojiGroup', emoji: '🍎', count, layout: 'row' });
const YES: Visual = emoji('✅');
const NO: Visual = emoji('❌');
const ANIMAL = hindiWord('janvar').hi;
const COLOUR = hindiWord('rang').hi;
// The cow of the first skill is its face, as that skill draws it.
const COW_FACE = emoji('🐮');

export const LESSONS: Record<string, () => Lesson> = {
  // ---- Level 1 ----
  'H-1E1': wordLesson('H-1E1', ['आज हम जानवरों के नाम सीखेंगे।'], ['billi', 'kutta', 'gaay', 'haathi'], ['kutta', 'haathi'], { spelling: true, visuals: { gaay: COW_FACE } }),
  'H-1E2': wordLesson('H-1E2', ['आज हम रंगों के नाम सीखेंगे।'], ['laal', 'neela', 'peela', 'hara'], ['neela', 'hara'], { spelling: true, visuals: { laal: swatch('red'), neela: swatch('blue'), peela: swatch('yellow'), hara: swatch('green') } }),
  'H-1E3': wordLesson('H-1E3', ['आज हम खाने की चीज़ों के नाम सीखेंगे।'], ['doodh', 'pani', 'kela', 'seb', 'roti'], ['pani', 'seb'], { spelling: true }),
  'H-1E4': wordLesson('H-1E4', ['आज हम और जानवरों के नाम सीखेंगे।'], ['bhaloo', 'khargosh', 'chooha', 'titli', 'chidiya'], ['khargosh', 'titli']),
  'H-1E5': wordLesson('H-1E5', ['आज हम खाने की और चीज़ों के नाम सीखेंगे।'], ['angoor', 'santara', 'gajar', 'aaloo', 'tamatar'], ['santara', 'aaloo']),
  'H-1E6': wordLesson('H-1E6', ['आज हम आँख, नाक और कान के नाम सीखेंगे।', 'जो नाम सुनो, उसे छूकर देखो।'], ['aankh', 'naak', 'kaan', 'munh', 'haath'], ['naak', 'haath']),
  'H-1E7': wordLesson('H-1E7', ['आज हम अपने आसपास की चीज़ों के नाम सीखेंगे।'], ['ped', 'phool', 'ghar', 'gend', 'gaadi'], ['phool', 'gaadi']),
  'H-1E8': wordLesson('H-1E8', ['आज हम लड़का, लड़की, आदमी और औरत को पहचानेंगे।'], ['ladka', 'ladki', 'aadmi', 'aurat'], ['ladki', 'aadmi']),
  'H-1E9': () =>
    build({
      skillId: 'H-1E9',
      open: ['आज हम करने वाले शब्द सीखेंगे।', 'जो सुनो, वह करके दिखाओ।'],
      items: ['v-kha', 'v-pi', 'v-so', 'v-ro', 'v-hans'].map((id) => done(word(id).hi, word(id).visual)),
      together: DO_WITH_ME,
      turns: [
        { level: 1, accept: asksWord('v-pi') },
        { level: 1, accept: asksWord('v-hans') },
      ],
    }),
  'H-1E10': () =>
    build({
      skillId: 'H-1E10',
      open: ['आज मैं बोलूँगा। तुम करके दिखाओ।'],
      items: ['clap', 'wave', 'hands-up', 'touch-nose', 'touch-ear'].map((id) => done(command(id).hi, command(id).visual)),
      together: DO_WITH_ME,
      turns: [
        { level: 1, accept: asksWord('wave') },
        { level: 1, accept: asksWord('touch-nose') },
      ],
    }),
  'H-1E11': () =>
    build({
      skillId: 'H-1E11',
      open: ['आज हम सीखेंगे कि क्या बड़ा है और क्या छोटा।'],
      items: [
        { visual: sized('circle', 'blue', 'l'), lines: [`यह ${BIG} है।`, `${BIG}।`], again: `${BIG}।` },
        { visual: sized('circle', 'blue', 's'), lines: [`यह ${SMALL} है।`, `${SMALL}।`], again: `${SMALL}।` },
        { visual: sized('star', 'orange', 'l'), lines: [`यह भी ${BIG} है।`], again: `यह ${BIG} है।` },
        { visual: sized('star', 'orange', 's'), lines: [`और यह ${SMALL} है।`], again: `यह ${SMALL} है।` },
      ],
      turns: [
        { level: 1, accept: (facts) => facts.wordId === 'bada' },
        { level: 2, accept: (facts) => facts.wordId === 'chhota' },
      ],
    }),
  'H-1E12': () =>
    build({
      skillId: 'H-1E12',
      open: ['आज हम गिनती सीखेंगे।', 'मेरे साथ गिनो।'],
      items: NUMBERS.map((text, i): Item => ({ visual: counted(i + 1), lines: i === 0 ? [`${text}।`, `बस ${text}।`] : [`${NUMBERS.slice(0, i + 1).join(', ')}।`, `${text}।`], again: i === 0 ? `${text}।` : `${NUMBERS.slice(0, i + 1).join(', ')}।` })),
      turns: [
        { level: 1, accept: (facts) => facts.n === 3 },
        { level: 1, accept: (facts) => facts.n === 5 },
      ],
      close: ['घर पर अपनी उँगलियाँ गिनना।', WELL_DONE],
    }),
  'H-1E13': () =>
    build({
      skillId: 'H-1E13',
      open: ['आज हम हाँ और नहीं बोलना सीखेंगे।'],
      items: [
        { visual: pair(word('billi').visual, YES), lines: ['क्या यह बिल्ली है?', 'हाँ, यह बिल्ली है।'], again: 'हाँ।' },
        { visual: pair(word('kutta').visual, NO), lines: ['क्या यह बिल्ली है?', 'नहीं, यह बिल्ली नहीं है।', 'यह कुत्ता है।'], again: 'नहीं।' },
        { visual: pair(word('kela').visual, YES), lines: ['क्या यह केला है?', 'हाँ, यह केला है।'], again: 'हाँ, यह केला है।' },
        { visual: pair(word('seb').visual, NO), lines: ['क्या यह आम है?', 'नहीं, यह सेब है।'], again: 'नहीं, यह सेब है।' },
      ],
      turns: [
        { level: 1, accept: (facts) => facts.shownId === facts.askedId },
        { level: 1, accept: (facts) => facts.shownId !== facts.askedId },
      ],
      close: [SAY_AT_HOME, WELL_DONE],
    }),
  'H-1E14': () =>
    build({
      skillId: 'H-1E14',
      open: ['आज हम देखेंगे कि कौन सा अलग है।'],
      items: [
        { visual: pair(word('billi').visual, word('kutta').visual), lines: [`बिल्ली और कुत्ता ${ANIMAL} हैं।`], again: `${ANIMAL}।` },
        { visual: pair(word('laal').visual, word('neela').visual), lines: [`लाल और नीला ${COLOUR} हैं।`], again: `${COLOUR}।` },
        { visual: word('roti').visual, lines: [`रोटी ${ANIMAL} नहीं है।`, `रोटी ${COLOUR} भी नहीं है।`], again: 'रोटी।' },
        { visual: pair(word('haathi').visual, word('sher').visual), lines: [`हाथी और शेर भी ${ANIMAL} हैं।`], again: `हाथी और शेर ${ANIMAL} हैं।` },
      ],
      turns: [
        { level: 1, accept: (facts) => facts.category === 'animals' },
        { level: 1, accept: (facts) => facts.category === 'colours' },
      ],
      close: [WELL_DONE],
    }),
  'H-1E15': wordLesson('H-1E15', ['आज हम अपने सीखे हुए शब्द फिर से सुनेंगे।'], ['haathi', 'machhli', 'aam', 'anda', 'kela'], ['machhli', 'anda']),

  // ---- Level 2 ----
  'H-2E1': () =>
    build({
      skillId: 'H-2E1',
      open: ['आज हम सीखेंगे कि कोई चीज़ कैसे माँगते हैं।'],
      items: ['pani', 'roti', 'gend', 'kitaab', 'doodh'].map((id) => inSentence('chahiye', { thing: id }, id)),
      turns: [
        { level: 1, accept: asksWord('roti') },
        { level: 1, accept: asksWord('kitaab') },
      ],
      close: [SAY_AT_HOME, WELL_DONE],
    }),
  'H-2E2': () =>
    build({
      skillId: 'H-2E2',
      open: ['आज हम बताएँगे कि हमें क्या पसंद है।'],
      items: ['aam', 'kela', 'mithai', 'roti', 'doodh'].map((id) => inSentence('pasand', { thing: id }, id)),
      turns: [
        { level: 1, accept: asksWord('kela') },
        { level: 1, accept: asksWord('roti') },
      ],
      close: [SAY_AT_HOME, WELL_DONE],
    }),
  'H-2E3': wordLesson('H-2E3', ['आज हम घर की चीज़ों के नाम सीखेंगे।'], ['darvaza', 'khidki', 'kursi', 'palang', 'ghadi'], ['khidki', 'palang']),
  'H-2E4': () =>
    build({
      skillId: 'H-2E4',
      open: ['आज हम बताएँगे कि कौन सी चीज़ मेरी है।'],
      items: ['ghar', 'kitaab', 'gend', 'topi', 'kutta'].map((id) => inSentence('mera', { whose: 'mera', thing: id }, id)),
      turns: [
        { level: 1, accept: asksWord('kitaab') },
        { level: 1, accept: asksWord('topi') },
      ],
      close: [SAY_AT_HOME, WELL_DONE],
    }),
  'H-2E5': wordLesson('H-2E5', ['आज हम बाहर की चीज़ों के नाम सीखेंगे।'], ['joota', 'topi', 'school', 'bas', 'cycle'], ['topi', 'bas']),
  'H-2E6': () =>
    build({
      skillId: 'H-2E6',
      open: ['आज हम चीज़ों के रंग बताएँगे।'],
      items: (
        [
          ['seb', 'laal'],
          ['kela', 'peela'],
          ['patta', 'hara'],
          ['doodh', 'safed'],
        ] as const
      ).map(([thing, colour]): Item => {
        const text = sentence('colour', { thing, colour });
        return { visual: pair(word(thing).visual, word(colour).visual), lines: [text, `${hindiWord(colour).hi}।`], again: text };
      }),
      turns: [
        { level: 1, accept: asksWord('kela') },
        { level: 1, accept: asksWord('doodh') },
      ],
      close: [SAY_AT_HOME, WELL_DONE],
    }),
  'H-2E7': wordLesson('H-2E7', ['आज हम कुछ नए जानवरों से मिलेंगे।'], ['saanp', 'mendhak', 'murga', 'battakh', 'oont'], ['mendhak', 'battakh']),
  'H-2E8': wordLesson('H-2E8', ['आज हम रसोई की चीज़ों के नाम सीखेंगे।'], ['tarbooj', 'neemboo', 'biskut', 'ras'], ['neemboo', 'ras']),
};
