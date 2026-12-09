# Contributing

`main` is protected: open a pull request. It needs a passing CI and one approval.
Use [Conventional Commits](https://www.conventionalcommits.org/) (`feat:`,
`fix(panel):`, `docs:`…); release notes are generated from them.

## Develop

```sh
npm install
npm test               # unit + DOM tests
npm run lint           # web-ext lint
npm start              # Firefox with the extension loaded
npm run start:chrome   # Chromium with the Chrome build loaded
npm run build          # dist/firefox and dist/chrome
npm run e2e:login      # once: log in to a dedicated TEST account in a plain Chromium window, then close it
npm run e2e:mock       # the built extension on recorded x.com pages (no login; runs in CI)
npm run e2e            # the built extension in Chromium on the real x.com
npm run e2e:record     # re-record the mock's pages from the real x.com
```

The mock suite (`e2e/mock/`) serves pages recorded in `e2e/fixtures/` as if they
were https://x.com, so it is deterministic, headless and gates CI and releases.
**When X changes its UI:** run `npm run e2e:login` once, then `npm run e2e:record`
to snapshot the real pages again (add a page in `e2e/mock/pages.mjs`; `npm run e2e:record -- about` records just the named page), and run
`npm run e2e:mock`. Failures show what the extension has to adapt to; commit the
updated fixtures with the fix. Fixtures hold public account data and the test
account's handle, never cookies or tokens (check the diff before committing).

The live suite (`e2e/`) needs a display (use `xvfb-run` on a server) because X
refuses headless browsers. It reads `E2E_LIST_USER`, `E2E_POST` (a post path
for the likes/reposts/quotes lists), `E2E_SEARCH` and `E2E_TARGET` (a throwaway
account it blocks). Run it after X changes its UI; the saved session lives in
the gitignored `e2e/.profile`.

## Chrome Web Store submission

The first version of the item was uploaded by hand in the developer dashboard
(the API cannot create items). After that the Release workflow submits every
version for review itself (see below). For a new listing, upload the Chrome ZIP
from a release in the dashboard and supply the public
[privacy policy](PRIVACY.md), a 128×128 store icon, at least one 1280×800 or
640×400 screenshot, listing text, privacy declarations and test instructions.
Review screenshots for private information before uploading them.

