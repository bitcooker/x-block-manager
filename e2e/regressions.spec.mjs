// SPDX-License-Identifier: GPL-3.0-or-later
// Regression tests for the places this extension has broken before (see the
// git history: mentions, post header placement, modal lists, virtualized
// lists, the panel's state, the page-level request code) and where X's UI
// changes hit it first. Read-only: nothing here blocks an account.
import { test, expect } from '@playwright/test'
import {
  session as ctx, startSession, stopSession, open, shadow, openPanel, blockButtons, rowActions, callMain, background,
  inApp, watchUi, uiTimeline,
} from './support.mjs'

const LIST_USER = process.env.E2E_LIST_USER || 'BillGates'

test.beforeAll(() => startSession())
test.afterAll(stopSession)
// A script error from the extension on any page fails the test that caused it.
test.beforeEach(() => { ctx.errors.length = 0 })
test.afterEach(() => { expect(ctx.errors, 'errors thrown by extension scripts').toEqual([]) })

async function review(page) {
  await openPanel(page)
  await shadow(page, '.panel .btn-danger').click()
  const dialog = shadow(page, '[role="dialog"]')
  await expect(dialog).toBeVisible()
  return dialog
}

const box = (locator) => locator.boundingBox()
const overlap = (a, b) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height

// ---- request code in the page (main-world.js) -----------------------------

test.describe('page-level request code', () => {
  test('knows the logged-in account, so the queue can run', async () => {
    const page = await open('/home')
    const r = await ctx.worker.evaluate(async () => {
      const [tab] = await chrome.tabs.query({ url: 'https://x.com/*' })
      return chrome.tabs.sendMessage(tab.id, { type: 'tab:ping' })
    })
    expect(r).toMatchObject({ ok: true, loggedIn: true })
    expect(r.viewerId).toMatch(/^\d+$/)
    await page.close()
  })

  test('resolves a handle to its ID (operation ID and bearer discovery)', async () => {
    const page = await open('/home')
    const r = await callMain(page, 'resolve', { screenName: LIST_USER })
    expect(r.ok, JSON.stringify(r.error)).toBe(true)
    expect(r.result.id).toMatch(/^\d+$/)
    expect(r.result.screenName.toLowerCase()).toBe(LIST_USER.toLowerCase())
    await page.close()
  })

  test('reports a missing account as not found, not as a crash', async () => {
    const page = await open('/home')
    const r = await callMain(page, 'resolve', { screenName: 'zz_xb_no_such_account_8472' })
    expect(r.ok).toBe(false)
    expect(r.error.code).toBe('not_found')
    await page.close()
  })

  test('refuses to block yourself and rejects malformed IDs', async () => {
    const page = await open('/home')
    const { viewerId } = (await callMain(page, 'status')).result
    expect((await callMain(page, 'block', { userId: viewerId })).error.message).toMatch(/yourself/i)
    expect((await callMain(page, 'block', { userId: 'abc' })).error.code).toBe('invalid')
    expect((await callMain(page, 'unblock', { userId: '1; drop' })).error.code).toBe('invalid')
    await page.close()
  })
})

// ---- account rows -----------------------------------------------------------

