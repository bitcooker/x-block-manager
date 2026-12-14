// SPDX-License-Identifier: GPL-3.0-or-later
// The extension on recorded copies of x.com's pages: deterministic, no login,
// no network, so it can gate a release. When X changes its UI, re-record
// (npm run e2e:record); a failure here then says what the extension must adapt to.
import { test, expect } from '@playwright/test'
import { session as ctx, shadow, openPanel, blockButtons, rowActions, background, inApp, watchUi, uiTimeline } from '../support.mjs'
import { startMock, stopMock, openMock } from './support.mjs'
import { pages, LIST_USER } from './pages.mjs'

test.beforeAll(startMock)
test.afterAll(stopMock)
test.beforeEach(() => { ctx.errors.length = 0 })
test.afterEach(() => { expect(ctx.errors, 'errors thrown by extension scripts').toEqual([]) })

const lists = pages.filter((p) => p.ready.includes('li'))

async function review(page) {
  await openPanel(page)
  await shadow(page, '.panel .btn-danger').click()
  const dialog = shadow(page, '[role="dialog"]')
  await expect(dialog).toBeVisible()
  return dialog
}

for (const { name, url } of lists) {
  test.describe(name, () => {
    test('every row gets a Block button, beside X\'s own button', async () => {
      const page = await openMock(url)
      const rows = rowActions(page)
      await expect(blockButtons(page).first()).toBeVisible({ timeout: 15_000 })
      const n = await rows.count()
      expect(n).toBeGreaterThan(3)
      await expect(blockButtons(page)).toHaveCount(await blockButtons(page).count()) // settled
      // One per row in the list; the sidebar may add its own.
      expect(await blockButtons(page).count()).toBeGreaterThanOrEqual(n)
      expect(await page.locator('nav .xb-pill, nav .xb-icon, header .xb-pill, header .xb-icon').count()).toBe(0)
      await page.close()
    })

    test('the panel reviews exactly the rows of the list', async () => {
      const page = await openMock(url)
      await expect(blockButtons(page).first()).toBeVisible({ timeout: 15_000 })
      const inList = await rowActions(page).count()
      const dialog = await review(page)
      const handles = await dialog.locator('a.hd').evaluateAll((els) => els.map((e) => e.textContent))
      expect(handles.length).toBe(inList)
      expect(new Set(handles).size).toBe(handles.length)
      await page.close()
    })
  })
}

test('verified followers: the verified flag comes from the page\'s inline data', async () => {
  const page = await openMock('/' + (pages.find((p) => p.name === 'verified_followers').url.split('/')[1]) + '/verified_followers')
  await expect(blockButtons(page).first()).toBeVisible({ timeout: 15_000 })
  const dialog = await review(page)
  await dialog.getByText('Hide verified').click()
  await expect(dialog).toContainText(/hide every account|Nothing to review/i)
  await page.close()
})

test('Select all, unticking and Cancel', async () => {
  const page = await openMock(lists[0].url)
  await expect(blockButtons(page).first()).toBeVisible({ timeout: 15_000 })
  const dialog = await review(page)
  const all = dialog.getByLabel('Select all')
  const boxes = dialog.locator('input[type="checkbox"]:not(label:has-text("Select all") input)')
  const total = await boxes.count()
  const ticked = () => boxes.evaluateAll((els) => els.filter((e) => e.checked).length)
  await all.check()
  expect(await ticked()).toBe(total)
  await all.uncheck()
  expect(await ticked()).toBe(0)
  await all.check()
  await boxes.nth(0).uncheck()
  await expect(dialog.getByRole('button', { name: /^Block \d+$/ })).toContainText(String(total - 1))
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(dialog).toHaveCount(0)
  expect((await background({ type: 'state:get' })).counts.queue).toBe(0)
  await page.close()
})

test('the panel is not re-created on updates (no blink)', async () => {
  const page = await openMock(lists[0].url)
  await expect(blockButtons(page).first()).toBeVisible({ timeout: 15_000 })
  const panel = await openPanel(page)
  await panel.evaluate((el) => {
    window.__xbSwaps = 0
    new MutationObserver((r) => { window.__xbSwaps += r.length }).observe(el.parentNode, { childList: true })
  })
  // Adding a row makes the extension update its panel.
  await page.evaluate(() => {
    const li = document.querySelector('main li')
    li.parentNode.append(li.cloneNode(true))
  })
  await page.waitForTimeout(1500)
  expect(await page.evaluate(() => window.__xbSwaps)).toBe(0)
  await page.close()
})

test('the "About this account" page gets no Block button and no panel', async () => {
  const page = await openMock(pages.find((p) => p.name === 'about').url)
  await expect(page.getByText('Date joined')).toBeVisible()
  // Give the extension time to scan the page; it must still add nothing.
  await page.waitForTimeout(2500)
  expect(await page.locator('.xb-pill, .xb-icon').count()).toBe(0)
  await expect(shadow(page, '.panel').or(shadow(page, '.fab'))).toHaveCount(0)
  await page.close()
})

test('the home timeline gets no panel without a list', async () => {
  const page = await openMock('/home')
  await page.waitForTimeout(2000)
  await expect(shadow(page, '.panel')).toHaveCount(0)
  await page.close()
})

