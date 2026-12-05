import { inflateSync } from 'node:zlib';
import type { Gray } from '../../src/lib/paper/image';

// Reads an 8-bit grey PNG (the photo fixtures of the worksheet reader), with Node's own inflate: no picture library.
export function readGrayPng(bytes: Uint8Array): Gray {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let at = 8;
  let width = 0;
  let height = 0;
  const parts: Uint8Array[] = [];
  while (at < bytes.length) {
    const length = view.getUint32(at);
    const type = String.fromCharCode(...bytes.subarray(at + 4, at + 8));
    const body = bytes.subarray(at + 8, at + 8 + length);
    if (type === 'IHDR') {
      width = view.getUint32(at + 8);
      height = view.getUint32(at + 12);
      if (body[8] !== 8 || body[9] !== 0 || body[12] !== 0) throw new Error('not an 8-bit grey PNG');
    } else if (type === 'IDAT') parts.push(body);
    at += 12 + length;
  }
  const packed = new Uint8Array(parts.reduce((total, part) => total + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    packed.set(part, offset);
    offset += part.length;
  }
  const raw = inflateSync(packed);
  const data = new Uint8Array(width * height);
  for (let y = 0; y < height; y += 1) {
    const filter = raw[y * (width + 1)] ?? 0;
    for (let x = 0; x < width; x += 1) {
      const value = raw[y * (width + 1) + 1 + x] ?? 0;
      const left = x > 0 ? (data[y * width + x - 1] ?? 0) : 0;
      const up = y > 0 ? (data[(y - 1) * width + x] ?? 0) : 0;
      const upLeft = x > 0 && y > 0 ? (data[(y - 1) * width + x - 1] ?? 0) : 0;
      let guess = 0;
      if (filter === 1) guess = left;
      else if (filter === 2) guess = up;
      else if (filter === 3) guess = (left + up) >> 1;
      else if (filter === 4) {
        const p = left + up - upLeft;
        const pa = Math.abs(p - left);
        const pb = Math.abs(p - up);
        const pc = Math.abs(p - upLeft);
        guess = pa <= pb && pa <= pc ? left : pb <= pc ? up : upLeft;
      }
      data[y * width + x] = (value + guess) & 255;
    }
  }
  return { width, height, data };
}
