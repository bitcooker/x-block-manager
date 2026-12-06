// SPDX-License-Identifier: GPL-3.0-or-later
import { defineConfig } from '@playwright/test'

// One worker: every test shares the one logged-in profile, and X rate-limits.
export default defineConfig({
  testDir: 'e2e',
  testMatch: '*.spec.mjs',
  workers: 1,
  retries: 1,
  timeout: 90_000,
  reporter: [['list'], ['html', { open: 'never', outputFolder: 'e2e/report' }]],
  outputDir: 'e2e/results',
})
