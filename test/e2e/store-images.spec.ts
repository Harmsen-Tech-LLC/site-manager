// Renders the Chrome Web Store images into store/: five 1280×800 screenshots,
// each a real screen of the built extension beside a caption, and the 440×280
// small promo tile. `npm run store-images` builds, then runs this file; other
// test runs skip it.
import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { chromium } from '@playwright/test';
import type { Site } from '../../extension/lib.ts';
import { MINUTE_MS, MODE, nextReset, SECOND_MS } from '../../extension/lib.ts';
import { makeLock } from '../../extension/lock.ts';
import { expect, test } from './fixtures.ts';

test.skip(!process.env.STORE_IMAGES, 'Store images render only through npm run store-images.');
// Screens are captured at 2x, so they stay sharp once placed in a 1x frame.
test.use({ deviceScaleFactor: 2 });

const OUT = 'store';
const FRAME = { width: 1280, height: 800 };
const PROMO = { width: 440, height: 280 };
// The store shows screenshots at half size, so screens are cropped to what
// matters and shown large.
const PAGE = { width: 760, height: 475 };
const PAGE_SHOWN = 640;
const POPUP_WIDTH = 340;
const POPUP_SHOWN = 440;
// The backup page's column (34rem at 14px) plus its side padding, so its cards fill the frame.
const BACKUP_WIDTH = 34 * 14 + 2 * 24;
const BACKUP_SHOWN = 600;
// Space kept around a cropped part of a screen, in CSS pixels.
const CROP_PAD = 12;
const RESET_MINUTES = 4 * 60;

const SITES: Site[] = [
  { domain: 'facebook.com', mode: MODE.BLOCK },
  { domain: 'x.com', mode: MODE.BLOCK },
  { domain: 'reddit.com', mode: MODE.LIMIT, minutes: 15 },
  { domain: 'youtube.com', mode: MODE.LIMIT, minutes: 30 },
];
// The countdown frame's page, on the local test server. Added only for that
// frame, so the popup frames don't list it.
const NEWS: Site = { domain: 'news.test', mode: MODE.LIMIT, minutes: 20 };
const used = (minutes: number, seconds = 0) => minutes * MINUTE_MS + seconds * SECOND_MS;
const USED = { 'reddit.com': used(15), 'youtube.com': used(11, 18), 'news.test': used(6, 40) };

const TOKENS = readFileSync('extension/tokens.css', 'utf8');

/** A capture, its width in CSS pixels, and the part of it to show. */
interface Screen {
  png: Buffer;
  width: number;
  crop?: { top: number; bottom: number };
}

/** A store screenshot: the caption at the left, the screen at the right. */
function frame(title: string, text: string, screen: Screen, shownWidth: number): string {
  const scale = shownWidth / screen.width;
  const top = screen.crop ? screen.crop.top * scale : 0;
  const height = screen.crop ? `${(screen.crop.bottom - screen.crop.top) * scale}px` : 'auto';
  return `<!doctype html><style>${TOKENS}
    body { margin: 0; width: ${FRAME.width}px; height: ${FRAME.height}px; box-sizing: border-box; overflow: hidden;
      display: grid; grid-template-columns: 1fr auto; gap: 56px; align-items: center; padding: 0 72px; }
    .caption { max-width: 520px; }
    .wordmark { font-size: 22px; }
    h1 { font-size: 44px; line-height: 1.12; font-weight: 600; letter-spacing: -0.01em; margin: 18px 0 14px; }
    p { font-size: 20px; color: var(--muted); margin: 0; }
    .screen { overflow: hidden; border-radius: 12px; outline: 1px solid rgb(24 35 46 / 10%);
      box-shadow: 0 18px 50px rgb(24 35 46 / 18%), 0 2px 6px rgb(24 35 46 / 8%); }
    .screen img { display: block; }
  </style>
  <div class="caption"><span class="wordmark">Rei<span class="wordmark-g">(g)</span>n</span><h1>${title}</h1><p>${text}</p></div>
  <div class="screen" style="width: ${shownWidth}px; height: ${height}">
    <img src="data:image/png;base64,${screen.png.toString('base64')}" style="width: ${shownWidth}px; margin-top: -${top}px" alt="">
  </div>`;
}

/** The small promo tile: the logo and wordmark over the tagline, on white. */
function promo(): string {
  return `<!doctype html><style>${TOKENS}
    body { margin: 0; width: ${PROMO.width}px; height: ${PROMO.height}px; background: #fff;
      display: grid; place-content: center; justify-items: center; gap: 14px; }
    svg { width: 300px; height: auto; }
    p { font-size: 17px; color: var(--muted); margin: 0; }
  </style>${readFileSync('docs/wordmark.svg', 'utf8')}<p>Rein in the sites that take your time.</p>`;
}

async function render(html: string, size: { width: number; height: number }, path: string): Promise<void> {
  const browser = await chromium.launch();
  // Playwright would otherwise apply this file's 2x scale here too.
  const page = await browser.newPage({ viewport: size, deviceScaleFactor: 1 });
  await page.setContent(html);
  await page.screenshot({ path });
  await browser.close();
}

