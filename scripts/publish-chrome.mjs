// SPDX-License-Identifier: GPL-3.0-or-later
// Uploads the Chrome package to the Chrome Web Store and submits it for review,
// using the Chrome Web Store API (v2) with a Google service account.
// Usage: node scripts/publish-chrome.mjs <chrome.zip> <expected version>
// Env: CWS_SERVICE_ACCOUNT_JSON (the service account's JSON key),
//      CWS_PUBLISHER_ID, CWS_EXTENSION_ID
// The API cannot create an item: the first version is uploaded by hand.
import { createSign } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

const SCOPE = 'https://www.googleapis.com/auth/chromewebstore'
const TOKEN_URL = 'https://oauth2.googleapis.com/token'
const API = 'https://chromewebstore.googleapis.com'

const b64url = (v) => Buffer.from(v).toString('base64url')

// The signed request a service account sends to Google to get an access token.
export function signedAssertion(credentials, now = Math.floor(Date.now() / 1000)) {
  const header = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))
  const claims = b64url(JSON.stringify({
    iss: credentials.client_email, scope: SCOPE, aud: TOKEN_URL, iat: now, exp: now + 3000,
  }))
  const signature = createSign('RSA-SHA256').update(`${header}.${claims}`).sign(credentials.private_key, 'base64url')
  return `${header}.${claims}.${signature}`
}

// Google's error text is safe to show; it never echoes the key or the token.
async function call(fetchFn, url, init, what) {
  const res = await fetchFn(url, init)
  const text = await res.text()
  let body = null
  try { body = JSON.parse(text) } catch { /* not JSON */ }
  if (!res.ok) {
    const reason = body?.error?.message ?? body?.error_description ?? body?.error ?? text.slice(0, 300)
    throw new Error(`${what} failed: HTTP ${res.status} ${reason}`.trim())
  }
  return body ?? {}
}

export async function accessToken(credentials, fetchFn = fetch) {
  const body = new URLSearchParams({
    grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
    assertion: signedAssertion(credentials),
  })
  const res = await call(fetchFn, TOKEN_URL, { method: 'POST', body }, 'Signing in to Google')
  if (!res.access_token) throw new Error('Signing in to Google returned no access token')
  return res.access_token
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

// Uploads `zip`, waits for it to be processed, then submits it for review.
export async function publish({ fetch: fetchFn = fetch, token, publisherId, itemId, zip, version, wait = sleep, log = console.log }) {
  const item = `publishers/${publisherId}/items/${itemId}`
  const auth = { Authorization: `Bearer ${token}` }
  const status = () => call(fetchFn, `${API}/v2/${item}:fetchStatus`, { headers: auth }, 'Reading the item status')

  const before = await status()
  if (before.takenDown) throw new Error('The item has been taken down for a policy violation. See the developer dashboard.')
  if (before.submittedItemRevisionStatus?.state === 'PENDING_REVIEW') {
    throw new Error('An earlier version is still in review, so nothing was uploaded. Wait for the decision or cancel it in the dashboard, then run this again.')
  }

  log(`Uploading version ${version}…`)
  let upload = await call(fetchFn, `${API}/upload/v2/${item}:upload`, { method: 'POST', headers: auth, body: zip }, 'Upload')
  for (let tries = 0; upload.uploadState === 'IN_PROGRESS'; tries++) {
    if (tries >= 30) throw new Error('The upload is still being processed after 5 minutes')
    await wait(10_000)
    const now = await status()
    upload = { ...upload, uploadState: now.lastAsyncUploadState, crxVersion: upload.crxVersion }
  }
  if (upload.uploadState !== 'SUCCEEDED') throw new Error(`The upload did not succeed (${upload.uploadState ?? 'no state'}). See the developer dashboard.`)
  if (upload.crxVersion && upload.crxVersion !== version) {
    throw new Error(`Uploaded package is version ${upload.crxVersion}, expected ${version}`)
  }

  const submitted = await call(fetchFn, `${API}/v2/${item}:publish`, {
    method: 'POST', headers: { ...auth, 'Content-Type': 'application/json' }, body: '{}',
  }, 'Submitting for review')
  for (const w of submitted.warningInfo?.warnings ?? []) log(`Warning: ${w.reason}: ${w.description}`)
  log(`Submitted for review: ${submitted.state ?? 'state unknown'}`)
  return submitted
}

async function main() {
  const [zipPath, version] = process.argv.slice(2)
  const { CWS_SERVICE_ACCOUNT_JSON: keyJson, CWS_PUBLISHER_ID: publisher, CWS_EXTENSION_ID: item } = process.env
  if (!zipPath || !version || !keyJson || !publisher || !item) {
    throw new Error('Usage: node scripts/publish-chrome.mjs <chrome.zip> <version> (needs CWS_SERVICE_ACCOUNT_JSON, CWS_PUBLISHER_ID, CWS_EXTENSION_ID)')
  }
  let credentials
  try { credentials = JSON.parse(keyJson) } catch { throw new Error('CWS_SERVICE_ACCOUNT_JSON is not valid JSON: paste the whole key file') }
  if (!credentials.client_email || !credentials.private_key) throw new Error('CWS_SERVICE_ACCOUNT_JSON has no client_email or private_key')
  const itemId = item.trim()
  if (!/^[a-p]{32}$/.test(itemId)) throw new Error('CWS_EXTENSION_ID must be the 32-letter item ID')
  await publish({
    token: await accessToken(credentials),
    publisherId: publisher.trim(),
    itemId,
    zip: await readFile(zipPath),
    version,
  })
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((e) => {
    console.error(e.message)
    process.exit(1)
  })
}
