import type { FigureId } from './figures';
import type { SoundKey } from './letterSounds';
import { FACTS as H1_FACTS } from './oracleFacts/h1';
import { FACTS as H2_FACTS } from './oracleFacts/h2';
import { FACTS as H3_FACTS } from './oracleFacts/h3';
import { FACTS as H4_FACTS } from './oracleFacts/h4';
import { FACTS as H5_FACTS } from './oracleFacts/h5';
import { FACTS as HINDI_FACTS } from './oracleFacts/hindi';
import { FACTS as HINDI_LETTERS_FACTS } from './oracleFacts/hindiLetters';

// Every question is plain data. Screens only draw it and report what the child tapped.

export type FactValue = number | string | boolean | FactValue[] | { [key: string]: FactValue };
export type Facts = Record<string, FactValue>;

// Spoken text is a list of parts, so say.ts knows what each piece is.
export type SayPart =
  | string // plain words: no digits, no symbols
  | { letter: string } // a letter name: 'a' is said "ay"
  | { word: string } // a word said as a word: 'a', 'I', 'read'
  | { number: number }
  | { time: { hour: number; minute: number } }
  | { cents: number }
  // A letter sound, from the one list in letterSounds.ts. Shown as /b/; said from its recording, or by its letters
  // until the recordings exist ("the sound of B"). Write it where "/b/" reads naturally: "Bat starts with /b/."
  | { sound: SoundKey }
  // Hindi words, in Devanagari (plan section 22). Never sent to an English voice: the Hindi voice says it, else the
  // device's own Hindi voice, else nothing (src/audio/speech.ts). Shown as written.
  | { lang: 'hi'; text: string };
export type Say = SayPart[];

export type ShapeName =
  | 'circle'
  | 'square'
  | 'triangle'
  | 'rectangle'
  | 'hexagon'
  | 'star'
  | 'heart'
  | 'oval'
  | 'diamond'
  | 'arrow'
  | 'lShape'
  | 'flag'
  | 'pentagon'
  | 'trapezoid';
export type SolidName = 'cube' | 'sphere' | 'cone' | 'cylinder';
export type RulerUnit = 'cm' | 'in';
export type LengthUnit = 'cm' | 'm' | 'in' | 'ft';
export type ClipObject = 'pencil' | 'crayon' | 'spoon';
export type CoinName = 'penny' | 'nickel' | 'dime' | 'quarter';
export type Blank = 'blank';

interface VisualBase {
  // Read aloud when a child who cannot read taps the picture. Never set in listen questions.
  speak?: Say;
}

