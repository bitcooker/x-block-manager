// SPDX-License-Identifier: GPL-3.0-or-later
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createVerify, generateKeyPairSync } from 'node:crypto'
import { accessToken, publish, signedAssertion } from '../scripts/publish-chrome.mjs'

const { privateKey, publicKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  publicKeyEncoding: { type: 'spki', format: 'pem' },
})
const credentials = { client_email: 'cws@project.iam.gserviceaccount.com', private_key: privateKey }
const ITEM = 'a'.repeat(32)
const BASE = `publishers/pub1/items/${ITEM}`

// A fake Chrome Web Store: replies are consumed in order per endpoint, and every call is recorded.
function fakeStore(replies) {
  const calls = []
  const fetch = async (url, init = {}) => {
    const endpoint = new URL(url).pathname.split(':').pop()
    calls.push({ endpoint, method: init.method ?? 'GET', headers: init.headers, body: init.body })
    const queue = replies[endpoint]
    assert.ok(queue?.length, `unexpected call to ${endpoint}`)
    const { status = 200, body } = queue.shift()
    return { ok: status < 400, status, text: async () => (typeof body === 'string' ? body : JSON.stringify(body ?? {})) }
  }
  return { fetch, calls }
}
const run = (store, extra = {}) => publish({
  fetch: store.fetch, token: 'tok', publisherId: 'pub1', itemId: ITEM, zip: Buffer.from('zip'), version: '1.2.3',
  wait: async () => {}, log: () => {}, ...extra,
})

test('the sign-in request is a JWT signed with the service account key', () => {
  const jwt = signedAssertion(credentials, 1_000)
  const [header, claims, signature] = jwt.split('.')
  assert.deepEqual(JSON.parse(Buffer.from(header, 'base64url')), { alg: 'RS256', typ: 'JWT' })
  assert.deepEqual(JSON.parse(Buffer.from(claims, 'base64url')), {
    iss: credentials.client_email,
    scope: 'https://www.googleapis.com/auth/chromewebstore',
    aud: 'https://oauth2.googleapis.com/token',
    iat: 1_000,
    exp: 4_000,
  })
  assert.ok(createVerify('RSA-SHA256').update(`${header}.${claims}`).verify(publicKey, signature, 'base64url'))
})

test('the access token is requested with the JWT bearer grant', async () => {
  let sent
  const token = await accessToken(credentials, async (url, init) => {
    sent = { url, body: init.body }
    return { ok: true, status: 200, text: async () => '{"access_token":"ya29.x"}' }
  })
  assert.equal(token, 'ya29.x')
  assert.equal(sent.url, 'https://oauth2.googleapis.com/token')
  assert.equal(sent.body.get('grant_type'), 'urn:ietf:params:oauth:grant-type:jwt-bearer')
  assert.equal(sent.body.get('assertion').split('.').length, 3)
})

test('a rejected sign-in says why, without leaking the key', async () => {
  await assert.rejects(
    accessToken(credentials, async () => ({ ok: false, status: 400, text: async () => '{"error":"invalid_grant","error_description":"Invalid JWT"}' })),
    (e) => /Signing in to Google failed: HTTP 400 Invalid JWT/.test(e.message) && !e.message.includes('PRIVATE KEY'),
  )
})

test('uploads the package, then submits it for review', async () => {
  const store = fakeStore({
    fetchStatus: [{ body: { submittedItemRevisionStatus: { state: 'PUBLISHED' } } }],
    upload: [{ body: { uploadState: 'SUCCEEDED', crxVersion: '1.2.3' } }],
    publish: [{ body: { state: 'PENDING_REVIEW' } }],
  })
  const res = await run(store)
  assert.equal(res.state, 'PENDING_REVIEW')
  assert.deepEqual(store.calls.map((c) => `${c.method} ${c.endpoint}`), ['GET fetchStatus', 'POST upload', 'POST publish'])
  assert.equal(store.calls[1].body.toString(), 'zip')
  assert.equal(store.calls[1].headers.Authorization, 'Bearer tok')
})

test('waits for an upload that is still being processed', async () => {
  const store = fakeStore({
    fetchStatus: [{ body: {} }, { body: { lastAsyncUploadState: 'IN_PROGRESS' } }, { body: { lastAsyncUploadState: 'SUCCEEDED' } }],
    upload: [{ body: { uploadState: 'IN_PROGRESS' } }],
    publish: [{ body: { state: 'PENDING_REVIEW' } }],
  })
  let waits = 0
  await run(store, { wait: async () => { waits++ } })
  assert.equal(waits, 2)
  assert.equal(store.calls.at(-1).endpoint, 'publish')
})

test('does not upload while an earlier version is still in review', async () => {
  const store = fakeStore({ fetchStatus: [{ body: { submittedItemRevisionStatus: { state: 'PENDING_REVIEW' } } }] })
  await assert.rejects(run(store), /still in review/)
  assert.equal(store.calls.length, 1)
})

test('does not submit a failed upload or the wrong version', async () => {
  const failed = fakeStore({ fetchStatus: [{ body: {} }], upload: [{ body: { uploadState: 'FAILED' } }] })
  await assert.rejects(run(failed), /did not succeed \(FAILED\)/)
  assert.ok(!failed.calls.some((c) => c.endpoint === 'publish'))

  const wrong = fakeStore({ fetchStatus: [{ body: {} }], upload: [{ body: { uploadState: 'SUCCEEDED', crxVersion: '1.2.2' } }] })
  await assert.rejects(run(wrong), /version 1\.2\.2, expected 1\.2\.3/)
  assert.ok(!wrong.calls.some((c) => c.endpoint === 'publish'))
})

test('shows Google\'s reason when a call is refused', async () => {
  const store = fakeStore({
    fetchStatus: [{ body: {} }],
    upload: [{ status: 400, body: { error: { message: 'Package version must be greater than the published one' } } }],
  })
  await assert.rejects(run(store), /Upload failed: HTTP 400 Package version must be greater/)
})

test('stops when the item was taken down', async () => {
  await assert.rejects(run(fakeStore({ fetchStatus: [{ body: { takenDown: true } }] })), /taken down/)
})

test('reports warnings from the submission', async () => {
  const store = fakeStore({
    fetchStatus: [{ body: {} }],
    upload: [{ body: { uploadState: 'SUCCEEDED', crxVersion: '1.2.3' } }],
    publish: [{ body: { state: 'PENDING_REVIEW', warningInfo: { warnings: [{ reason: 'SOME_WARNING', description: 'look here' }] } } }],
  })
  const lines = []
  await run(store, { log: (l) => lines.push(l) })
  assert.ok(lines.some((l) => l.includes('SOME_WARNING: look here')))
})
