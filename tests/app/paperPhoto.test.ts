// @vitest-environment node
import { describe, expect, it } from 'vitest';
import type { KnownSheet } from '../../src/app/paperPhoto';
import { READ_LONG_SIDE, readKnown, readSize, retakeWords } from '../../src/app/paperPhoto';
import { drawCircle, drawSheet, hand, makePage, photograph } from '../helpers/paperSynth';

// A photo against the child's printed sheets (the owner's design of Dec 4, 2026): the page picks itself, whatever
// order the photos come in, and a photo that cannot be used says why in words a grown-up can act on.

const layoutOf = (page: number) => makePage(page, ['rows', 'pictures']);
const sheets: KnownSheet[] = [
  { sheetId: 'sheet-a', code: 111, layout: { tag: 5, pages: [1, 2].map((page) => ({ ...layoutOf(page), other: [] })) } },
  { sheetId: 'sheet-b', code: 222, layout: { tag: 9, pages: [{ ...layoutOf(1), other: [] }] } },
];
const photoOf = (sheet: number, page: number, tag: number, draw = true) => {
  const layout = layoutOf(page);
  const drawn = drawSheet(layout, { sheet, page, tag });
  const choice = layout.questions[0]?.choices[2];
  if (draw && choice) drawCircle(drawn, hand(page), choice.box, 3);
  return photograph(drawn);
};

describe('a photo read against the sheets it may be of', () => {
  it('finds its sheet and page by itself, and cuts out what it could not read', () => {
    const second = readKnown(photoOf(111, 2, 5), sheets);
    expect(second).toMatchObject({ kind: 'page', sheetId: 'sheet-a', page: 2 });
    if (second.kind !== 'page') return;
    expect(second.reading.questions.map((each) => each.status)).toEqual(['read', 'blank']);
    expect(second.reading.questions[0]?.picked).toEqual([2]);
    // The blank one is cut out for a grown-up to see; the read one is not.
    expect(Object.keys(second.reading.cuts ?? {})).toEqual(['2']);
    const cut = second.reading.cuts?.['2'];
    expect(cut && cut.width > 300 && cut.height > 100 && cut.data.length === cut.width * cut.height).toBe(true);
    expect(readKnown(photoOf(222, 1, 9), sheets)).toMatchObject({ kind: 'page', sheetId: 'sheet-b', page: 1 });
  });

  it('an earlier print, another family’s sheet and a page the sheet does not have are told apart, and nothing is read', () => {
    expect(readKnown(photoOf(111, 1, 6), sheets)).toEqual({ kind: 'older', sheetId: 'sheet-a' });
    expect(readKnown(photoOf(111, 3, 5), sheets)).toEqual({ kind: 'older', sheetId: 'sheet-a' });
    expect(readKnown(photoOf(333, 1, 5), sheets)).toEqual({ kind: 'unknown' });
    expect(readKnown({ width: 400, height: 300, data: new Uint8Array(120000).fill(200) }, sheets)).toEqual({ kind: 'retake', why: 'noMarks' });
  });

  it('says what is wrong and what to do', () => {
    expect(retakeWords({ kind: 'retake', why: 'corner', corner: 3 })).toBe('The bottom left corner of the page is outside the photo or covered. Take it again with all four corners showing.');
    expect(retakeWords({ kind: 'retake', why: 'blurred' })).toBe('The photo is blurred. Hold still and take it again.');
    expect(retakeWords({ kind: 'retake', why: 'small' })).toMatch(/Move closer/);
    expect(retakeWords({ kind: 'retake', why: 'noMarks' })).toMatch(/whole page/);
    expect(retakeWords({ kind: 'retake', why: 'fewMarks' })).toMatch(/all four corners/);
    expect(retakeWords({ kind: 'retake', why: 'noCode' })).toMatch(/code/);
    expect(retakeWords({ kind: 'older', sheetId: 'x' })).toMatch(/earlier print/);
    expect(retakeWords({ kind: 'unknown' })).toMatch(/not one of/);
  });

  it('a camera photo is read at 2400 on its long side, a small one as it is', () => {
    expect(readSize(4032, 3024)).toEqual({ width: READ_LONG_SIDE, height: 1800 });
    expect(readSize(3024, 4032)).toEqual({ width: 1800, height: READ_LONG_SIDE });
    expect(readSize(1200, 1600)).toEqual({ width: 1200, height: 1600 });
  });
});