export type Visual = VisualBase &
  (
    | {
        kind: 'emojiGroup';
        emoji: string;
        count: number;
        layout: 'row' | 'grid5' | 'scatter' | 'dice';
        slots?: number[]; // scatter only: positions in a fixed 5 by 4 grid, 0 to 19
        crossed?: number; // for subtraction pictures
        numbered?: boolean; // a small count under each object, used in explanations
        emoji2?: string;
        count2?: number;
        // Words printed under the picture, for a picture that stands for something done: "eat breakfast".
        caption?: string;
      }
    | { kind: 'text'; value: string; size: 'm' | 'l' | 'xl'; boxes?: true } // boxes: each letter in a box of its own, '_' an empty box
    | {
        kind: 'shape';
        shape: ShapeName;
        color: string;
        size: 's' | 'm' | 'l';
        rotation: number; // degrees, clockwise
        flip?: boolean; // mirrored left to right, before it is turned
        open?: boolean; // outline with a gap
      }
    | { kind: 'solid'; solid: SolidName }
    | { kind: 'tenFrame'; filled: number; frames: 1 | 2 }
    | { kind: 'baseTen'; thousands?: number; hundreds: number; tens: number; ones: number }
    // With `denominator`, the numbers are counted in parts of one: min 0, max 4, denominator 4 is 0, 1/4, 2/4, 3/4, 1.
    | { kind: 'numberLine'; min: number; max: number; step: number; marked?: number[]; hidden?: number[]; denominator?: number }
    | { kind: 'equation'; parts: (number | string)[] } // numbers, operators and 'blank'
    // Number pairs for a rule puzzle (Reasoning A.8, the owner's choice, Nov 22, 2026): one pair a line, each in its
    // own light box, read "6 → 9", then "4 → 7", then "5 → □". `dots`: countable dots under every number shown (never
    // under the blank), for the easy levels a young child counts.
    | { kind: 'pairs'; pairs: { from: number; to: number | 'blank' }[]; dots?: true }
    | { kind: 'sequence'; items: (Visual | Blank)[] }
    | { kind: 'matrix'; cells: (Visual | Blank)[] } // 4 or 9 cells
    | { kind: 'clock'; hour: number; minute: number; noHands?: true } // noHands: a face to draw on, for paper
    | { kind: 'coins'; coins: CoinName[] }
    // `scale`: each picture, or each step on a bar graph's scale, stands for this many (1 when left out).
    // `title`: the heading over the graph, which says what was counted: "Our favorite things".
    | { kind: 'graph'; type: 'picture' | 'bar'; categories: { label: string; emoji: string; value: number }[]; scale?: number; title?: string }
    // X marks above a number line counted in halves or fourths: counts[i] marks above min + i / denominator.
    | { kind: 'linePlot'; min: number; max: number; denominator: 1 | 2 | 4; counts: number[]; unit: string }
    // A shape made of pieces (src/engine/figures.ts): the whole shape, the whole with the lines where it is cut,
    // or the pieces pulled a little apart, so a child sees they fit.
    | { kind: 'figure'; figure: FigureId; show: 'whole' | 'cut' | 'pieces' }
    // `unit`: the unit printed at the end of the ruler, "cm" or "in".
    | { kind: 'ruler'; lengthUnits: number; startUnit: number; object: 'pencil' | 'crayon' | 'ribbon'; unit?: RulerUnit }
    // One thing measured both ways (the owner's choice, Nov 22, 2026): an inch ruler above it and a centimeter ruler
    // below it, both from 0 at its left end, drawn to true scale. It is `inches` long, and about inches × 2.54 cm.
    | { kind: 'twoRulers'; object: 'pencil' | 'crayon' | 'ribbon'; inches: number }
    // A rectangle drawn to its sides, each labelled with its length: "6 cm" along the top, "4 cm" down the side.
    // `unknown` is the side shown as "?". `allSides` labels the bottom and the other side too, for perimeter.
    | { kind: 'measuredRect'; length: number; width: number; unit: LengthUnit; unknown?: 'length' | 'width'; allSides?: true }
    // Plates or baskets to share things onto: `count` of them, empty, or each holding `filled.each` of `filled.emoji`.
    | { kind: 'holders'; holder: 'plate' | 'basket'; count: number; filled?: { emoji: string; each: number } }
    // Paper clips laid under a drawn thing that is `length` clips long. `clips` are where the clips lie, counted in
    // clip lengths from the thing's left end. `bent` drops every other clip, so the row is not straight.
    | { kind: 'clipRow'; object: ClipObject; length: number; clips: number[]; bent?: true }
    // A measuring cup with its lines and some water in it, drawn by the app: there is no emoji for one.
    | { kind: 'measuringCup' }
    | { kind: 'fraction'; shape: 'circle' | 'rectangle'; parts: number; shaded: number; equal: boolean }
    | { kind: 'row'; children: Visual[] }
    | { kind: 'bar'; length: number; color: string; orientation: 'horizontal' | 'vertical' }
    | { kind: 'array'; rows: number; cols: number; emoji: string }
    | { kind: 'tally'; count: number }
    | { kind: 'scale'; left: (number | Blank)[]; right: number[] }
    | {
        kind: 'foldPunch';
        fold: 'vertical' | 'horizontal';
        state: 'folded' | 'unfolded';
        holes: { col: number; row: number }[];
      }
  );

export type Level = 1 | 2 | 3 | 4;
export type Mode = 'look' | 'listen' | 'read';
export type ItemType = 'choice' | 'multiSelect' | 'tapCount' | 'numberPad' | 'order' | 'sort' | 'match' | 'tiles' | 'numberLineTap' | 'setClock' | 'buildBar' | 'columnSum' | 'dragWord' | 'fillShape' | 'aksharaTiles' | 'matraBuilder' | 'trace';
export type ClockTime = { hour: number; minute: number };

export interface QuestionBase {
  skillId: string;
  level: Level;
  seed: number;
  key: string; // skillId | level | canonical JSON of facts, leaving out facts.options
  facts: Facts; // every value that decides the content. The oracle reads only this
  mode: Mode;
  prompt: { text: string; speak: Say };
  stimulus?: Visual;
  explanation: Explanation;
}

// A hint offered before the child answers (src/app/hints.ts). It must not give the answer away (validation rule 18).
export interface Hint {
  text: string; // shown
  say?: Say; // said; left out, the text is read by stepSay
}

export interface Explanation {
  speak: Say; // one or two short sentences
  steps: string[]; // 1 to 4 short lines shown on screen
  visual?: Visual; // the picture that shows why
  // The hint's nudge. Left out, the nudge is the first step when that is safe (nudgeFor).
  hint?: Hint;
  // How each step is said, one entry for each step. null, or left out, reads the step's text with stepSay.
  stepsSay?: (Say | null)[];
  // Hindi only (plan section 22): one short English line a child in grade 1 or above may be shown under the steps.
  // Never shown below grade 1, and never said.
  english?: string;
}

