# Contributing

`main` is protected: open a pull request. It needs a passing CI and one approval.
Use [Conventional Commits](https://www.conventionalcommits.org/) (`feat:`,
`fix(panel):`, `docs:`…); release notes are generated from them.

## Develop

```sh
npm install
npm test               # unit + DOM tests
npm run lint           # web-ext lint (one expected warning: the validated import of X's signer)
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
to snapshot the real pages again (add a page in `e2e/mock/pages.mjs`), and run
`npm run e2e:mock`. Failures show what the extension has to adapt to; commit the
updated fixtures with the fix. Fixtures hold public account data and the test
account's handle, never cookies or tokens (check the diff before committing).

The live suite (`e2e/`) needs a display (use `xvfb-run` on a server) because X
refuses headless browsers. It reads `E2E_LIST_USER`, `E2E_POST` (a post path
for the likes/reposts/quotes lists), `E2E_SEARCH` and `E2E_TARGET` (a throwaway
account it blocks). Run it after X changes its UI; the saved session lives in
the gitignored `e2e/.profile`.

## Layout

```
extension/
  background.js            state owner: storage, queue, skip rules, rate limits, response capture
  content/main-world.js    X API calls (block / resolve handle) using X's own request signer
  content/capture-hook.js  Chrome only: observes X's GraphQL responses
  content/bridge.js        relays between extension and page; queue loop and auto-scroll
  content/page-ui.js       in-page buttons, panel, review dialog
  lib/                     browser shim, user extraction, import/export, DOM helpers
  popup/  dashboard/       extension UI
scripts/                   build, versioning, changelog, AMO metadata
test/                      node:test unit and DOM tests
e2e/                       Playwright tests against the live x.com
e2e/mock/  e2e/fixtures/   the same on recorded pages (the CI gate) and the recordings
```

The background script is the only writer of state. The queue removes an account
only after X confirms the block.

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
git commit -am "chore(release): vX.Y.Z" && git tag -a vX.Y.Z -m "X Blocker vX.Y.Z"
git push origin main && git push origin vX.Y.Z
```

Pushing the tag runs the Release workflow: it creates the GitHub Release and
submits the Firefox build to addons.mozilla.org (needs the `AMO_JWT_ISSUER` and
`AMO_JWT_SECRET` secrets). The Firefox ID `x-blocker@bitcooker` must never change.
