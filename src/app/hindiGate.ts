import type { Skill } from '../content/catalogue';
import { CATALOGUE } from '../content/catalogue';
import { SETS } from '../content/data/hindi/decodable';
import { HINDI_WORDS } from '../content/data/hindi/words';
import { heardWords } from '../content/generators/hindi/heard';
import { hindiPlace } from '../content/hindiLevels';
import type { Question } from '../engine/types';
import type { Repo } from '../storage/repo';

// The listening gate (plan section 22): a word is offered for reading only after the child has passed it by ear.
// The generators are pure and know nothing of the child, so the gate works where a question is picked for a child
// (practice and its skip test, reviews, the check-in, worksheets): a letters-track question that names a word the
// child has not heard is passed over for another seed (registry: nextQuestion's `accept`), and when a level has
// nothing else, for a word-free question of an easier level: letters and aksharas need no gate.
//
// A question names its words in `facts.word` (one words.ts id) and `facts.words` (several). A word with no words.ts
// id is a simple known word and is never held back, and neither are the words of the first letter set (बस, नल, नाम,
// काम, मामा, नाना, पापा ...): the plan has a child read those from day one.

const IDS = new Set(HINDI_WORDS.map((word) => word.id));

export const KNOWN_FROM_THE_START: ReadonlySet<string> = new Set((SETS[0]?.words ?? []).flatMap((word) => (word.wordId === undefined ? [] : [word.wordId])));

// The words.ts ids a question names.
export function wordsNamed(question: Pick<Question, 'facts'>): string[] {
  const { word, words } = question.facts;
  const named = [...(typeof word === 'string' ? [word] : []), ...(Array.isArray(words) ? words.filter((each): each is string => typeof each === 'string') : [])];
  return named.filter((id) => IDS.has(id));
}

// The words a question names that this child has not yet heard.
export function notHeard(question: Pick<Question, 'facts'>, heard: ReadonlySet<string>): string[] {
  return wordsNamed(question).filter((id) => !KNOWN_FROM_THE_START.has(id) && !heard.has(id));
}

export function passesGate(question: Pick<Question, 'facts'>, heard: ReadonlySet<string>): boolean {
  return notHeard(question, heard).length === 0;
}

// Only the letters track is gated: the ear track is where words are first heard.
export function isGated(skill: Pick<Skill, 'subject' | 'hindi'>): boolean {
  return hindiPlace(skill)?.track === 'letters';
}

// The filter a pick of this skill's questions takes, or nothing for a skill that is not gated.
export function gateFor(skill: Pick<Skill, 'subject' | 'hindi'>, heard: ReadonlySet<string> | null | undefined): ((question: Question) => boolean) | undefined {
  if (!isGated(skill) || !heard) return undefined;
  return (question) => passesGate(question, heard);
}

const EAR_SKILLS: readonly string[] = CATALOGUE.filter((skill) => hindiPlace(skill)?.track === 'ear').map((skill) => skill.id);

// What this child has heard, from the saved records: the ear skills' states and answers.
export async function heardBy(repo: Pick<Repo, 'getSkillStates' | 'listAttempts'>, childId: string): Promise<ReadonlySet<string>> {
  const states = await repo.getSkillStates(childId);
  const attempts = (await Promise.all(EAR_SKILLS.map((skillId) => repo.listAttempts(childId, { skillId })))).flat();
  return heardWords(states, attempts);
}

// The same, only when one of the skills is gated: null when there is nothing to gate, so nothing is read.
export async function heardFor(repo: Pick<Repo, 'getSkillStates' | 'listAttempts'>, childId: string, skills: readonly Pick<Skill, 'subject' | 'hindi'>[]): Promise<ReadonlySet<string> | null> {
  return skills.some(isGated) ? heardBy(repo, childId) : null;
}
