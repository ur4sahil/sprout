// @vitest-environment node
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import { fixPage } from '../../src/lib/paper/readPage';
import { layoutTag } from '../../worker/pageCode';
import { openPdf, readPdfBoxes, readPdfLayout } from '../../worker/pdfLayout';
import { marksDrawing, stampPdf } from '../../worker/pdfMarks';
import { sheetBoxes } from '../../worker/sheetPdf';
import { DRAW_SCALE, blankPage, photograph } from '../helpers/paperSynth';
import type { Harness } from './harness';
import { makeHarness } from './harness';

// The page marks drawn onto a finished PDF (the owner's design of Dec 4, 2026). The fixture is the real Chrome PDF of
// tests/worker/pdfLayout.test.ts: three pages of questions and a page of answer key.

const FIXTURE = new Uint8Array(readFileSync('tests/worker/fixtures/sheet-places.pdf'));
const text = (bytes: Uint8Array): string => new TextDecoder('latin1').decode(bytes);

describe('marking a PDF', () => {
  it('adds to the file and changes nothing in it: the same pages, the same places', () => {
    const marked = stampPdf(FIXTURE, 3, 0xdeadbeef, 77);
    expect(marked).not.toBeNull();
    if (!marked) return;
    expect(marked.length).toBeGreaterThan(FIXTURE.length);
    expect(marked.slice(0, FIXTURE.length)).toEqual(FIXTURE);
    expect(readPdfLayout(marked)).toEqual(readPdfLayout(FIXTURE));
    expect(text(marked).endsWith('%%EOF\n')).toBe(true);
  });

  it('draws on the sheet’s pages only, after each page’s own drawing, and leaves the key alone', () => {
    const marked = stampPdf(FIXTURE, 3, 5, 1);
    if (!marked) throw new Error('not marked');
    const before = openPdf(FIXTURE);
    const after = openPdf(marked);
    if (!before || !after) throw new Error('not read');
    after.pages.forEach((page, index) => {
      const was = before.pages[index]?.body ?? '';
      const own = /\/Contents\s+(\d+) 0 R/.exec(was)?.[1];
      if (index < 3) {
        const now = /\/Contents \[(\d+) 0 R (\d+) 0 R (\d+) 0 R\]/.exec(page.body);
        expect(now?.[2]).toBe(own);
        // The page's own drawing is closed off between "q" and "Q": what it set does not reach the marks.
        const opener = text(marked).indexOf(`\n${now?.[1]} 0 obj`);
        expect(text(marked).slice(opener, opener + 60)).toContain('stream\nq\nendstream');
        const drawing = text(marked).indexOf(`\n${now?.[3]} 0 obj`);
        expect(text(marked).slice(drawing, drawing + 60)).toContain('stream\nQ\nq\n0 g\n');
        // Everything else about the page is as it was.
        const from = (body: string): string => body.slice(body.indexOf('<<')).trim();
        expect(from(page.body).replace(/\/Contents \[[^\]]*\]/, '')).toBe(from(was).replace(/\/Contents\s+\d+ 0 R/, ''));
      } else expect(page.body).toBe(was);
    });
  });

  it('can be marked twice, and a file it cannot read is left alone', () => {
    const once = stampPdf(FIXTURE, 3, 1, 1);
    const twice = once && stampPdf(once, 3, 2, 2);
    expect(twice && readPdfLayout(twice)?.pages).toBe(4);
    expect(stampPdf(new TextEncoder().encode('%PDF-1.7 a sheet'), 3, 1, 1)).toBeNull();
    expect(stampPdf(FIXTURE.slice(0, FIXTURE.length - 300), 3, 1, 1)).toBeNull();
    expect(stampPdf(FIXTURE, 0, 1, 1)).toBeNull();
  });

  it('what the Worker draws, the app reads: the drawing, photographed, gives the code back', () => {
    for (const code of [{ sheet: 0xdeadbeef, page: 7, tag: 200 }, { sheet: 3, page: 63, tag: 0 }]) {
      const page = blankPage();
      let light = 1;
      for (const line of marksDrawing(code).split('\n')) {
        if (line === '0 g') light = 0.08;
        else if (line === '1 g') light = 1;
        const rect = /^(-?[\d.]+) (-?[\d.]+) (-?[\d.]+) (-?[\d.]+) re$/.exec(line);
        if (!rect) continue;
        const [x, bottom, wide, high] = [Number(rect[1]), Number(rect[2]), Number(rect[3]), Number(rect[4])];
        // The PDF measures up from the bottom of the page.
        for (let y = Math.round((792 - bottom - high) * DRAW_SCALE); y < Math.round((792 - bottom) * DRAW_SCALE); y += 1) page.light.fill(light, y * page.width + Math.round(x * DRAW_SCALE), y * page.width + Math.round((x + wide) * DRAW_SCALE));
      }
      const fixed = fixPage(photograph(page, { tilt: 0.1, roll: 4, fill: 0.85 }));
      expect(fixed.ok && fixed.fix.code).toEqual(code);
    }
  });
});

