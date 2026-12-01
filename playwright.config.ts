import { defineConfig, devices } from '@playwright/test';

// BASE_URL=https://millsmilliontv-tech.github.io/quick-beats/ npx playwright test   -> runs against the live site
const live = process.env.BASE_URL;

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 90_000,
  retries: live ? 1 : 0,
  workers: 2,
  reporter: [['list']],
  use: {
    baseURL: live || 'http://localhost:4173/',
    trace: 'retain-on-failure',
    launchOptions: { args: ['--autoplay-policy=no-user-gesture-required'] },
  },
  projects: [
    { name: 'pixel', use: { ...devices['Pixel 7'], permissions: ['clipboard-read', 'clipboard-write'] } },
    {
      name: 'iphone',
      // Real WebKit where it has Web Audio (Linux CI). Playwright's Windows WebKit build ships without
      // Web Audio, so on Windows the iPhone profile (viewport, UA, touch) runs in Chromium instead.
      use: { ...devices['iPhone 15'], browserName: (process.env.IPHONE_ENGINE as any) || (process.platform === 'win32' ? 'chromium' : 'webkit'), launchOptions: {} },
    },
  ],
  webServer: live
    ? undefined
    : { command: 'npm run build && npm run preview', url: 'http://localhost:4173/', reuseExistingServer: true, timeout: 180_000 },
});
