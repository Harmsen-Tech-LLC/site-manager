// Maps the facts onto the Chrome Web Store dashboard: its tabs and fields, in
// the order the form shows them. No wording lives here, only where each fact goes.
import manifest from '../extension/manifest.json' with { type: 'json' };
import {
  ANSWERS,
  CATEGORY,
  DATA_USAGE,
  DISTRIBUTION,
  FEATURES,
  HOST_PERMISSION_REASON,
  INTRO,
  LANGUAGE,
  LINKS,
  PERMISSION_REASONS,
  PROMO_TILE,
  SCREENSHOTS,
  SINGLE_PURPOSE,
  STORE_ICON,
  SUPPORT,
} from './facts.ts';

/** How a field gets its value: from the uploaded ZIP, or by hand in the dashboard. */
export const ENTRY = { PACKAGE: 'package', PASTE: 'paste', CHOOSE: 'choose', UPLOAD: 'upload' } as const;

export interface Field {
  label: string;
  entry: (typeof ENTRY)[keyof typeof ENTRY];
  /** One value, or one per file to upload. */
  value: string | string[];
  /** The most characters the store takes. */
  max?: number;
}

export interface Tab {
  title: string;
  fields: Field[];
}

// https://developer.chrome.com/docs/extensions/reference/manifest/name
const NAME_MAX = 75;
// https://developer.chrome.com/docs/webstore/best-listing#item-summary
const SUMMARY_MAX = 132;
// The dashboard's own counters, as of December 18, 2026.
const DESCRIPTION_MAX = 16_000;
const REASON_MAX = 1_000;
const URL_MAX = 2_048;

/** The store shows plain text, so headings are in capitals and lists use •. */
const section = (title: string, lines: string[]) => [title.toUpperCase(), ...lines].join('\n');

export const DESCRIPTION = [
  ...INTRO,
  ...FEATURES.map(({ title, points }) =>
    section(
      title,
      points.map((point) => `• ${point}`),
    ),
  ),
  section('Questions and answers', [ANSWERS.map(({ question, answer }) => `${question}\n${answer}`).join('\n\n')]),
  section(SUPPORT.title, [SUPPORT.ask, LINKS.support, SUPPORT.terms]),
].join('\n\n');

export const TABS: Tab[] = [
  {
    title: 'Store listing',
    fields: [
      { label: 'Title from package', entry: ENTRY.PACKAGE, value: manifest.name, max: NAME_MAX },
      { label: 'Summary from package', entry: ENTRY.PACKAGE, value: manifest.description, max: SUMMARY_MAX },
      { label: 'Description', entry: ENTRY.PASTE, value: DESCRIPTION, max: DESCRIPTION_MAX },
      { label: 'Category', entry: ENTRY.CHOOSE, value: CATEGORY },
      { label: 'Language', entry: ENTRY.CHOOSE, value: LANGUAGE },
      { label: 'Store icon', entry: ENTRY.UPLOAD, value: [STORE_ICON] },
      { label: 'Screenshots', entry: ENTRY.UPLOAD, value: Object.values(SCREENSHOTS).map(({ file }) => file) },
      { label: 'Small promo tile', entry: ENTRY.UPLOAD, value: [PROMO_TILE.file] },
      { label: 'Homepage URL', entry: ENTRY.PASTE, value: LINKS.homepage, max: URL_MAX },
      { label: 'Support URL', entry: ENTRY.PASTE, value: LINKS.help, max: URL_MAX },
    ],
  },
  {
    title: 'Privacy',
    fields: [
      { label: 'Single purpose description', entry: ENTRY.PASTE, value: SINGLE_PURPOSE, max: REASON_MAX },
      ...Object.entries(PERMISSION_REASONS).map(([permission, reason]) => ({
        label: `${permission} justification`,
        entry: ENTRY.PASTE,
        value: reason,
        max: REASON_MAX,
      })),
      {
        label: 'Host permission justification',
        entry: ENTRY.PASTE,
        value: HOST_PERMISSION_REASON,
        max: REASON_MAX,
      },
      { label: 'Data usage', entry: ENTRY.CHOOSE, value: DATA_USAGE },
      { label: 'Privacy policy URL', entry: ENTRY.PASTE, value: LINKS.privacyPolicy, max: URL_MAX },
    ],
  },
  {
    title: 'Distribution',
    fields: [
      { label: 'Payments', entry: ENTRY.CHOOSE, value: DISTRIBUTION.payments },
      { label: 'Visibility', entry: ENTRY.CHOOSE, value: DISTRIBUTION.visibility },
      { label: 'Distribution', entry: ENTRY.CHOOSE, value: DISTRIBUTION.regions },
    ],
  },
];
