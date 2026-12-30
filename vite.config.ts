import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { defineConfig } from 'vitest/config';

// Each build gets its own id. The page carries it (__BUILD_ID__) and the server answers it at /build.json,
// so a page opened from the device's copy can tell that the server has a newer build (src/app/updates.ts).
const BUILD_ID = Date.now().toString(36);

export default defineConfig({
  define: { __BUILD_ID__: JSON.stringify(BUILD_ID) },
  // The teaching lessons (plan section 16) go in files of their own, first parts and second parts: with them the main file would pass the
  // 2 MB limit for files kept on the device, and the app would stop opening offline.
  build: {
    rollupOptions: {
      output: {
        // The second parts first: a group takes what its files import too, so 'lessons' alone would take them all.
        codeSplitting: {
          groups: [
            { name: 'lessons2', test: /\/src\/lessons\/part2\//, priority: 2 },
            { name: 'lessons', test: /\/src\/lessons\//, priority: 1 },
          ],
        },
      },
    },
  },
  plugins: [
    react(),
    {
      name: 'sprout-build-id',
      apply: 'build',
      generateBundle() {
        this.emitFile({ type: 'asset', fileName: 'build.json', source: JSON.stringify({ id: BUILD_ID }) });
      },
    },
    // The service worker (the owner's choice, Nov 17, 2026: always the newest build on the server).
    // Opening the app asks the server for the page first; the copy kept on the device is used only with no
    // network, or when the server takes longer than 4 seconds. Every other app file is kept on the device
    // under its own hashed name, so a page from the server finds its files there or fetches them.
    // A new service worker takes over as soon as it is installed. It never caches or answers anything under /api,
    // and /build.json is never kept (it is not in globPatterns).
    VitePWA({
      injectRegister: false,
      registerType: 'autoUpdate',
      manifest: false, // public/manifest.webmanifest
      workbox: {
        globPatterns: ['**/*.{js,css,html,png,svg,ico,webmanifest,woff2,mp3}'],
        // No page is answered from the kept files first: '/' is not mapped to index.html.
        directoryIndex: null,
        navigateFallback: null,
        runtimeCaching: [
          {
            urlPattern: ({ request, url }) => request.mode === 'navigate' && !/^\/api(\/|$)/.test(url.pathname),
            handler: 'NetworkFirst',
            options: {
              // Never holds anything (below); a new name, so a page kept under the old one is never answered again.
              cacheName: 'sprout-pages-2',
              networkTimeoutSeconds: 4,
              precacheFallback: { fallbackURL: '/index.html' },
              plugins: [
                {
                  // A page from the server is never kept. One kept from an older build asks for files this worker
                  // has already thrown away, and the screen stays white.
                  cacheWillUpdate: async () => null,
                  // With no network, or after 4 seconds, the page is the index.html kept with this very build's
                  // files. It must be given here too: precacheFallback alone answers only once the network has
                  // failed, so a slow server would leave the child waiting. (Runs inside sw.js: self-contained.)
                  cachedResponseWillBeUsed: async () => {
                    for (const name of await caches.keys()) {
                      if (!name.includes('-precache-')) continue;
                      const page = await (await caches.open(name)).match('/index.html', { ignoreSearch: true });
                      if (page) return page;
                    }
                    return null;
                  },
                },
              ],
            },
          },
        ],
        cleanupOutdatedCaches: true,
        clientsClaim: true,
        skipWaiting: true,
      },
    }),
  ],
  server: {
    // The local Worker, started with `npm run dev:worker`.
    proxy: { '/api': 'http://localhost:8787' },
  },
  test: {
    environment: 'jsdom',
    include: ['tests/**/*.test.{ts,tsx}'],
    setupFiles: ['tests/setup.ts'],
    css: false,
    testTimeout: 30_000,
  },
});
