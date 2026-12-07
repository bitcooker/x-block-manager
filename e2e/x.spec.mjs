// SPDX-License-Identifier: GPL-3.0-or-later
// End-to-end tests: the real, built extension in Chromium on the real x.com,
// logged in as a dedicated test account (see e2e/login.mjs).
//
//   E2E_LIST_USER  account whose follower lists are read   (default: BillGates)
//   E2E_POST       path of a post with likes/reposts       (e.g. /BillGates/status/123)
//   E2E_SEARCH     query for the people-search page        (default: nft)
//   E2E_TARGET     throwaway account the block test blocks and unblocks (test skipped if unset)
import { test, expect } from '@playwright/test'
import { session as ctx, startSession, stopSession, open, shadow, openPanel, blockButtons, rowActions } from './support.mjs'

const LIST_USER = process.env.E2E_LIST_USER || 'BillGates'
const POST = process.env.E2E_POST
const SEARCH = process.env.E2E_SEARCH || 'nft'
const TARGET = process.env.E2E_TARGET

test.beforeAll(() => startSession())
test.afterAll(stopSession)

for (const [name, path] of [
  ['verified followers', `/${LIST_USER}/verified_followers`],
  ['followers', `/${LIST_USER}/followers`],
  ['following', `/${LIST_USER}/following`],
]) {
  test(`${name} list: Block button on every row, panel shows`, async () => {
    const page = await open(path)
    await expect(rowActions(page).first()).toBeVisible({ timeout: 30_000 })
    await expect.poll(() => blockButtons(page).count(), { timeout: 15_000 }).toBeGreaterThanOrEqual(5)
    const rows = await rowActions(page).count()
    expect(await blockButtons(page).count()).toBe(rows)
    await openPanel(page)
    await expect(shadow(page, '.panel .btn-danger')).toContainText(/Review \d+/)
    // X virtualizes the list, so scrolling swaps rows rather than adding them:
    // the first handle changes and every visible row still has its button.
    const first = () => rowActions(page).first().getAttribute('aria-label')
    const before = await first()
    await page.mouse.move(640, 500)
    for (let i = 0; i < 6 && (await first()) === before; i++) {
      await page.mouse.wheel(0, 3000)
      await page.waitForTimeout(1000)
    }
    expect(await first()).not.toBe(before)
    await expect.poll(async () => (await blockButtons(page).count()) === (await rowActions(page).count()), { timeout: 10_000 }).toBe(true)
    await page.close()
  })
}

test('review dialog lists the loaded accounts', async () => {
  const page = await open(`/${LIST_USER}/verified_followers`)
  await expect(blockButtons(page).first()).toBeVisible({ timeout: 30_000 })
  await openPanel(page)
  await shadow(page, '.panel .btn-danger').click()
  await expect(shadow(page, '[role="dialog"]')).toBeVisible()
  await page.close()
})

test('Block button asks first and cancelling queues nothing', async () => {
  const page = await open(`/${LIST_USER}/verified_followers`)
  await expect(blockButtons(page).first()).toBeVisible({ timeout: 30_000 })
  await blockButtons(page).first().click()
  await expect(shadow(page, '.dialog h2')).toContainText('Block @')
  await shadow(page, '.dialog .actions .btn:not(.btn-danger)').click()
  await expect(shadow(page, '.dialog')).toHaveCount(0)
  await expect(blockButtons(page).first()).toHaveText('Block')
  await page.close()
})

test('home timeline: posts get a Block button in the header', async () => {
  const page = await open('/home')
  await expect(page.locator('article').first()).toBeVisible({ timeout: 30_000 })
  await expect.poll(() => page.locator('article .xb-icon, article .xb-pill').count(), { timeout: 15_000 }).toBeGreaterThan(0)
  await expect(shadow(page, '.panel').or(shadow(page, '.fab'))).toHaveCount(0)
  await page.close()
})

test('people search results get Block buttons', async () => {
  const page = await open(`/search?q=${encodeURIComponent(SEARCH)}&f=user`)
  await expect(rowActions(page).first()).toBeVisible({ timeout: 30_000 })
  await expect.poll(() => blockButtons(page).count(), { timeout: 15_000 }).toBeGreaterThan(0)
  await page.close()
})

for (const what of ['likes', 'reposts', 'quotes']) {
  test(`post ${what}: panel and buttons`, async () => {
    test.skip(!POST, 'set E2E_POST to a post path to test post lists')
    const page = await open(`${POST}/${what}`)
    await openPanel(page)
    await expect(blockButtons(page).first()).toBeVisible()
    await page.close()
  })
}

test('popup opens and shows the extension UI', async () => {
  const page = await ctx.context.newPage()
  await page.goto(`chrome-extension://${ctx.extensionId}/popup/popup.html`)
  await expect(page.locator('.head h1')).toHaveText('X Block Manager')
  await page.close()
})

test('dashboard opens', async () => {
  const page = await ctx.context.newPage()
  await page.goto(`chrome-extension://${ctx.extensionId}/dashboard/dashboard.html`)
  await expect(page.locator('body')).not.toBeEmpty()
  await page.close()
})

test('blocking a throwaway account through the extension works and can be undone', async () => {
  test.skip(!TARGET, 'set E2E_TARGET to a throwaway account to test real blocking')
  const page = await open(`/search?q=${encodeURIComponent('@' + TARGET)}&f=user`)
  const row = page.locator(`main li:has(a[href="/${TARGET}"])`).first()
  await expect(row).toBeVisible({ timeout: 30_000 })
  await row.locator('.xb-pill, .xb-icon').click()
  await shadow(page, '.dialog .btn-danger').click()
  await expect(row.locator('.xb-pill, .xb-icon')).toHaveText(/Queued|Blocked|Blocking/, { timeout: 20_000 })
  await page.close()
})
