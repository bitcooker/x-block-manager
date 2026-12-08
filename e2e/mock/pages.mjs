// SPDX-License-Identifier: GPL-3.0-or-later
// The x.com pages the mock serves. `npm run e2e:record` snapshots each one from
// the real site into e2e/fixtures/<name>.html; the mock tests then replay them.
// To cover another page, add a line here and record again.
export const LIST_USER = process.env.E2E_LIST_USER || 'BillGates'

export const pages = [
  { name: 'verified_followers', url: `/${LIST_USER}/verified_followers`, ready: 'main li [role="link"][data-href]' },
  { name: 'followers', url: `/${LIST_USER}/followers`, ready: 'main li [role="link"][data-href]' },
  { name: 'following', url: `/${LIST_USER}/following`, ready: 'main li [role="link"][data-href]' },
  { name: 'search_people', url: '/search?q=bitcoin&f=user', ready: 'main li [role="link"][data-href]' },
  { name: 'home', url: '/home', ready: 'main article' },
  { name: 'about', url: `/${LIST_USER}/about`, ready: 'main >> text=Date joined' },
]
