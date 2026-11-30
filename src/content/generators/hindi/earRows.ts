import type { Skill } from '../../catalogue';
import type { HindiLevel } from '../../hindiLevels';
import { hindiRow } from '../../hindiLevels';
import type { Level, Visual } from '../../../engine/types';

// The catalogue rows of the ear track after its three first skills (plan section 22): H-1E4 to H-1E15 and H-2E1 to
// H-2E11. Every one is a `choice` heard and answered by a picture. The generators are in ear1.ts and ear2.ts.

const art = (emoji: string, count = 1): Visual => ({ kind: 'emojiGroup', emoji, count, layout: 'row' });
const swatch = (shape: 'circle' | 'square', color: string): Visual => ({ kind: 'shape', shape, color, size: 'm', rotation: 0 });

function earRow(level: HindiLevel, n: number, name: string, icon: Visual, maxLevel: Level, spoken = name): Skill {
  return { ...hindiRow(level, 'ear', n), name, strand: 'HE', icon, speakName: [spoken], version: 1, itemTypes: ['choice'], maxLevel, prereqs: [] };
}

export const EAR1_ROWS: readonly Skill[] = [
  earRow(1, 4, 'More animals', art('🐻'), 2),
  earRow(1, 5, 'Fruit and food', art('🍇'), 2),
  earRow(1, 6, 'Parts of the body', art('👃'), 3),
  earRow(1, 7, 'Things around us', art('🌳'), 2),
  earRow(1, 8, 'People', art('👧'), 2),
  earRow(1, 9, 'Action words', art('🏃'), 2),
  earRow(1, 10, 'Do what you hear', art('👏'), 2),
  earRow(1, 11, 'Big, small and feelings', art('😀'), 3),
  earRow(1, 12, 'Numbers one to ten', art('⭐', 3), 2),
  earRow(1, 13, 'Yes or no', art('✅'), 2),
  earRow(1, 14, 'Which one is not?', art('🦚'), 2, 'Which one is not'),
  earRow(1, 15, 'First words, all together', art('🌙'), 2),
];

export const EAR2_ROWS: readonly Skill[] = [
  earRow(2, 1, 'I want', art('💧'), 3),
  earRow(2, 2, 'I like', art('🍬'), 3),
  earRow(2, 3, 'Things at home', art('🚪'), 3),
  earRow(2, 4, 'Mine and yours', art('📖'), 2),
  earRow(2, 5, 'Clothes and outdoors', art('👟'), 2),
  earRow(2, 6, 'What colour is it?', swatch('circle', 'green'), 2, 'What colour is it'),
  earRow(2, 7, 'More animals to meet', art('🐸'), 2),
  earRow(2, 8, 'In the kitchen', art('🍋'), 2),
  earRow(2, 9, 'Who, what, where', art('🪑'), 3),
  earRow(2, 10, 'Same or different?', swatch('square', 'orange'), 2, 'Same or different'),
  earRow(2, 11, 'Listen to a story', art('🫓'), 2),
];

// The ear track's ladder, in the order the skills are taught: the three first skills, then these.
export const HINDI_EAR_LADDER: readonly string[] = ['H-1E1', 'H-1E2', 'H-1E3', ...EAR1_ROWS.map((row) => row.id), ...EAR2_ROWS.map((row) => row.id)];
