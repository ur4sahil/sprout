import type { Attempt, SkillState } from '../../../storage/schema';
import { canonical } from '../../../hindi/text';
import { CATALOGUE } from '../../catalogue';
import { HINDI_WORDS } from '../../data/hindi/words';
import { hindiPlace } from '../../hindiLevels';
import { generateQuestion, generatorFor } from '../../registry';

// The words a child has passed by ear (plan section 22, the listening gate): the words.ts ids the letters track
// may then offer for reading. A word is heard when it was the word asked for (facts.word) in at least two right
// answers on an ear-track skill. A child who is past an ear skill without practising every word (placed there by
// the check-in, or with its Skill Score at 80 or more) has heard every word that skill asks.

export const HEARD_AFTER = 2;
const KNOWN_SCORE = 80;
const SAMPLES = 60; // seeds looked at, for each level, to list the words a skill asks

const BY_ID = new Set(HINDI_WORDS.map((word) => word.id));
// A word written in Devanagari names the word in words.ts spelled that way, a noun or describing word before a verb.
const BY_SPELLING = new Map<string, string>();
for (const word of [...HINDI_WORDS.filter((each) => each.kind !== 'verb'), ...HINDI_WORDS.filter((each) => each.kind === 'verb')]) {
  if (!BY_SPELLING.has(canonical(word.hi))) BY_SPELLING.set(canonical(word.hi), word.id);
}

// The words.ts id a question's facts.word names: the id itself, or the word as it is written.
export function wordIdOf(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  return BY_ID.has(value) ? value : (BY_SPELLING.get(canonical(value)) ?? null);
}

const EAR = new Map(CATALOGUE.filter((skill) => hindiPlace(skill)?.track === 'ear').map((skill) => [skill.id, skill]));

const ASKED = new Map<string, readonly string[]>();
// Every word an ear skill asks, found by looking at its questions.
function wordsAsked(skillId: string): readonly string[] {
  const known = ASKED.get(skillId);
  if (known) return known;
  const found = new Set<string>();
  try {
    const top = generatorFor(skillId).maxLevel;
    for (let level = 1; level <= top; level += 1) {
      for (let seed = 1; seed <= SAMPLES; seed += 1) {
        const id = wordIdOf(generateQuestion(skillId, level, seed).facts.word);
        if (id !== null) found.add(id);
      }
    }
  } catch {
    // A skill with no generator asks nothing.
  }
  const list = [...found];
  ASKED.set(skillId, list);
  return list;
}

export function heardWords(states: readonly SkillState[], attempts: readonly Attempt[]): ReadonlySet<string> {
  const heard = new Set<string>();
  const right = new Map<string, number>();
  for (const attempt of attempts) {
    const skill = EAR.get(attempt.skillId);
    if (!skill || !attempt.correct || attempt.contentVersion !== skill.version) continue;
    let id: string | null = null;
    try {
      id = wordIdOf(generateQuestion(attempt.skillId, attempt.level, attempt.seed).facts.word);
    } catch {
      id = null;
    }
    if (id === null) continue;
    const count = (right.get(id) ?? 0) + 1;
    right.set(id, count);
    if (count >= HEARD_AFTER) heard.add(id);
  }
  for (const state of states) {
    if (!EAR.has(state.skillId) || !(state.placedOut || state.score >= KNOWN_SCORE)) continue;
    for (const id of wordsAsked(state.skillId)) heard.add(id);
  }
  return heard;
}
