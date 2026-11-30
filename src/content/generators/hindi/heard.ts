import { canonical } from '../../../hindi/text';
import type { Attempt, SkillState } from '../../../storage/schema';
import { skillById } from '../../catalogue';
import { HINDI_WORDS } from '../../data/hindi/words';
import { generateQuestion } from '../../registry';
import { EAR1_WORD_IDS } from './ear1';
import { EAR2_WORD_IDS } from './ear2';
import { FIRST_WORD_IDS } from './firstWords';

// The listening gate (plan section 22: "a word is offered for reading only after the child has passed it by ear").
// This is the one place that says which words of the word list (src/content/data/hindi/words.ts, by id) a child
// has passed by ear. It is worked out from what the app already stores: the child's skill states and attempts.
//
// A word is passed by ear when either is true:
//   1. A skill of the ear track that teaches the word is at a Skill Score of HEARD_SCORE (80) or more. A skill the
//      check-in or the short test placed the child past counts: it is saved at 80.
//   2. The word was the one asked for in HEARD_TIMES (2) or more ear questions the child answered right without a
//      hint, in any ear skill (the review skills too: yes or no, all together, the sentences, the stories).
//
// Rule 2 reads the word from the question itself: an attempt keeps its skill, level and seed, the question is made
// again from them, and every ear question names its word in `facts.wordId` (the three first skills name it by its
// spelling, `facts.word`). An attempt answered on an older version of its skill is left out of rule 2, because the
// same seed may now make a different question; rule 1 still counts the skill.

export const HEARD_SCORE = 80;
export const HEARD_TIMES = 2;

// The words each ear skill teaches, by skill id.
export const EAR_SKILL_WORDS: Readonly<Record<string, readonly string[]>> = { ...FIRST_WORD_IDS, ...EAR1_WORD_IDS, ...EAR2_WORD_IDS };

const WORD_IDS: ReadonlySet<string> = new Set(HINDI_WORDS.map((word) => word.id));
// A word written in Devanagari names the word in words.ts spelled that way, a noun or describing word before a verb.
const BY_SPELLING = new Map<string, string>();
for (const word of [...HINDI_WORDS.filter((each) => each.kind !== 'verb'), ...HINDI_WORDS.filter((each) => each.kind === 'verb')]) {
  if (!BY_SPELLING.has(canonical(word.hi))) BY_SPELLING.set(canonical(word.hi), word.id);
}

// The words.ts id a value names: the id itself, or the word as it is written. The letters track's questions name
// their words by id (`facts.word`, `facts.words`), so the gate (src/app/hindiGate.ts) and this set speak of the same ids.
export function wordIdOf(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  return WORD_IDS.has(value) ? value : (BY_SPELLING.get(canonical(value)) ?? null);
}

const isEarSkill = (skillId: string): boolean => skillById(skillId)?.hindi?.track === 'ear';

// The word an ear question asked for, or null when it asked for none (a command, same or different).
const asked = new Map<string, string | null>();
export function wordAsked(skillId: string, level: number, seed: number): string | null {
  const key = `${skillId}|${level}|${seed}`;
  const known = asked.get(key);
  if (known !== undefined) return known;
  let found: string | null = null;
  if (isEarSkill(skillId)) {
    const facts = generateQuestion(skillId, level, seed).facts;
    if (typeof facts.wordId === 'string' && WORD_IDS.has(facts.wordId)) found = facts.wordId;
    // The three first skills name the word by its spelling.
    else if (typeof facts.word === 'string') found = (FIRST_WORD_IDS[skillId] ?? []).find((id) => HINDI_WORDS.find((word) => word.id === id)?.hi.normalize('NFC') === String(facts.word).normalize('NFC')) ?? null;
  }
  asked.set(key, found);
  return found;
}

// The ids of the words one child has passed by ear. Give it that child's skill states and attempts only.
export function heardWords(states: readonly SkillState[], attempts: readonly Attempt[]): ReadonlySet<string> {
  const heard = new Set<string>();
  for (const state of states) {
    if (state.score < HEARD_SCORE) continue;
    for (const id of EAR_SKILL_WORDS[state.skillId] ?? []) heard.add(id);
  }
  const times = new Map<string, number>();
  for (const attempt of attempts) {
    if (!attempt.correct || attempt.hinted) continue;
    const skill = skillById(attempt.skillId);
    if (!skill || skill.hindi?.track !== 'ear' || attempt.contentVersion !== skill.version) continue;
    const word = wordAsked(attempt.skillId, attempt.level, attempt.seed);
    if (word === null) continue;
    const count = (times.get(word) ?? 0) + 1;
    times.set(word, count);
    if (count >= HEARD_TIMES) heard.add(word);
  }
  return heard;
}
