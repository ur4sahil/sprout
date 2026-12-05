import type { Gray } from './image';
import { sumTable } from './image';

// The dark things in a photo: every pixel clearly darker than what is around it, gathered into blobs of touching
// pixels. The page marks (a small dark square inside a dark frame) and the question number badges are found among
// them.

export interface Blob {
  area: number; // pixels
  x0: number;
  y0: number;
  x1: number; // the last column and row it has a pixel in
  y1: number;
  cx: number; // the middle of its pixels
  cy: number;
}

export interface Scan {
  width: number;
  height: number;
  labels: Int32Array; // for each pixel the number of its blob, or 0 for paper
  blobs: Blob[]; // blobs[label]; blobs[0] is unused
}

// Darker than this share of the brightness around it counts as dark.
const DARK_SHARE = 0.8;

export function scan(gray: Gray): Scan {
  const { width, height, data } = gray;
  const sums = sumTable(gray);
  const stride = width + 1;
  const reach = Math.max(8, Math.round(Math.max(width, height) / 48));
  const labels = new Int32Array(width * height);
  const parent: number[] = [0];
  const find = (label: number): number => {
    let root = label;
    while ((parent[root] ?? root) !== root) root = parent[root] ?? root;
    let walk = label;
    while ((parent[walk] ?? walk) !== root) {
      const next = parent[walk] ?? walk;
      parent[walk] = root;
      walk = next;
    }
    return root;
  };
  for (let y = 0; y < height; y += 1) {
    const top = Math.max(0, y - reach);
    const bottom = Math.min(height, y + reach + 1);
    for (let x = 0; x < width; x += 1) {
      const left = Math.max(0, x - reach);
      const right = Math.min(width, x + reach + 1);
      const total = (sums[bottom * stride + right] ?? 0) - (sums[top * stride + right] ?? 0) - (sums[bottom * stride + left] ?? 0) + (sums[top * stride + left] ?? 0);
      const at = y * width + x;
      if ((data[at] ?? 0) * (bottom - top) * (right - left) >= total * DARK_SHARE) continue;
      // Touching pixels (side by side or corner to corner) share a blob: look at the four already passed.
      const west = x > 0 ? (labels[at - 1] ?? 0) : 0;
      const north = y > 0 ? (labels[at - width] ?? 0) : 0;
      const northWest = x > 0 && y > 0 ? (labels[at - width - 1] ?? 0) : 0;
      const northEast = y > 0 && x < width - 1 ? (labels[at - width + 1] ?? 0) : 0;
      let label = west || north || northWest || northEast;
      if (label === 0) {
        label = parent.length;
        parent.push(label);
      } else {
        const root = find(label);
        for (const other of [north, northWest, northEast]) {
          if (other !== 0) {
            const otherRoot = find(other);
            if (otherRoot !== root) parent[otherRoot] = root;
          }
        }
        label = root;
      }
      labels[at] = label;
    }
  }
  // Second pass: one number a blob, and each blob's measures.
  const renumber = new Int32Array(parent.length);
  const blobs: Blob[] = [{ area: 0, x0: 0, y0: 0, x1: 0, y1: 0, cx: 0, cy: 0 }];
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const at = y * width + x;
      const first = labels[at] ?? 0;
      if (first === 0) continue;
      const root = find(first);
      let label = renumber[root] ?? 0;
      if (label === 0) {
        label = blobs.length;
        renumber[root] = label;
        blobs.push({ area: 0, x0: x, y0: y, x1: x, y1: y, cx: 0, cy: 0 });
      }
      labels[at] = label;
      const blob = blobs[label];
      if (!blob) continue;
      blob.area += 1;
      if (x < blob.x0) blob.x0 = x;
      if (x > blob.x1) blob.x1 = x;
      if (y > blob.y1) blob.y1 = y;
      blob.cx += x;
      blob.cy += y;
    }
  }
  for (const blob of blobs) {
    if (blob.area > 0) {
      blob.cx /= blob.area;
      blob.cy /= blob.area;
    }
  }
  return { width, height, labels, blobs };
}

// A page mark seen in the photo.
export interface SeenMark {
  x: number; // its middle, in photo pixels
  y: number;
  size: number; // the side of its frame, in pixels
  crisp: number; // 1 when the white between the frame and the middle is as white as the paper, 0 when it is washed out
}

const spanX = (blob: Blob): number => blob.x1 - blob.x0 + 1;
const spanY = (blob: Blob): number => blob.y1 - blob.y0 + 1;