test.describe('account lists', () => {
  test('every row has exactly one Block button, right beside X\'s own button', async () => {
    const page = await open(`/${LIST_USER}/verified_followers`)
    await expect.poll(() => blockButtons(page).count(), { timeout: 30_000 }).toBeGreaterThanOrEqual(2)
    const rows = page.locator('main li:has(button[data-slot="xds-button"])')
    const n = await rows.count()
    for (let i = 0; i < n; i++) {
      const row = rows.nth(i)
      expect(await row.locator('.xb-pill, .xb-icon').count(), `row ${i}`).toBe(1)
      const mine = await box(row.locator('.xb-pill, .xb-icon'))
      const theirs = await box(row.locator('button[data-slot="xds-button"]'))
      expect(overlap(mine, theirs), `row ${i}: overlaps X's button`).toBe(false)
      expect(mine.x + mine.width, `row ${i}: after Follow`).toBeLessThanOrEqual(theirs.x + 1)
      expect(Math.abs(mine.y + mine.height / 2 - (theirs.y + theirs.height / 2)), `row ${i}: same line`).toBeLessThan(6)
    }
    await page.close()
  })

  test('the verified badge never becomes the row\'s button, and is not covered', async () => {
    const page = await open(`/${LIST_USER}/verified_followers`)
    await expect(blockButtons(page).first()).toBeVisible({ timeout: 30_000 })
    const badge = page.locator('main li [aria-haspopup="dialog"]').first()
    await expect(badge).toBeVisible()
    expect(overlap(await box(badge), await box(blockButtons(page).first()))).toBe(false)
    await page.close()
  })

  test('the sidebar may get buttons but is never counted in the list; nav and header get none', async () => {
    const page = await open(`/${LIST_USER}/followers`)
    await expect(blockButtons(page).first()).toBeVisible({ timeout: 30_000 })
    await page.waitForTimeout(1500)
    expect(await page.locator('nav .xb-pill, nav .xb-icon, header .xb-pill, header .xb-icon').count()).toBe(0)
    const inList = await rowActions(page).count()
    const dialog = await review(page)
    expect(await dialog.locator('a.hd').count()).toBe(inList)
    await page.close()
  })

  test('mentions in bios are never turned into buttons', async () => {
    const page = await open(`/${LIST_USER}/followers`)
    await expect(blockButtons(page).first()).toBeVisible({ timeout: 30_000 })
    expect(await page.locator('main li a[href^="/"] .xb-pill, main li [dir="auto"] .xb-pill, main li [dir="auto"] .xb-icon').count()).toBe(0)
    expect(await blockButtons(page).count()).toBe(await rowActions(page).count())
    await page.close()
  })

  test('buttons survive scrolling away and back, without duplicates', async () => {
    const page = await open(`/${LIST_USER}/followers`)
    await expect(blockButtons(page).first()).toBeVisible({ timeout: 30_000 })
    await page.mouse.move(640, 500)
    for (let i = 0; i < 3; i++) { await page.mouse.wheel(0, 2500); await page.waitForTimeout(800) }
    for (let i = 0; i < 3; i++) { await page.mouse.wheel(0, -2500); await page.waitForTimeout(800) }
    const rows = page.locator('main li:has(button[data-slot="xds-button"])')
    for (let i = 0; i < await rows.count(); i++) {
      expect(await rows.nth(i).locator('.xb-pill, .xb-icon').count(), `row ${i}`).toBe(1)
    }
    await page.close()
  })

  test('switching tabs inside X re-labels the panel and re-buttons the new rows', async () => {
    const page = await open(`/${LIST_USER}/followers`)
    await openPanel(page)
    await expect(shadow(page, '.panel')).toContainText(`Followers of @${LIST_USER}`)
    await page.getByRole('tab', { name: /verified followers/i }).click()
    await expect(page).toHaveURL(/verified_followers/)
    await expect(shadow(page, '.panel')).toContainText(`Verified followers of @${LIST_USER}`)
    await expect.poll(async () => (await blockButtons(page).count()) === (await rowActions(page).count()), { timeout: 15_000 }).toBe(true)
    await page.getByRole('tab', { name: /^following$/i }).click()
    await expect(shadow(page, '.panel')).toContainText(`Accounts @${LIST_USER} follows`)
    await page.close()
  })

  test('the profile\'s own header gets no mass-block panel', async () => {
    const page = await open(`/${LIST_USER}`)
    await expect(page.locator('main')).toBeVisible()
    await page.waitForTimeout(2000)
    await expect(shadow(page, '.panel').or(shadow(page, '.fab'))).toHaveCount(0)
    await page.close()
  })

  test('on a phone-sized screen the panel fits and buttons turn compact', async () => {
    const page = await open(`/${LIST_USER}/followers`, { viewport: { width: 420, height: 800 } })
    await expect(blockButtons(page).first()).toBeVisible({ timeout: 30_000 })
    await openPanel(page)
    const panel = await box(shadow(page, '.panel'))
    expect(panel.x).toBeGreaterThanOrEqual(0)
    expect(panel.x + panel.width).toBeLessThanOrEqual(420)
    expect(panel.y + panel.height).toBeLessThanOrEqual(800)
    await page.close()
  })
})

// ---- posts ---------------------------------------------------------------------

