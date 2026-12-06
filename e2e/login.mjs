// SPDX-License-Identifier: GPL-3.0-or-later
// One-time login: opens a plain, visible Chromium on the test profile, with no
// automation attached (X rejects logins from automated browsers). Log in to the
// dedicated test account, then close the window. The session is stored in
// e2e/.profile (gitignored) and reused by every later `npm run e2e`.
import { spawn } from 'node:child_process'
import { chromium } from '@playwright/test'
import { profileDir } from './support.mjs'

console.log(`Log in to the TEST account, then close the window (profile: ${profileDir}).`)
const browser = spawn(chromium.executablePath(), [`--user-data-dir=${profileDir}`, '--no-first-run', 'https://x.com/login'], { stdio: 'ignore' })
browser.on('exit', () => console.log('Done. Session saved.'))
