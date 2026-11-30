#!/usr/bin/env node
// The marking computer at home (plan section 21, W6). Runs forever on the home Mac beside Ollama. It opens one
// WebSocket out to Sprout's server and waits: nothing at home is opened up, and nothing is asked on a timer. When a
// grown-up sends photos of a sheet the server rings ("job"), and this claims jobs until none are left: each photo goes
// to the vision model with a prompt built from the job (the questions, never the answers), the pages are put
// together, and the readings go back. The server then deletes the photos. On connecting it claims once too, for jobs
// sent while this Mac was asleep.
//
// Needs Node 22 or later (its built-in WebSocket). Settings, from the environment:
//   MARKER_SERVER  the app's address, such as https://sprout.example.com
//   MARKER_KEY     the same secret as the Worker's MARKER_KEY setting
//   OLLAMA_URL     optional, default http://localhost:11434
//   MARKER_MODEL   optional, default qwen2.5vl:3b

import { buildPrompt, mergePages, parseReadings } from './read.mjs';

const SERVER = (process.env.MARKER_SERVER ?? '').replace(/\/$/, '');
const KEY = process.env.MARKER_KEY ?? '';
const OLLAMA = (process.env.OLLAMA_URL ?? 'http://localhost:11434').replace(/\/$/, '');
const MODEL = process.env.MARKER_MODEL ?? 'qwen2.5vl:3b';
const PING_MS = 30_000; // keeps the WebSocket open through proxies
const PONG_LATE_MS = 75_000; // no answer for this long: the connection is dead, so open a new one
const MAX_BACKOFF_MS = 60_000;
const READ_TRIES = 3;

const log = (...parts) => console.log(new Date().toISOString(), ...parts);
const wait = (ms) => new Promise((done) => setTimeout(done, ms));

if (!SERVER || !KEY) {
  console.error('Set MARKER_SERVER and MARKER_KEY first (see scripts/marker/README.md).');
  process.exit(1);
}
if (typeof WebSocket !== 'function') {
  console.error('This needs Node 22 or later, which has WebSocket built in.');
  process.exit(1);
}

async function server(path, body) {
  const reply = await fetch(`${SERVER}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Marker-Key': KEY },
    body: JSON.stringify(body ?? {}),
    signal: AbortSignal.timeout(60_000),
  });
  if (!reply.ok) throw new Error(`${path} answered ${reply.status}`);
  return reply.json();
}

// One photo through the vision model: its readings for this page.
async function readPage(description, photo, page, pages) {
  const reply = await fetch(`${OLLAMA}/api/generate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: MODEL, prompt: buildPrompt(description, page, pages), images: [photo], format: 'json', stream: false, options: { temperature: 0 } }),
    signal: AbortSignal.timeout(5 * 60_000),
  });
  if (!reply.ok) throw new Error(`Ollama answered ${reply.status}`);
  const body = await reply.json();
  return parseReadings(typeof body.response === 'string' ? body.response : '', description);
}

async function readJob(job) {
  const { id, description, photos } = job;
  log(`job ${id.slice(0, 6)}: ${photos.length} photo(s), ${description?.questions?.length ?? 0} question(s)`);
  for (let attempt = 1; ; attempt += 1) {
    try {
      const pages = [];
      for (const [i, photo] of photos.entries()) pages.push(await readPage(description, photo, i + 1, photos.length));
      const readings = mergePages(pages, description);
      await server(`/api/marker/result/${id}`, { readings });
      log(`job ${id.slice(0, 6)}: read ${Object.keys(readings).length} question(s), sent`);
      return;
    } catch (error) {
      log(`job ${id.slice(0, 6)}: try ${attempt} failed: ${error.message}`);
      if (attempt >= READ_TRIES) break;
      await wait(2000 * 4 ** (attempt - 1));
    }
  }
  // The app shows the grown-up that the photo could not be read; the photos are deleted.
  try {
    await server(`/api/marker/result/${id}`, { error: 'could_not_read' });
  } catch (error) {
    log(`job ${id.slice(0, 6)}: could not report the failure: ${error.message}`);
  }
}

// Claims jobs until none are left. A ring during a run asks for one more run after it.
let draining = false;
let again = false;
async function drain() {
  if (draining) {
    again = true;
    return;
  }
  draining = true;
  try {
    do {
      again = false;
      for (;;) {
        const { job, retry } = await server('/api/marker/next');
        if (!job) {
          if (retry) continue;
          break;
        }
        await readJob(job);
      }
    } while (again);
  } catch (error) {
    // The server could not be reached: open a fresh connection, which claims again once it is up.
    log(`claiming failed: ${error.message}`);
    socket?.close();
  } finally {
    draining = false;
  }
}

let socket = null;
let backoff = 1000;
function connect() {
  const url = `${SERVER.replace(/^http/, 'ws')}/api/marker/socket`;
  const ws = new WebSocket(url, { headers: { 'X-Marker-Key': KEY } });
  socket = ws;
  let lastPong = Date.now();
  let pinger = null;
  ws.addEventListener('open', () => {
    log('connected; waiting for jobs');
    backoff = 1000;
    lastPong = Date.now();
    pinger = setInterval(() => {
      if (Date.now() - lastPong > PONG_LATE_MS) {
        log('no answer to pings; reconnecting');
        ws.close();
        return;
      }
      try {
        ws.send('ping');
      } catch {
        ws.close();
      }
    }, PING_MS);
    void drain(); // jobs sent while this Mac was asleep
  });
  ws.addEventListener('message', (event) => {
    const text = typeof event.data === 'string' ? event.data : '';
    if (text === 'pong') lastPong = Date.now();
    else if (text === 'job') {
      log('rung: a job is waiting');
      void drain();
    }
  });
  ws.addEventListener('error', (event) => log(`socket error: ${event.message ?? 'no details'}`));
  ws.addEventListener('close', (event) => {
    if (pinger) clearInterval(pinger);
    if (socket === ws) socket = null;
    log(`disconnected (${event.code}); trying again in ${Math.round(backoff / 1000)} s`);
    setTimeout(connect, backoff);
    backoff = Math.min(backoff * 2, MAX_BACKOFF_MS);
  });
}

log(`marker for ${SERVER} with ${MODEL} at ${OLLAMA}`);
connect();
