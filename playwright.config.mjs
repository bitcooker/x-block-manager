// SPDX-License-Identifier: GPL-3.0-or-later
import { defineConfig } from '@playwright/test'

// One worker: the live tests share one logged-in profile and X rate-limits;
// the mock tests each start their own browser.
export default defineConfig({
  workers: 1,
  timeout: 90_000,
  reporter: [['list'], ['html', { open: 'never', outputFolder: 'e2e/report' }]],
  outputDir: 'e2e/results',
  projects: [
    // Real x.com, logged in (npm run e2e). Not for CI.
    { name: 'live', testDir: 'e2e', testMatch: ['x.spec.mjs', 'regressions.spec.mjs'], retries: 1 },
    // Recorded pages, no network (npm run e2e:mock). Runs in CI.
    { name: 'mock', testDir: 'e2e/mock', testMatch: '*.spec.mjs', retries: process.env.CI ? 1 : 0 },
  ],
})
