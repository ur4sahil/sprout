import type { ItemType, Level, Say, Visual } from '../../../engine/types';
import type { Skill } from '../../catalogue';
import { hindiRow } from '../../hindiLevels';

// The catalogue rows of the letters track (plan section 22), in ladder order. Level 2 is the first letters
// (set L1 of src/content/data/hindi/decodable.ts): क ब स म प न ल and the long aa sign.

const letter = (value: string): Visual => ({ kind: 'text', value, size: 'l' });
const picture = (emoji: string): Visual => ({ kind: 'emojiGroup', emoji, count: 1, layout: 'row' });

function row(n: number, name: string, speakName: Say, icon: Visual, itemTypes: ItemType[], maxLevel: Level): Skill {
  return { ...hindiRow(2, 'letters', n), name, strand: 'HL', icon, speakName, version: 1, itemTypes, maxLevel, prereqs: [] };
}

export const LETTERS_ROWS: readonly Skill[] = [
  row(1, 'Hear it, find the letter', ['Hear it, find the letter'], letter('क'), ['choice'], 2),
  row(2, 'Letter to picture', ['Letter to picture'], picture('👂'), ['choice'], 2),
  row(3, 'Match letters and pictures', ['Match letters and pictures'], letter('ब'), ['match'], 2),
  row(4, 'Trace the letters', ['Trace the letters'], letter('म'), ['trace'], 2),
  row(5, 'The long aa sign', ['The long aa sign'], letter('का'), ['choice', 'matraBuilder'], 2),
  row(6, 'Read the sound', ['Read the sound'], letter('बा'), ['choice'], 2),
  row(7, 'Build the word', ['Build the word'], picture('🚌'), ['aksharaTiles'], 3),
  row(8, 'Read the word', ['Read the word'], letter('नल'), ['choice'], 2),
  row(9, 'Read the line', ['Read the line'], letter('लाल'), ['choice'], 2),
  row(10, 'Pick the right spelling', ['Pick the right spelling'], letter('काम'), ['choice'], 2),
];

// The ladder the letters track climbs, in order. Tracing sits fourth: the check-in never asks it (a finished
// tracing is always right, so it cannot tell what a child knows).
export const LETTERS_LADDER: readonly string[] = LETTERS_ROWS.map((skill) => skill.id);
