import { skillById } from '../content/catalogue';
import { HINDI_PHRASES } from '../content/data/hindi/phrases';
import type { HindiPhrase } from '../content/data/hindi/phrases';
import { HINDI_WORDS } from '../content/data/hindi/words';
import type { HindiLevel, HindiWord } from '../content/data/hindi/words';
import { hindiPlace } from '../content/hindiLevels';
import { generateQuestion } from '../content/registry';
import { canonical, hasHindi } from '../hindi/text';
import type { Attempt, SkillState } from '../storage/schema';

// Speaking Hindi (plan section 22): which words "Say it with Mithu" offers, and the day's "say this to someone"
// phrase. Pure rules; nothing here is scored or saved.

export const SAY_IT_COUNT = 5;

// A word to say: the Hindi and its picture (null when no picture shows it).
export interface SayItWord {
  hi: string;
  emoji: string | null;
}

// The day as a whole number, the same for the whole local day ("2026-11-30").
export function dayNumber(day: string): number {
  const [year, month, date] = day.split('-').map(Number);
  return Math.floor(Date.UTC(year ?? 1970, (month ?? 1) - 1, date ?? 1) / 86_400_000);
}

// The child's Hindi level: the highest level of a Hindi skill they have answered or been placed past, 1 before any.
export function hindiLevelOf(states: readonly Pick<SkillState, 'skillId' | 'attempts' | 'placedOut'>[]): number {
  let level = 1;
  for (const state of states) {
    if (state.attempts === 0 && !state.placedOut) continue;
    const skill = skillById(state.skillId);
    const place = skill ? hindiPlace(skill) : null;
    if (place) level = Math.max(level, place.level);
  }
  return level;
}

const TOP_PHRASE_LEVEL = 5; // phrases.ts stops at level 5: a child above it keeps its phrases

// Today's phrase: one of the child's level, the same all day, the next one tomorrow.
export function phraseOfDay(level: number, day: string): HindiPhrase {
  const wanted = Math.min(TOP_PHRASE_LEVEL, Math.max(1, Math.floor(level))) as HindiLevel;
  const pool = HINDI_PHRASES.filter((phrase) => phrase.level === wanted);
  const found = pool[((dayNumber(day) % pool.length) + pool.length) % pool.length] ?? HINDI_PHRASES[0];
  if (!found) throw new Error('There are no Hindi phrases');
  return found;
}

// The phrase as this child says it: a girl's words where they differ, when the child is known to be a girl.
// A child's record holds no gender today, so every caller passes false and the plain form is shown.
export function phraseWords(phrase: HindiPhrase, girl: boolean): { hi: string; say: string } {
  return girl && phrase.girl ? phrase.girl : { hi: phrase.hi, say: phrase.say };
}

const BY_ID: ReadonlyMap<string, HindiWord> = new Map(HINDI_WORDS.map((word) => [word.id, word]));
const BY_SPELLING: ReadonlyMap<string, HindiWord> = new Map(HINDI_WORDS.map((word) => [canonical(word.hi), word]));

// The words to say with Mithu: the ones the child heard most lately (newest first, each once), then level 1
// words with pictures to make up the count, starting somewhere new each day. A word with no picture is said too:
// it is shown as its letters alone.
export function sayItWords(heard: readonly string[], day: string, count: number = SAY_IT_COUNT): SayItWord[] {
  const picked = new Map<string, SayItWord>();
  for (const word of heard) {
    if (picked.size >= count) break;
    const spelling = canonical(word.trim());
    if (spelling === '' || picked.has(spelling)) continue;
    picked.set(spelling, { hi: word.trim(), emoji: BY_SPELLING.get(spelling)?.emoji ?? null });
  }
  const pool = HINDI_WORDS.filter((word) => word.level === 1 && word.emoji !== null);
  const start = pool.length > 0 ? dayNumber(day) % pool.length : 0;
  for (let i = 0; i < pool.length && picked.size < count; i += 1) {
    const word = pool[(start + i) % pool.length];
    if (word && !picked.has(canonical(word.hi))) picked.set(canonical(word.hi), { hi: word.hi, emoji: word.emoji });
  }
  return [...picked.values()];
}

// The words a child heard in their recent Hindi answers, newest first: each answer's question is made again from
// its skill, level and seed, and the word it asked for taken. A question names that word by its id in words.ts
// (`facts.wordId`; the letters track by `facts.word`) or as it is written: an id is turned into its Hindi, and anything
// that is not Hindi is left out, so an id ("namak") is never shown or said. An answer whose skill has changed since, or
// whose question names no single word, gives nothing.
export function heardWords(attempts: readonly Attempt[]): string[] {
  const words: string[] = [];
  for (const attempt of [...attempts].sort((a, b) => b.createdAt.localeCompare(a.createdAt))) {
    const skill = skillById(attempt.skillId);
    if (!skill || skill.subject !== 'hindi' || skill.version !== attempt.contentVersion) continue;
    try {
      const { word, wordId } = generateQuestion(attempt.skillId, attempt.level, attempt.seed).facts;
      const named = typeof word === 'string' ? word : wordId;
      if (typeof named !== 'string') continue;
      const hi = hasHindi(named) ? named : BY_ID.get(named)?.hi;
      if (hi) words.push(hi);
    } catch {
      // A question that can no longer be made gives no word.
    }
  }
  return words;
}