// X moves between pages without reloading, and often without re-rendering what is
// already on screen. The recorded pages never re-render, so these URL changes are
// exactly that: the panel and pill must follow the URL, not the DOM.
const FOLLOWERS = `/${LIST_USER}/followers`
const FOLLOWING = `/${LIST_USER}/following`
const VERIFIED = `/${LIST_USER}/verified_followers`
const TITLE = { [FOLLOWING]: `Accounts @${LIST_USER} follows`, [VERIFIED]: `Verified followers of @${LIST_USER}` }

// A page on the followers list, with the panel open or minimized to the pill, and a sampler running.
async function listPage(mode) {
  const page = await openMock(FOLLOWERS)
  await expect(blockButtons(page).first()).toBeVisible({ timeout: 15_000 })
  await openPanel(page)
  if (mode === 'pill') {
    await shadow(page, '.panel .min').click()
    await expect(shadow(page, '.fab')).toBeVisible()
  }
  await watchUi(page)
  return page
}
const elapsed = (page) => page.evaluate(() => Math.round(performance.now() - window.__xbWatch.t0))

// What the panel or pill says once settled: the title (panel) or the loaded count (pill).
function expectDescribes(sample, url, mode) {
  expect(sample.ui, `${mode} on ${url}`).toBe(mode)
  if (mode === 'panel') expect(sample.title).toBe(TITLE[url])
  else expect(sample.sub).toMatch(/\d+ loaded/)
}

for (const mode of ['panel', 'pill']) {
  test.describe(`in-app navigation, ${mode}`, () => {
    test('moving to another list keeps it on screen and relabels it at once', async () => {
      const page = await listPage(mode)
      const from = await elapsed(page)
      await inApp(page, FOLLOWING, { popstate: false })
      // A page that never re-renders is picked up after X has been quiet for a while.
      await page.waitForTimeout(4200)
      const log = (await uiTimeline(page)).filter((s) => s.t >= from)
      expect(log.filter((s) => s.ui === 'none'), 'it never leaves the screen while the next list loads').toEqual([])
      if (mode === 'panel') expect(log.filter((s) => s.t >= from + 500 && s.title !== TITLE[FOLLOWING])).toEqual([])
      expectDescribes(log.at(-1), FOLLOWING, mode)
      await page.close()
    })

    test('leaving the list removes it promptly, though nothing on the page changes', async () => {
      const page = await listPage(mode)
      const from = await elapsed(page)
      await inApp(page, '/home', { popstate: false })
      await page.waitForTimeout(1800)
      const log = (await uiTimeline(page)).filter((s) => s.t >= from)
      const gone = log.find((s) => s.ui === 'none')
      expect(gone, 'it disappears').toBeTruthy()
      expect(gone.t - from, 'within half a second of the URL change').toBeLessThan(500)
      expect(log.filter((s) => s.t >= gone.t && s.ui !== 'none'), 'and stays away').toEqual([])
      await page.close()
    })

    test('a list reached without any re-render still gets its panel', async () => {
      const page = await listPage(mode)
      await inApp(page, '/home', { popstate: false })
      await expect(shadow(page, '.panel').or(shadow(page, '.fab'))).toHaveCount(0)
      await inApp(page, VERIFIED, { popstate: false })
      await expect(shadow(page, mode === 'panel' ? '.panel' : '.fab')).toBeVisible({ timeout: 6000 })
      await page.waitForTimeout(500)
      expectDescribes((await uiTimeline(page)).at(-1), VERIFIED, mode)
      await page.close()
    })

    test('a burst of navigations ends in the state of the last page', async () => {
      const page = await listPage(mode)
      await page.evaluate((urls) => { for (const u of urls) history.pushState({}, '', u) }, ['/home', FOLLOWING, '/explore', VERIFIED, '/home', FOLLOWING])
      await page.waitForTimeout(4200)
      expectDescribes((await uiTimeline(page)).at(-1), FOLLOWING, mode)
      await page.close()
    })
  })
}

// A single-line title that ends in an ellipsis clips at its box. A font whose content
// area is taller than the line (Windows' fallback for the bold weight is one) then loses
// the bottom of its letters: the "g" in "Manager". The boxes keep padding for that. The
// test makes the line box 3 px shorter than whatever font is installed needs, so it fails
// on any machine, not only on ones that have such a font.
for (const [name, path, selector] of [
  ['dashboard title', 'dashboard/dashboard.html', '.brand-text span'],
  ['popup heading', 'popup/popup.html', '.now-title'],
]) {
  test(`the ${name} leaves room for tall glyphs and descenders`, async () => {
    const page = await ctx.context.newPage()
    await page.goto(`chrome-extension://${ctx.extensionId}/${path}`)
    const title = page.locator(selector).first()
    await expect(title).toBeVisible()
    const room = await title.evaluate((el, shortfall) => {
      // The text's own box (ascent to descent) against the box that clips it.
      const range = document.createRange()
      range.selectNodeContents(el)
      el.style.lineHeight = `${range.getBoundingClientRect().height - shortfall}px`
      const text = range.getBoundingClientRect()
      const clip = el.getBoundingClientRect()
      return { above: clip.top - text.top, below: text.bottom - clip.bottom }
    }, 3)
    expect(room.above, 'px of the text cut off at the top').toBeLessThanOrEqual(0.5)
    expect(room.below, 'px of the text cut off at the bottom').toBeLessThanOrEqual(0.5)
    await page.close()
  })
}
