# X Block Manager

[![CI](https://github.com/bitcooker/x-block-manager/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/bitcooker/x-block-manager/actions/workflows/ci.yml)
[![Release](https://github.com/bitcooker/x-block-manager/actions/workflows/release.yml/badge.svg)](https://github.com/bitcooker/x-block-manager/actions/workflows/release.yml)
[![Latest release](https://img.shields.io/github/v/release/bitcooker/x-block-manager)](https://github.com/bitcooker/x-block-manager/releases/latest)
[![License: GPL-3.0-or-later](https://img.shields.io/github/license/bitcooker/x-block-manager)](https://github.com/bitcooker/x-block-manager/blob/main/LICENSE)

[![Firefox Add-on](https://img.shields.io/amo/v/x-block-manager?logo=firefoxbrowser&label=Firefox%20Add-on)](https://addons.mozilla.org/firefox/addon/x-block-manager/)
[![Chrome Web Store](https://img.shields.io/chrome-web-store/v/oacdamjjkmlknofaclacbmhgmnddgnme?logo=googlechrome&logoColor=white&label=Chrome%20Web%20Store)](https://chromewebstore.google.com/detail/x-block-manager/oacdamjjkmlknofaclacbmhgmnddgnme)

Mass-block accounts on X (Twitter), safely. A browser extension for **Firefox**
and **Chrome**.

X Block Manager is an independent project and is not affiliated with or endorsed by X Corp.
(It was called X Blocker before version 0.8; the Firefox add-on keeps its
`x-blocker` address so existing installs keep updating.)

## Features

- **Block a whole list.** Open followers, following, likes, reposts, quotes,
  replies, search results, list members or followers, or community members on
  x.com. The X Block Manager panel at the bottom offers **Review**: you see exactly
  that list's accounts, untick anyone you want to keep, and block the rest.
  Prefer no review? Turn off **Require review before blocking a list** in
  Settings and the button becomes **Block**, which queues everyone in the list
  at once (except people you follow or who follow you, and accounts already
  queued or blocked). Reviewing stays one click away.
- **Block buttons.** Accounts get a **Block** button next to X's Follow
  button, and posts get one next to the ⋯ menu. By default it asks first, like
  X, then adds the account to the queue. In Settings you can skip the question
  and queue on one click. Either way single blocks follow the same pace and
  limits as lists (today's clicks are grouped in one **Quick blocks** batch).
  Show the buttons everywhere, only on lists, or turn them off.
- **Long lists, a batch at a time.** The panel shows how many accounts are
  loaded (and the list's size for followers and following). **Load all**
  scrolls the list to its end for you. Or review what is loaded, block, scroll,
  and review again: accounts already queued or blocked are left out.
- **Batches you can undo.** Every list you block or import is a batch. Right
  after blocking, **Undo** takes it back out of the queue. Later, **Undo** on
  the dashboard's Batches page unblocks everyone in it, and **Accounts** lists
  who is in each batch. Single accounts can be
  unblocked on the Blocked page.
- **Import and share lists.** Paste or upload @handles, profile links, user IDs
  or a CSV. The Blocked and Queue pages export a CSV with IDs and @handles that
  anyone can import, and IDs keep working after people change their handle.
- **Runs in the background.** Accounts are blocked one by one while you keep
  browsing. Pause and resume anytime, even after closing the browser. After a
  rate limit, the queue resumes by itself, and moves to another x.com tab if
  its tab is gone.
- **Toolbar menu and dashboard.** The toolbar menu shows the queue, the time
  left, the safety limits, and what you can do on the current tab. The
  dashboard has a Home overview and pages for Import, Batches, Queue, Blocked
  and Settings. **Details** in the panel on x.com opens the queue there.

- **In your language.** English, فارسی (Persian), العربية (Arabic), Deutsch,
  Español, Français, हिन्दी (Hindi), Türkçe, 简体中文, 日本語 and 한국어, with full right-to-left
  layouts for Persian and Arabic. It follows your browser's language, or pick
  one in Settings.

## Safety

- **Stays under X's limits.** Safety limits (150 blocks per hour and 1,000 per
  24 hours by default) and human-like pacing (about 6 seconds per block) keep
  blocking spread out. If X says "too many requests", the queue waits until
  X's limit resets, then resumes by itself.
- **Protects your friends.** Never blocks you, and by default skips people you
  follow and people who follow you. You can also skip verified accounts and keep
  a Never block list, which also catches people who changed their handle.
- **Blocks only who you meant.** Look-alike display names and @mentions can't
  redirect a block to someone else.

## Privacy

- Settings, queues and block history are stored in your browser. Account
  details observed on X are also cached for the browser session.
- Requests to look up, block or unblock accounts are sent to X. There is no
  developer-operated server, analytics or advertising.
- **Delete all data** in Settings clears the queue and history but keeps your
  settings and Never block list.

See the [privacy policy](PRIVACY.md) for what the extension reads, stores and
sends, including the limits of its private-operation filter.

## Install

**Firefox (140+):** install from
[addons.mozilla.org](https://addons.mozilla.org/firefox/addon/x-block-manager/).
Updates arrive automatically.

**Chrome, Edge, Brave, Vivaldi, Opera:** install from the
[Chrome Web Store](https://chromewebstore.google.com/detail/x-block-manager/oacdamjjkmlknofaclacbmhgmnddgnme).
Updates arrive automatically.

To install a release by hand instead (for example a version still in review):

1. Download `x-block-manager-chrome-<version>.zip` from the
   [latest release](https://github.com/bitcooker/x-block-manager/releases/latest)
   and extract it to a folder you will keep.
2. Open `chrome://extensions` (`edge://extensions` in Edge) and switch on
   **Developer mode**.
3. Click **Load unpacked** and select the extracted folder.

To update, replace the folder's contents with the new release and click the
reload icon on the extension's card. Your settings and data are kept.

## How to use

1. Log in to x.com and open a list of accounts, for example someone's followers,
   the likes on a post, or a list's members.
2. Open the X Block Manager panel at the bottom of the page and press **Review**.
3. Untick anyone you want to keep and press **Block**.

Accounts are blocked in the background while you keep browsing; just keep one
x.com tab open. To block a single account, click its **Block** button. The
**Dashboard** (from the extension's toolbar button) shows your batches and the
queue, and lets you import, export and undo blocks.

## Contributing

Bug reports and ideas are welcome in
[Issues](https://github.com/bitcooker/x-block-manager/issues). To work on the code,
see [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[GPL-3.0-or-later](LICENSE). You may use, modify and share this code, as long
as you share your changes under the same license.

Persian and Arabic text uses [Vazirmatn](https://github.com/rastikerdar/vazirmatn)
by Saber Rastikerdar, under the SIL Open Font License
([extension/fonts/Vazirmatn-OFL.txt](extension/fonts/Vazirmatn-OFL.txt)).
