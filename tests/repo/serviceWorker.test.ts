// @vitest-environment node
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// The real build's service worker, run here with a stand-in browser: what an iPad is answered online, offline, with a
// slow server, and just after an update. A mistake in it can leave the app white with nothing to tap.

const ORIGIN = 'https://sprout.test';
const LIMIT = 2 * 1024 * 1024; // a bigger file is not kept on the device, and the build fails (vite-plugin-pwa)
let dist = '';

beforeAll(() => {
  dist = fs.mkdtempSync(path.join(os.tmpdir(), 'sprout-build-'));
  execFileSync(process.execPath, ['node_modules/vite/bin/vite.js', 'build', '--outDir', dist, '--emptyOutDir', '--logLevel', 'error'], { stdio: 'pipe', env: { ...process.env, NODE_ENV: 'production', VITEST: '' } });
}, 120_000);
afterAll(() => fs.rmSync(dist, { recursive: true, force: true }));

const text = (file: string): string => fs.readFileSync(path.join(dist, file), 'utf8');
const files = (): string[] => fs.readdirSync(dist, { recursive: true, withFileTypes: true }).filter((each) => each.isFile()).map((each) => path.relative(dist, path.join(each.parentPath, each.name)));

type Stored = Map<string, Response>;
class FakeCache {
  readonly held: Stored = new Map();
  private url(request: Request | string): string {
    return new URL(typeof request === 'string' ? request : request.url, ORIGIN).href;
  }
  async match(request: Request | string, options: { ignoreSearch?: boolean } = {}): Promise<Response | undefined> {
    const want = new URL(this.url(request));
    for (const [url, reply] of this.held) {
      const have = new URL(url);
      if (have.pathname === want.pathname && (options.ignoreSearch || have.search === want.search)) return reply.clone();
    }
    return undefined;
  }
  async put(request: Request | string, reply: Response): Promise<void> {
    this.held.set(this.url(request), reply);
  }
  async keys(): Promise<Request[]> {
    return [...this.held.keys()].map((url) => new Request(url));
  }
  async delete(request: Request | string): Promise<boolean> {
    return this.held.delete(this.url(request));
  }
}
class FakeCaches {
  readonly all = new Map<string, FakeCache>();
  async open(name: string): Promise<FakeCache> {
    const found = this.all.get(name) ?? new FakeCache();
    this.all.set(name, found);
    return found;
  }
  async keys(): Promise<string[]> {
    return [...this.all.keys()];
  }
  async delete(name: string): Promise<boolean> {
    return this.all.delete(name);
  }
  async has(name: string): Promise<boolean> {
    return this.all.has(name);
  }
  async match(request: Request | string, options: { cacheName?: string; ignoreSearch?: boolean } = {}): Promise<Response | undefined> {
    for (const [name, cache] of this.all) {
      if (options.cacheName !== undefined && options.cacheName !== name) continue;
      const found = await cache.match(request, options);
      if (found) return found;
    }
    return undefined;
  }
}

type Net = (url: URL) => Promise<Response>;
class ExtendableEvent {
  readonly waits: Promise<unknown>[] = [];
  readonly type: string;
  constructor(type: string) {
    this.type = type;
  }
  waitUntil(work: Promise<unknown>): void {
    this.waits.push(work);
  }
}
class FetchEvent extends ExtendableEvent {
  readonly request: Request;
  answer: Promise<Response> | null = null;
  constructor(request: Request) {
    super('fetch');
    this.request = request;
  }
  respondWith(answer: Promise<Response>): void {
    this.answer = answer;
  }
}

// Starts a build's sw.js over the device's caches, and answers what the page asks through it.
async function start(caches: FakeCaches, net: { ask: Net }) {
  const heard = new Map<string, ((event: ExtendableEvent) => void)[]>();
  const timers: { run: () => void; ms: number }[] = [];
  const scope: Record<string, unknown> = {
    caches, ExtendableEvent, FetchEvent, Request, Response, Headers, URL, console, performance, AbortController,
    location: new URL(`${ORIGIN}/sw.js`),
    registration: { scope: `${ORIGIN}/` },
    clients: { claim: async () => undefined },
    skipWaiting: async () => undefined,
    fetch: (request: Request | string) => net.ask(new URL(typeof request === 'string' ? request : request.url, ORIGIN)),
    // A wait of no time runs at once; the long one is the test's to run.
    setTimeout: (run: () => void, ms = 0) => {
      if (ms === 0) setTimeout(run, 0);
      return timers.push({ run: ms === 0 ? () => undefined : run, ms });
    },
    clearTimeout: (id: number) => {
      const timer = timers[id - 1];
      if (timer) timer.run = () => undefined;
    },
    addEventListener: (type: string, run: (event: ExtendableEvent) => void) => heard.set(type, [...(heard.get(type) ?? []), run]),
  };
  scope.self = scope;
  scope.globalThis = scope;
  const context = vm.createContext(scope);
  scope.importScripts = (...paths: string[]) => {
    for (const each of paths) vm.runInContext(text(new URL(each, `${ORIGIN}/`).pathname.slice(1)), context);
  };
  vm.runInContext(text('sw.js'), context);
  // Its parts load in promises of their own.
  await settle();
  const fire = async (event: ExtendableEvent): Promise<void> => {
    for (const run of heard.get(event.type) ?? []) run(event);
    await Promise.all(event.waits);
  };
  return {
    timers,
    install: () => fire(new ExtendableEvent('install')),
    activate: () => fire(new ExtendableEvent('activate')),
    // Null: the worker leaves the request to the browser.
    ask: (address: string, mode: 'navigate' | 'cors' = 'navigate'): Promise<Response> | null => {
      const request = new Request(`${ORIGIN}${address}`);
      Object.defineProperty(request, 'mode', { value: mode });
      const event = new FetchEvent(request);
      for (const run of heard.get('fetch') ?? []) run(event);
      return event.answer;
    },
  };
}

