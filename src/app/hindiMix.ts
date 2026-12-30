import { skillById } from '../content/catalogue';
import { HINDI_LADDERS, hindiPlace } from '../content/hindiLevels';
import { ladderById } from '../content/ladders';
import { allGenerators } from '../content/registry';
import type { Offered } from '../engine/grades';
import { isPlacedPast } from '../engine/fastTrack';
import { offeredToChild } from '../engine/grades';
import type { SkillState } from '../storage/schema';

// Hindi practice is a mix (the owner's choice, Dec 5, 2026; plan section 22): instead of one Hindi skill a day (all
// animals one day), today's plan holds 2 or 3 Hindi skills in progress together, their 10 questions shared out (4, 3
// and 3; 5 and 5; or all 10 with one) and asked in one run, interleaved so the same skill does not come twice running
// where another can come between. Each skill keeps its own Skill Score and is mastered on its own; when one is mastered,
// the next skill of the Hindi ladders joins, and a new one joins gradually: at most one new Hindi lesson a day, and a
// skill joins the mix the day after its lesson (on its lesson day it is the plan's "New Hindi skill" part).
// This file holds the pure rules; todaysPlan.ts keeps the day's choice and the run's screen asks the questions.

export const HINDI_MIX_MOST = 3; // skills in progress together
export const HINDI_MIX_QUESTIONS = 10; // the Hindi practice part's answers, shared between them
export const NEW_HINDI_TITLE = 'New Hindi skill'; // the plan part of a new Hindi skill's lesson day

const HINDI_LADDER_IDS: readonly string[] = [HINDI_LADDERS.ear, HINDI_LADDERS.letters];

// The order Hindi skills are taken in: the lower level first, the ear track before the letters track on a level (the
// ear track stays ahead, plan section 22), then the place on its ladder.
function rank(skillId: string): [number, number, number] {
  const skill = skillById(skillId);
  const place = skill ? hindiPlace(skill) : null;
  if (!skill || !place) return [99, 9, 999];
  const ladder = ladderById(HINDI_LADDERS[place.track]);
  return [place.level, place.track === 'ear' ? 0 : 1, ladder ? ladder.skillIds.indexOf(skillId) : 999];
}
export function byHindiOrder(a: string, b: string): number {
  const [x, y] = [rank(a), rank(b)];
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2] || a.localeCompare(b);
}

// A Hindi skill this child can be asked: Hindi, real, not retired, offered (Hindi on), with a generator.
export function askableHindi(skillId: string, who: Offered): boolean {
  const skill = skillById(skillId);
  return !!skill && skill.subject === 'hindi' && !skill.retired && offeredToChild(skill, who) && allGenerators().some((generator) => generator.skillId === skill.id);
}

// In progress: started, not mastered (a score under 100) and not placed past.
const going = (state: SkillState | undefined): boolean => !!state && state.attempts > 0 && state.score < 100 && !isPlacedPast(state);

// The Hindi skills in progress, in Hindi order, leaving out `notYet` (today's new Hindi skill: it joins tomorrow).
// `first` puts a grown-up's choice first (a skill plan, a trouble spot), in the order given.
export function hindiInProgress(states: readonly SkillState[], who: Offered, notYet: ReadonlySet<string> = new Set(), first: readonly string[] = []): string[] {
  const ids = states.filter((state) => going(state) && !notYet.has(state.skillId) && askableHindi(state.skillId, who)).map((state) => state.skillId);
  const chosen = first.filter((id) => ids.includes(id));
  return [...new Set([...chosen, ...ids.filter((id) => !chosen.includes(id)).sort(byHindiOrder)])];
}

