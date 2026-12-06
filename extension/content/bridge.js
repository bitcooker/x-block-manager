// SPDX-License-Identifier: GPL-3.0-or-later
// Isolated-world content script: relays commands between the extension
// (background/popup/dashboard) and the MAIN-world script, and executes the
// block queue while this tab is the active runner.
(() => {
  'use strict'

  const TAG = '__x_blocker__'
  // Firefox: promise-based `browser`; Chrome: promise-based `chrome` (MV3).
  const browser = globalThis.browser ?? globalThis.chrome
  const pending = new Map()
  let seq = 0

  // X renders a page's first data (a list's first accounts) into the HTML as
  // inline scripts that delete themselves once run, so no network request
  // carries it. The observer sees each script as the parser inserts it; the
  // background keeps only the accounts in it.
  // The parser may insert a script before its text is complete, so a script is
  // read when it removes itself (or, if it stays, once the document is parsed).
  const scripts = new Set()
  const sent = new WeakSet()
  const readScript = (node) => {
    scripts.delete(node)
    if (sent.has(node)) return
    const text = node.textContent
    if (!text || !text.includes('rest_id')) return
    sent.add(node)
    browser.runtime.sendMessage({ type: 'capture:script', text }).catch(() => {})
  }
  new MutationObserver((records) => {
    for (const { addedNodes, removedNodes } of records) {
      for (const node of addedNodes) if (node.nodeName === 'SCRIPT' && !node.src) scripts.add(node)
      for (const node of removedNodes) if (node.nodeName === 'SCRIPT' && !node.src) readScript(node)
    }
  }).observe(document, { childList: true, subtree: true })
  document.addEventListener('DOMContentLoaded', () => { for (const node of [...scripts]) readScript(node) })

  window.addEventListener('message', (ev) => {
    if (ev.source !== window || ev.origin !== location.origin) return
    const msg = ev.data
    if (msg?.[TAG] === 'capture') {
      // Chrome: response bodies from content/capture-hook.js (background re-validates).
      if (typeof msg.url === 'string' && typeof msg.text === 'string') {
        browser.runtime.sendMessage({ type: 'capture:body', url: msg.url, text: msg.text }).catch(() => {})
      }
      return
    }
    if (!msg || msg[TAG] !== 'response' || !pending.has(msg.id)) return
    const { resolve, reject, timer } = pending.get(msg.id)
    clearTimeout(timer)
    pending.delete(msg.id)
    if (msg.ok) resolve(msg.result)
    else reject(Object.assign(new Error(msg.error?.message ?? 'error'), msg.error))
  })

  function callMain(cmd, args, timeoutMs = 30_000) {
    const id = `${Date.now()}-${++seq}-${Math.random().toString(36).slice(2)}`
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id)
        reject(Object.assign(new Error(`Page did not answer "${cmd}"`), { code: 'timeout' }))
      }, timeoutMs)
      pending.set(id, { resolve, reject, timer })
      window.postMessage({ [TAG]: 'request', id, cmd, args }, location.origin)
    })
  }

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
  const send = async (msg) => {
    const res = await browser.runtime.sendMessage(msg)
    if (res && typeof res === 'object' && '__error' in res) throw new Error(res.__error)
    return res
  }
  const errInfo = (e) => ({ code: e?.code ?? 'error', message: String(e?.message ?? e), retryAt: e?.retryAt, scope: e?.scope })

  // ---- queue runner -------------------------------------------------------

  let running = false
  let runToken = null
  // The loop's waits end early when the background nudges it (tab:run), e.g.
  // when a cooldown is over but this background tab's timers are throttled.
  let wake = null
  const nap = (ms) => new Promise((resolve) => {
    const done = () => { clearTimeout(timer); wake = null; resolve() }
    const timer = setTimeout(done, ms)
    wake = done
  })

  // Returns { res, blockRequested }. The delay between blocks only matters
  // after a real block request; skipped accounts move on immediately.
  async function processItem(item) {
    let target = item
    if (!target.id) {
      try {
        const r = await callMain('resolve', { screenName: item.screenName })
        // The page channel is shared with X's own scripts; never trust a reply
        // that doesn't match what was asked, so a forged answer can't redirect a block.
        if (!/^\d{1,20}$/.test(String(r?.id)) || String(r?.screenName).toLowerCase() !== item.screenName.toLowerCase()) {
          throw Object.assign(new Error('Unexpected lookup result'), { code: 'invalid' })
        }
        target = { ...item, id: String(r.id), screenName: r.screenName }
      } catch (e) {
        return { res: await send({ type: 'runner:result', item, outcome: 'failed', error: errInfo(e) }) }
      }
      const check = await send({ type: 'runner:check', item: target })
      if (check?.skip) {
        return { res: await send({ type: 'runner:result', item: target, outcome: 'skipped', reason: check.skip }) }
      }
    }
    try {
      if (target.action === 'unblock') {
        await callMain('unblock', { userId: target.id })
        return { blockRequested: true, res: await send({ type: 'runner:result', item: target, outcome: 'unblocked' }) }
      }
      await callMain('block', { userId: target.id })
      return { blockRequested: true, res: await send({ type: 'runner:result', item: target, outcome: 'blocked' }) }
    } catch (e) {
      return { blockRequested: true, res: await send({ type: 'runner:result', item: target, outcome: 'failed', error: errInfo(e) }) }
    }
  }

  // A restart while the loop is sleeping just swaps the token it uses.
  async function runLoop() {
    if (running) return
    running = true
    try {
      const status = await callMain('status', {}, 10_000)
      if (!status.loggedIn) {
        await send({ type: 'runner:fatal', token: runToken, error: { code: 'auth', message: 'Not logged in to x.com in this tab' } })
        return
      }
      for (;;) {
        const next = await send({ type: 'runner:next', token: runToken })
        if (!next || next.stop) break
        if (next.waitMs) {
          await nap(Math.min(next.waitMs, 20_000))
          continue
        }
        const { res, blockRequested } = await processItem(next.item)
        if (res?.stop) break
        // Wait only after an actual block call; a handle lookup that ended in a
        // skip just gets a short breather so lookups aren't fired back to back.
        // The pause after a block is never cut short, so a nudge can't speed blocking up.
        await sleep(blockRequested ? (next.delayMs ?? 4000) : 800)
      }
    } catch {
      // A hiccup (the page or the background didn't answer in time) isn't fatal:
      // the loop just ends, and the background notices and starts it again.
    } finally {
      running = false
    }
  }

  // ---- auto-scroll collector ----------------------------------------------

  let scrolling = false
  // Set while a step is waiting, so Stop ends that wait at once.
  let settling = null
  // The container found last time; resolving it costs style lookups on every
  // element of a loaded list, which is what made Load all crawl.
  let scrollCache = null
  // List rows always link to a profile; this spots a freshly loaded batch
  // without relying on X's test ids, which come and go.
  const PROFILE_LINK = 'a[href^="/"]'

  function looksLikeRow(node) {
    if (node?.nodeType !== 1) return false
    if (node.matches?.('article')) return true
    const href = node.querySelector?.(PROFILE_LINK)?.getAttribute('href') ?? ''
    return /^\/[A-Za-z0-9_]{1,15}\/?$/.test(href)
  }

  function isScroller(el) {
    if (!el || el.nodeType !== 1) return false
    // The page itself is the usual scroller on X; its overflow is 'visible'.
    if (el === document.scrollingElement || el === document.documentElement) return el.scrollHeight > el.clientHeight + 50
    if (el.scrollHeight <= el.clientHeight + 50) return false
    const oy = getComputedStyle(el).overflowY
    return oy === 'auto' || oy === 'scroll'
  }

  // Walk up from a rendered row to the box that scrolls it: a handful of
  // parents instead of a style lookup for every element in the column.
  function scrollerAround(scope) {
    const links = scope.querySelectorAll(PROFILE_LINK)
    for (let i = links.length - 1; i >= 0 && i >= links.length - 8; i--) {
      for (let el = links[i].parentElement; el && el !== scope.parentElement; el = el.parentElement) {
        if (isScroller(el)) return el
      }
    }
    return null
  }

  // Fallback for a page with no rows yet: the tallest scrollable box.
  function largestScroller(scope) {
    let best = null
    for (const el of scope.querySelectorAll('*')) {
      if (el.scrollHeight <= (best ? best.scrollHeight : el.clientHeight)) continue
      const oy = getComputedStyle(el).overflowY
      if (oy === 'auto' || oy === 'scroll') best = el
    }
    return best
  }

  function scrollTarget() {
    if (scrollCache?.isConnected && isScroller(scrollCache)) return scrollCache
    scrollCache = null
    // A list opened in a modal (list members/followers) scrolls inside the modal.
    const dialog = [...document.querySelectorAll('[role="dialog"]')].pop()
    if (dialog) {
      const found = scrollerAround(dialog) ?? largestScroller(dialog)
      if (found) return (scrollCache = found)
    }
    const root = document.scrollingElement ?? document.documentElement
    if (root.scrollHeight > root.clientHeight + 50) return (scrollCache = root)
    const main = document.querySelector('main, [role="main"]') ?? document.body
    return (scrollCache = scrollerAround(main) ?? largestScroller(main) ?? root)
  }

  // 'instant' overrides any CSS smooth scrolling on X's containers; an animated
  // scroll would still be moving while the next step measures it.
  const jumpTo = (el, top) => el.scrollTo({ top, behavior: 'instant' })

  // Resolves as soon as X puts more rows in the scroller, or after `budget` ms.
  // Mutations wake it within a frame (and still fire in a background tab, where
  // timers are throttled); the timer is only the give-up budget.
  function waitForRows(el, height, budget) {
    const scope = el === document.scrollingElement || el === document.documentElement ? document.body : el
    const grew = () => el.scrollHeight > height
    if (!scrolling || grew()) return Promise.resolve(scrolling)
    return new Promise((resolve) => {
      let done = false
      const finish = (ok) => {
        if (done) return
        done = true
        clearTimeout(timer)
        clearInterval(poll)
        obs.disconnect()
        settling = null
        resolve(ok)
      }
      const check = (records) => {
        if (grew()) return finish(true)
        // A virtualised list can swap rows without changing the height.
        for (const r of records ?? []) {
          for (const n of r.addedNodes) if (looksLikeRow(n)) return finish(true)
        }
      }
      const obs = new MutationObserver(check)
      obs.observe(scope, { childList: true, subtree: true })
      // Growth inside reused nodes inserts nothing, so keep a slow poll too.
      const poll = setInterval(() => { if (grew()) finish(true) }, 100)
      const timer = setTimeout(() => finish(false), budget)
      settling = () => finish(false)
    })
  }

  async function autoScroll(onDone) {
    if (scrolling) return
    scrolling = true
    let misses = 0
    let reachedEnd = false
    try {
      while (scrolling) {
        const el = scrollTarget()
        const height = el.scrollHeight
        const bottom = Math.max(0, height - el.clientHeight)
        if (bottom - el.scrollTop > 8) {
          // Rows are already rendered below the fold: move through them without
          // waiting on the network, just enough for X to mount the next screen.
          jumpTo(el, Math.min(el.scrollTop + el.clientHeight * 0.9, bottom))
          await waitForRows(el, height, 60)
          misses = 0
          continue
        }
        // At the end of what is loaded, which is also what makes X fetch the
        // next batch. The first attempt scrolls for real; the retry only fires a
        // scroll event, so nothing on the page jumps while the end is confirmed.
        if (misses) el.dispatchEvent(new Event('scroll'))
        else jumpTo(el, bottom)
        const grew = await waitForRows(el, height, misses ? 2400 : 1200)
        if (!scrolling) break
        if (grew) misses = 0
        else if (++misses >= 2) { reachedEnd = true; break }
      }
    } finally {
      scrolling = false
      settling = null
      onDone?.(reachedEnd)
    }
  }

  // Shared with content/page-ui.js (same isolated world).
  globalThis.__xBlockerBridge = {
    browser,
    send,
    callMain,
    setScrolling(on, onDone) {
      if (on) autoScroll(onDone)
      else { scrolling = false; settling?.() }
    },
  }

  // Replies use sendResponse (Chrome ignores returned Promises).
  browser.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    const reply = handle(msg)
    if (!reply) return false
    reply.then(sendResponse, (e) => sendResponse({ __error: String(e?.message ?? e) }))
    return true
  })

  function handle(msg) {
    switch (msg?.type) {
      case 'tab:ping':
        return callMain('status', {}, 5_000).then(
          (s) => ({ ok: true, running, scrolling, ...s }),
          (e) => ({ ok: false, running, scrolling, error: errInfo(e) }),
        )
      case 'tab:run':
        runToken = msg.token
        wake?.()
        runLoop()
        return Promise.resolve({ ok: true })
      case 'tab:scroll':
        if (msg.on) autoScroll()
        else { scrolling = false; settling?.() }
        return Promise.resolve({ ok: true, scrolling: Boolean(msg.on) })
      default:
        return undefined
    }
  }
})()
