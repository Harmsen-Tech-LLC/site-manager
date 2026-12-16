# Chrome Web Store listing

The text for Rei(g)n's Chrome Web Store listing, kept here so it changes along with the extension. Paste
each field into the developer dashboard.

## Name and summary

Both come from `extension/manifest.json`: the name is "Rei(g)n", and the summary is its `description`
(132 characters at most), "Block sites outright, or give them a daily time limit."

## Category

Productivity

## Description

The store shows the description as plain text, so it uses capitals for headings and • for lists.

```text
Rein in the sites that take your time, and reign over the rest of your day.

Rei(g)n blocks the sites you choose, or gives them a daily time limit. It's made for the moments when willpower runs low: the limit holds, so you don't have to.

BLOCK OR LIMIT
• Block a site outright, or give it a few minutes a day. While you use a limited site, a small countdown sits in the corner.
• A site covers its subdomains, and the most specific rule wins, so you can allow 10 minutes on mail.google.com while blocking the rest of google.com.
• When a site is blocked or its time runs out, its tabs show a calm page instead. For a limit, the page says when the site opens again.

TIME THAT COUNTS FAIRLY
• Only the tab you're looking at counts. Time stops when Chrome is in the background, when the screen locks, or when you step away.
• Limits reset at midnight, or at a time you choose.

A LOCK FOR LOW MOMENTS
• Set a lock code, and you'll need it to remove a site, raise a limit, or move the reset time. Adding a site never needs it.
• Forgot it? Click "Forgot code?" and the lock comes off after 24 hours.

YOUR SITES STAY YOURS
• Your sites follow you through Chrome sync, in your own Google account. Rei(g)n has no servers and sends nothing anywhere.
• Save a backup file anytime, and restore it after a reinstall or on another computer.

SUPPORT REI(G)N
Rei(g)n is free. If it helps you, pay what you want from the Support link at the bottom of the popup, or here:
https://buy.stripe.com/8x2dRb2ww3LobIk4I8aEE00
Stripe handles the payment, so Rei(g)n never sees your card. Rei(g)n is made by Harmsen Tech LLC, a business, so support isn't tax-deductible.
```

## Privacy practices

**Single purpose:** Block the websites you choose, or limit the time you spend on them each day.

| Permission                            | Why Rei(g)n needs it                                                                                                                                                                                                                                                                                                                                                            |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `storage`                             | Saves the user's own list of sites, their daily limits, the daily reset time, and the lock code's salted hash, plus the time used today on each limited site. Nothing leaves Chrome.                                                                                                                                                                                            |
| `alarms`                              | Counts time on limited sites, resets limits at the user's chosen time each day, closes a site the moment its time runs out, and ends the 24-hour "Forgot code" wait.                                                                                                                                                                                                            |
| `idle`                                | Stops counting time when the user steps away from the computer or the screen locks, so idle time isn't charged against their limit.                                                                                                                                                                                                                                             |
| `declarativeNetRequest`               | Redirects pages of sites the user blocks, or whose daily time is used up, to Rei(g)n's own blocked page. The rules are built locally from the user's own list.                                                                                                                                                                                                                  |
| Host permissions (every http(s) site) | The user can block or limit any site, so Rei(g)n can't know in advance which sites it must act on. It uses host access to redirect those sites to its blocked page, to check each tab's address against the user's list while counting time, and to show a small countdown on sites with a limit. It reads only page addresses, never page content, and sends nothing anywhere. |

**Remote code:** none. All code is bundled in the package.

**Data usage:** check none of the data types, since Rei(g)n has no servers and collects nothing. Then check all three
certifications.

**Privacy policy:** https://github.com/Harmsen-Tech-LLC/site-manager/blob/main/PRIVACY.md

## Before publishing

- Raise `version` in `extension/manifest.json` for an update, then run `npm run package` and upload the
  `reign-<version>.zip` it makes.
- If the Support link changes, change it in `extension/popup.html` and in the description above. A unit
  test fails if the two differ.
- Keep calling it support, not a donation: its checkout runs through Stripe's Managed Payments, which
  doesn't allow donations.
- Upload the screenshots and the small promo tile from `store/`, in order. After a UI change, rerun
  `npm run store-images` first. The store icon is `extension/icons/icon-128.png`.
- The dashboard gives the extension a public key. Adding it as `key` in `manifest.json` gives every
  copy, store and unpacked, the same ID, so they share synced sites. It also changes an unpacked copy's
  ID, and Chrome treats that as a new extension with no sites. Save a backup file first, then restore
  it.