Declare the Chrome build's `storage`, `unlimitedStorage`, `alarms` and host
permissions and explain their actual uses. The extension reads account data
from X and makes authenticated requests to X; local processing still requires
data-use disclosure. See the [privacy policy](PRIVACY.md) and
[Chrome's privacy practices guidance](https://developer.chrome.com/docs/webstore/cws-dashboard-privacy/).

The extension's single purpose is to let people review and block X accounts,
including in batches. `storage` persists its settings, queue and history;
`unlimitedStorage` accommodates large account lists; `alarms` resumes and
supervises the queue. Access to x.com enables the on-page UI and queue runner;
the Chrome manifest also declares api.x.com, where X account requests are made.
Review the necessity of each declared permission before submission.

Reviewer instructions: sign in to a dedicated X test account, open a profile's
followers or verified followers, expand the X Block Manager panel, and choose Review.
The toolbar popup opens the dashboard, where the queue and settings are visible.
Provide test credentials only through the store's reviewer instructions, never
in the repository. Do not ask reviewers to block real accounts without a
designated test target.

The extension reads X's JavaScript assets as text to discover API identifiers;
it does not import or execute them. X may change its API requirements, so
verify that lookups, blocking and unblocking still work before a release.
Firefox approval does not guarantee Chrome Web Store approval.

AMO metadata updates for an existing listing are not submitted by the release
workflow; update the existing Firefox listing separately when privacy text
changes.

### Automatic Chrome publishing

The `chrome` job in `release.yml` runs `scripts/publish-chrome.mjs`: it signs in
with a Google service account, uploads `x-block-manager-chrome-<version>.zip`,
waits for it to be processed and submits it for review. Google still reviews
every version, and publishes it when approved. The job skips itself with a
notice when its secrets are missing, and stops with a clear message if an
earlier version is still in review (nothing is uploaded then; run the job again
once it has been decided).

Setup, once (the API needs 2-step verification on the Google account that owns
the listing):

1. In Google Cloud, create a project, enable the **Chrome Web Store API** and
   create a **service account** with no roles. Create a **JSON key** for it.
2. In the Chrome Web Store dashboard, **Account → service accounts**, add the
   service account's email (only one is allowed per publisher).
3. Add the repository secrets `CWS_SERVICE_ACCOUNT_JSON` (the whole key file),
   `CWS_PUBLISHER_ID` (Account page) and `CWS_EXTENSION_ID` (the 32-letter item
   ID, `oacdamjjkmlknofaclacbmhgmnddgnme`). Then delete the downloaded key file.

Rotating the key means creating a new one, replacing the secret and deleting the
old key in Google Cloud. Do not opt in to "verified CRX uploads": the pipeline
uploads plain ZIPs.

## Layout

```
extension/
  background.js            state owner: storage, queue, skip rules, rate limits, response capture
  content/main-world.js    X API calls (block / resolve handle) with the signed-in session
  content/capture-hook.js  Chrome only: observes X's GraphQL responses
  content/bridge.js        relays between extension and page; queue loop and auto-scroll
  content/page-ui.js       in-page buttons, panel, review dialog
  lib/                     browser shim, user extraction, import/export, DOM helpers
  popup/  dashboard/       extension UI
scripts/                   build, versioning, changelog, AMO metadata, Chrome Web Store publishing
PRIVACY.md                 the privacy policy linked from the store listings
test/                      node:test unit and DOM tests
e2e/                       Playwright tests against the live x.com
e2e/mock/  e2e/fixtures/   the same on recorded pages (the CI gate) and the recordings
```

The background script is the only writer of state. The queue removes an account
only after X confirms the block.

## Naming

The product is **X Block Manager** (shown in the UI and on the stores); the
repository is `bitcooker/x-block-manager`. A few identifiers keep the old
`x-blocker` name on purpose and must not change: the Firefox ID
`x-blocker@bitcooker` (the AMO address is `x-block-manager`; updates follow the ID, not the address), the `source: 'x-blocker'` value stored in
users' block history, the `x-blocker:takeover` event (an updated copy of the
extension uses it to replace the old one on an open tab) and the internal
`__x_blocker__` message tag.

## Translations

UI strings live in `extension/locales/<lang>.js`, with English (`en.js`) as the
source. See [extension/locales/README.md](extension/locales/README.md) for the
format and how to add a language. Corrections from native speakers are very
welcome; `npm test` checks that every language is complete.

## Release (maintainers)

**One click:** Actions → **Prepare release** → **Run workflow**, with `patch`,
`minor`, `major` or an explicit `X.Y.Z`. It bumps `manifest.json`,
`package.json` and `package-lock.json`, runs the tests, commits
`chore(release): vX.Y.Z`, tags it and starts the Release workflow.

`main` is protected, so the token that pushes the bump has to get past the
ruleset. A write deploy key titled **Release workflow (github-actions)** is
listed under the ruleset's bypass actors, and its private half is stored as the
`RELEASE_SSH_KEY` secret. Rotating it means replacing it in both places. Without
a working key the job stops before the tag is pushed, so a failed run leaves
nothing half-released behind.

**By hand:**

```sh
node scripts/version.mjs minor          # or patch / major / X.Y.Z
git commit -am "chore(release): vX.Y.Z" && git tag -a vX.Y.Z -m "X Block Manager vX.Y.Z"
git push origin main && git push origin vX.Y.Z
```

Pushing the tag runs the Release workflow: it creates the GitHub Release and
submits the Firefox build to addons.mozilla.org and the Chrome build to the
Chrome Web Store (see above; the Firefox job needs the `AMO_JWT_ISSUER` and
`AMO_JWT_SECRET` secrets). The Firefox ID `x-blocker@bitcooker` must never change (the AMO address may).
