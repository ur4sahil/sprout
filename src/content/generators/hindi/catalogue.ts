import type { Skill } from '../../catalogue';
import { hindiRow } from '../../hindiLevels';
import { EAR1_ROWS, EAR2_ROWS } from './earRows';
import { LETTERS_ROWS } from './lettersRows';

// Hindi's catalogue rows (plan section 22), in level and track order. Each row's id, code, category, grade and
// ladder come from its level, track and number (hindiRow).
export const HINDI_ROWS: readonly Skill[] = [
  {
    ...hindiRow(1, 'ear', 1),
    name: 'Find the animal',
    strand: 'HE',
    icon: { kind: 'emojiGroup', emoji: '🐱', count: 1, layout: 'row' },
    speakName: ['Find the animal'],
    version: 1,
    itemTypes: ['choice'],
    maxLevel: 2,
    prereqs: [],
  },
  {
    ...hindiRow(1, 'ear', 2),
    name: 'Find the colour',
    strand: 'HE',
    icon: { kind: 'shape', shape: 'circle', color: 'red', size: 'm', rotation: 0 },
    speakName: ['Find the colour'],
    version: 1,
    itemTypes: ['choice'],
    maxLevel: 2,
    prereqs: [],
  },
  {
    ...hindiRow(1, 'ear', 3),
    name: 'Find the food',
    strand: 'HE',
    icon: { kind: 'emojiGroup', emoji: '🥭', count: 1, layout: 'row' },
    speakName: ['Find the food'],
    version: 1,
    itemTypes: ['choice'],
    maxLevel: 2,
    prereqs: [],
  },
  // The rest of the ear track, levels 1 and 2 (earRows.ts).
  ...EAR1_ROWS,
  ...EAR2_ROWS,
  // The letters track, level 2 (lettersRows.ts).
  ...LETTERS_ROWS,
];