export interface SortBin {
  label: string;
  speak: Say;
  icon?: Visual;
}

export type Question =
  | (QuestionBase & { type: 'choice'; options: Visual[]; answerIndex: number; fixedOrder?: true; twins?: true })
  | (QuestionBase & { type: 'multiSelect'; options: Visual[]; answerIndexes: number[] })
  | (QuestionBase & { type: 'tapCount'; emoji: string; shown: number; answer: number })
  | (QuestionBase & { type: 'numberPad'; answer: number; maxDigits: number })
  | (QuestionBase & { type: 'order'; items: Visual[]; answerOrder: number[] })
  | (QuestionBase & { type: 'sort'; items: Visual[]; bins: SortBin[]; answerBin: number[] })
  | (QuestionBase & { type: 'match'; left: Visual[]; right: Visual[]; answerPairs: [number, number][] })
  | (QuestionBase & { type: 'tiles'; slots: number; bank: string[]; answer: string })
  // Plan section 15.4. Tap or slide a marker to a mark on a number line (counted in parts of one with `denominator`).
  | (QuestionBase & { type: 'numberLineTap'; line: { min: number; max: number; step: number; denominator?: number }; answer: number })
  // Turn the hands to a time. The hands start at `start` and move by `minuteStep` minutes.
  | (QuestionBase & { type: 'setClock'; start: ClockTime; minuteStep: 1 | 5 | 15 | 30; answer: ClockTime })
  // Raise each bar to its value, in steps of `scale` (1 when left out), up to `max`. `title` heads the graph, as on
  // a graph picture.
  | (QuestionBase & { type: 'buildBar'; categories: { label: string; emoji: string }[]; max: number; scale?: number; title?: string; answer: number[] })
  // A sum written in columns: the child fills the answer digit by digit, with boxes for carried and borrowed ones.
  | (QuestionBase & { type: 'columnSum'; top: number; bottom: number; op: '+' | '-'; answer: number })
  // Move a word or number into the gap: before + [gap] + after. Each option is a text picture.
  | (QuestionBase & { type: 'dragWord'; before: string; after: string; options: Visual[]; answerIndex: number })
  // Fill a shape with pieces (the owner's request, Nov 18, 2026): drag or tap pieces into its outlined spots, then
  // answer with how many were placed. With `odd`, the tray also holds a piece that does not fit and slides back.
  | (QuestionBase & { type: 'fillShape'; figure: FigureId; odd: boolean; answer: number })
  // Hindi (plan section 22). Build a word from akshara tiles: each bank entry is one whole akshara, `slots` is how
  // many the word has. Marked with sameWord (src/hindi/text.ts), so one word typed two ways is one answer.
  | (QuestionBase & { type: 'aksharaTiles'; slots: number; bank: string[]; answer: string })
  // Make one akshara from a consonant tile and a sign tile. The response is [consonant, sign]; it is right when
  // withMatra(consonant, sign) is the answer by sameWord.
  | (QuestionBase & { type: 'matraBuilder'; consonants: string[]; matras: string[]; answer: string })
  // Trace a letter or a sign, stroke by stroke (`glyph` is a key of the Hindi stroke data). The answer is complete
  // when every stroke is traced, and a completed tracing is always right: tracing cannot be wrong, only unfinished.
  | (QuestionBase & { type: 'trace'; glyph: string });

// What a generator hands back. The registry adds the id, level, seed and key.
type WithoutStamp<T> = T extends unknown ? Omit<T, 'skillId' | 'level' | 'seed' | 'key'> : never;
export type QuestionDraft = WithoutStamp<Question>;

// What the child did, one shape for each question type.
export type Response =
  | { index: number } // choice
  | { indexes: number[] } // multiSelect
  | { count: number } // tapCount
  | { value: number } // numberPad
  | { order: number[] } // order
  | { bins: number[] } // sort
  | { pairs: [number, number][] } // match
  | { tiles: string[] } // tiles
  | { time: ClockTime } // setClock
  | { values: number[] } // buildBar. numberLineTap, columnSum and fillShape answer { value }, dragWord { index }
  | { traced: true }; // trace: every stroke was traced. aksharaTiles and matraBuilder answer { tiles }

