# Rei(g)n

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/wordmark-dark.svg">
  <img src="docs/wordmark.svg" alt="Rei(g)n" height="56">
</picture>

Rei(g)n (say "reign") is a free website blocker for Chrome. Block distracting websites outright, or give
each one a daily time limit, with a countdown on the page.

**[Add Rei(g)n to Chrome](https://chromewebstore.google.com/detail/reign/fekdejmbgogahponmkcfinbefehklmji)**

Rei(g)n has no servers and sends nothing anywhere: see the [privacy policy](PRIVACY.md).

| Popup                                                                                                                                         | On the page                                                                                                 | When time runs out                                                                                      |
| --------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| <img src="docs/popup.png" alt="Popup with 18:42 left on youtube.com, a closed Blocked group, and an open Limited group of sites" width="240"> | <img src="docs/timer.png" alt="A page with a small 18:42 countdown in its bottom-right corner" width="360"> | <img src="docs/blocked.png" alt="Blocked page: That's your 15 minutes on reddit.com today" width="360"> |

## Install

Add it from the
[Chrome Web Store](https://chromewebstore.google.com/detail/reign/fekdejmbgogahponmkcfinbefehklmji), then
pin Rei(g)n from the puzzle-piece menu so its button stays in the toolbar.

Or build it from source:

1. Open `chrome://extensions` and turn on **Developer mode** (top right).
2. Run `npm install && npm run build` in this repo. It builds the extension into `dist/`.
3. Click **Load unpacked** and choose the `dist` folder in this repo.

After changing the code, run `npm run build` again, then click the reload arrow on the extension's card.

## Use

Click the toolbar button on any site to **Block** it or **Set limit** in minutes a day. You can also add any
site by address, change a limit, or remove a site from the list. The list is split into Blocked and
Limited groups; click a group's name to open or close it, and the popup remembers which are open.

To keep yourself honest, set a **lock code** at the bottom of the popup. While it's locked, you can
still add sites and lower limits, but removing a site, raising a limit, turning a block into a limit,
adding a limit on a subdomain of a listed site, or moving the reset time needs the code. Entering it unlocks the popup until you close it. The code is
stored only as a salted hash. It's a speed bump, not a guarantee: you can still turn the extension off
in `chrome://extensions`. If you forget the code, click **Forgot code?**: the lock clears itself 24
hours later, and entering the code or clicking **Keep the lock** before then cancels it.

Your sites, limits, reset time, and lock are saved in Chrome sync, so they follow you to other computers
signed in to the same Google account. (An unpacked copy only shares them with copies loaded from the
same folder path, since that path sets its ID.) With sync off, Chrome keeps them on this computer. Time
used, the timer's position, and which groups are open stay on each computer.

Chrome updates the store version by itself. To update one built from source, rebuild and click reload on
its card. Don't remove either one to update it: removing an extension
erases its saved sites, and most likely its synced copy too.

To keep a copy that survives that, click **Back up or restore your sites** at the bottom of the popup
and save a backup file. Restoring one replaces your sites and reset time, so when a lock is on it asks
for the code. The lock code itself stays out of backups, because a short code can be guessed from its
hash, so after a reinstall, set it again.

- A site covers its subdomains: `youtube.com` also covers `www.youtube.com` and `m.youtube.com`.
- The most specific site wins, so a 10-minute limit on `mail.google.com` still works under a block on
  `google.com`.
- Tabs already open on a site go to the blocked page as soon as it's blocked or its time runs out.
- On a site with a limit, a small countdown sits in the bottom-right corner of the page. Drag it
  anywhere; it snaps to the nearest corner, and every tab puts it in the same spot. Tabs that were
  open before you installed or reloaded the extension show it once you reload them.
- Limits reset each day at midnight, or at the time you set at the bottom of the popup. Changing it
  moves the next reset but keeps the time you've already used.

If Rei(g)n helps you, **Support** at the bottom of the popup opens a Stripe checkout in a new tab, where you
pay what you want. Stripe handles the payment, so the extension never sees your card. It goes to Harmsen
Tech LLC, a business, so it isn't tax-deductible.

## How time is counted

Time counts only for the active tab in the focused Chrome window. It stops when Chrome is in the
background, when the screen locks, and after 60 seconds without keyboard or mouse input, unless the tab
is playing sound, so watching a video still counts.

Loaded unpacked, a site closes when its time runs out. Chrome holds alarms in packed extensions to
at least 30 seconds, so a Chrome Web Store build could run up to 30 seconds over.

## Develop

```sh
npm install
npm run build                    # builds the extension into dist/
npm run icons                    # renders the PNG icons from extension/icons/*.svg after a logo change
npm run store-images             # builds, then renders the Chrome Web Store screenshots and promo tile into store/
npm run listing                  # writes docs/store-listing.md from listing/ after a change to the listing or manifest
npm run format                   # formats the code and applies safe lint fixes (Biome)
npm test                         # type-checks, lints, and checks formatting, then runs the unit tests
npx playwright install chromium  # once, for the browser tests
npm run test:e2e                 # builds, then loads the extension in Chromium and checks blocking and timing
npm run package                  # runs every test, then zips dist/ as reign-<version>.zip for the Chrome Web Store
```

The browser tests map every `*.test` host to a local server, so they need no network.

The version lives only in `extension/manifest.json`. Raise it before packaging an update, since the store
won't take a version it already has.

| File                      | What it does                                                                                            |
| ------------------------- | ------------------------------------------------------------------------------------------------------- |
| `extension/background.ts` | Keeps Chrome's blocking rules in step with the site list, and counts time.                              |
| `extension/lib.ts`        | Pure logic and types shared by every page: matching sites, usage, resets, rules, and formatting.        |
| `extension/lock.ts`       | The lock code: what counts as loosening a rule, the salted hash, and the "Forgot code" wait.            |
| `extension/backup.ts`     | Writes backup files, and checks every value in one before restoring it.                                 |
| `extension/state.ts`      | Reads and saves everything the extension keeps, and decides what syncs and what stays on each computer. |
| `extension/dom.ts`        | Typed element lookups and template filling for the popup and blocked page.                              |
| `extension/popup.*`       | The toolbar popup.                                                                                      |
| `extension/blocked.*`     | The page shown in place of a blocked site.                                                              |
| `extension/options.*`     | The backup page: saves the rules to a file and restores them.                                           |
| `extension/icons/`        | The logo (`logo.svg`: three gold links, the middle one breaking) and the PNGs rendered from it.         |
| `extension/timer.*`       | The countdown shown on pages of sites with a limit.                                                     |
| `scripts/build.ts`        | Bundles each script with esbuild and copies the pages, styles, and manifest into `dist/`.               |
| `scripts/render-icons.ts` | Renders the PNG icons from the logo SVGs with Playwright's Chromium.                                    |
| `scripts/package.ts`      | Zips `dist/` for the Chrome Web Store, named for the manifest's version.                                |
| `listing/facts.ts`        | What the store listing says, each fact once, and the store images' captions.                            |
| `listing/fields.ts`       | Maps those facts onto the Chrome Web Store form, tab by tab.                                            |
| `listing/render.ts`       | Lays out the mapped fields as `docs/store-listing.md`.                                                  |
| `scripts/listing.ts`      | Writes `docs/store-listing.md`.                                                                         |
| `docs/store-listing.md`   | Generated: every field of the Chrome Web Store form, ready to paste.                                    |
| `docs/publishing.md`      | What to do before publishing an update.                                                                 |
| `store/`                  | The Chrome Web Store's screenshots and small promo tile, rendered by `test/e2e/store-images.spec.ts`.   |
