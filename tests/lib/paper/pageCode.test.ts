// @vitest-environment node
import { describe, expect, it } from 'vitest';
import * as app from '../../../src/lib/paper/pageCode';
import * as worker from '../../../worker/pageCode';
import { makeRng } from '../../../src/engine/rng';

// The page code: what the Worker prints and what the app reads are two copies of one set of numbers.

const sureFrom = (code: app.PageCode, copy: number): number[] => {
  const dark = worker.codeModules(code, copy).map((on) => (on ? 200 : 20));
  const sure = app.copySureness(dark, copy);
  if (!sure) throw new Error('no sureness');
  return sure;
};

describe('the page code', () => {
  it('the app’s copy of the marks is the Worker’s', () => {
    expect(app.PAGE).toEqual(worker.PAGE);
    expect(app.MARK_SIZE).toBe(worker.MARK_SIZE);
    expect(app.MARKS).toEqual(worker.MARKS);
    expect(app.CODE).toEqual(worker.CODE);
    expect(app.CODE_AT).toEqual(worker.CODE_AT);
    expect(app.CODE_VERSION).toBe(worker.CODE_VERSION);
    expect(app.MAX_CODE_PAGE).toBe(worker.MAX_CODE_PAGE);
    const rng = makeRng(5);
    for (let n = 0; n < 200; n += 1) {
      const code = { sheet: rng.int(0, 0x7fffffff) * 2 + rng.int(0, 1), page: rng.int(1, 63), tag: rng.int(0, 255) };
      for (const copy of [0, 1]) expect(app.codeModules(code, copy)).toEqual(worker.codeModules(code, copy));
      expect(app.layoutTag(String(code.sheet))).toBe(worker.layoutTag(String(code.sheet)));
    }
  });

  it('the marks sit in the margin, clear of the paper’s edge and of the sheet', () => {
    for (const [x, y] of worker.MARKS) {
      expect(x).toBeGreaterThanOrEqual(14);
      expect(y).toBeGreaterThanOrEqual(14);
      expect(x + worker.MARK_SIZE).toBeLessThanOrEqual(worker.PAGE.width - 14);
      expect(y + worker.MARK_SIZE).toBeLessThanOrEqual(worker.PAGE.height - 14);
      // Inside the 0.4 inch side margins (28.8 points), or the top margin, or the 0.55 inch bottom margin (from 752.4).
      const inSide = x + worker.MARK_SIZE <= 28.8 || x >= worker.PAGE.width - 28.8;
      const inTopOrBottom = y + worker.MARK_SIZE <= 28.8 || y >= 752.4;
      expect(inSide || inTopOrBottom).toBe(true);
    }
    worker.CODE_AT.forEach(([x, y]) => {
      expect(y + worker.CODE.rows * worker.CODE.module <= 28.8 || y >= 752.4).toBe(true);
      expect(x).toBeGreaterThan(28.8);
      expect(x + worker.CODE.cols * worker.CODE.module).toBeLessThan(worker.PAGE.width - 28.8);
    });
    // The second copy keeps clear of "Page N of M" in the middle of the foot.
    expect(worker.CODE_AT[1]?.[0]).toBeGreaterThan(worker.PAGE.width / 2 + 80);
  });

  it('every sheet number, page and tag comes back from either copy', () => {
    const rng = makeRng(11);
    const codes = [{ sheet: 0, page: 1, tag: 0 }, { sheet: 0xffffffff, page: 63, tag: 255 }];
    for (let n = 0; n < 300; n += 1) codes.push({ sheet: rng.int(0, 0x7fffffff) * 2 + rng.int(0, 1), page: rng.int(1, 63), tag: rng.int(0, 255) });
    for (const code of codes) for (const copy of [0, 1]) expect(app.decodeBits(sureFrom(code, copy))).toEqual(code);
  });

  it('a code is never one flat colour, and one copy never reads as the other', () => {
    const code = { sheet: 0, page: 1, tag: 0 };
    for (const copy of [0, 1]) {
      const black = worker.codeModules(code, copy).filter(Boolean).length;
      expect(black).toBeGreaterThan(15);
      expect(black).toBeLessThan(51);
    }
    const asOther = app.copySureness(worker.codeModules({ sheet: 77, page: 4, tag: 3 }, 0).map((on) => (on ? 200 : 20)), 1);
    expect(asOther && app.decodeBits(asOther)).toBeNull();
  });

  it('mends one or two squares read wrong when they were the least sure', () => {
    const rng = makeRng(3);
    for (let n = 0; n < 100; n += 1) {
      const code = { sheet: rng.int(0, 0x7fffffff), page: rng.int(1, 63), tag: rng.int(0, 255) };
      const sure = sureFrom(code, n % 2);
      for (const at of rng.sample([...sure.keys()], 2)) sure[at] = -(sure[at] ?? 0) * 0.1;
      expect(app.decodeBits(sure)).toEqual(code);
    }
  });

  it('does not make a code out of nothing', () => {
    const rng = makeRng(8);
    let passed = 0;
    for (let n = 0; n < 4000; n += 1) {
      const sure = Array.from({ length: 64 }, () => rng.int(-100, 100) / 100 || 0.01);
      if (app.decodeBits(sure)) passed += 1;
    }
    // 22 tries a reading against a 16-bit check and a 2-bit version: about 1 in 12,000 by chance.
    expect(passed).toBeLessThanOrEqual(3);
    expect(app.copySureness(new Array<number>(66).fill(40), 0)).toBeNull();
    expect(app.decodeBits([1, 2, 3])).toBeNull();
  });
});
