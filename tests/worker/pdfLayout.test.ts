// @vitest-environment node
import type { BrowserRunPDFOptions } from '@cloudflare/workers-types';
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import { placeOf, readPdfLayout } from '../../worker/pdfLayout';
import { KEY_PAGE, SECOND_PASS, SHEET_PAGE, cleanSheetHtml, pageCountStyle, sheetLayout } from '../../worker/sheetPdf';
import { PDF_FIRST_WAIT_MS } from '../../src/app/sheetPdf';
import type { Harness } from './harness';
import { makeHarness } from './harness';

// Page numbers and where each question landed (the owner's choices of Dec 4, 2026). The fixture is a real PDF made
// by Chrome's print to PDF (the engine Cloudflare's browser runs) from tests/worker/fixtures/sheet-places.html: 12
// questions of 200 px, each with the app's empty place link at its top, four to a page, then the answer key on a
// page of its own, and a place link inside a hidden box.

const FIXTURE = new Uint8Array(readFileSync('tests/worker/fixtures/sheet-places.pdf'));
const PLACES = { q1: 1, q2: 1, q3: 1, q4: 1, q5: 2, q6: 2, q7: 2, q8: 2, q9: 3, q10: 3, q11: 3, q12: 3, key: 4 };

describe('reading the places back from a PDF', () => {
  it('finds every place link on the page it is drawn on, and none from a hidden box', () => {
    expect(readPdfLayout(FIXTURE)).toEqual({ pages: 4, places: PLACES });
  });

  it('the sheet is the pages before the key', () => {
    expect(sheetLayout(readPdfLayout(FIXTURE))).toEqual({ pages: 4, sheetPages: 3, places: PLACES });
    expect(sheetLayout({ pages: 5, places: { q1: 1 } })).toEqual({ pages: 5, sheetPages: 5, places: { q1: 1 } });
    expect(sheetLayout(null)).toBeNull();
  });

  it('anything it does not understand is null, never an error', () => {
    expect(readPdfLayout(new TextEncoder().encode('%PDF-1.7 a sheet'))).toBeNull();
    expect(readPdfLayout(new Uint8Array(0))).toBeNull();
    // The cross-reference table cut off.
    expect(readPdfLayout(FIXTURE.slice(0, FIXTURE.length - 300))).toBeNull();
    // Garbled bytes in the middle of the table.
    const broken = FIXTURE.slice();
    const text = new TextDecoder('latin1').decode(broken);
    const at = text.lastIndexOf('xref');
    for (let i = at + 10; i < at + 60; i += 1) broken[i] = 0x41;
    expect(readPdfLayout(broken)).toBeNull();
  });

  it('a place is only the app’s own link with a plain name', () => {
    expect(placeOf('https://sprout.example/?sheet-place=q12')).toBe('q12');
    expect(placeOf('https://sprout.example/?x=1&sheet-place=key')).toBe('key');
    expect(placeOf('https://sprout.example/?sheet-place=Q%201')).toBeNull();
    expect(placeOf('https://sprout.example/parent')).toBeNull();
  });

  it('the cleaner keeps the place links the app adds', () => {
    const link = '<a href="/?sheet-place=q3" aria-hidden="true" tabindex="-1" style="position:absolute;width:1px;height:1px;overflow:hidden" data-pdf-link="q3"></a>';
    expect(cleanSheetHtml(`<li>${link}3</li>`)).toBe(`<li>${link}3</li>`);
  });
});

