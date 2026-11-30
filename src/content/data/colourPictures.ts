import type { ColorName } from './colors';

// Pictures to colour by number (plan section 21, paper-only practice). Each is a few simple shapes in a
// 240 by 240 box. A region is one shape to colour, drawn in order (a later shape sits on top of an earlier
// one), with the colour it is meant to be and the point its number is written at. `details` are lines drawn
// over the top that are not coloured, such as an eye.

export type ColourPictureName = 'house' | 'fish' | 'flower' | 'rocket';

export interface ColourRegion {
  id: string;
  name: string; // for the answer key: "the roof"
  path: string;
  colour: ColorName;
  label: [number, number];
}

export interface ColourPicture {
  name: ColourPictureName;
  title: string;
  regions: readonly ColourRegion[];
  details: readonly string[];
}

export const COLOUR_PICTURE_SIZE = 240;

const circle = (cx: number, cy: number, r: number): string => `M ${cx - r} ${cy} A ${r} ${r} 0 1 0 ${cx + r} ${cy} A ${r} ${r} 0 1 0 ${cx - r} ${cy} Z`;
const ellipse = (cx: number, cy: number, rx: number, ry: number): string => `M ${cx - rx} ${cy} A ${rx} ${ry} 0 1 0 ${cx + rx} ${cy} A ${rx} ${ry} 0 1 0 ${cx - rx} ${cy} Z`;

const PETALS: [number, number][] = [90, 30, 330, 270, 210, 150].map((deg) => {
  const t = (deg * Math.PI) / 180;
  return [Math.round(120 + 40 * Math.cos(t)), Math.round(90 - 40 * Math.sin(t))];
});
const petalLabel = (deg: number): [number, number] => {
  const t = (deg * Math.PI) / 180;
  return [Math.round(120 + 52 * Math.cos(t)), Math.round(94 - 52 * Math.sin(t))];
};

export const COLOUR_PICTURES: Readonly<Record<ColourPictureName, ColourPicture>> = {
  house: {
    name: 'house',
    title: 'A house',
    regions: [
      { id: 'sun', name: 'the sun', path: circle(45, 45, 26), colour: 'yellow', label: [45, 49] },
      { id: 'chimney', name: 'the chimney', path: 'M 160 38 H 186 V 95 H 160 Z', colour: 'orange', label: [173, 58] },
      { id: 'roof', name: 'the roof', path: 'M 25 115 L 120 35 L 215 115 Z', colour: 'red', label: [120, 94] },
      { id: 'wall', name: 'the wall', path: 'M 45 115 H 195 V 222 H 45 Z', colour: 'yellow', label: [75, 202] },
      { id: 'door', name: 'the door', path: 'M 105 160 H 140 V 222 H 105 Z', colour: 'brown', label: [122, 195] },
      { id: 'window-left', name: 'the left window', path: 'M 58 130 H 98 V 166 H 58 Z', colour: 'blue', label: [78, 152] },
      { id: 'window-right', name: 'the right window', path: 'M 148 130 H 188 V 166 H 148 Z', colour: 'blue', label: [168, 152] },
      { id: 'grass', name: 'the grass', path: 'M 5 222 H 235 V 239 H 5 Z', colour: 'green', label: [190, 235] },
    ],
    details: ['M 132 192 L 132 194'],
  },
  fish: {
    name: 'fish',
    title: 'A fish',
    regions: [
      { id: 'tail', name: 'the tail', path: 'M 172 120 L 230 70 L 230 170 Z', colour: 'yellow', label: [212, 124] },
      { id: 'top-fin', name: 'the top fin', path: 'M 78 84 C 92 32 142 32 152 86 Z', colour: 'red', label: [115, 66] },
      { id: 'bottom-fin', name: 'the bottom fin', path: 'M 96 154 C 100 196 140 200 144 152 Z', colour: 'red', label: [120, 180] },
      { id: 'body', name: 'the body', path: ellipse(110, 120, 72, 44), colour: 'orange', label: [80, 142] },
      { id: 'stripe', name: 'the stripe', path: 'M 116 78 C 134 100 134 140 116 162 L 148 158 C 162 135 162 105 148 82 Z', colour: 'blue', label: [140, 124] },
      { id: 'bubble', name: 'the bubble', path: circle(36, 50, 18), colour: 'blue', label: [36, 54] },
      { id: 'weed', name: 'the seaweed', path: 'M 6 238 C -2 205 28 190 16 158 C 58 180 46 214 62 238 Z', colour: 'green', label: [33, 224] },
    ],
    details: [circle(66, 110, 7), circle(64, 22, 9)],
  },
  flower: {
    name: 'flower',
    title: 'A flower',
    regions: [
      { id: 'leaves', name: 'the stem and leaves', path: 'M 113 150 H 127 V 226 H 113 Z M 113 205 C 92 176 60 180 48 192 C 68 214 96 216 113 210 Z M 127 190 C 150 162 182 166 194 178 C 174 200 146 202 127 196 Z', colour: 'green', label: [76, 198] },
      ...PETALS.map(([x, y], i): ColourRegion => {
        const deg = [90, 30, 330, 270, 210, 150][i] ?? 90;
        return { id: `petal-${i + 1}`, name: `petal ${i + 1}`, path: circle(x, y, 28), colour: i % 2 === 0 ? 'pink' : 'purple', label: petalLabel(deg) };
      }),
      { id: 'middle', name: 'the middle', path: circle(120, 90, 26), colour: 'yellow', label: [120, 94] },
      { id: 'pot', name: 'the pot', path: 'M 78 222 H 162 L 150 239 H 90 Z', colour: 'brown', label: [120, 235] },
    ],
    details: [],
  },
  rocket: {
    name: 'rocket',
    title: 'A rocket',
    regions: [
      { id: 'flame', name: 'the flame', path: 'M 98 176 C 98 206 114 226 120 238 C 126 226 142 206 142 176 Z', colour: 'yellow', label: [120, 204] },
      { id: 'fin-left', name: 'the left fin', path: 'M 92 118 L 50 186 L 92 180 Z', colour: 'orange', label: [78, 172] },
      { id: 'fin-right', name: 'the right fin', path: 'M 148 118 L 190 186 L 148 180 Z', colour: 'orange', label: [162, 172] },
      { id: 'body', name: 'the body', path: 'M 92 72 H 148 V 180 H 92 Z', colour: 'blue', label: [120, 160] },
      { id: 'nose', name: 'the nose', path: 'M 92 72 C 95 46 110 26 120 14 C 130 26 145 46 148 72 Z', colour: 'red', label: [120, 56] },
      { id: 'window', name: 'the window', path: circle(120, 108, 18), colour: 'yellow', label: [120, 112] },
      { id: 'star', name: 'the star', path: 'M 205 20 L 212 38 L 231 38 L 216 50 L 222 68 L 205 57 L 188 68 L 194 50 L 179 38 L 198 38 Z', colour: 'purple', label: [205, 52] },
    ],
    details: [],
  },
};

export const COLOUR_PICTURE_NAMES = Object.keys(COLOUR_PICTURES) as ColourPictureName[];