test.describe('posts', () => {
  test('header buttons: one per post, before the more menu, never on mentions or quoted cards', async () => {
    const page = await open('/home')
    await expect(page.locator('article').first()).toBeVisible({ timeout: 30_000 })
    await expect.poll(() => page.locator('article .xb-icon, article .xb-pill').count(), { timeout: 15_000 }).toBeGreaterThan(0)
    expect(await page.locator('article article .xb-icon, article article .xb-pill').count(), 'quoted cards').toBe(0)
    expect(await page.locator('article [dir="auto"] a .xb-icon, article [dir="auto"] a .xb-pill').count(), 'mentions').toBe(0)
    const articles = page.locator('article')
    const n = Math.min(await articles.count(), 8)
    for (let i = 0; i < n; i++) {
      const a = articles.nth(i)
      if (await a.locator('article').count()) continue
      const mine = a.locator('.xb-icon, .xb-pill')
      const count = await mine.count()
      expect(count, `post ${i}`).toBeLessThanOrEqual(1)
      if (!count) continue
      const menu = a.locator('button[aria-haspopup="menu"]').first()
      if (!(await menu.count())) continue
      const m = await box(menu), b = await box(mine.first())
      expect(b.x + b.width, `post ${i}: before the more menu`).toBeLessThanOrEqual(m.x + 1)
      expect(Math.abs(b.y + b.height / 2 - (m.y + m.height / 2)), `post ${i}: in the header row`).toBeLessThan(20)
    }
    await page.close()
  })

  test('an opened post: button in the author header, not on the verified badge, replies are listed', async () => {
    const home = await open(`/${LIST_USER}`)
    await home.waitForTimeout(3000)
    const href = await home.evaluate(() => [...document.querySelectorAll('main a[href*="/status/"]')]
      .map((a) => a.getAttribute('href')).find((h) => /^\/[^/]+\/status\/\d+$/.test(h)) ?? null)
    await home.close()
    test.skip(!href, 'no post found on the test profile')
    const page = await open(href)
    await expect(page.locator('main article').first()).toBeVisible({ timeout: 30_000 })
    await expect.poll(() => page.locator('main article .xb-icon, main article .xb-pill').count(), { timeout: 15_000 }).toBeGreaterThan(0)
    const first = page.locator('main article').first()
    const mine = first.locator('.xb-icon, .xb-pill')
    expect(await mine.count()).toBe(1)
    const badges = first.locator('[aria-haspopup="dialog"]')
    for (let i = 0; i < await badges.count(); i++) {
      expect(overlap(await box(mine.first()), await box(badges.nth(i)))).toBe(false)
    }
    await page.close()
  })
})

// ---- search --------------------------------------------------------------------

test('people search: one button per row and a context-aware panel', async () => {
  const page = await open(`/search?q=${encodeURIComponent(process.env.E2E_SEARCH || 'nft')}&f=user`)
  await expect(rowActions(page).first()).toBeVisible({ timeout: 30_000 })
  await expect.poll(() => blockButtons(page).count(), { timeout: 15_000 }).toBeGreaterThan(0)
  await openPanel(page)
  await expect(shadow(page, '.panel')).toContainText('Search results for')
  await page.close()
})

// ---- the panel ------------------------------------------------------------------

test.describe('panel', () => {
  test('remembers being minimized across a reload', async () => {
    const page = await open(`/${LIST_USER}/verified_followers`)
    await openPanel(page)
    await shadow(page, '.panel [aria-label="Minimize X Block Manager panel"], .panel [title="Minimize"]').first().click()
    await expect(shadow(page, '.fab')).toBeVisible()
    await page.reload()
    await expect(shadow(page, '.fab')).toBeVisible({ timeout: 30_000 })
    await expect(shadow(page, '.panel')).toHaveCount(0)
    await shadow(page, '.fab').click()
    await expect(shadow(page, '.panel')).toBeVisible()
    await page.close()
  })

  test('counts the loaded accounts and lets scrolling load more ("Load all")', async () => {
    const page = await open(`/${LIST_USER}/followers`)
    await openPanel(page)
    await expect(shadow(page, '.panel')).toContainText(/\d+ loaded|loaded/i)
    const loaded = async () => Number((await shadow(page, '.panel').innerText()).match(/(\d[\d,]*)\s+loaded/i)?.[1].replace(/,/g, '') ?? 0)
    const before = await loaded()
    expect(before).toBeGreaterThan(0)
    await ctx.worker.evaluate(async () => {
      const tabs = await chrome.tabs.query({ url: 'https://x.com/*' })
      await chrome.tabs.sendMessage(tabs[0].id, { type: 'tab:loadAll' })
    })
    await expect.poll(loaded, { timeout: 60_000 }).toBeGreaterThan(before + 10)
    await page.close()
  })
})

