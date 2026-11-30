import type { Skill } from './catalogue';

// Hindi's own levels (plan section 22): 1 to 7, the same ladder for every child whatever the school grade, on two
// tracks. A Hindi skill has grade 'all' (one page, no grade tabs) and says where it sits in `skill.hindi`.
// Ids are H-<level><E|L><n>: 'H-1E2' is level 1, Ear and talk, skill 2; 'H-2L1' is level 2, Letters, skill 1.
// Each level and track is one category, so the Hindi page, the stickers and the certificates group by it.

export type HindiLevel = 1 | 2 | 3 | 4 | 5 | 6 | 7;
export type HindiTrack = 'ear' | 'letters';

export const HINDI_LEVELS: readonly HindiLevel[] = [1, 2, 3, 4, 5, 6, 7];
export const HINDI_LEVEL_NAMES: Record<HindiLevel, string> = {
  1: 'First words',
  2: 'First letters',
  3: 'All consonants',
  4: 'Vowel signs',
  5: 'Sentences',
  6: 'Joined letters',
  7: 'Stories',
};
export const HINDI_TRACKS: readonly HindiTrack[] = ['ear', 'letters'];
export const HINDI_TRACK_NAMES: Record<HindiTrack, string> = { ear: 'Ear and talk', letters: 'Letters' };
const TRACK_LETTER: Record<HindiTrack, 'E' | 'L'> = { ear: 'E', letters: 'L' };

// The ladder each track climbs (content/ladders.ts). The check-in places a child on each one separately.
export const HINDI_LADDERS: Record<HindiTrack, string> = { ear: 'hindi-ear', letters: 'hindi-letters' };

// 'H-1E', the code of a level and track: the start of a skill id, and the sticker for the whole group.
export function hindiGroup(level: HindiLevel, track: HindiTrack): string {
  return `H-${level}${TRACK_LETTER[track]}`;
}

// The category a Hindi row carries: "1E. First words: Ear and talk".
export function hindiCategory(level: HindiLevel, track: HindiTrack): string {
  return `${level}${TRACK_LETTER[track]}. ${HINDI_LEVEL_NAMES[level]}: ${HINDI_TRACK_NAMES[track]}`;
}

// Where a Hindi skill sits, or null for a skill of another subject. The one place that reads `skill.hindi`.
export function hindiPlace(skill: Pick<Skill, 'subject' | 'hindi'>): { level: HindiLevel; track: HindiTrack; levelName: string; trackName: string } | null {
  if (skill.subject !== 'hindi' || !skill.hindi) return null;
  const { level, track } = skill.hindi;
  return { level, track, levelName: HINDI_LEVEL_NAMES[level], trackName: HINDI_TRACK_NAMES[track] };
}

// One Hindi catalogue row's fixed parts, from its level, track and number: id, code, category, grade and ladder.
export function hindiRow(level: HindiLevel, track: HindiTrack, n: number): Pick<Skill, 'id' | 'subject' | 'grade' | 'category' | 'code' | 'ladder' | 'hindi'> {
  return {
    id: `${hindiGroup(level, track)}${n}`,
    subject: 'hindi',
    grade: 'all',
    category: hindiCategory(level, track),
    code: `${level}${TRACK_LETTER[track]}.${n}`,
    ladder: HINDI_LADDERS[track],
    hindi: { level, track },
  };
}
