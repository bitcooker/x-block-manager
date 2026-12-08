// SPDX-License-Identifier: GPL-3.0-or-later
// Re-records the mock's pages from the real x.com (needs the logged-in e2e
// profile: `npm run e2e:login`). Run it when X changes its UI, then run
// `npm run e2e:mock`: failures show what the extension must adapt to.
//
// A fixture is self-contained: the rendered DOM with X's scripts removed, its
// stylesheets inlined (layout code measures elements) and the page's inline
// data scripts (where X embeds a list's first accounts) kept, so the
// extension meets the same input it gets from the real site.
import { chromium } from '@playwright/test'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { pages } from './pages.mjs'
import { profileDir } from '../support.mjs'

const outDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'fixtures')
await mkdir(outDir, { recursive: true })

const context = await chromium.launchPersistentContext(profileDir, { channel: 'chromium', headless: false, viewport: { width: 1280, height: 900 } })
try {
  // `npm run e2e:record -- about` re-records only the named pages.
const only = process.argv.slice(2)
for (const { name, url, ready } of pages.filter((p) => !only.length || only.includes(p.name))) {
    const page = await context.newPage()
    let documentHtml = ''
    page.on('response', async (res) => {
      if (res.request().resourceType() === 'document' && res.url().startsWith('https://x.com/') && !documentHtml) {
        documentHtml = await res.text().catch(() => '')
      }
    })
    await page.goto(`https://x.com${url}`)
    await page.waitForSelector(ready, { timeout: 45_000 }).catch(() => { throw new Error(`${name}: ${url} did not render (logged in?)`) })
    await page.waitForTimeout(2500)

    // The server's HTML carries the data scripts; the DOM no longer does.
    const dataScripts = [...documentHtml.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)]
      .map((m) => m[1]).filter((code) => code.includes('rest_id'))

    const html = await page.evaluate(() => {
      const css = [...document.styleSheets].map((sheet) => {
        try { return [...sheet.cssRules].map((r) => r.cssText).join('\n') } catch { return '' }
      }).join('\n')
      const root = document.documentElement.cloneNode(true)
      root.querySelectorAll('script, link, noscript, iframe, style, #xb-root').forEach((el) => el.remove())
      const style = document.createElement('style')
      style.textContent = css
      root.querySelector('head').append(style)
      return `<!doctype html>${root.outerHTML}`
    })

    // Like X's own, each data script removes itself once it has run.
    const scripts = dataScripts.map((code) => `<script>try{${code}}catch(e){}document.currentScript.remove()</script>`).join('')
    const body = html.replace('</head>', `${scripts}</head>`)
    await writeFile(path.join(outDir, `${name}.html`), body)
    console.log(`${name}: ${(body.length / 1024).toFixed(0)} KB, ${dataScripts.length} data script(s)`)
    await page.close()
  }
} finally {
  await context.close()
}