export type OracleId = WaveOracleId | BaseOracleId;
// Oracles added by the waves of plan section 15, named in src/engine/oracleFacts/.
export type WaveOracleId = keyof typeof H1_FACTS | keyof typeof H2_FACTS | keyof typeof H3_FACTS | keyof typeof H4_FACTS | keyof typeof H5_FACTS | keyof typeof HINDI_FACTS | keyof typeof HINDI_LETTERS_FACTS;
export type BaseOracleId =
  | 'count'
  | 'add'
  | 'subtract'
  | 'missing'
  | 'compare'
  | 'order'
  | 'sequence'
  | 'pattern'
  | 'attribute'
  | 'oddOne'
  | 'sortBy'
  | 'matchEqual'
  | 'twoStep'
  | 'multiply'
  | 'makeTen'
  | 'series'
  | 'numberRule'
  | 'line'
  | 'place'
  | 'parity'
  | 'time'
  | 'money'
  | 'measure'
  | 'graph'
  | 'fraction'
  | 'shapeFacts'
  | 'letter'
  | 'wordSet'
  | 'spell'
  | 'sentence'
  | 'analogy'
  | 'matrix'
  | 'transform'
  | 'fold'
  | 'truth'
  | 'numberName'
  | 'round'
  | 'estimate'
  | 'fractionValue'
  | 'elapsed'
  | 'rect'
  | 'measureUnit'
  | 'quadrilateral'
  | 'ela2'
  | 'position'
  | 'composeShape'
  | 'measureTool'
  | 'lineUp'
  | 'turnaround'
  | 'sumList'
  | 'unitChoice'
  | 'verbalAnalogy'
  | 'verbalClass'
  | 'numberGrid'
  | 'figureGrid'
  | 'mirrorRow'
  | 'balance'
  | 'authored';

// The facts each oracle reads. validateQuestion checks they are all present.
const BASE_ORACLE_FACTS: Record<BaseOracleId, string[]> = {
  count: ['n'],
  add: ['a', 'b'],
  subtract: ['a', 'b'],
  missing: ['a', 'b', 'total', 'blank'],
  compare: ['values', 'ask'],
  order: ['values'],
  sequence: ['start', 'step', 'length', 'blankIndex'],
  pattern: ['unit', 'shown'],
  attribute: ['target', 'optionAttrs'],
  oddOne: ['optionAttrs'],
  sortBy: ['itemAttrs', 'binAttrs'],
  matchEqual: ['leftValues', 'rightValues'],
  twoStep: ['a', 'op1', 'b', 'op2', 'c'],
  multiply: ['rows', 'cols', 'ask'],
  makeTen: ['a', 'b'],
  series: ['start', 'steps', 'blankIndex'],
  numberRule: ['examples', 'base'],
  line: ['min', 'step', 'index'],
  place: ['hundreds', 'tens', 'ones', 'ask'],
  parity: ['values'],
  time: ['hour', 'minute'],
  money: ['coins', 'ask'],
  measure: ['startUnit', 'lengthUnits'],
  graph: ['values', 'ask'],
  fraction: ['parts', 'equal', 'ask'],
  shapeFacts: ['shape', 'ask'],
  letter: ['letter', 'ask'],
  wordSet: ['target', 'relation'],
  spell: ['word', 'parts'],
  sentence: ['base', 'ask'],
  analogy: ['from', 'to', 'base'],
  matrix: ['rowAttrs', 'colAttrs', 'blank'],
  transform: ['shape', 'startTurn', 'turns', 'flip'],
  fold: ['fold', 'holes'],
  truth: ['left', 'right'],
  numberName: ['n', 'ask'],
  round: ['n', 'to'],
  estimate: ['a', 'b', 'to', 'op', 'ask'],
  fractionValue: ['n', 'd', 'ask'],
  elapsed: ['hour', 'minute', 'ask'],
  rect: ['length', 'width', 'ask'],
  measureUnit: ['kind', 'grams'],
  quadrilateral: ['ask'],
  ela2: ['relation', 'target'],
  position: ['ask', 'slots'],
  composeShape: ['ask'],
  measureTool: ['ask'],
  lineUp: ['ask', 'rows'],
  turnaround: ['a', 'b', 'ask'],
  sumList: ['numbers'],
  unitChoice: ['ask'],
  verbalAnalogy: ['from', 'base', 'options'],
  verbalClass: ['words'],
  numberGrid: ['rows', 'rule'],
  figureGrid: ['cells', 'blank'],
  mirrorRow: ['pieces'],
  balance: ['left', 'right'],
  authored: ['id'],
};
export const ORACLE_FACTS: Record<OracleId, readonly string[]> = { ...BASE_ORACLE_FACTS, ...H1_FACTS, ...H2_FACTS, ...H3_FACTS, ...H4_FACTS, ...H5_FACTS, ...HINDI_FACTS, ...HINDI_LETTERS_FACTS };

export type LessonBeat = 'see' | 'watch' | 'try' | 'remember';

// One of the four beats of a lesson (plan section 8).
export interface LessonStep {
  beat: LessonBeat;
  text: string;
  speak: Say;
  visual: Visual;
  // "Try it together" pauses, then shows this.
  reveal?: { text: string; speak: Say; visual?: Visual };
}

export type SkillGrade = 'PK' | 'K' | '1' | '2' | '3' | 'all';
