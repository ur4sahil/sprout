import { defineConfig } from '@playwright/test';
import { runPassword } from './e2e/support/password';
import { BASE_URL } from './e2e/support/paths';
import type { StripOptions } from './e2e/support/strip';
import { DUO_STRIP } from './e2e/support/strip';

// Browser tests. They run the real Worker locally over HTTPS, with a throwaway
// database and made-up addresses. Run: npm run e2e
const touch = { browserName: 'webkit' as const, hasTouch: true, deviceScaleFactor: 2 };

// The one password of this run's made-up accounts, for every process of it.
runPassword();

export default defineConfig<StripOptions>({
  testDir: 'e2e',
  globalSetup: './e2e/support/server.ts',
  // One at a time: every test shares one Worker log, where the sign-in code is printed.
  workers: 1,
  fullyParallel: false,
  forbidOnly: true,
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: BASE_URL,
    ignoreHTTPSErrors: true,
    // Only the offline project runs the service worker, so every other test sees the app with nothing cached.
    serviceWorkers: 'block',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'api', testMatch: /api\.spec\.ts/ },
    { name: 'ipad-landscape', testIgnore: /(api|offline)\.spec\.ts/, use: { ...touch, viewport: { width: 1024, height: 768 } } },
    { name: 'ipad-portrait', testIgnore: /(api|offline)\.spec\.ts/, use: { ...touch, viewport: { width: 820, height: 1180 } } },
    { name: 'phone', testIgnore: /(api|offline)\.spec\.ts/, use: { ...touch, viewport: { width: 390, height: 844 } } },
    // iPhone Duo, the foldable (Sept 2026): 7.6-inch inner screen 1878 x 2670 pixels at 3x, so 626 x 890 open. Closed,
    // its 5.4-inch outer screen is phone sized, which 'phone' and 'narrow-360' already cover.
    { name: 'fold-open', testIgnore: /(api|offline)\.spec\.ts/, use: { ...touch, deviceScaleFactor: 3, viewport: { width: 626, height: 890 } } },
    // The iPhone Duo as the Xcode simulator measures it (Dec 2026). Closed, its outer screen is 466 x 678 points and
    // the Home Screen app loses a strip down the right side to the island and the clock: the app is told of it as a
    // safe area, which `strip` stands in for, so only 382 of the 466 are free. Open, the inner screen is 669 x 951;
    // e2e/kidDuo.spec.ts also turns it on its side (951 x 669).
    // Both draw three pixels to a point, which the two-processor test box does slowly: a test that takes 45 seconds at
    // phone size ran out of its minute here (checkin, practice; Dec 5, 2026). So a test here has two minutes.
    { name: 'duo-closed', timeout: 120_000, testIgnore: /(api|offline)\.spec\.ts/, use: { ...touch, deviceScaleFactor: 3, viewport: { width: 466, height: 678 }, strip: DUO_STRIP } },
    { name: 'duo-open', timeout: 120_000, testIgnore: /(api|offline)\.spec\.ts/, use: { ...touch, deviceScaleFactor: 3, viewport: { width: 669, height: 951 } } },
    { name: 'narrow-360', testIgnore: /(api|offline)\.spec\.ts/, use: { ...touch, viewport: { width: 360, height: 640 } } },
    {
      name: 'laptop-chromium',
      testIgnore: /(api|offline)\.spec\.ts/,
      use: { browserName: 'chromium', viewport: { width: 1280, height: 800 } },
    },
    {
      // Offline use and updates. Playwright's WebKit cannot run a service worker reliably, so this runs in Chromium.
      name: 'offline-chromium',
      testMatch: /offline\.spec\.ts/,
      use: { browserName: 'chromium', viewport: { width: 1024, height: 768 }, serviceWorkers: 'allow', launchOptions: { args: ['--ignore-certificate-errors'] } },
    },
  ],
});