describe('Page N of M on the PDF', () => {
  let h: Harness;
  let cookie: string;
  let asked: BrowserRunPDFOptions[];
  let answers: Response[];
  const sheet = { html: '<main class="page"><article><h1>Sprout worksheet</h1></article></main>', styles: ['/assets/index-abc123.css'], title: 'Sprout worksheet' };
  const htmlOf = (options: BrowserRunPDFOptions | undefined): string => (options && 'html' in options ? options.html : '');
  const pdf = (bytes: Uint8Array): Response => new Response(bytes.slice().buffer, { status: 200, headers: { 'Content-Type': 'application/pdf' } });

  beforeEach(async () => {
    h = makeHarness();
    cookie = await h.signUp();
    asked = [];
    answers = [];
    h.deps.pdfMaker = async (options) => {
      asked.push(options);
      return answers.shift() ?? pdf(FIXTURE);
    };
  });

  it('with a key after the sheet, makes it again with the sheet’s own page count, and answers the layout', async () => {
    const reply = await h.call('POST', '/api/sheet-pdf', sheet, { cookie });
    expect(reply.status).toBe(200);
    const body = (await reply.json()) as { layout: unknown };
    expect(body.layout).toEqual({ pages: 4, sheetPages: 3, places: PLACES });
    expect(asked).toHaveLength(2);
    expect(htmlOf(asked[0])).not.toContain('@page');
    expect(htmlOf(asked[1])).toContain(`<style>${pageCountStyle(3)}</style>`);
    expect(pageCountStyle(3)).toBe(`@page ${SHEET_PAGE} { @bottom-center { content: "Page " counter(page) " of 3"; } }`);
  });

  it('the second PDF busy: the first is kept, with the layout', async () => {
    answers = [pdf(FIXTURE), new Response('{}', { status: 429, headers: { 'Content-Type': 'application/json' } })];
    const reply = await h.call('POST', '/api/sheet-pdf', sheet, { cookie });
    expect(reply.status).toBe(200);
    expect(((await reply.json()) as { layout: unknown }).layout).toMatchObject({ sheetPages: 3 });
    expect(asked).toHaveLength(2);
  });

  // The app gives up on its first ask after PDF_FIRST_WAIT_MS and asks again: the second render must never make a
  // normal request run that long, and a slow one must not start a second render (a retry then stays at 3 renders).
  it('the second render keeps inside the app’s first wait', () => {
    expect(SECOND_PASS.startBeforeMs).toBeLessThan(SECOND_PASS.replyByMs);
    expect(SECOND_PASS.replyByMs).toBeLessThanOrEqual(PDF_FIRST_WAIT_MS - 4000);
  });

  it('a slow first render starts no second one: the first PDF goes back at once', async () => {
    h.deps.pdfBudget = { startBeforeMs: 40, replyByMs: 400 };
    h.deps.pdfMaker = async (options) => {
      asked.push(options);
      await new Promise((wait) => setTimeout(wait, 80));
      return pdf(FIXTURE);
    };
    const reply = await h.call('POST', '/api/sheet-pdf', sheet, { cookie });
    expect(reply.status).toBe(200);
    expect(((await reply.json()) as { layout: unknown }).layout).toMatchObject({ sheetPages: 3, pages: 4 });
    expect(asked).toHaveLength(1);
  });

  it('a second render that runs past the budget is not waited for: the first PDF goes back by the deadline', async () => {
    h.deps.pdfBudget = { startBeforeMs: 200, replyByMs: 150 };
    let calls = 0;
    h.deps.pdfMaker = async (options) => {
      asked.push(options);
      calls += 1;
      if (calls === 2) await new Promise((wait) => setTimeout(wait, 2000));
      return pdf(FIXTURE);
    };
    const started = Date.now();
    const reply = await h.call('POST', '/api/sheet-pdf', sheet, { cookie });
    expect(Date.now() - started).toBeLessThan(1500);
    expect(reply.status).toBe(200);
    expect(asked).toHaveLength(2);
    const { id } = (await reply.json()) as { id: string };
    // The first PDF is the one kept.
    expect((await h.call('GET', `/api/sheet-pdf/${id}`, undefined, { cookie })).status).toBe(200);
  });

  it('no key, or a PDF it cannot read: made once, the layout null when unread', async () => {
    h.deps.pdfMaker = async (options) => {
      asked.push(options);
      return pdf(new TextEncoder().encode('%PDF-1.7 a sheet'));
    };
    const reply = await h.call('POST', '/api/sheet-pdf', sheet, { cookie });
    expect(((await reply.json()) as { layout: unknown }).layout).toBeNull();
    expect(asked).toHaveLength(1);
  });

  it('the app’s stylesheet names the pages the server writes to, and puts the words at the foot', () => {
    const css = readFileSync('src/screens/parent/Worksheet.module.css', 'utf8');
    expect(css).toContain(`@page ${SHEET_PAGE} {`);
    expect(css).toContain(`@page ${KEY_PAGE} {`);
    expect(css).toMatch(/@page sheet-page \{[^]*?@bottom-center \{[^}]*content: 'Page ' counter\(page\) ' of ' counter\(pages\);/);
    expect(css).toMatch(/@page answer-key-page \{[^]*?@bottom-center \{[^}]*content: 'Answer key';/);
    expect(css).toMatch(/\.sheet \{[^}]*page: sheet-page;/);
    expect(css).toMatch(/\.sheet\.key \{[^}]*page: answer-key-page;/);
  });
});