describe('the boxes of a PDF', () => {
  const BOXES = new Uint8Array(readFileSync('tests/worker/fixtures/sheet-boxes.pdf'));

  it('every box link comes back with its page and rectangle, in points from the top left', () => {
    const boxes = readPdfBoxes(BOXES);
    expect(boxes).not.toBeNull();
    if (!boxes) return;
    // Six questions of 200 px (150 points), four to a page, from the margin of 0.4 inch (the print engine puts it on
    // a whole pixel, 38 px: 28.5 points).
    expect(boxes.q1).toEqual([1, 28.5, 28.5, 554.4, 150]);
    expect(boxes.q2?.[2]).toBeCloseTo(178.5, 1);
    expect(boxes.q5?.slice(0, 3)).toEqual([2, 28.5, 28.5]);
    // The badge is 30 px square (22.5 points) at the question's top left.
    expect(boxes.q1b?.[3]).toBeCloseTo(22.5, 0);
    expect(boxes.q1b?.[4]).toBeCloseTo(22.5, 0);
    for (const n of [1, 2, 3, 4, 5, 6]) {
      for (const choice of [0, 1, 2]) {
        const whole = boxes[`q${n}o${choice}`];
        const letter = boxes[`q${n}o${choice}l`];
        expect(whole?.[3]).toBeCloseTo(75, 0);
        expect(whole?.[4]).toBeCloseTo(30, 0);
        // The letter is inside its choice.
        expect(letter && whole && letter[1] >= whole[1] - 0.2 && letter[1] + letter[3] <= whole[1] + whole[3] + 0.2).toBe(true);
      }
    }
    // The choices of a question sit side by side, 120 px (90 points) apart.
    expect((boxes.q3o1?.[1] ?? 0) - (boxes.q3o0?.[1] ?? 0)).toBeCloseTo(90, 0);
  });

  it('a box broken over two pages and a hidden one are left out; the places still read', () => {
    const boxes = readPdfBoxes(BOXES) ?? {};
    expect(boxes.q7).toBeUndefined();
    expect(boxes.q8).toBeUndefined();
    expect(readPdfLayout(BOXES)?.places.q7).toBe(2);
    expect(readPdfBoxes(new Uint8Array(4))).toBeNull();
  });

  it('the tag follows the layout: the same boxes the same tag, a moved box another', () => {
    const boxes = readPdfBoxes(BOXES) ?? {};
    const one = sheetBoxes(boxes, 2);
    expect(sheetBoxes({ ...boxes }, 2).tag).toBe(one.tag);
    expect(one.tag).toBe(layoutTag(JSON.stringify(one.boxes)));
    const moved = { ...boxes, q1o0: [1, 31, 51, 75, 30] as [number, number, number, number, number] };
    expect(sheetBoxes(moved, 2).tag).not.toBe(one.tag);
    // Boxes on the key's pages are not the sheet's.
    expect(Object.keys(sheetBoxes(boxes, 1).boxes).some((name) => name.startsWith('q5'))).toBe(false);
  });
});

describe('POST /api/sheet-pdf with a sheet number', () => {
  let h: Harness;
  let cookie: string;
  const sheet = { html: '<main class="page"><article><h1>Sprout worksheet</h1></article></main>', styles: ['/assets/index-abc123.css'], title: 'Sprout worksheet' };
  const pdf = (bytes: Uint8Array): Response => new Response(bytes.slice().buffer, { status: 200, headers: { 'Content-Type': 'application/pdf' } });

  beforeEach(async () => {
    h = makeHarness();
    cookie = await h.signUp();
    h.deps.pdfMaker = async () => pdf(FIXTURE);
  });

  it('marks the PDF kept and answers the boxes and what the page codes say', async () => {
    const reply = await h.call('POST', '/api/sheet-pdf', { ...sheet, mark: { sheet: 46039 } }, { cookie });
    expect(reply.status).toBe(200);
    const body = (await reply.json()) as { id: string; layout: { sheetPages: number; boxes: Record<string, unknown>; mark: { sheet: number; tag: number } } };
    expect(body.layout.mark).toEqual({ sheet: 46039, tag: layoutTag('{}') });
    expect(body.layout.boxes).toEqual({});
    const kept = new Uint8Array(await (await h.call('GET', `/api/sheet-pdf/${body.id}`, undefined, { cookie })).arrayBuffer());
    expect(kept.length).toBeGreaterThan(FIXTURE.length);
    expect(text(kept)).toContain('/Prev ');
  });

  it('without a number nothing is drawn; a number that is not one is refused', async () => {
    const reply = await h.call('POST', '/api/sheet-pdf', sheet, { cookie });
    const body = (await reply.json()) as { id: string; layout: { mark?: unknown; boxes?: unknown } };
    expect(body.layout.mark).toBeUndefined();
    expect(body.layout.boxes).toBeUndefined();
    const kept = new Uint8Array(await (await h.call('GET', `/api/sheet-pdf/${body.id}`, undefined, { cookie })).arrayBuffer());
    expect(kept).toEqual(FIXTURE);
    expect((await h.call('POST', '/api/sheet-pdf', { ...sheet, mark: { sheet: -1 } }, { cookie })).status).toBe(400);
    expect((await h.call('POST', '/api/sheet-pdf', { ...sheet, mark: { sheet: 2 ** 32 } }, { cookie })).status).toBe(400);
  });

  it('a PDF that cannot be marked still goes back, unmarked', async () => {
    // Its pages are not Letter: the marks have no place on them.
    const odd = Uint8Array.from(text(FIXTURE).replace(/\/MediaBox \[0 0 612 792\]/g, '/MediaBox [0 0 595 842]'), (char) => char.charCodeAt(0));
    h.deps.pdfMaker = async () => pdf(odd);
    const reply = await h.call('POST', '/api/sheet-pdf', { ...sheet, mark: { sheet: 9 } }, { cookie });
    expect(reply.status).toBe(200);
    expect(((await reply.json()) as { layout: { mark?: unknown } }).layout.mark).toBeUndefined();
  });
});