// The next Hindi skill to start: on each Hindi ladder, the first skill not mastered, not placed past and not started
// (the skills before it are done or in progress); of those, the lowest level, a track not yet in `mix` first, then the
// ear track. A grown-up's plan may name one first (`first`, skills not started yet). Null when there is none.
export function nextHindiSkill(states: readonly SkillState[], who: Offered, mix: readonly string[] = [], first: readonly string[] = [], leaveOut: ReadonlySet<string> = new Set()): string | null {
  const stateOf = new Map(states.map((state) => [state.skillId, state]));
  const fresh = (id: string): boolean => {
    const state = stateOf.get(id);
    return (state?.attempts ?? 0) === 0 && !state?.placedOut && (state?.masteredAt ?? null) === null && (state?.score ?? 0) < 100 && !leaveOut.has(id) && askableHindi(id, who);
  };
  const planned = first.find(fresh);
  if (planned) return planned;
  const candidates: string[] = [];
  for (const ladderId of HINDI_LADDER_IDS) {
    const found = ladderById(ladderId)?.skillIds.find(fresh);
    if (found) candidates.push(found);
  }
  const trackOf = (id: string): string | undefined => skillById(id)?.hindi?.track;
  const tracksIn = new Set(mix.map(trackOf));
  const levelOf = (id: string): number => rank(id)[0];
  const lowest = Math.min(...candidates.map(levelOf));
  const atLowest = candidates.filter((id) => levelOf(id) === lowest);
  return atLowest.find((id) => !tracksIn.has(trackOf(id))) ?? atLowest.sort(byHindiOrder)[0] ?? null;
}

// The part's 10 questions shared out: the first skills take any left over (4, 3, 3).
export function mixShares(count: number, total: number = HINDI_MIX_QUESTIONS): number[] {
  if (count <= 0) return [];
  return Array.from({ length: count }, (_, i) => Math.floor(total / count) + (i < total % count ? 1 : 0));
}

// One run's order: `left` turns for each skill, dealt so no skill comes twice running while another has turns left
// (the one with the most left goes next, the earlier in the list on a tie). `after` is the skill asked just before.
export function interleave(left: readonly { skillId: string; turns: number }[], after: string | null = null): string[] {
  const rest = left.map((each) => ({ ...each }));
  const order: string[] = [];
  let last = after;
  for (;;) {
    const open = rest.filter((each) => each.turns > 0);
    if (open.length === 0) return order;
    const best = (pool: typeof open) => pool.reduce((a, b) => (b.turns > a.turns ? b : a));
    const others = open.filter((each) => each.skillId !== last);
    const pick = best(others.length > 0 ? others : open);
    pick.turns -= 1;
    order.push(pick.skillId);
    last = pick.skillId;
  }
}

export interface MixShare {
  skillId: string;
  share: number; // its share of the part's 10
  answered: number; // its practice answers today, outside a Mixed bag
}

// What one run still asks: each skill what is left of its share; when answers elsewhere left the shares short of the
// part's remaining questions (a skill practised on its own past its share), the rest goes round the skills in turn,
// so the run still asks what the part needs. `open` says whether a skill can still be asked (not mastered).
export function runTurns(mix: readonly MixShare[], open: (skillId: string) => boolean = () => true): { skillId: string; turns: number }[] {
  const answered = mix.reduce((sum, each) => sum + each.answered, 0);
  const wanted = Math.max(HINDI_MIX_QUESTIONS - answered, 0);
  const asked = mix.filter((each) => open(each.skillId));
  const turns = asked.map((each) => ({ skillId: each.skillId, turns: Math.max(each.share - each.answered, 0) }));
  let short = wanted - turns.reduce((sum, each) => sum + each.turns, 0);
  for (let i = 0; short > 0 && turns.length > 0; i += 1) {
    const each = turns[i % turns.length] as { skillId: string; turns: number };
    each.turns += 1;
    short -= 1;
  }
  // Never more than the part still needs (a share answered past by another skill's extra answers).
  let over = turns.reduce((sum, each) => sum + each.turns, 0) - wanted;
  for (let i = turns.length - 1; over > 0 && i >= 0; i -= 1) {
    const each = turns[i] as { skillId: string; turns: number };
    const cut = Math.min(each.turns, over);
    each.turns -= cut;
    over -= cut;
  }
  return turns;
}

// Hindi words and names for grown-ups and the cards: "Find the animal, Find the colour and Find the food".
export function namesOf(skillIds: readonly string[]): string {
  const names = skillIds.map((id) => skillById(id)?.name ?? id);
  return names.length <= 1 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names.at(-1) as string}`;
}

export function isHindiSkill(skillId: string): boolean {
  return skillById(skillId)?.subject === 'hindi';
}