const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 20));
const offline: Net = async () => {
  throw new TypeError('Failed to fetch');
};
// The server with this build on it: an address with no file gets the app's page.
const online: Net = async (url) => {
  const file = path.join(dist, url.pathname);
  if (url.pathname !== '/' && fs.existsSync(file)) return new Response(fs.readFileSync(file));
  return new Response(text('index.html'), { headers: { 'Content-Type': 'text/html' } });
};
const assetsIn = (page: string): string[] => [...page.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((found) => found[1] ?? '');

async function installed(): Promise<{ caches: FakeCaches; net: { ask: Net }; worker: Awaited<ReturnType<typeof start>> }> {
  const caches = new FakeCaches();
  const net = { ask: online };
  const worker = await start(caches, net);
  await worker.install();
  await worker.activate();
  return { caches, net, worker };
}

describe('the service worker of this build', () => {
  it('online, the page is the server’s, and it is never kept', async () => {
    const { caches, net, worker } = await installed();
    net.ask = async () => new Response('the newest page');
    for (const address of ['/', '/home', '/skill/M-K-A1']) expect(await (await worker.ask(address))?.text()).toBe('the newest page');
    await settle();
    for (const [name, cache] of caches.all) if (!name.includes('-precache-')) expect([...cache.held.keys()], name).toEqual([]);
  });

  it('offline, any page is this build’s own, and every file it asks for is on the device', async () => {
    const { net, worker } = await installed();
    net.ask = offline;
    for (const address of ['/', '/home', '/index.html', '/skill/M-K-A1/learn?part=2']) {
      const page = (await (await worker.ask(address))?.text()) ?? '';
      expect(page, address).toBe(text('index.html'));
      expect(assetsIn(page).length).toBeGreaterThan(2);
      for (const asset of assetsIn(page)) expect((await worker.ask(asset, 'cors'))?.status, asset).toBe(200);
    }
  });

  it('a server that takes over 4 seconds does not keep the child waiting', async () => {
    const { net, worker } = await installed();
    net.ask = () => new Promise(() => undefined);
    const page = worker.ask('/home');
    await settle();
    const timer = worker.timers.find((each) => each.ms === 4000);
    expect(timer).toBeDefined();
    timer?.run();
    expect(await (await page)?.text()).toBe(text('index.html'));
  });

  it('after an update, an offline launch is the new build: the old build’s page, kept by the worker before, is never answered', async () => {
    // The device as an older build left it: its page for "/" under the old name, and its files.
    const caches = new FakeCaches();
    const oldPages = await caches.open('sprout-pages');
    await oldPages.put(`${ORIGIN}/`, new Response('<script src="/assets/index-OLD.js"></script>'));
    const kept = await caches.open(`workbox-precache-v2-${ORIGIN}/`);
    await kept.put(`${ORIGIN}/index.html?__WB_REVISION__=old`, new Response('the old page'));
    await kept.put(`${ORIGIN}/assets/index-OLD.js`, new Response('old'));
    const net = { ask: online };
    const worker = await start(caches, net);
    await worker.install();
    await worker.activate();
    net.ask = offline;
    expect(await (await worker.ask('/'))?.text()).toBe(text('index.html'));
  });

  it('leaves /api and the build’s id to the network, always', async () => {
    const { net, worker } = await installed();
    net.ask = offline;
    for (const address of ['/api/data', '/api', '/api/sheet-pdf/0123']) {
      expect(worker.ask(address), address).toBeNull();
      expect(worker.ask(address, 'cors'), address).toBeNull();
    }
    expect(worker.ask('/build.json', 'cors')).toBeNull();
    expect(text('sw.js')).not.toContain('build.json');
  });

  it('keeps the sounds of a tap and an answer on the device', async () => {
    const { net, worker } = await installed();
    net.ask = offline;
    const sounds = files().filter((each) => each.startsWith('sounds/') && each.endsWith('.mp3'));
    expect(sounds.length).toBeGreaterThan(10);
    for (const sound of sounds) expect((await worker.ask(`/${sound}`, 'cors'))?.status, sound).toBe(200);
  });
});

describe('the size of the built files', () => {
  it('the lessons are two files, and every script has room to grow before the limit that stops a deploy', () => {
    const scripts = files().filter((each) => /^assets\/.*\.js$/.test(each));
    expect(scripts.some((each) => each.startsWith('assets/lessons-'))).toBe(true);
    expect(scripts.some((each) => each.startsWith('assets/lessons2-'))).toBe(true);
    for (const script of scripts) expect(fs.statSync(path.join(dist, script)).size, script).toBeLessThan(LIMIT * 0.8);
  });
});