/** From the top of one element to the bottom of another, in page pixels. */
async function span(page: Page, from: string, to: string): Promise<{ top: number; bottom: number }> {
  const top = await page.locator(from).evaluate((element) => element.getBoundingClientRect().top + scrollY);
  const bottom = await page.locator(to).evaluate((element) => element.getBoundingClientRect().bottom + scrollY);
  return { top: Math.max(0, top - CROP_PAD), bottom: bottom + CROP_PAD };
}

/** Shows the popup as if the active tab were on youtube.com. */
async function openPopup(page: Page, extensionId: string): Promise<void> {
  await page.addInitScript(() => {
    // Only the fields the popup reads; the rest of a Tab doesn't matter here.
    chrome.tabs.query = (async () => [
      { id: 1, url: 'https://www.youtube.com/watch' },
    ]) as unknown as typeof chrome.tabs.query;
  });
  // A short viewport, so a full-page capture ends where the popup does.
  await page.setViewportSize({ width: POPUP_WIDTH, height: 100 });
  await page.goto(`chrome-extension://${extensionId}/popup.html`);
  await expect(page.getByText('left on youtube.com today')).toBeVisible();
}

test('store images', async ({ page, context, serviceWorker, setSites, site, extensionId }) => {
  const usage = { resetAt: nextReset(Date.now(), RESET_MINUTES), ms: USED };
  await serviceWorker.evaluate((resetMinutes) => chrome.storage.sync.set({ resetMinutes }), RESET_MINUTES);
  await setSites(SITES, usage);

  // 1. The popup: a limit's time left, and the limited sites.
  await openPopup(page, extensionId);
  await page.locator('details[data-group="block"] summary').click();
  await render(
    frame(
      'Give a site a few minutes a day.',
      'Or block it outright. Rei(g)n keeps the time, so you don’t have to.',
      { png: await page.screenshot({ fullPage: true }), width: POPUP_WIDTH, crop: await span(page, 'body', '.sites') },
      POPUP_SHOWN,
    ),
    FRAME,
    `${OUT}/1-limits.png`,
  );

  // 2. The countdown on a limited site's page.
  await setSites([...SITES, NEWS], usage);
  const article = await context.newPage();
  await article.setViewportSize(PAGE);
  await article.route('**/*', (route) =>
    route.fulfill({ contentType: 'text/html', body: readFileSync('test/e2e/store-article.html', 'utf8') }),
  );
  await article.goto(site('news.test'));
  // The countdown is the content script's element, added after the page's own.
  await expect(article.locator('body > *').last()).toBeAttached();
  await article.waitForTimeout(SECOND_MS);
  await render(
    frame(
      'A small countdown, right on the page.',
      'Drag it to any corner. Time counts only while you’re actually there.',
      { png: await article.screenshot(), width: PAGE.width },
      PAGE_SHOWN,
    ),
    FRAME,
    `${OUT}/2-countdown.png`,
  );
  await article.close();
  await setSites(SITES, usage);

  // 3. The page a site shows once its time is up.
  await page.setViewportSize(PAGE);
  await page.goto(`chrome-extension://${extensionId}/blocked.html?site=reddit.com`);
  await expect(page.getByText('That’s your 15 minutes')).toBeVisible();
  await render(
    frame(
      'When time’s up, it’s up.',
      'The site opens again at your daily reset, not a minute sooner.',
      { png: await page.screenshot(), width: PAGE.width },
      PAGE_SHOWN,
    ),
    FRAME,
    `${OUT}/3-times-up.png`,
  );

  // 4. The lock, from the site list down.
  await serviceWorker.evaluate((lock) => chrome.storage.sync.set({ lock }), await makeLock('2468'));
  await openPopup(page, extensionId);
  await page.locator('details[data-group="limit"] summary').click();
  await expect(page.getByText('Locked. Enter the code')).toBeVisible();
  await render(
    frame(
      'A lock for low moments.',
      'Set a code, and loosening a rule needs it. Adding one never does.',
      {
        png: await page.screenshot({ fullPage: true }),
        width: POPUP_WIDTH,
        crop: await span(page, '.sites', '.footer'),
      },
      POPUP_SHOWN,
    ),
    FRAME,
    `${OUT}/4-lock.png`,
  );
  await serviceWorker.evaluate(() => chrome.storage.sync.set({ lock: null }));

  // 5. The backup page, with a backup file chosen.
  await page.setViewportSize({ width: BACKUP_WIDTH, height: 100 });
  await page.goto(`chrome-extension://${extensionId}/options.html`);
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Save a backup file' }).click(),
  ]);
  // Under its own name, not the download's temporary one, which the file picker shows.
  await page.getByLabel('Choose a backup file').setInputFiles({
    name: download.suggestedFilename(),
    mimeType: 'application/json',
    buffer: readFileSync(await download.path()),
  });
  await expect(page.getByText('This backup has')).toBeVisible();
  await render(
    frame(
      'Your sites, kept safe.',
      'They follow you through Chrome sync, and a backup file restores them anywhere.',
      {
        png: await page.screenshot({ fullPage: true }),
        width: BACKUP_WIDTH,
        crop: await span(page, '.card:first-of-type', '.card:last-of-type'),
      },
      BACKUP_SHOWN,
    ),
    FRAME,
    `${OUT}/5-backup.png`,
  );

  await render(promo(), PROMO, `${OUT}/promo-small.png`);
});
