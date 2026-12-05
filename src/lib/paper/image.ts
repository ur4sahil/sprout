// A photo as plain numbers, and the few picture operations reading a worksheet needs (the owner's design of Dec 4,
// 2026: circled answers are read on the phone, in plain TypeScript, with no picture library). Nothing here touches
// the page or a canvas, so it runs in a worker thread and in unit tests alike.

export interface Gray {
  width: number;
  height: number;
  data: Uint8Array; // one byte a pixel, row by row: 0 black, 255 white
}

// The brightness of an RGBA picture (the bytes a canvas gives).
export function grayOf(rgba: Uint8ClampedArray | Uint8Array, width: number, height: number): Gray {
  const data = new Uint8Array(width * height);
  for (let i = 0, p = 0; i < data.length; i += 1, p += 4) data[i] = ((rgba[p] ?? 0) * 77 + (rgba[p + 1] ?? 0) * 150 + (rgba[p + 2] ?? 0) * 29) >> 8;
  return { width, height, data };
}

// The brightness at a point between pixels (the four around it, weighted). Outside the picture: `outside`.
export function sample(gray: Gray, x: number, y: number, outside = 255): number {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  if (x0 < 0 || y0 < 0 || x0 >= gray.width - 1 || y0 >= gray.height - 1) return outside;
  const fx = x - x0;
  const fy = y - y0;
  const at = y0 * gray.width + x0;
  const d = gray.data;
  const top = (d[at] ?? 0) * (1 - fx) + (d[at + 1] ?? 0) * fx;
  const bottom = (d[at + gray.width] ?? 0) * (1 - fx) + (d[at + gray.width + 1] ?? 0) * fx;
  return top * (1 - fy) + bottom * fy;
}

// A table of sums, so the total of any rectangle of pixels takes four look-ups: sums[(y) * (width + 1) + x] is the
// total of every pixel above and left of (x, y).
export function sumTable(gray: Gray): Float64Array {
  const { width, height, data } = gray;
  const stride = width + 1;
  const sums = new Float64Array(stride * (height + 1));
  for (let y = 0; y < height; y += 1) {
    let row = 0;
    for (let x = 0; x < width; x += 1) {
      row += data[y * width + x] ?? 0;
      sums[(y + 1) * stride + x + 1] = (sums[y * stride + x + 1] ?? 0) + row;
    }
  }
  return sums;
}

// A picture made smaller by a whole number, each new pixel the average of the block it stands for.
export function shrink(gray: Gray, by: number): Gray {
  if (by <= 1) return gray;
  const width = Math.floor(gray.width / by);
  const height = Math.floor(gray.height / by);
  const data = new Uint8Array(width * height);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      let total = 0;
      for (let dy = 0; dy < by; dy += 1) {
        const at = (y * by + dy) * gray.width + x * by;
        for (let dx = 0; dx < by; dx += 1) total += gray.data[at + dx] ?? 0;
      }
      data[y * width + x] = Math.round(total / (by * by));
    }
  }
  return { width, height, data };
}
