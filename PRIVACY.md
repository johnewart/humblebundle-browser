# Privacy policy: Humble Library Browser

_Last updated: December 2, 2026_

Humble Library Browser is a browser extension that shows your Humble Bundle library. It has no server
of its own and collects nothing.

## What the extension accesses

- **Your Humble Bundle library and game keys**, read from humblebundle.com using the login you already
  have in your browser. Keys are revealed only when you press "Reveal key".
- **Steam store data** (search results, game details, review summaries) from store.steampowered.com.
- **Your Steam owned-games list and wishlist**, from store.steampowered.com using your Steam login,
  if you are logged in. Steam keys are activated on your account only when you press "Activate on Steam".

## Where the data goes

- Data is stored only on your computer, in the extension's local browser storage (`chrome.storage.local`),
  as a cache. Uninstalling the extension deletes it.
- The extension talks only to humblebundle.com and store.steampowered.com. It sends nothing to the
  developer or to any third party, and it contains no analytics or tracking.
- The extension never reads or stores your passwords. It uses the sessions you already have with
  Humble Bundle and Steam in your browser.

## Permissions

- `storage`, `unlimitedStorage`: the local cache of your library and Steam data.
- `scripting`, `tabs`: to send requests from a humblebundle.com or store.steampowered.com tab, so they
  carry that site's login, and to open the library page.
- Access to `www.humblebundle.com` and `store.steampowered.com`: the only two sites it talks to.

## Contact

Questions: open an issue in the project's repository.
