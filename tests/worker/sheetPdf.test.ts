import type { BrowserRunPDFOptions } from '@cloudflare/workers-types';
import { beforeEach, describe, expect, it } from 'vitest';
import { MAX_SHEET_BYTES, PDF_LIFETIME_MS, cleanSheetHtml, isSafeUrl } from '../../worker/sheetPdf';
import type { Harness } from './harness';
import { ORIGIN, makeHarness } from './harness';

// Worksheet PDFs (plan section 21): the device sends the sheet it drew; the Worker cleans it, has Cloudflare's
// browser make a Letter PDF with JavaScript off and only the app's own files loaded, keeps it a short while under a
// random id, and serves it inline from that id.

const PDF_BYTES = new TextEncoder().encode('%PDF-1.7 a sheet');
let h: Harness;
let cookie: string;
let asked: BrowserRunPDFOptions[];

const sheet = (change: Record<string, unknown> = {}) => ({ html: '<main class="page"><article><h1>Sprout worksheet</h1></article></main>', styles: ['/assets/index-abc123.css'], title: 'Sprout worksheet', ...change });
const make = (body: unknown = sheet(), as: string | null = cookie, options: { origin?: string | null; rawBody?: string } = {}) => h.call('POST', '/api/sheet-pdf', body, { cookie: as, ...options });
const htmlOf = (options: BrowserRunPDFOptions | undefined): string => (options && 'html' in options ? options.html : '');

beforeEach(async () => {
  h = makeHarness();
  cookie = await h.signUp();
  asked = [];
  h.deps.pdfMaker = async (options) => {
    asked.push(options);
    return new Response(PDF_BYTES, { status: 200, headers: { 'Content-Type': 'application/pdf', 'X-Browser-Ms-Used': '1234' } });
  };
});

