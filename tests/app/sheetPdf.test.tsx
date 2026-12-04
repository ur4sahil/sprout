import { fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { MadePdf } from '../../src/app/sheetPdf';
import { PDF_FIRST_WAIT_MS, PDF_RETRY_WAIT_MS, PdfError, problemOf, setSheetPdfApiForTests, sheetForPdf, sheetPdfApi } from '../../src/app/sheetPdf';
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

  it('gives each place an empty link at its top, in the copy only, so the server can find its page', () => {
    const main = document.createElement('main');
    main.innerHTML = '<ol><li data-pdf-place="q1">One</li><li data-pdf-place="q12">Twelve</li><li data-pdf-place="Bad name!">x</li></ol><article data-pdf-place="key">Key</article>';
    const sheet = sheetForPdf(main, 'Sprout worksheet');
    const copy = document.createElement('div');
    copy.innerHTML = sheet.html;
    const links = [...copy.querySelectorAll('a[data-pdf-link]')];
    expect(links.map((link) => link.getAttribute('href'))).toEqual(['/?sheet-place=q1', '/?sheet-place=q12', '/?sheet-place=key']);
    for (const link of links) {
      expect(link.textContent).toBe('');
      expect(link.parentElement?.firstElementChild).toBe(link);
      expect(link.getAttribute('style')).toContain('position:absolute');
      expect(link.getAttribute('aria-hidden')).toBe('true');
    }
    expect(main.querySelector('a')).toBeNull();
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
    expect(await sheetPdfApi().make(sheet)).toEqual({ url: `/api/sheet-pdf/${'a'.repeat(32)}`, layout: null });
    expect(calls[0]?.url).toBe('/api/sheet-pdf');
    expect(calls[0]?.init?.method).toBe('POST');
    expect(new Headers(calls[0]?.init?.headers).get('Content-Type')).toBe('application/json');
    expect(JSON.parse(String(calls[0]?.init?.body))).toEqual(sheet);
  });

  it('gives the layout the server read back, and null for one it cannot read', async () => {
    const layout = { pages: 4, sheetPages: 3, places: { q1: 1, q2: 3, key: 4 } };
    let answer: unknown = layout;
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ id: 'a'.repeat(32), url: `/api/sheet-pdf/${'a'.repeat(32)}`, layout: answer }), { status: 200 }));
    expect((await sheetPdfApi().make(sheet)).layout).toEqual(layout);
    answer = { pages: 'four' };
    expect((await sheetPdfApi().make(sheet)).layout).toBeNull();
  });

  it('says slow, busy, unavailable or failed', async () => {

    vi.stubGlobal('fetch', async () => {
      throw new TypeError('no network');
    });
    // A network error on a device that says it is online is not "offline".
    expect(await problem(sheetPdfApi().make(sheet))).toBe('slow');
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

describe('waiting for the PDF and asking once more', () => {
  const sheet = { html: '<main></main>', styles: [], title: 'Sprout worksheet' };
  const made = (): Response => new Response(JSON.stringify({ url: `/api/sheet-pdf/${'b'.repeat(32)}` }), { status: 200 });

  // A fetch that answers only when told to, and fails like a real one when its request is aborted.
  function hangingFetch(answers: ('hang' | 'network' | 'made' | 'busy')[]): { calls: number; waits: number[] } {
    const seen = { calls: 0, waits: [] as number[] };
    vi.stubGlobal('fetch', (_url: string, init?: RequestInit) => {
      const answer = answers[seen.calls] ?? 'hang';
      seen.calls += 1;
      if (answer === 'made') return Promise.resolve(made());
      if (answer === 'busy') return Promise.resolve(new Response('{}', { status: 429 }));
      if (answer === 'network') return Promise.reject(new TypeError('Load failed'));
      return new Promise((_resolve, reject) => {
        const started = Date.now();
        init?.signal?.addEventListener('abort', () => {
          seen.waits.push(Date.now() - started);
          reject(new DOMException('aborted', 'AbortError'));
        });
      });
    });
    return seen;
  }

  const outcome = (work: Promise<MadePdf>): Promise<string> =>
    work.then(
      ({ url }) => url,
      (error: unknown) => (error instanceof PdfError ? error.problem : 'other'),
    );

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('gives up on the first ask after 20 seconds and asks once more, quietly', async () => {
    vi.useFakeTimers();
    const seen = hangingFetch(['hang', 'made']);
    let retried = 0;
    const result = outcome(sheetPdfApi().make(sheet, { onRetry: () => (retried += 1) }));
    await vi.advanceTimersByTimeAsync(PDF_FIRST_WAIT_MS - 1);
    expect(seen.calls).toBe(1);
    expect(retried).toBe(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(await result).toBe(`/api/sheet-pdf/${'b'.repeat(32)}`);
    expect(seen.calls).toBe(2);
    expect(seen.waits).toEqual([PDF_FIRST_WAIT_MS]);
    expect(retried).toBe(1);
  });

  it('asks once more only: a second ask with no answer in its longer wait is "slow"', async () => {
    vi.useFakeTimers();
    const seen = hangingFetch(['hang', 'hang', 'made']);
    const result = outcome(sheetPdfApi().make(sheet));
    await vi.advanceTimersByTimeAsync(PDF_FIRST_WAIT_MS + PDF_RETRY_WAIT_MS - 1);
    expect(seen.calls).toBe(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(await result).toBe('slow');
    expect(seen.calls).toBe(2);
    expect(seen.waits).toEqual([PDF_FIRST_WAIT_MS, PDF_RETRY_WAIT_MS]);
  });

  it('asks once more after a network error while the device is online', async () => {
    const seen = hangingFetch(['network', 'made']);
    let retried = 0;
    expect(await outcome(sheetPdfApi().make(sheet, { onRetry: () => (retried += 1) }))).toBe(`/api/sheet-pdf/${'b'.repeat(32)}`);
    expect(seen.calls).toBe(2);
    expect(retried).toBe(1);
  });

  it('says slow after two network errors while online, and offline when the device goes offline', async () => {
    let seen = hangingFetch(['network', 'network', 'made']);
    expect(await outcome(sheetPdfApi().make(sheet))).toBe('slow');
    expect(seen.calls).toBe(2);
    // The network failed and the device now says it is offline: no second ask.
    seen = hangingFetch(['network', 'made']);
    const online = vi.spyOn(navigator, 'onLine', 'get');
    online.mockReturnValueOnce(true).mockReturnValue(false);
    expect(await outcome(sheetPdfApi().make(sheet))).toBe('offline');
    expect(seen.calls).toBe(1);
  });

  it('never asks again after a real answer from the server', async () => {
    const seen = hangingFetch(['busy', 'made']);
    let retried = 0;
    expect(await outcome(sheetPdfApi().make(sheet, { onRetry: () => (retried += 1) }))).toBe('busy');
    expect(seen.calls).toBe(1);
    expect(retried).toBe(0);
  });

  it('asks the second time only once the app is back on screen', async () => {
    let state: DocumentVisibilityState = 'visible';
    vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => state);
    let calls = 0;
    // The app goes to the background while the first ask is out, and the ask is lost.
    vi.stubGlobal('fetch', () => {
      calls += 1;
      if (calls > 1) return Promise.resolve(made());
      state = 'hidden';
      return Promise.reject(new TypeError('Load failed'));
    });
    const result = outcome(sheetPdfApi().make(sheet));
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(calls).toBe(1);
    state = 'visible';
    document.dispatchEvent(new Event('visibilitychange'));
    expect(await result).toBe(`/api/sheet-pdf/${'b'.repeat(32)}`);
    expect(calls).toBe(2);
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

  it('says "Still making your PDF…" while it asks once more, then offers the PDF', async () => {
    await setUp('K');
    let finish: (url: string) => void = () => undefined;
    setSheetPdfApiForTests({
      make: (_sheet, options) =>
        new Promise<MadePdf>((resolve) => {
          options?.onRetry?.();
          finish = (url) => resolve({ url, layout: null });
        }),
      fetchPdf: async () => new Blob(['%PDF-1.7'], { type: 'application/pdf' }),
    });
    openApp('/parent/practice-sheet?child=kid-1&kind=traceLetters&items=a&seed=5');
    await screen.findByRole('article', { name: 'Practice sheet' });
    fireEvent.click(screen.getByRole('button', { name: /^Print$/ }));
    expect(await screen.findByText('Still making your PDF…')).toBeTruthy();
    finish(`/api/sheet-pdf/${'e'.repeat(32)}`);
    expect(await screen.findByRole('link', { name: /Open PDF/ })).toBeTruthy();
  });

  it('says the PDF service was slow, not that the device is offline, and logs nothing', async () => {
    await setUp('K');
    standInPdf('slow');
    openApp('/parent/practice-sheet?child=kid-1&kind=traceLetters&items=a&seed=5');
    await screen.findByRole('article', { name: 'Practice sheet' });
    fireEvent.click(screen.getByRole('button', { name: /^Print$/ }));
    expect(await screen.findByText(/The PDF service was slow, so the PDF was not made\. Tap Try again\./)).toBeTruthy();
    expect(screen.queryByText(/offline/)).toBeNull();
    expect(screen.getByRole('button', { name: /Try again/ })).toBeTruthy();
    expect(recentErrors()).toEqual([]);
  });
});
