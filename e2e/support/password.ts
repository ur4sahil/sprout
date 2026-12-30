import { randomBytes } from 'node:crypto';

// The password every made-up account of a browser-test run is given. It is made anew for each run and is written
// nowhere: the test copy (sprout-staging) is on the open internet and uses the real voice machine, and this repo is
// public, so a fixed password here let anyone sign in there. The first process of a run puts it in its environment,
// where the run's other processes find it. To sign in by hand to an account of a run, choose it beforehand:
// SPROUT_E2E_PASSWORD='...' npx playwright test -c playwright.staging.config.ts
const NAME = 'SPROUT_E2E_PASSWORD';

export function runPassword(env: Record<string, string | undefined> = process.env): string {
  const given = env[NAME];
  if (given !== undefined && given.length >= 12) return given;
  if (given !== undefined) throw new Error(`${NAME} is under 12 characters`);
  // Small letters in it always, so a test can get it wrong by its capitals.
  const made = `run-${randomBytes(18).toString('hex')}`;
  env[NAME] = made;
  return made;
}
