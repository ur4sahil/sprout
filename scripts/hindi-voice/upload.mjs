// Sends the Hindi sentences made by scripts/hindi-voice/make.py to the voice bucket, each under its key (the
// Worker's hindiKey), where POST /api/voice serves it. Safe to run while make.py runs and as often as liked: what is
// listed in <work dir>/uploaded.txt is not sent again.
//   node scripts/hindi-voice/upload.mjs <work dir> [bucket]     (bucket: sprout-voice)
// Uses wrangler (WRANGLER=<path to its binary>, or npx's), signed in to the account that holds the bucket. The bucket is shared by the family's app and the
// test copy: a file sent here is served by any Worker whose HINDI_VOICE_ID names its folder.
import { spawn } from 'node:child_process';
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const work = process.argv[2];
const bucket = process.argv[3] ?? 'sprout-voice';
if (!work) throw new Error('Usage: node scripts/hindi-voice/upload.mjs <work dir> [bucket]');
const AT_ONCE = 3;
// The wrangler to run: the WRANGLER setting (a path to its binary) when the work dir is far from the repo, else npx's.
const WRANGLER = process.env.WRANGLER ? [process.env.WRANGLER] : ['npx', 'wrangler'];

const lines = (file) => (existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter((line) => line.trim() !== '') : []);
const sent = new Set(lines(join(work, 'uploaded.txt')));
const made = lines(join(work, 'made.jsonl'))
  .map((line) => JSON.parse(line))
  .filter((entry) => entry.status === 'made' && !sent.has(entry.key));
const keyShape = /^hindi-[a-z0-9-]+\/[0-9a-f]{64}\.mp3$/;

function put(key) {
  return new Promise((resolve) => {
    const child = spawn(WRANGLER[0], [...WRANGLER.slice(1), 'r2', 'object', 'put', `${bucket}/${key}`, '--file', join(work, 'files', key), '--content-type', 'audio/mpeg', '--remote'], { stdio: ['ignore', 'ignore', 'pipe'] });
    let error = '';
    child.stderr.on('data', (chunk) => (error += chunk));
    child.on('close', (code) => resolve(code === 0 ? null : error.trim().split('\n').slice(-2).join(' ')));
  });
}

let done = 0;
let failed = 0;
const queue = [...made];
async function worker() {
  for (let entry = queue.shift(); entry; entry = queue.shift()) {
    if (!keyShape.test(entry.key)) throw new Error(`Not a Hindi voice key: ${entry.key}`);
    const problem = await put(entry.key);
    if (problem === null) {
      appendFileSync(join(work, 'uploaded.txt'), `${entry.key}\n`);
      done += 1;
    } else {
      failed += 1;
      console.error(`failed ${entry.key}: ${problem}`);
    }
    if ((done + failed) % 25 === 0) console.log(`${done + failed}/${made.length} sent (${failed} failed)`);
  }
}
await Promise.all(Array.from({ length: AT_ONCE }, worker));
console.log(`${done} sent, ${failed} failed, ${sent.size + done} in the bucket from this work dir`);
