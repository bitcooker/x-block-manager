# X Block Manager privacy policy

X Block Manager is an independent browser extension for reviewing and blocking
accounts on X. It does not have a developer-operated server, analytics, or
advertising. This policy describes the extension, not X itself.

## Information used

On x.com, the extension reads page content and selected X API responses to
identify accounts, display block buttons, populate review lists, and check
relationships and block status. It also examines inline page data that can
contain account records. This can happen as you browse x.com, not just when
you press Block. While response capture excludes operations whose names match
private categories such as messages, notifications and settings, the inline
page-data capture is not restricted in the same way.

Account details may include an ID, handle, display name, profile image URL,
bio, follower counts, verification and relationship or block status. When you
import a list or enter a Never block list, the extension uses the accounts you
provide. The extension also uses your X session information, including a CSRF
cookie, to make requests to X on your behalf.

## Storage and retention

Settings, the Never block list, queue, batches, block history, activity log and
rate-limit state are stored in the browser's local extension storage. Accounts
already blocked on X may also be added to the block history when detected.
These records remain until removed by you or the extension, or until the
extension's storage is removed. Legacy collected profiles are pruned after
30 days when account data is processed.

Account details observed while browsing are also cached in memory and browser
session storage for review, lookups and safety checks. The session cache is
limited to 10,000 accounts and is cleared when the browser session ends.

In Settings, **Delete all data** clears the queue, batches, block history,
activity log, rate-limit state and session cache, but keeps settings, including
the Never block list. Edit that list separately to remove its entries. Deleting
local data does not unblock accounts on X. CSV files you export remain wherever
you save them; deleting extension data does not delete those files.

## Requests and sharing

The extension sends account identifiers and authenticated requests to X to
look up, block or unblock accounts. It reads X's web assets as text to discover
API details, and profile images may be loaded from X's image servers. X
receives these requests under its own privacy practices.
The extension does not send account data to a developer-operated server or sell
it. You can choose to export and share account lists yourself.

X Block Manager's use and transfer of information complies with the
[Chrome Web Store User Data Policy](https://developer.chrome.com/docs/webstore/program-policies/policies/),
including its [Limited Use requirements](https://developer.chrome.com/docs/webstore/program-policies/limited-use/).

## Contact

For privacy questions or requests, use the
[X Block Manager issue tracker](https://github.com/bitcooker/x-block-manager/issues).