test.describe('panel stability', () => {
  test('updates keep the same panel element instead of re-creating it (no blink)', async () => {
    const page = await open(`/${LIST_USER}/verified_followers`)
    await expect(blockButtons(page).first()).toBeVisible({ timeout: 30_000 })
    await openPanel(page)
    const panel = shadow(page, '.panel')
    const handle = await panel.elementHandle()
    // Count how often the panel is detached/attached while the list updates.
    await handle.evaluate((el) => {
      window.__xbSwaps = 0
      new MutationObserver((records) => { window.__xbSwaps += records.length }).observe(el.parentNode, { childList: true })
    })
    await page.mouse.wheel(0, 600)
    await page.waitForTimeout(1500)
    await page.mouse.wheel(0, 600)
    await page.waitForTimeout(1500)
    expect(await page.evaluate(() => window.__xbSwaps)).toBe(0)
    await page.close()
  })
})

// ---- review dialog ----------------------------------------------------------------

test.describe('review dialog', () => {
  test('lists each loaded account once, linking to its profile', async () => {
    const page = await open(`/${LIST_USER}/verified_followers`)
    await expect(blockButtons(page).first()).toBeVisible({ timeout: 30_000 })
    const dialog = await review(page)
    const links = dialog.locator('a.hd')
    const handles = await links.evaluateAll((els) => els.map((e) => e.textContent))
    expect(handles.length).toBeGreaterThanOrEqual(2)
    expect(new Set(handles).size).toBe(handles.length)
    expect(await links.first().getAttribute('href')).toMatch(/^https:\/\/x\.com\/[^/]+$/)
    await expect(dialog).toContainText(`Review ${handles.length} account`)
    await page.close()
  })

  test('Select all and unticking work, and Block shows the count', async () => {
    const page = await open(`/${LIST_USER}/followers`)
    await expect(blockButtons(page).first()).toBeVisible({ timeout: 30_000 })
    const dialog = await review(page)
    const all = dialog.getByLabel('Select all')
    const boxes = dialog.locator('input[type="checkbox"]:not(label:has-text("Select all") input)')
    const total = await boxes.count()
    expect(total).toBeGreaterThan(1)
    const ticked = () => boxes.evaluateAll((els) => els.filter((e) => e.checked).length)
    await all.check()
    expect(await ticked()).toBe(total)
    await all.uncheck()
    expect(await ticked()).toBe(0)
    await all.check()
    await boxes.nth(0).uncheck()
    expect(await ticked()).toBe(total - 1)
    await expect(dialog.getByRole('button', { name: /^Block \d+$/ })).toContainText(String(total - 1))
    await page.close()
  })

  test('"Hide verified" uses X\'s verified flag from its network responses', async () => {
    const page = await open(`/${LIST_USER}/verified_followers`)
    await expect(blockButtons(page).first()).toBeVisible({ timeout: 30_000 })
    const dialog = await review(page)
    await dialog.getByText('Hide verified').click()
    await expect(dialog).toContainText(/hide every account|Nothing to review/i)
    await page.close()
  })

  test('Cancel closes it and queues nothing', async () => {
    const page = await open(`/${LIST_USER}/verified_followers`)
    await expect(blockButtons(page).first()).toBeVisible({ timeout: 30_000 })
    const dialog = await review(page)
    await dialog.getByRole('button', { name: 'Cancel' }).click()
    await expect(dialog).toHaveCount(0)
    expect((await background({ type: 'state:get' })).counts.queue).toBe(0)
    await page.close()
  })
})

// ---- in-app navigation -------------------------------------------------------------

