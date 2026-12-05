import type { PageMap } from './geometry';
import { toPhoto } from './geometry';
import type { Gray } from './image';
import { sample } from './image';
import type { Box } from './layout';

// A piece of the page cut out of the photo and laid flat: the pixels of one question's answer area, at a fixed size
// on the page whatever the photo's own size, so every measure after this is in points.

export const PATCH_SCALE = 2.5; // pixels to a point

export interface Patch {
  x: number; // the page point its top left pixel is at
  y: number;
  width: number;
  height: number;
  scale: number;
  light: Float32Array; // brightness with the lighting taken out: 1 is paper, 0 black
}

// The map is worked out at every eighth pixel and filled in between: it is smooth, and this is most of the work.
const GRID = 8;

export function cutPatch(gray: Gray, map: PageMap, box: Box, scale = PATCH_SCALE): Patch {
  const width = Math.max(2, Math.ceil(box[2] * scale));
  const height = Math.max(2, Math.ceil(box[3] * scale));
  const cols = Math.ceil(width / GRID) + 1;
  const rows = Math.ceil(height / GRID) + 1;
  const gridX = new Float32Array(cols * rows);
  const gridY = new Float32Array(cols * rows);
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      const [u, v] = toPhoto(map, box[0] + (c * GRID + 0.5) / scale, box[1] + (r * GRID + 0.5) / scale);
      gridX[r * cols + c] = u;
      gridY[r * cols + c] = v;
    }
  }
  const raw = new Float32Array(width * height);
  for (let y = 0; y < height; y += 1) {
    const r = Math.floor(y / GRID);
    const fy = (y - r * GRID) / GRID;
    for (let x = 0; x < width; x += 1) {
      const c = Math.floor(x / GRID);
      const fx = (x - c * GRID) / GRID;
      const at = r * cols + c;
      const u = ((gridX[at] ?? 0) * (1 - fx) + (gridX[at + 1] ?? 0) * fx) * (1 - fy) + ((gridX[at + cols] ?? 0) * (1 - fx) + (gridX[at + cols + 1] ?? 0) * fx) * fy;
      const v = ((gridY[at] ?? 0) * (1 - fx) + (gridY[at + 1] ?? 0) * fx) * (1 - fy) + ((gridY[at + cols] ?? 0) * (1 - fx) + (gridY[at + cols + 1] ?? 0) * fx) * fy;
      raw[y * width + x] = sample(gray, u, v, -1);
    }
  }
  return { x: box[0], y: box[1], width, height, scale, light: evenLight(raw, width, height, scale) };
}

// Takes the lighting out (a shadow across the page, a dim room): each pixel is divided by the brightness of the
// paper around it. The paper's brightness is the bright end of each 12-point tile (the brightest tile of the nine
// round it, so a tile lying wholly inside a dark picture still knows its paper), smoothed between tiles. A pixel
// outside the photo is given as paper.
export function evenLight(raw: Float32Array, width: number, height: number, scale: number): Float32Array {
  const tile = Math.max(4, Math.round(12 * scale));
  const cols = Math.ceil(width / tile);
  const rows = Math.ceil(height / tile);
  const bright = new Float32Array(cols * rows);
  const counts = new Uint32Array(256);
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      counts.fill(0);
      let total = 0;
      for (let y = r * tile; y < Math.min(height, (r + 1) * tile); y += 1) {
        for (let x = c * tile; x < Math.min(width, (c + 1) * tile); x += 1) {
          const value = raw[y * width + x] ?? -1;
          if (value < 0) continue;
          counts[Math.min(255, Math.round(value))] = (counts[Math.min(255, Math.round(value))] ?? 0) + 1;
          total += 1;
        }
      }
      // The brightness an eighth of the way down from the brightest pixel: paper, not a glint.
      let seen = 0;
      let level = 0;
      for (let value = 255; value >= 0 && total > 0; value -= 1) {
        seen += counts[value] ?? 0;
        if (seen * 8 >= total) {
          level = value;
          break;
        }
      }
      bright[r * cols + c] = level;
    }
  }
  const widened = new Float32Array(cols * rows);
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      let best = 0;
      for (let dr = -1; dr <= 1; dr += 1) for (let dc = -1; dc <= 1; dc += 1) if (r + dr >= 0 && r + dr < rows && c + dc >= 0 && c + dc < cols) best = Math.max(best, bright[(r + dr) * cols + c + dc] ?? 0);
      // Lean towards the tile's own level, so a real shadow edge is followed and not jumped.
      widened[r * cols + c] = Math.max(bright[r * cols + c] ?? 0, best * 0.9);
    }
  }
  const out = new Float32Array(width * height);
  for (let y = 0; y < height; y += 1) {
    const gy = Math.max(0, Math.min(rows - 1, (y + 0.5) / tile - 0.5));
    const r0 = Math.floor(gy);
    const r1 = Math.min(rows - 1, r0 + 1);
    const fy = gy - r0;
    for (let x = 0; x < width; x += 1) {
      const gx = Math.max(0, Math.min(cols - 1, (x + 0.5) / tile - 0.5));
      const c0 = Math.floor(gx);
      const c1 = Math.min(cols - 1, c0 + 1);
      const fx = gx - c0;
      const paper = ((widened[r0 * cols + c0] ?? 0) * (1 - fx) + (widened[r0 * cols + c1] ?? 0) * fx) * (1 - fy) + ((widened[r1 * cols + c0] ?? 0) * (1 - fx) + (widened[r1 * cols + c1] ?? 0) * fx) * fy;
      const value = raw[y * width + x] ?? -1;
      out[y * width + x] = value < 0 || paper < 1 ? 1 : Math.min(1.2, value / paper);
    }
  }
  return out;
}
