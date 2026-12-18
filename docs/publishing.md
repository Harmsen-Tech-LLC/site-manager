# Publishing an update

- Raise `version` in `extension/manifest.json`, then run `npm run package` and upload the
  `reign-<version>.zip` it makes.
- Fill in the dashboard from [the store listing](store-listing.md). Its text comes from
  `listing/facts.ts`: change it there, then run `npm run listing`.
- If the Support link changes, change it in `extension/popup.html` and `listing/facts.ts`. A unit
  test fails if the two differ.
- Keep calling it support, not a donation: its checkout runs through Stripe's Managed Payments, which
  doesn't allow donations.
- After a UI or caption change, run `npm run store-images` before uploading the images.
- The dashboard gives the extension a public key. Adding it as `key` in `manifest.json` gives every
  copy, store and unpacked, the same ID, so they share synced sites. It also changes an unpacked copy's
  ID, and Chrome treats that as a new extension with no sites. Save a backup file first, then restore
  it.
