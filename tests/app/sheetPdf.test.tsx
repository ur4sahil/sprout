import { fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PdfError, problemOf, sheetForPdf, sheetPdfApi } from '../../src/app/sheetPdf';
import { recentErrors } from '../../src/lib/errorLog';
import { standInPdf } from '../helpers/sheetPdf';
import { openApp, setUp } from './practiceHelpers';

// Worksheet PDFs on the device (plan section 21): what the app sends, how it reads the server's answer, and Print on
// a paper practice sheet, with the share sheet where the device has one.

afterEach(() => {
  document.head.querySelectorAll('link[data-test]').forEach((link) => link.remove());
  delete (navigator as { share?: unknown }).share;
  delete (navigator as { canShare?: unknown }).canShare;
});

function addLink(href: string, rel = 'stylesheet'): void {
  const link = document.createElement('link');
  link.rel = rel;
  link.href = href;
  link.dataset.test = '';
  document.head.append(link);
}

describe('the sheet sent for a PDF', () => {
  it('is the page without its buttons, with the app’s own built stylesheets only', () => {
    const main = document.createElement('main');
    main.setAttribute('data-print-key', 'off');
    main.innerHTML = '<div data-print-controls=""><button>Print</button></div><article aria-label="Worksheet">1 + 1</article>';
    document.body.append(main);
    addLink('/assets/index-abc.css');
    addLink(`${window.location.origin}/assets/lessons-def.css`);
    addLink('/assets/index-abc.css');
    addLink('https://elsewhere.example/assets/x.css');
    addLink('/manifest.webmanifest', 'manifest');
    addLink('/src/styles/tokens.css');
    const sheet = sheetForPdf(main, 'Sprout worksheet');
    expect(sheet.styles).toEqual(['/assets/index-abc.css', '/assets/lessons-def.css']);
    expect(sheet.html).toBe('<main data-print-key="off"><article aria-label="Worksheet">1 + 1</article></main>');
    expect(sheet.title).toBe('Sprout worksheet');
    // The page on screen keeps its buttons.
    expect(main.querySelector('[data-print-controls]')).not.toBeNull();
    main.remove();
  });
});

describe('the call to the server', () => {
  it('reads each answer as the grown-up should hear it', () => {
    expect(problemOf(401)).toBe('signedOut');
    expect(problemOf(429)).toBe('busy');
    expect(problemOf(503)).toBe('unavailable');
    expect(problemOf(404)).toBe('unavailable');
    expect(problemOf(502)).toBe('failed');
    expect(problemOf(413)).toBe('failed');
  });

  const sheet = { html: '<main></main>', styles: [], title: 'Sprout worksheet' };
  const problem = async (work: Promise<unknown>): Promise<string> => {
    try {
      await work;
      return 'none';
    } catch (error) {
      return error instanceof PdfError ? error.problem : 'other';
    }
  };

  it('posts the sheet as JSON and gives the PDF’s address', async () => {
    const calls: { url: string; init: RequestInit | undefined }[] = [];
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      calls.push({ url, init });
      return new Response(JSON.stringify({ id: 'a'.repeat(32), url: `/api/sheet-pdf/${'a'.repeat(32)}` }), { status: 200 });
    });
    expect(await sheetPdfApi().make(sheet)).toBe(`/api/sheet-pdf/${'a'.repeat(32)}`);
    expect(calls[0]?.url).toBe('/api/sheet-pdf');
    expect(calls[0]?.init?.method).toBe('POST');
    expect(new Headers(calls[0]?.init?.headers).get('Content-Type')).toBe('application/json');
    expect(JSON.parse(String(calls[0]?.init?.body))).toEqual(sheet);
  });

  it('says offline, busy, unavailable or failed', async () => {
    vi.stubGlobal('fetch', async () => {
      throw new TypeError('no network');
    });
    expect(await problem(sheetPdfApi().make(sheet))).toBe('offline');
    vi.stubGlobal('fetch', async () => new Response('{}', { status: 429 }));
    expect(await problem(sheetPdfApi().make(sheet))).toBe('busy');
    vi.stubGlobal('fetch', async () => new Response('{}', { status: 503 }));
    expect(await problem(sheetPdfApi().make(sheet))).toBe('unavailable');
    // An answer that is not the server's own PDF address is never opened.
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ url: 'https://elsewhere.example/x.pdf' }), { status: 200 }));
    expect(await problem(sheetPdfApi().make(sheet))).toBe('failed');
  });

  it('does not try when the device knows it is offline', async () => {
    let asked = 0;
    vi.stubGlobal('fetch', async () => {
      asked += 1;
      return new Response('{}', { status: 200 });
    });
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    expect(await problem(sheetPdfApi().make(sheet))).toBe('offline');
    expect(asked).toBe(0);
    vi.restoreAllMocks();
  });
});

describe('Print on a paper practice sheet', () => {
  it('makes the PDF and opens it; where the device shares files, the share sheet takes the PDF in its own tap', async () => {
    await setUp('K');
    const shared: ShareData[] = [];
    Object.assign(navigator, {
      canShare: (data: ShareData) => (data.files ?? []).length > 0,
      share: (data: ShareData) => {
        shared.push(data);
        return Promise.resolve();
      },
    });
    const pdf = standInPdf(`/api/sheet-pdf/${'d'.repeat(32)}`);
    openApp('/parent/practice-sheet?child=kid-1&kind=traceLetters&items=a&seed=5');
    await screen.findByRole('article', { name: 'Practice sheet' });
    fireEvent.click(screen.getByRole('button', { name: /^Print$/ }));
    expect(await screen.findByRole('link', { name: /Open PDF/ })).toBeTruthy();
    expect(pdf.sent[0]?.html).toContain('aria-label="Practice sheet"');
    fireEvent.click(await screen.findByRole('button', { name: 'Share or print' }));
    // In the tap itself: nothing awaited first.
    expect(shared).toHaveLength(1);
    expect(shared[0]?.files?.[0]?.type).toBe('application/pdf');
    expect(shared[0]?.files?.[0]?.name).toBe('sprout-worksheet.pdf');
    await waitFor(() => expect(recentErrors()).toEqual([]));
  });

  it('offers no share button where the device cannot share a file', async () => {
    await setUp('K');
    standInPdf();
    openApp('/parent/practice-sheet?child=kid-1&kind=traceLetters&items=a&seed=5');
    await screen.findByRole('article', { name: 'Practice sheet' });
    fireEvent.click(screen.getByRole('button', { name: /^Print$/ }));
    await screen.findByRole('link', { name: /Open PDF/ });
    expect(screen.queryByRole('button', { name: 'Share or print' })).toBeNull();
  });
});
