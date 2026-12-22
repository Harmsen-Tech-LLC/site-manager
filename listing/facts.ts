// What we say about Rei(g)n, each thing once. listing/fields.ts maps these onto
// the Chrome Web Store's form, and the store images take their captions from
// here. The name, summary, version, and permissions stay in the manifest, since
// Chrome reads them there.
import manifest from '../extension/manifest.json' with { type: 'json' };

// The full name is the store's title; the short one is what we call it in a sentence.
const NAME = manifest.short_name;
const PUBLISHER = 'Harmsen Tech LLC';
const REPO = 'https://github.com/Harmsen-Tech-LLC/site-manager';

export const LINKS = {
  homepage: REPO,
  help: `${REPO}/issues`,
  privacyPolicy: `${REPO}/blob/main/PRIVACY.md`,
  // Also in extension/popup.html; a unit test fails if the two differ.
  support: 'https://buy.stripe.com/8x2dRb2ww3LobIk4I8aEE00',
};

export const CATEGORY = 'Well-being';

export const LANGUAGE = 'English (United States)';

export const SINGLE_PURPOSE = 'Block the websites you choose, or limit the time you spend on them each day.';

export const TAGLINE = 'Rein in the sites that take your time';

export const INTRO = [
  // First, so a search result or an assistant can quote it alone.
  `${NAME} (say "reign") is a free website blocker for Chrome. Block distracting websites outright, or give each one a daily time limit, with a countdown on the page.`,
  `${TAGLINE}, and reign over the rest of your day. It's made for the moments when willpower runs low: the limit holds, so you can stay focused.`,
];

export interface FeatureGroup {
  title: string;
  points: string[];
}

export const FEATURES: FeatureGroup[] = [
  {
    title: 'Block websites or limit time',
    points: [
      'Block a site outright, or limit time on it to a few minutes a day. While you use a limited site, a small countdown sits in the corner.',
      'A site covers its subdomains, and the most specific rule wins, so you can allow 10 minutes on mail.google.com while blocking the rest of google.com.',
      'When a site is blocked or its time runs out, its tabs show a calm page instead. For a limit, the page says when the site opens again.',
    ],
  },
  {
    title: 'Time that counts fairly',
    points: [
      "Only the tab you're looking at counts. Time stops when Chrome is in the background, when the screen locks, or when you step away.",
      'Limits reset at midnight, or at a time you choose.',
    ],
  },
  {
    title: 'A lock for low moments',
    points: [
      "Set a lock code, and you'll need it to remove a site, raise a limit, or move the reset time. Adding a site never needs it.",
      'Forgot it? Click "Forgot code?" and the lock comes off after 24 hours.',
    ],
  },
  {
    title: 'Your sites stay yours',
    points: [
      `Your sites follow you through Chrome sync, in your own Google account. ${NAME} has no servers and sends nothing anywhere.`,
      'Save a backup file anytime, and restore it after a reinstall or on another computer.',
    ],
  },
];

export interface Answer {
  question: string;
  answer: string;
}

/** Questions people ask before installing, answered so each stands alone. */
export const ANSWERS: Answer[] = [
  {
    question: 'How do I limit my time on YouTube?',
    answer: `Open YouTube, click the ${NAME} button in Chrome's toolbar, enter the minutes you want each day, and click Set limit. It works the same on any site.`,
  },
  {
    question: 'Do I need an account?',
    answer:
      "No. There's no sign-up. If Chrome sync is on, your sites follow the Google account you already use in Chrome.",
  },
  {
    question: 'Does it track my browsing?',
    answer:
      "No. It checks each tab's address against your list inside Chrome, and keeps no history of where you've been.",
  },
  {
    question: 'What does the lock code do?',
    answer:
      'It holds your rules in place. Removing a site or raising a limit needs the code, so changing your mind takes a deliberate step. Chrome still lets you turn the extension off, so you stay in charge.',
  },
];

// Support, never a donation: the checkout runs through Stripe's Managed
// Payments, which doesn't allow donations.
export const SUPPORT = {
  title: `Support ${NAME}`,
  ask: `${NAME} is free. If it helps you, pay what you want from the Support link at the bottom of the popup, or here:`,
  terms: `Stripe handles the payment, so ${NAME} never sees your card. ${NAME} is made by ${PUBLISHER}, a business, so support isn't tax-deductible.`,
};

/** Why each of the manifest's permissions is needed. A unit test matches the two lists. */
export const PERMISSION_REASONS: Record<string, string> = {
  storage:
    "Saves the user's own list of sites, their daily limits, the daily reset time, and the lock code's salted hash, plus the time used today on each limited site. Chrome sync may copy everything but the time used to the user's own Google account. Nothing is sent to us or anyone else.",
  alarms:
    'Counts time on limited sites, resets limits at the user\'s chosen time each day, closes a site when its time runs out, and ends the 24-hour "Forgot code" wait.',
  idle: "Stops counting time when the user steps away from the computer or the screen locks, so idle time isn't charged against their limit.",
  declarativeNetRequest: `Redirects pages of sites the user blocks, or whose daily time is used up, to ${NAME}'s own blocked page. The rules are built locally from the user's own list.`,
};

export const HOST_PERMISSION_REASON = `The user can block or limit any site, so ${NAME} can't know in advance which sites it must act on. It uses host access to redirect those sites to its blocked page, to check each tab's address against the user's list while counting time, and to show a small countdown on sites with a limit. It reads only page addresses, never page content, and sends nothing anywhere.`;

export const DATA_USAGE = `Check none of the data types, since ${NAME} has no servers and collects nothing. Then check all three certifications.`;

export const DISTRIBUTION = {
  // Support is optional and unlocks nothing, so there are no in-app purchases.
  payments: 'Free of charge',
  visibility: 'Public',
  regions: 'All regions',
};

/** What people type to find an extension like this one. */
export const SEARCH_PHRASES = [
  'website blocker',
  'block websites',
  'distracting websites',
  'daily time limit',
  'limit time',
  'stay focused',
];

export interface StoreImage {
  file: string;
  title: string;
  text: string;
}

/** The store screenshots, in the order the store shows them. */
export const SCREENSHOTS = {
  limits: {
    file: 'store/1-limits.png',
    title: 'Give a site a few minutes a day.',
    text: `Or block it outright. ${NAME} keeps the time, so you don’t have to.`,
  },
  countdown: {
    file: 'store/2-countdown.png',
    title: 'A small countdown, right on the page.',
    text: 'Drag it to any corner. Time counts only while you’re actually there.',
  },
  timesUp: {
    file: 'store/3-times-up.png',
    title: 'When time’s up, it’s up.',
    text: 'The site opens again at your daily reset, not a minute sooner.',
  },
  lock: {
    file: 'store/4-lock.png',
    title: 'A lock for low moments.',
    text: 'Set a code, and loosening a rule needs it. Adding one never does.',
  },
  backup: {
    file: 'store/5-backup.png',
    title: 'Your sites, kept safe.',
    text: 'They follow you through Chrome sync, and a backup file restores them anywhere.',
  },
} satisfies Record<string, StoreImage>;

export const PROMO_TILE = { file: 'store/promo-small.png', text: `${TAGLINE}.` };

export const STORE_ICON = `extension/${manifest.icons[128]}`;
