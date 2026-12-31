import { defineConfig, devices } from '@playwright/test';

/** The built demo (issue #608, docs/dev/demo.md) with its real CSP and no mocked backend: `npm run build:demo && npm run test:e2e:demo`. */
const PORT = 4174;

export default defineConfig({
  testDir: 'e2e-demo',
  timeout: 90_000,
  expect: { timeout: 20_000 },
  workers: 1,
  retries: 0,
  forbidOnly: !!process.env.CI,
  reporter: [['list'], ['html', { open: 'never' }]],
  // Reduced motion: an axe scan in the middle of a button's fade measured a contrast nobody sees.
  use: { baseURL: `http://localhost:${PORT}`, locale: 'de-DE', contextOptions: { reducedMotion: 'reduce' }, trace: 'retain-on-failure', screenshot: 'only-on-failure' },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 } } },
    { name: 'phone', use: { ...devices['Desktop Chrome'], viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true } },
  ],
  webServer: { command: `node e2e-demo/serve.mjs ${PORT}`, url: `http://localhost:${PORT}`, reuseExistingServer: true, stdout: 'ignore', stderr: 'pipe' },
});
