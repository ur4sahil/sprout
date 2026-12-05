import type { Rng } from '../engine/rng';
import type { Facts, ItemType, LessonStep, Level, OracleId, QuestionDraft, Say, Visual } from '../engine/types';

// What a question is about, for a skill that asks about one thing among other things: the word a Hindi listening
// question says, whatever pictures stand beside it. `of` reads it from a question's facts (null when the question
// asks about no one thing); `pool` is how many different subjects a level has. The registry and the worksheet keep
// a subject away from the child's latest subjects (SUBJECT_WINDOW), which the question key alone cannot do: the
// same word beside other pictures is another key.
export interface Subject {
  of: (facts: Facts) => string | null;
  pool: Partial<Record<Level, number>>;
}

// The contract every skill generator meets (plan section 5).
export interface SkillGenerator {
  skillId: string;
  maxLevel: Level;
  itemTypes: ItemType[];
  lists: string[]; // data files it reads, such as ['countables']
  pool?: Partial<Record<Level, number>>; // how many different questions a level has, when fewer than 8
  subject?: Subject; // what each question is about, when the same thing must not come round again too soon
  generate(level: Level, rng: Rng): QuestionDraft; // pure, no Date, no Math.random
  exampleSeed: number; // the fixed seed behind example()
  example(): QuestionDraft; // used by Learn with an example
  lesson(): LessonStep[]; // four beats, plan section 8
  oracle: OracleId; // independent answer check
}

// A numeral a child can tap. It says its own number.
export function numeral(value: number, size: 'm' | 'l' | 'xl' = 'xl'): Visual {
  return { kind: 'text', value: String(value), size, speak: [{ number: value }] };
}

// "1, 2, 3" as spoken number parts.
export function countAloud(to: number): Say {
  return Array.from({ length: to }, (_, i) => ({ number: i + 1 }));
}

export function listText(values: readonly number[]): string {
  return values.join(', ');
}
