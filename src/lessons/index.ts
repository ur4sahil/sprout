import { missingNumberLesson } from './g1Math';
import { firstLetterLesson, middleVowelLesson } from './kEla';
import { addPicturesLesson, countLesson, teenLesson } from './kMath';
import type { Say } from '../engine/types';
import { CATALOGUE } from '../content/catalogue';
import { maxLevelFor } from '../engine/grades';
import type { Grade } from '../storage/schema';
import { backdropFor } from './backdrops';
import { rich } from './build';
import { LESSONS as kCount } from './more/kCount';
import { LESSONS as kAdd } from './more/kAdd';
import { LESSONS as kShapes } from './more/kShapes';
import { LESSONS as kEla1, YOUNG_LESSONS as kEla1Young } from './more/kEla1';
import { LESSONS as kEla2 } from './more/kEla2';
import { LESSONS as g1Place } from './more/g1Place';
import { LESSONS as g1Add } from './more/g1Add';
import { LESSONS as g1Measure } from './more/g1Measure';
import { LESSONS as g1Ela1 } from './more/g1Ela1';
import { LESSONS as g1Ela2 } from './more/g1Ela2';
import { LESSONS as reasoning, YOUNG_LESSONS as reasoningYoung } from './more/reasoning';
import { LESSONS as kPictures } from './more/kPictures';
import { LESSONS as g1Pictures } from './more/g1Pictures';
import { LESSONS as reasoningShapes } from './more/reasoningShapes';
import { LESSONS as hindiEar } from './more/hindiEar';
import { LESSONS as hindiLetters } from './more/hindiLetters';
import { LESSONS as kMathAPart2 } from './part2/kMathA';
import { LESSONS as kMathBPart2 } from './part2/kMathB';
import { LESSONS as kMathCPart2 } from './part2/kMathC';
import { LESSONS as g1MathCPart2 } from './part2/g1MathC';
import { LESSONS as kElaPart2 } from './part2/kEla';
import { LESSONS as g1MathAPart2 } from './part2/g1MathA';
import { LESSONS as g1MathBPart2 } from './part2/g1MathB';
import { LESSONS as g1ElaPart2 } from './part2/g1Ela';
import { LESSONS as reasoningPart2 } from './part2/reasoning';
import type { Lesson, Moment } from './types';

// The skills that have a lesson that teaches (plan section 16). Any other skill keeps its old four beats.
const WRITTEN: Readonly<Record<string, () => Lesson>> = {
  ...kCount, ...kAdd, ...kShapes, ...kEla1, ...kEla2, ...g1Place, ...g1Add, ...g1Measure, ...g1Ela1, ...g1Ela2, ...reasoning, ...kPictures, ...g1Pictures, ...reasoningShapes, ...hindiEar, ...hindiLetters,
  'M-K-A1': countLesson,
  'M-K-C1': addPicturesLesson,
  'M-K-D1': teenLesson,
  'E-K-B1': firstLetterLesson,
  'E-K-B3': middleVowelLesson,
  'M-1-B5': missingNumberLesson,
};

// Every lesson in the rich look (the owner's choice, Nov 18, 2026): the host, the bounce and confetti, in the place
// for its skill's topic (game feel, phase 6: picnic, stall, workshop, site, shop, treehouse, nook or pond).
// The app is American: some generators keep the British word as a data key ("colour"), and a lesson that builds a
// sentence from such a key would say it. Every sentence and caption is put right here, in one place.
const american = (words: string): string => words.replace(/colour/g, 'color').replace(/Colour/g, 'Color');
const spelled = (each: Moment): Moment => ({ ...each, text: american(each.text), say: each.say.map((part) => (typeof part === 'string' ? american(part) : part)) });
const SKILLS = new Map(CATALOGUE.map((skill) => [skill.id, skill]));
function finished(skillId: string, lesson: Lesson): Lesson {
  const skill = SKILLS.get(skillId);
  const look = rich(lesson, skill ? backdropFor(skill) : 'table');
  // A Hindi lesson is Mithu's, whatever place it stands in (plan section 22: Mithu says everything inside Hindi).
  const host = skill?.subject === 'hindi' ? { host: 'mithu' as const } : {};
  return { ...look, ...host, parts: look.parts.map((part) => (part.kind === 'show' ? { kind: 'show', moment: spelled(part.moment) } : { kind: 'turn', turn: { ...part.turn, why: part.turn.why.map(spelled) } })) };
}
const richly = (written: Readonly<Record<string, () => Lesson>>): Readonly<Record<string, () => Lesson>> =>
  Object.fromEntries(Object.entries(written).map(([skillId, make]) => [skillId, () => finished(skillId, make())]));

