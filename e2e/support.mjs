// SPDX-License-Identifier: GPL-3.0-or-later
// Shared helpers for the end-to-end suite: builds the extension for testing
// and launches Chromium with it and a persistent, logged-in profile.
import { cp, readFile, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { execFileSync } from 'node:child_process'
import { chromium, expect, test } from '@playwright/test'

export const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
export const profileDir = process.env.E2E_PROFILE || path.join(root, 'e2e', '.profile')
export const extensionDir = path.join(root, 'dist', 'chrome-e2e')

// The panel lives in a closed shadow root, which no test driver can enter.
// The test build is the Chrome build with that one root opened.
export async function buildExtension() {
  execFileSync(process.execPath, [path.join(root, 'scripts', 'build.mjs'), 'chrome'], { stdio: 'inherit' })
  await rm(extensionDir, { recursive: true, force: true })
  await cp(path.join(root, 'dist', 'chrome'), extensionDir, { recursive: true })
  const file = path.join(extensionDir, 'content', 'page-ui.js')
  const code = await readFile(file, 'utf8')
  if (!code.includes("attachShadow({ mode: 'closed' })")) throw new Error('page-ui.js no longer creates a closed shadow root')
  await writeFile(file, code.replace("attachShadow({ mode: 'closed' })", "attachShadow({ mode: 'open' })"))
}

// X refuses headless browsers (HTTP error on every page), so the suite runs
// headed; on a display-less machine wrap it in xvfb-run.
export async function launch({ headless = false, profile = profileDir } = {}) {
  // Chrome keeps running the extension's old service worker from the profile's
  // cache when the code changed; drop it so each run tests the fresh build.
  for (const dir of ['Service Worker', 'Extension Scripts']) {
    await rm(path.join(profile, 'Default', dir), { recursive: true, force: true })
  }
  const context = await chromium.launchPersistentContext(profile, {
    channel: 'chromium',
    headless,
    viewport: { width: 1280, height: 900 },
    args: [`--disable-extensions-except=${extensionDir}`, `--load-extension=${extensionDir}`],
  })
  let [worker] = context.serviceWorkers()
  worker ??= await context.waitForEvent('serviceworker')
  const extensionId = new URL(worker.url()).host
  return { context, worker, extensionId }
}

export const loggedIn = (page) => !/\/(i\/flow|login|logout)/.test(page.url()) && !page.url().endsWith('x.com/')

// ---- shared by the specs --------------------------------------------------


export const session = {}
export async function startSession(options) {
  await buildExtension()
  Object.assign(session, await launch(options))
  session.errors = []
  const watch = (page) => page.on('pageerror', (e) => {
    if (String(e.stack ?? e).includes('chrome-extension://')) session.errors.push(`${page.url()}: ${e.message}`)
  })
  session.context.pages().forEach(watch)
  session.context.on('page', watch)
}
export async function stopSession() { await session.context?.close() }

export async function open(url, { viewport } = {}) {
  const page = await session.context.newPage()
  if (viewport) await page.setViewportSize(viewport)
  await page.goto(`https://x.com${url}`)
  await page.waitForLoadState('domcontentloaded')
  await page.waitForTimeout(1500)
  test.skip(!loggedIn(page), 'Not logged in: run `npm run e2e:login` first')
  return page
}

export const shadow = (page, sel) => page.locator(`#xb-root ${sel}`)
export const blockButtons = (page) => page.locator('main .xb-pill, main .xb-icon')
// X's own Follow/Following/Blocked buttons in list rows: one per row.
export const rowActions = (page) => page.locator('main li button[data-slot="xds-button"]')

// The panel remembers whether it was minimized, so a run may start with either.
export async function openPanel(page) {
  const panel = shadow(page, '.panel')
  await expect(panel.or(shadow(page, '.fab'))).toBeVisible({ timeout: 30_000 })
  if (!(await panel.isVisible())) await shadow(page, '.fab').click()
  await expect(panel).toBeVisible()
  return panel
}

// Runs one command of the page-level request code (main-world.js): the same
// path the queue runner uses, so it covers X's operation IDs, bearer and signing.
export function callMain(page, cmd, args = {}) {
  return page.evaluate(([cmd, args]) => new Promise((resolve) => {
    const id = `e2e-${Math.random()}`
    const done = (e) => {
      if (e.data?.__x_blocker__ !== 'response' || e.data.id !== id) return
      removeEventListener('message', done)
      resolve(e.data)
    }
    addEventListener('message', done)
    postMessage({ __x_blocker__: 'request', id, cmd, args }, location.origin)
  }), [cmd, args])
}

// Asks the background script something, the way the popup does (a service
// worker cannot message itself).
export async function background(msg) {
  const page = await session.context.newPage()
  await page.goto(`chrome-extension://${session.extensionId}/popup/popup.html`)
  const reply = await page.evaluate((m) => chrome.runtime.sendMessage(m), msg)
  await page.close()
  return reply
}

// X moves between pages without reloading. This does the same to a page: the URL
// changes through the History API, and a popstate makes X's own router render it
// (on a recorded page nothing renders, which is exactly what X's cached pages look like).
export function inApp(page, url, { popstate = true } = {}) {
  return page.evaluate(([u, pop]) => {
    history.pushState({}, '', u)
    if (pop) dispatchEvent(new PopStateEvent('popstate', { state: history.state }))
  }, [url, popstate])
}

// Samples what the panel or pill shows every 50 ms, to catch it vanishing, lagging
// behind the URL, or staying on a page it does not belong to. Read with `uiTimeline`.
export async function watchUi(page) {
  await page.evaluate(() => {
    clearInterval(window.__xbWatch?.timer)
    const w = (window.__xbWatch = { t0: performance.now(), log: [] })
    w.timer = setInterval(() => {
      const sr = document.querySelector('#xb-root')?.shadowRoot
      const panel = sr?.querySelector('.panel')
      const pill = sr?.querySelector('.fab')
      w.log.push({
        t: Math.round(performance.now() - w.t0),
        key: location.pathname + location.search,
        ui: panel?.isConnected ? 'panel' : pill?.isConnected ? 'pill' : 'none',
        title: panel?.isConnected ? panel.querySelector('.title')?.textContent ?? '' : null,
        sub: panel?.isConnected ? panel.querySelector('.sub')?.textContent ?? '' : pill?.isConnected ? pill.textContent : null,
      })
    }, 50)
  })
}

export async function uiTimeline(page) {
  return page.evaluate(() => { clearInterval(window.__xbWatch.timer); return window.__xbWatch.log })
}
