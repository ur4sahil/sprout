// @vitest-environment node
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { runPassword } from '../../e2e/support/password';

describe('the password of the browser tests’ made-up accounts', () => {
  it('is new for each run, long, and the same for every process of the run', () => {
    const run: Record<string, string | undefined> = {};
    const password = runPassword(run);
    expect(password.length).toBeGreaterThan(30);
    expect(runPassword(run)).toBe(password);
    expect(runPassword({})).not.toBe(password);
    expect(password.toUpperCase()).not.toBe(password);
  });

  it('can be chosen for a run, but not a short one', () => {
    expect(runPassword({ SPROUT_E2E_PASSWORD: 'chosen for this run' })).toBe('chosen for this run');
    expect(() => runPassword({ SPROUT_E2E_PASSWORD: 'short' })).toThrow();
  });

  it('is written nowhere the test copy’s checks read: this repo is public and the test copy is on the internet', () => {
    const files = ['e2e/support', 'e2e-staging'].flatMap((folder) => fs.readdirSync(folder).map((name) => path.join(folder, name)));
    for (const file of files) expect(fs.readFileSync(file, 'utf8'), file).not.toMatch(/password\w*\s*[:=]\s*['"][^'"]{4,}['"]/i);
  });
});