export const LESSONS: Readonly<Record<string, () => Lesson>> = richly(WRITTEN);

// Part 2 (the owner's choice, Nov 18, 2026): a second short lesson for the skill's harder levels, for the skills whose
// first lesson stops at the starting levels. Offered on the bulb's choice screen and at the half-way milestone.
export const LESSONS_PART2: Readonly<Record<string, () => Lesson>> = richly({ ...kMathAPart2, ...kMathBPart2, ...kMathCPart2, ...g1MathCPart2, ...kElaPart2, ...g1MathAPart2, ...g1MathBPart2, ...g1ElaPart2, ...reasoningPart2 });
export const PART2_AT_SCORE = 50; // the score from which part 2 is put forward

// A first lesson whose second half teaches a level a pre-K or kindergarten child is never asked (`youngMaxLevel`) has
// a version for that child that stays on the levels they are asked (the owner's caps, Dec 30, 2026).
export const LESSONS_YOUNG: Readonly<Record<string, () => Lesson>> = richly({ ...kEla1Young, ...reasoningYoung });

const madePart2 = new Map<string, Lesson>();

// A child whose levels stop below the skill's top (a pre-K or kindergarten child on number analogies, maxLevelFor) is
// never offered the second lesson: it teaches the levels that child is not asked.
export function teachingPart2For(skillId: string, grade: Grade): Lesson | null {
  const skill = SKILLS.get(skillId);
  if (skill && maxLevelFor(skill, grade) < skill.maxLevel) return null;
  const make = LESSONS_PART2[skillId];
  if (!make) return null;
  const known = madePart2.get(skillId);
  if (known) return known;
  const lesson = make();
  madePart2.set(skillId, lesson);
  return lesson;
}

// Every written lesson, first parts, second parts, then the young versions: [its name for a person, the skill, how to make it].
export function allLessons(): [string, string, () => Lesson][] {
  return [
    ...Object.entries(LESSONS).map(([skillId, make]): [string, string, () => Lesson] => [skillId, skillId, make]),
    ...Object.entries(LESSONS_PART2).map(([skillId, make]): [string, string, () => Lesson] => [`${skillId} part 2`, skillId, make]),
    ...Object.entries(LESSONS_YOUNG).map(([skillId, make]): [string, string, () => Lesson] => [`${skillId} young`, skillId, make]),
  ];
}

const made = new Map<string, Lesson>();

// The first lesson for a skill, for a child of this grade: the young version where there is one and the child's levels
// stop below the skill's top. With no grade, the whole lesson.
export function teachingFor(skillId: string, grade?: Grade): Lesson | null {
  const skill = SKILLS.get(skillId);
  const young = grade !== undefined && skill !== undefined && maxLevelFor(skill, grade) < skill.maxLevel ? LESSONS_YOUNG[skillId] : undefined;
  const make = young ?? LESSONS[skillId];
  if (!make) return null;
  const key = young ? `${skillId} young` : skillId;
  const known = made.get(key);
  if (known) return known;
  const lesson = make();
  made.set(key, lesson);
  return lesson;
}

// Every sentence a lesson can say, in order: for asking the voice early.
export function lessonSays(lesson: Lesson): Say[] {
  return lesson.parts.flatMap((part) => (part.kind === 'show' ? [part.moment.say] : [part.turn.question.prompt.speak, ...part.turn.why.map((each) => each.say)]));
}