// X changes pages without reloading. The panel must follow the URL at once, never
// vanish while the next list loads, and never be left describing the page before.
test.describe('in-app navigation', () => {
  const FOLLOWING = `/${LIST_USER}/following`
  const VERIFIED = `/${LIST_USER}/verified_followers`
  const TITLE = {
    [`/${LIST_USER}/followers`]: `Followers of @${LIST_USER}`,
    [FOLLOWING]: `Accounts @${LIST_USER} follows`,
    [VERIFIED]: `Verified followers of @${LIST_USER}`,
  }
  const elapsed = (page) => page.evaluate(() => Math.round(performance.now() - window.__xbWatch.t0))

  async function listPage(path = `/${LIST_USER}/followers`) {
    const page = await open(path)
    await expect(blockButtons(page).first()).toBeVisible({ timeout: 30_000 })
    await openPanel(page)
    await watchUi(page)
    return page
  }

  test('switching list tabs keeps the panel on screen, relabelled at once', async () => {
    const page = await listPage()
    const from = await elapsed(page)
    await page.getByRole('tab', { name: /^following$/i }).click()
    await expect(page).toHaveURL(/\/following/)
    await expect.poll(async () => (await blockButtons(page).count()) === (await rowActions(page).count()) && (await rowActions(page).count()) > 0, { timeout: 20_000 }).toBe(true)
    await page.waitForTimeout(1000)
    const log = (await uiTimeline(page)).filter((s) => s.t >= from)
    expect(log.filter((s) => s.ui === 'none'), 'the panel never leaves the screen').toEqual([])
    expect(log.filter((s) => s.t >= from + 500 && s.title !== TITLE[FOLLOWING]), 'and is labelled for the page it is on').toEqual([])
    expect(log.at(-1).sub).toMatch(/\d+ loaded/)
    await page.close()
  })

  test('going Home removes the panel promptly', async () => {
    const page = await listPage()
    const from = await elapsed(page)
    await page.locator('nav[aria-label="Primary"] a[href="/home"]').first().click()
    await expect(page).toHaveURL(/\/home/)
    await page.waitForTimeout(2500)
    const log = (await uiTimeline(page)).filter((s) => s.t >= from)
    const gone = log.find((s) => s.ui === 'none')
    expect(gone, 'it disappears').toBeTruthy()
    expect(gone.t - from, 'within half a second of the click').toBeLessThan(500)
    expect(log.filter((s) => s.t >= gone.t && s.ui !== 'none'), 'and stays away').toEqual([])
    await page.close()
  })

  test('rapid navigation between lists and other pages ends in the last page\'s state', async () => {
    const page = await listPage()
    // Several bursts through X's own router, each ending on a list.
    for (const [urls, last] of [
      [['/home', FOLLOWING, VERIFIED, '/explore', FOLLOWING], FOLLOWING],
      [[VERIFIED, '/home', `/${LIST_USER}/followers`, '/notifications', VERIFIED], VERIFIED],
      [['/explore', '/home', FOLLOWING], FOLLOWING],
    ]) {
      for (const u of urls) await inApp(page, u)
      await expect(page).toHaveURL(new RegExp(last.replace(/\//g, '\\/')))
      await expect(shadow(page, '.panel .title')).toHaveText(TITLE[last], { timeout: 15_000 })
      await expect.poll(async () => (await blockButtons(page).count()) === (await rowActions(page).count()) && (await rowActions(page).count()) > 0, { timeout: 20_000 }).toBe(true)
    }
    await page.close()
  })
})

// ---- extension pages ---------------------------------------------------------------

test.describe('extension pages', () => {
  for (const [name, path] of [['popup', 'popup/popup.html'], ['dashboard', 'dashboard/dashboard.html']]) {
    test(`${name}: renders its state without errors`, async () => {
      const page = await ctx.context.newPage()
      const errors = []
      page.on('pageerror', (e) => errors.push(e.message))
      page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
      await page.goto(`chrome-extension://${ctx.extensionId}/${path}`)
      await expect(page.locator('body')).not.toBeEmpty()
      await page.waitForTimeout(1500)
      expect(errors).toEqual([])
      expect(await page.locator('text=/\\{[a-z.]+\\}|undefined|NaN/').count(), 'raw placeholders or undefined values').toBe(0)
      await page.close()
    })
  }

  test('the background reports a consistent state', async () => {
    const r = await background({ type: 'state:get' })
    expect(r.runner.state).toBeTruthy()
    expect(Number.isFinite(r.counts.queue)).toBe(true)
    expect(r.settings.blockButtons).toMatch(/everywhere|lists|off/)
  })
})
