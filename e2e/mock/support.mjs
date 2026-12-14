// SPDX-License-Identifier: GPL-3.0-or-later
// A stand-in for x.com: https://x.com/* is answered from the recorded pages in
// e2e/fixtures, and everything else on the web is refused. No login, no network.
import { readFile } from 'node:fs/promises'
import { mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { test } from '@playwright/test'
import { session, startSession as start, stopSession as stop } from '../support.mjs'
import { pages } from './pages.mjs'

const fixtures = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'fixtures')
const key = (u) => `${u.pathname}${u.search}`.toLowerCase()
let profile

export async function startMock() {
  profile = await mkdtemp(path.join(os.tmpdir(), 'xb-mock-'))
  // Extensions need a headed or "new headless" Chromium; E2E_HEADED=1 shows it.
  await start({ profile, headless: !process.env.E2E_HEADED })
  const byUrl = new Map(pages.map((p) => [p.url.toLowerCase(), p.name]))
  await session.context.route('**/*', async (route) => {
    const req = route.request()
    const url = new URL(req.url())
    // Only the web is stood in for; the extension's own pages and files load as they are.
    if (!/^https?:$/.test(url.protocol)) return route.continue()
    if (url.hostname !== 'x.com' || req.resourceType() !== 'document') return route.abort()
    const name = byUrl.get(key(url))
    if (!name) return route.fulfill({ status: 404, body: `no fixture for ${key(url)}` })
    try {
      await route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: await readFile(path.join(fixtures, `${name}.html`), 'utf8') })
    } catch {
      await route.fulfill({ status: 404, body: `fixture ${name}.html is missing: run npm run e2e:record` })
    }
  })
}

export async function stopMock() {
  await stop()
  if (profile) await rm(profile, { recursive: true, force: true })
}

export async function openMock(url) {
  const page = await session.context.newPage()
  await page.goto(`https://x.com${url}`)
  await page.waitForLoadState('domcontentloaded')
  test.info().annotations.push({ type: 'fixture', description: url })
  return page
}
