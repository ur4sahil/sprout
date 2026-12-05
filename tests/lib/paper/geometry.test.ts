// @vitest-environment node
import { describe, expect, it } from 'vitest';
import type { Point } from '../../../src/lib/paper/geometry';
import { apply, homography, scaleAt, toPhoto } from '../../../src/lib/paper/geometry';

describe('straightening a page', () => {
  const page: Point[] = [[0, 0], [612, 0], [612, 792], [0, 792]];
  const photo: Point[] = [[210, 95], [1310, 160], [1400, 1850], [80, 1790]];

  it('the fit goes through its four points and back', () => {
    const fit = homography(page, photo);
    const back = homography(photo, page);
    expect(fit).not.toBeNull();
    if (!fit || !back) return;
    page.forEach(([x, y], index) => {
      const [u, v] = apply(fit, x, y);
      expect(u).toBeCloseTo(photo[index]?.[0] ?? 0, 6);
      expect(v).toBeCloseTo(photo[index]?.[1] ?? 0, 6);
    });
    const [u, v] = apply(fit, 300, 500);
    const [x, y] = apply(back, u, v);
    expect(x).toBeCloseTo(300, 6);
    expect(y).toBeCloseTo(500, 6);
  });

  it('more points give the best fit, and points in a line give none', () => {
    const fit = homography([...page, [306, 396]], [...photo, [752, 978]]);
    expect(fit).not.toBeNull();
    expect(homography([[0, 0], [1, 1], [2, 2], [3, 3]], [[0, 0], [1, 1], [2, 2], [3, 3]])).toBeNull();
    expect(homography(page.slice(0, 3), photo.slice(0, 3))).toBeNull();
  });

  it('a nudge moves the page near it and fades with distance', () => {
    const flat = homography(page, photo);
    if (!flat) throw new Error('no fit');
    const map = { flat, nudges: [{ at: [100, 100] as Point, push: [6, -4] as Point }, { at: [500, 700] as Point, push: [0, 0] as Point }] };
    const [u, v] = apply(flat, 100, 100);
    const [nu, nv] = toPhoto(map, 100, 100);
    expect(nu - u).toBeCloseTo(6, 1);
    expect(nv - v).toBeCloseTo(-4, 1);
    const [fu] = apply(flat, 500, 700);
    expect(Math.abs(toPhoto(map, 500, 700)[0] - fu)).toBeLessThan(0.1);
    expect(scaleAt(map, 306, 396)).toBeGreaterThan(1.5);
    expect(scaleAt(map, 306, 396)).toBeLessThan(2.5);
  });
});