describe('POST /api/sheet-pdf', () => {
  it('needs a session, and must come from the app itself', async () => {
    expect((await make(sheet(), null)).status).toBe(401);
    expect((await make(sheet(), cookie, { origin: 'https://elsewhere.example' })).status).toBe(403);
    expect((await make(sheet(), cookie, { origin: null })).status).toBe(403);
    expect(asked).toHaveLength(0);
  });

  it('makes a Letter PDF with JavaScript off, print styles, the sheet margins and only the app’s own files', async () => {
    const reply = await make();
    expect(reply.status).toBe(200);
    const { id, url } = (await reply.json()) as { id: string; url: string };
    expect(id).toMatch(/^[0-9a-f]{32}$/);
    expect(url).toBe(`/api/sheet-pdf/${id}`);
    const options = asked[0];
    expect(options?.setJavaScriptEnabled).toBe(false);
    expect(options?.emulateMediaType).toBe('print');
    expect(options?.pdfOptions).toMatchObject({ format: 'letter', printBackground: true, preferCSSPageSize: true });
    expect(options?.cacheTTL).toBe(0);
    expect(options?.rejectRequestPattern).toBeUndefined();
    const allowed = (options?.allowRequestPattern ?? []).map((pattern) => new RegExp(pattern));
    const loads = (address: string): boolean => allowed.some((pattern) => pattern.test(address));
    expect(loads(`${ORIGIN}/art/1f431.svg`)).toBe(true);
    expect(loads(`${ORIGIN}/assets/nunito.woff2`)).toBe(true);
    expect(loads('data:image/png;base64,AAAA')).toBe(true);
    for (const elsewhere of ['https://evil.example/', 'http://169.254.169.254/latest/meta-data', `${ORIGIN}.evil.example/x`, `https://evil.example/?${ORIGIN}/`, 'file:///etc/passwd', 'data:text/html,<script>1</script>', `http://${ORIGIN.slice('https://'.length)}/x`]) {
      expect(loads(elsewhere), elsewhere).toBe(false);
    }
  });

  it('draws the sheet in a page of its own, with the app’s base address and stylesheets', async () => {
    await make(sheet({ styles: ['/assets/index-abc123.css', '/assets/lessons-9.css'] }));
    const html = htmlOf(asked[0]);
    expect(html.startsWith('<!doctype html>')).toBe(true);
    expect(html).toContain(`<base href="${ORIGIN}/">`);
    expect(html).toContain(`<link rel="stylesheet" href="${ORIGIN}/assets/index-abc123.css">`);
    expect(html).toContain(`<link rel="stylesheet" href="${ORIGIN}/assets/lessons-9.css">`);
    expect(html).toContain('<body><main class="page"><article><h1>Sprout worksheet</h1></article></main></body>');
  });

  it('takes stylesheets only from the app’s own built files', async () => {
    for (const styles of [['https://evil.example/a.css'], ['//evil.example/a.css'], ['/assets/../api/data'], ['/art/x.svg'], ['/assets/a.css?x=1'], Array.from({ length: 21 }, (_, i) => `/assets/${i}.css`)]) {
      expect((await make(sheet({ styles }))).status, styles.join(' ')).toBe(400);
    }
    expect(asked).toHaveLength(0);
  });

  it('strips scripts, frames, event attributes and links that leave the app, before the browser sees the sheet', async () => {
    const dirty = [
      '<main data-print-key="on">',
      '<script>fetch("https://evil.example")</script>',
      '<SCRIPT src="https://evil.example/x.js"></SCRIPT>',
      '<img src="/art/1f431.svg" onerror="alert(1)" alt="">',
      '<svg onload="alert(1)"><a href="javascript:alert(1)"><circle r="2"/></a><use xlink:href="#a"/></svg>',
      '<iframe src="https://evil.example"></iframe>',
      '<a href="https://evil.example/">away</a><a href="/parent">home</a>',
      '<img src="jav&#x61;script:alert(1)">',
      '<link rel="stylesheet" href="https://evil.example/x.css"><meta http-equiv="refresh" content="0;url=https://evil.example"><base href="https://evil.example/">',
      '<object data="https://evil.example/x"></object><embed src="https://evil.example/x">',
      '<form action="https://evil.example"><input value="x"></form>',
      '<style>@import url(https://evil.example/x.css)</style>',
      '<p title="a > b" style="--ems: 3">kept & fine</p>',
      '<!-- a note --><div onclick=alert(1) class=plain>text</div>',
      '</main>',
    ].join('');
    await make(sheet({ html: dirty }));
    const html = htmlOf(asked[0]);
    const body = html.slice(html.indexOf('<body>'));
    expect(body).not.toMatch(/<script/i);
    expect(body).not.toMatch(/\son[a-z]+=/i);
    expect(body).not.toMatch(/javascript/i);
    expect(body).not.toMatch(/evil\.example/);
    expect(body).not.toMatch(/<(iframe|object|embed|link|meta|base|form|input|style)\b/i);
    expect(body).toContain('<img src="/art/1f431.svg" alt="">');
    expect(body).toContain('<use xlink:href="#a" />');
    expect(body).toContain('<a href="/parent">home</a>');
    expect(body).toContain('<p title="a > b" style="--ems: 3">kept & fine</p>');
    expect(body).toContain('<div class="plain">text</div>');
    expect(body).toContain('<main data-print-key="on">');
  });

  it('strips what would still leave the app: a slash by name, a style that loads a file, an animated link', async () => {
    const dirty = [
      '<a href="/&sol;evil.example/">one</a><img src="/&sol;evil.example/p.png" alt="">',
      '<a href="&bsol;&bsol;evil.example">two</a><a href="&sol;&sol;evil.example">three</a>',
      '<div style="background:url(https://evil.example/x)">four</div>',
      '<div style="background:URL( &quot;//evil.example/x&quot; )">five</div>',
      '<div style="background:u\\72l(//evil.example/x)">six</div>',
      '<div style="background:image-set(\'//evil.example/x\' 1x)">seven</div>',
      '<svg><rect fill="url(https://evil.example/x#y)" filter="url(//evil.example/f#g)"/></svg>',
      '<svg><image><set attributeName="href" to="https://evil.example/x"/></image><a><animate attributeName="href" values="https://evil.example/y"></animate><text>eight</text></a></svg>',
    ].join('');
    await make(sheet({ html: `<main>${dirty}</main>` }));
    const page = htmlOf(asked[0]);
    const body = page.slice(page.indexOf('<body>'));
    expect(body).not.toMatch(/evil\.example/);
    expect(body).not.toMatch(/<(set|animate)\b/i);
    for (const word of ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight']) expect(body).toContain(word);
  });

  it('keeps the styles, links and shades a sheet does have', () => {
    const kept = '<div style="--ems: 3; width: calc(100% - 2px); position:relative"><a href="/?sheet-place=q1" style="position:absolute;inset:0"></a><svg><rect fill="url(#shade)" stroke="var(--line)"></rect></svg><img src="data:image/png;base64,AAAA&amp;"></div>';
    expect(cleanSheetHtml(kept)).toBe(kept);
  });

  it('refuses a sheet over the size cap, by its declared size or its real one', async () => {
    const big = 'x'.repeat(MAX_SHEET_BYTES + 1);
    expect((await make(undefined, cookie, { rawBody: JSON.stringify(sheet({ html: big })) })).status).toBe(413);
    expect(asked).toHaveLength(0);
  });

  it('refuses a body that is not a sheet', async () => {
    expect((await make({ html: '' })).status).toBe(400);
    expect((await make(undefined, cookie, { rawBody: 'not json' })).status).toBe(400);
    expect((await make({ html: 1, styles: [] })).status).toBe(400);
  });

  it('says so when there is no browser, when it is busy, and when it fails', async () => {
    h.deps.pdfMaker = null;
    expect((await make()).status).toBe(503);
    h.deps.pdfMaker = async () => new Response(JSON.stringify({ success: false }), { status: 429, headers: { 'Content-Type': 'application/json' } });
    expect((await make()).status).toBe(429);
    h.deps.pdfMaker = async () => new Response(JSON.stringify({ success: false }), { status: 500, headers: { 'Content-Type': 'application/json' } });
    expect((await make()).status).toBe(502);
    h.deps.pdfMaker = async () => new Response('<html>not a pdf</html>', { status: 200, headers: { 'Content-Type': 'text/html' } });
    expect((await make()).status).toBe(502);
    expect(h.sheetPdfs.ids()).toEqual([]);
  });
});

describe('GET /api/sheet-pdf/<id>', () => {
  it('serves the PDF inline from its random id alone, while it is fresh', async () => {
    const { url } = (await (await make()).json()) as { url: string };
    // No cookie: the view that opens it may not hold the session.
    const reply = await h.call('GET', url);
    expect(reply.status).toBe(200);
    expect(reply.headers.get('Content-Type')).toBe('application/pdf');
    expect(reply.headers.get('Content-Disposition')).toMatch(/^inline/);
    expect(reply.headers.get('Cache-Control')).toContain('no-store');
    expect([...new Uint8Array(await reply.arrayBuffer())]).toEqual([...PDF_BYTES]);
    h.advance(PDF_LIFETIME_MS + 1000);
    expect((await h.call('GET', url)).status).toBe(404);
  });

  it('answers nothing for an id it never made, or one not written as an id', async () => {
    expect((await h.call('GET', `/api/sheet-pdf/${'0'.repeat(32)}`)).status).toBe(404);
    // Not an id: the ordinary guard asks for the session first.
    expect((await h.call('GET', '/api/sheet-pdf/../data')).status).toBe(401);
    expect((await h.call('GET', '/api/sheet-pdf/abc')).status).toBe(401);
  });

  it('deletes old PDFs when a new one is made', async () => {
    await make();
    expect(h.sheetPdfs.ids()).toHaveLength(1);
    h.advance(PDF_LIFETIME_MS + 1000);
    await make();
    expect(h.sheetPdfs.ids()).toHaveLength(1);
  });
});

describe('the sheet cleaner', () => {
  it('keeps a link inside the app and refuses one that leaves it', () => {
    for (const safe of ['/art/1f431.svg', 'art/x.svg', '#a', 'data:image/png;base64,AA', '?x=1']) expect(isSafeUrl(safe), safe).toBe(true);
    for (const unsafe of ['javascript:alert(1)', ' JaVaScRiPt:x', 'java\tscript:x', 'jav&#x61;script:x', 'jav&#97;script:x', 'javascript&colon;x', '//evil.example', 'https://evil.example', 'data:text/html,x', 'data:image/svg+xml,<svg onload=x>', '\\\\evil']) expect(isSafeUrl(unsafe), unsafe).toBe(false);
  });

  it('drops an unclosed script with the rest of the page, and keeps text with a stray "<"', () => {
    expect(cleanSheetHtml('<p>a</p><script>alert(1)')).toBe('<p>a</p>');
    expect(cleanSheetHtml('<p>3 < 4</p>')).toBe('<p>3 &lt; 4</p>');
  });

  it('leaves an ordinary sheet exactly as it was', () => {
    const plain = '<main class="a" data-print-key="on"><ol><li value="3" data-answer="3">7</li></ol><svg viewBox="0 0 10 10"><path d="M0 0L10 10" /></svg></main>';
    expect(cleanSheetHtml(plain)).toBe(plain);
  });
});