// Every page mark in the photo: a solid dark blob (the middle square) sitting in the middle of a hollow dark blob
// about three times its size (the frame), with nothing else touching either.
export function findMarks(found: Scan, gray: Gray): SeenMark[] {
  const marks: SeenMark[] = [];
  const { labels, blobs, width } = found;
  for (let label = 1; label < blobs.length; label += 1) {
    const middle = blobs[label];
    if (!middle || middle.area < 6) continue;
    const mw = spanX(middle);
    const mh = spanY(middle);
    if (mw < 2 || mh < 2 || mw > 80 || mh > 80 || mw > mh * 2 || mh > mw * 2) continue;
    if (middle.area < mw * mh * 0.45) continue;
    // Walk left from the middle: its own pixels, then white, then the frame.
    const row = Math.round(middle.cy);
    let x = Math.round(middle.cx);
    while (x >= 0 && (labels[row * width + x] ?? 0) === label) x -= 1;
    let gap = 0;
    while (x >= 0 && (labels[row * width + x] ?? 0) === 0 && gap <= mw * 2) {
      x -= 1;
      gap += 1;
    }
    if (x < 0 || gap === 0 || gap > mw * 2) continue;
    const frameLabel = labels[row * width + x] ?? 0;
    const frame = blobs[frameLabel];
    if (!frame || frameLabel === label) continue;
    const fw = spanX(frame);
    const fh = spanY(frame);
    if (frame.x0 >= middle.x0 || frame.y0 >= middle.y0 || frame.x1 <= middle.x1 || frame.y1 <= middle.y1) continue;
    if (fw < mw * 1.8 || fw > mw * 5 || fh < mh * 1.8 || fh > mh * 5 || fw > fh * 2 || fh > fw * 2) continue;
    if (Math.abs(frame.cx - middle.cx) > fw * 0.2 || Math.abs(frame.cy - middle.cy) > fh * 0.2) continue;
    const ratio = frame.area / middle.area;
    if (ratio < 1.6 || ratio > 14) continue;
    if (frame.area > fw * fh * 0.85 || frame.area < fw * fh * 0.15) continue;
    // How crisp: along the row and the column through the middle, the lightest pixel of the white ring against the
    // paper outside the frame and the dark of the middle.
    const column = Math.round(middle.cx);
    const dark = gray.data[row * width + column] ?? 0;
    let ring = 0;
    for (let step = 1; step <= fw; step += 1) {
      for (const [px, py] of [
        [column - step, row],
        [column + step, row],
        [column, row - step],
        [column, row + step],
      ] as const) {
        if (px < frame.x0 || px > frame.x1 || py < frame.y0 || py > frame.y1) continue;
        const value = gray.data[py * width + px] ?? 0;
        if ((labels[py * width + px] ?? 0) === 0 && value > ring) ring = value;
      }
    }
    let paper = 0;
    for (const [px, py] of [
      [frame.x0 - Math.ceil(fw / 3), row],
      [frame.x1 + Math.ceil(fw / 3), row],
      [column, frame.y0 - Math.ceil(fh / 3)],
      [column, frame.y1 + Math.ceil(fh / 3)],
    ] as const) {
      if (px >= 0 && px < found.width && py >= 0 && py < found.height) paper = Math.max(paper, gray.data[py * width + px] ?? 0);
    }
    const crisp = paper > dark ? Math.max(0, Math.min(1, (ring - dark) / (paper - dark))) : 0;
    marks.push({ x: (middle.cx + frame.cx) / 2, y: (middle.cy + frame.cy) / 2, size: Math.sqrt(fw * fh), crisp });
  }
  return marks;
}

// The blob nearest a place that is about a given size: a question's number badge, looked for where the flat fit
// says it should be. Null when nothing of that size is within `reach` pixels.
export function findBlobNear(found: Scan, x: number, y: number, wide: number, high: number, reach: number): Blob | null {
  const seen = new Set<number>();
  let best: Blob | null = null;
  let bestFar = Infinity;
  const step = Math.max(1, Math.floor(Math.min(wide, high) / 4));
  for (let py = Math.round(y - reach - high / 2); py <= y + reach + high / 2; py += step) {
    if (py < 0 || py >= found.height) continue;
    for (let px = Math.round(x - reach - wide / 2); px <= x + reach + wide / 2; px += step) {
      if (px < 0 || px >= found.width) continue;
      const label = found.labels[py * found.width + px] ?? 0;
      if (label === 0 || seen.has(label)) continue;
      seen.add(label);
      const blob = found.blobs[label];
      if (!blob) continue;
      const bw = spanX(blob);
      const bh = spanY(blob);
      if (bw < wide * 0.7 || bw > wide * 1.35 || bh < high * 0.7 || bh > high * 1.35) continue;
      if (blob.area < bw * bh * 0.4) continue;
      const far = Math.hypot((blob.x0 + blob.x1) / 2 - x, (blob.y0 + blob.y1) / 2 - y);
      if (far <= reach && far < bestFar) {
        best = blob;
        bestFar = far;
      }
    }
  }
  return best;
}
