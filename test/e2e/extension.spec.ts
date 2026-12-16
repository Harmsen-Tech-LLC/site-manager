import { readFile } from 'node:fs/promises';
import type { Locator } from '@playwright/test';
import type { Site, Tracking, Usage } from '../../extension/lib.ts';
import { DEFAULT_RESET_MINUTES, MINUTE_MS, MODE, nextReset } from '../../extension/lib.ts';
import type { Lock } from '../../extension/lock.ts';
import { expect, test } from './fixtures.ts';

// Usage as the service worker stores it, for time already spent since the last reset.
const used = (ms: Usage['ms']): Usage => ({ resetAt: nextReset(Date.now(), DEFAULT_RESET_MINUTES), ms });

/** Where a visible element sits on the page. */
async function box(locator: Locator) {
  const found = await locator.boundingBox();
  if (!found) throw new Error('The element is not visible');
  return found;
}

test('blocks a listed site and its subdomains', async ({ page, setSites, site, blockedPage }) => {
  await setSites([{ domain: 'blocked.test', mode: MODE.BLOCK }]);

  await page.goto(site('www.blocked.test')).catch(() => {});
  await expect(page).toHaveURL(blockedPage('blocked.test'));
  await expect(page.getByRole('heading')).toHaveText('blocked.test is blocked.');

  await page.goto(site('fine.test'));
  await expect(page.getByRole('heading')).toHaveText(/Welcome to fine\.test/);
});

test('sends a tab already open on a site to the blocked page', async ({ page, setSites, site, blockedPage }) => {
  await page.goto(site('later.test'));
  await setSites([{ domain: 'later.test', mode: MODE.BLOCK }]);
  await expect(page).toHaveURL(blockedPage('later.test'));
});

test('blocks a limited site once today’s time is used up', async ({ page, setSites, site, blockedPage }) => {
  await setSites([{ domain: 'timed.test', mode: MODE.LIMIT, minutes: 1 }], used({ 'timed.test': MINUTE_MS }));

  await page.goto(site('timed.test')).catch(() => {});
  await expect(page).toHaveURL(blockedPage('timed.test'));
  await expect(page.getByRole('heading')).toHaveText('That’s your 1 minute on timed.test today.');
});

test('counts time on the tab in front and blocks the site when it runs out', async ({
  page,
  setSites,
  site,
  blockedPage,
  serviceWorker,
}) => {
  await setSites([{ domain: 'clock.test', mode: MODE.LIMIT, minutes: 1 }], used({ 'clock.test': MINUTE_MS - 3000 }));

  await page.goto(site('clock.test'));
  await expect
    .poll(() =>
      serviceWorker.evaluate(() =>
        chrome.storage.session.get<{ tracking?: Tracking }>('tracking').then((s) => s.tracking?.domain),
      ),
    )
    .toBe('clock.test');
  await expect(page).toHaveURL(blockedPage('clock.test'), { timeout: 15_000 });
});

test('a limited subdomain stays open under a blocked parent', async ({ page, setSites, site, blockedPage }) => {
  await setSites([
    { domain: 'parent.test', mode: MODE.BLOCK },
    { domain: 'mail.parent.test', mode: MODE.LIMIT, minutes: 30 },
  ]);

  await page.goto(site('mail.parent.test'));
  await expect(page).toHaveURL(site('mail.parent.test'));

  await page.goto(site('www.parent.test')).catch(() => {});
  await expect(page).toHaveURL(blockedPage('parent.test'));
});

test('the blocked page says when a removed site is open again', async ({ page, setSites, site, blockedPage }) => {
  await setSites([{ domain: 'gone.test', mode: MODE.BLOCK }]);
  await page.goto(site('gone.test')).catch(() => {});
  await expect(page).toHaveURL(blockedPage('gone.test'));

  await setSites([]);
  await expect(page.getByRole('heading')).toHaveText('gone.test is open again.');
  await expect(page.getByRole('link', { name: 'Go to gone.test' })).toHaveAttribute('href', 'https://gone.test/');
});

test('the blocked page links only to a plain domain', async ({ page, extensionId }) => {
  await page.goto(`chrome-extension://${extensionId}/blocked.html?site=${encodeURIComponent('evil.test/login')}`);
  await expect(page.getByRole('heading')).toHaveText('No site to show.');
  await expect(page.getByRole('link')).toHaveCount(0);
});

test('the popup offers no actions for a blocked page with a crafted site', async ({ page, extensionId }) => {
  const crafted = `chrome-extension://${extensionId}/blocked.html?site=${encodeURIComponent('evil.test/x')}`;
  await page.addInitScript((url) => {
    chrome.tabs.query = async () => [{ url }] as chrome.tabs.Tab[];
  }, crafted);
  await page.goto(`chrome-extension://${extensionId}/popup.html`);
  await expect(page.getByText('Open a website to block it')).toBeVisible();
  await expect(page.locator('#current').getByRole('button')).toHaveCount(0);
});

test('the popup adds a site with a limit and lists it', async ({ page, extensionId, serviceWorker }) => {
  await page.goto(`chrome-extension://${extensionId}/popup.html`);
  await expect(page.getByText('Open a website to block it')).toBeVisible();

  await page.getByLabel('Add a site').fill('https://www.Videos.test/watch');
  await page.getByRole('radio', { name: 'Limit' }).check();
  await page.getByLabel('Minutes a day', { exact: true }).fill('20');
  await page.getByRole('button', { name: 'Add' }).click();

  await expect(page.getByRole('listitem')).toContainText('videos.test');
  await expect(page.getByLabel('Minutes a day on videos.test')).toHaveValue('20');
  await expect(page.getByRole('listitem')).toContainText('20:00 left');
  const { sites } = await serviceWorker.evaluate(() => chrome.storage.sync.get('sites'));
  expect(sites).toEqual([{ domain: 'videos.test', mode: MODE.LIMIT, minutes: 20 }]);
});

test('the popup groups blocked and limited sites, and remembers a closed group', async ({
  page,
  setSites,
  extensionId,
}) => {
  await setSites([
    { domain: 'a.test', mode: MODE.BLOCK },
    { domain: 'b.test', mode: MODE.BLOCK },
    { domain: 'c.test', mode: MODE.LIMIT, minutes: 10 },
  ]);
  await page.goto(`chrome-extension://${extensionId}/popup.html`);
  const blocked = page.locator('[data-group="block"]');
  const limited = page.locator('[data-group="limit"]');
  await expect(blocked.locator('summary')).toHaveText('Blocked 2');
  await expect(limited.locator('summary')).toHaveText('Limited 1');
  await expect(blocked.getByRole('listitem')).toHaveCount(2);
  await expect(limited.getByRole('listitem')).toContainText('c.test');

  await blocked.locator('summary').click();
  await expect(blocked.getByText('a.test')).toBeHidden();

  await expect
    .poll(() => page.evaluate(() => chrome.storage.local.get('openGroups').then((s) => s.openGroups)))
    .toEqual({ [MODE.BLOCK]: false, [MODE.LIMIT]: true });
  await page.reload();
  await expect(blocked.getByText('a.test')).toBeHidden();
  await expect(limited.getByText('c.test')).toBeVisible();
});

test('a lock code guards removing sites, raising limits, and moving the reset time', async ({
  page,
  setSites,
  extensionId,
}) => {
  await setSites([
    { domain: 'wall.test', mode: MODE.BLOCK },
    { domain: 'meter.test', mode: MODE.LIMIT, minutes: 20 },
  ]);
  await page.goto(`chrome-extension://${extensionId}/popup.html`);
  const lock = page.getByRole('region', { name: 'Lock' });

  await lock.getByLabel('New lock code').fill('12');
  await lock.getByRole('button', { name: 'Set lock' }).click();
  await expect(lock.getByRole('alert')).toHaveText('Use at least 4 characters.');
  await lock.getByLabel('New lock code').fill('2468');
  await lock.getByRole('button', { name: 'Set lock' }).click();
  await expect(lock.getByText(/^Locked\./)).toBeVisible();

  // Locked: what loosens a rule is refused, and what tightens one still works.
  await expect(page.getByRole('button', { name: 'Remove wall.test' })).toBeDisabled();
  await expect(page.getByLabel('Limits reset each day at')).toBeDisabled();
  const minutes = page.getByLabel('Minutes a day on meter.test');
  await minutes.fill('45');
  await minutes.blur();
  await expect(minutes).toHaveValue('20');
  await minutes.fill('10');
  await minutes.blur();
  await expect
    .poll(() =>
      page.evaluate(() =>
        chrome.storage.sync
          .get<{ sites: Site[] }>('sites')
          .then(({ sites }) => sites.find((s) => s.domain === 'meter.test')),
      ),
    )
    .toMatchObject({ minutes: 10 });
  await page.getByLabel('Add a site').fill('wall.test');
  await page.getByRole('radio', { name: 'Limit' }).check();
  await page.getByRole('button', { name: 'Add' }).click();
  await expect(page.locator('#add-error')).toHaveText('Unlock first: that would loosen the rule on wall.test.');
  await page.getByLabel('Add a site').fill('m.wall.test');
  await page.getByRole('button', { name: 'Add' }).click();
  await expect(page.locator('#add-error')).toHaveText('Unlock first: that would loosen the rule on wall.test.');

  await lock.getByLabel('Lock code').fill('1357');
  await lock.getByRole('button', { name: 'Unlock' }).click();
  await expect(lock.getByRole('alert')).toHaveText('That isn’t the code.');
  await lock.getByLabel('Lock code').fill('2468');
  await lock.getByRole('button', { name: 'Unlock' }).click();
  await expect(page.getByRole('button', { name: 'Remove wall.test' })).toBeEnabled();

  // Reopening the popup locks it again.
  await page.reload();
  await expect(page.getByRole('button', { name: 'Remove wall.test' })).toBeDisabled();
  const stored = await page.evaluate(() => chrome.storage.sync.get('lock').then((s) => s.lock));
  expect(JSON.stringify(stored)).not.toContain('2468');

  await lock.getByLabel('Lock code').fill('2468');
  await lock.getByRole('button', { name: 'Unlock' }).click();
  await lock.getByRole('button', { name: 'Remove lock' }).click();
  await expect(lock.getByRole('button', { name: 'Set lock' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Remove wall.test' })).toBeEnabled();
});

test('"Forgot code" clears the lock after its wait, unless the lock is kept', async ({
  page,
  setSites,
  extensionId,
}) => {
  await page.goto(`chrome-extension://${extensionId}/popup.html`);
  const lock = page.getByRole('region', { name: 'Lock' });
  await lock.getByLabel('New lock code').fill('2468');
  await lock.getByRole('button', { name: 'Set lock' }).click();

  await lock.getByRole('button', { name: 'Forgot code?' }).click();
  await expect(lock).toContainText('The lock clears');
  await lock.getByRole('button', { name: 'Keep the lock' }).click();
  await expect(lock.getByRole('button', { name: 'Forgot code?' })).toBeVisible();

  // Wind the clock forward: a wait that has run out is cleared on the next update.
  await lock.getByRole('button', { name: 'Forgot code?' }).click();
  await expect(lock).toContainText('The lock clears');
  await page.evaluate(async () => {
    const { lock } = await chrome.storage.sync.get<{ lock: Lock }>('lock');
    await chrome.storage.sync.set({ lock: { ...lock, resetAt: Date.now() - 1 } });
  });
  await setSites([{ domain: 'nudge.test', mode: MODE.BLOCK }]);
  await expect.poll(() => page.evaluate(() => chrome.storage.sync.get('lock').then((s) => s.lock))).toBeNull();
  await expect(lock.getByRole('button', { name: 'Set lock' })).toBeVisible();
});

test('the popup sets when limits reset, and the blocked page says it', async ({
  context,
  page,
  setSites,
  site,
  blockedPage,
  extensionId,
  serviceWorker,
}) => {
  await setSites([{ domain: 'late.test', mode: MODE.LIMIT, minutes: 5 }], used({ 'late.test': 5 * MINUTE_MS }));
  await page.goto(site('late.test')).catch(() => {});
  await expect(page).toHaveURL(blockedPage('late.test'));
  await expect(page.getByText('It opens again at midnight.')).toBeVisible();

  const popup = await context.newPage();
  await popup.goto(`chrome-extension://${extensionId}/popup.html`);
  await expect(popup.getByLabel('Limits reset each day at')).toHaveValue('00:00');
  await popup.getByLabel('Limits reset each day at').fill('04:30');

  await expect(page.getByText('It opens again at 4:30 AM.')).toBeVisible();
  const { resetMinutes } = await serviceWorker.evaluate(() => chrome.storage.sync.get('resetMinutes'));
  expect(resetMinutes).toBe(4 * 60 + 30);
});

test('shows a timer on a limited site that can be dragged to another corner', async ({
  context,
  page,
  setSites,
  site,
  serviceWorker,
}) => {
  await setSites([{ domain: 'watch.test', mode: MODE.LIMIT, minutes: 30 }], used({ 'watch.test': 10 * MINUTE_MS }));
  await page.setViewportSize({ width: 1000, height: 700 });
  await page.goto(site('www.watch.test'));

  const timer = page.getByRole('timer', { name: 'Time left on watch.test today' });
  await expect(timer).toHaveText(/^(20:00|19:\d\d)$/);
  const start = await box(timer);
  expect(1000 - (start.x + start.width)).toBeLessThan(40);
  expect(700 - (start.y + start.height)).toBeLessThan(40);

  await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2);
  await page.mouse.down();
  await page.mouse.move(100, 80, { steps: 5 });
  await page.mouse.up();

  await expect
    .poll(() => serviceWorker.evaluate(() => chrome.storage.local.get('timerPosition').then((s) => s.timerPosition)))
    .toMatchObject({ horizontal: 'left', vertical: 'top' });

  const other = await context.newPage();
  await other.setViewportSize({ width: 1000, height: 700 });
  await other.goto(site('watch.test'));
  const moved = await box(other.getByRole('timer'));
  expect(moved.x).toBeLessThan(100);
  expect(moved.y).toBeLessThan(100);
});

test('the timer appears only once a site has a limit', async ({ page, setSites, site }) => {
  await page.goto(site('free.test'));
  await expect(page.getByRole('heading')).toHaveText(/Welcome to free\.test/);
  await expect(page.getByRole('timer')).toHaveCount(0);

  await setSites([{ domain: 'free.test', mode: MODE.LIMIT, minutes: 15 }]);
  await expect(page.getByRole('timer')).toHaveText(/^(15:00|14:\d\d)$/);

  await setSites([]);
  await expect(page.getByRole('timer')).toHaveCount(0);
});

test('the timer shows on a page with a strict content security policy', async ({ page, setSites, site }) => {
  await setSites([{ domain: 'strict.test', mode: MODE.LIMIT, minutes: 15 }]);
  await page.goto(site('strict.test'));
  await expect(page.getByRole('timer')).toHaveText(/^(15:00|14:\d\d)$/);
});

test('websites can fetch only the blocked page from the extension', async ({ page, site, extensionId }) => {
  await page.goto(site('probe.test'));
  const loads = await page.evaluate(async (base) => {
    const files = ['blocked.html', 'background.js', 'popup.js', 'timer.js', 'tokens.css', 'timer.css'];
    const results = await Promise.all(
      files.map((file) =>
        fetch(`${base}/${file}`).then(
          () => true,
          () => false,
        ),
      ),
    );
    return Object.fromEntries(files.map((file, i) => [file, results[i]]));
  }, `chrome-extension://${extensionId}`);
  expect(loads).toEqual({
    'blocked.html': true,
    'background.js': false,
    'popup.js': false,
    'timer.js': false,
    'tokens.css': false,
    'timer.css': false,
  });
});

test('the backup page saves the rules to a file and restores them, asking for the lock code', async ({
  page,
  setSites,
  extensionId,
}) => {
  await setSites([
    { domain: 'keep.test', mode: MODE.BLOCK },
    { domain: 'meter.test', mode: MODE.LIMIT, minutes: 20 },
  ]);
  const { makeLock } = await import('../../extension/lock.ts');
  const lock = await makeLock('2468');
  await page.goto(`chrome-extension://${extensionId}/options.html`);
  await page.evaluate((lock) => chrome.storage.sync.set({ lock }), lock);
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Save a backup file' }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/^reign-backup-\d{4}-\d{2}-\d{2}\.json$/);
  const backupPath = await download.path();
  // A short code can be guessed from its hash, so the file never holds the lock.
  expect(JSON.parse(await readFile(backupPath, 'utf8'))).not.toHaveProperty('lock');

  // Lose the sites, then restore from the file.
  await page.evaluate(() => chrome.storage.sync.set({ sites: [] }));
  await page.reload();
  await page.getByLabel('Choose a backup file').setInputFiles(backupPath);
  await expect(page.getByText('This backup has 2 sites (1 blocked, 1 limited)')).toBeVisible();

  await page.getByLabel('Your lock code').fill('1357');
  await page.getByRole('button', { name: 'Restore' }).click();
  await expect(page.getByRole('alert')).toHaveText(/That isn’t your lock code/);
  await page.getByLabel('Your lock code').fill('2468');
  await page.getByRole('button', { name: 'Restore' }).click();
  await expect(page.getByRole('alert')).toHaveText('Restored 2 sites.');

  const restored = await page.evaluate(() => chrome.storage.sync.get(['sites', 'lock']));
  expect(restored.sites).toEqual([
    { domain: 'keep.test', mode: MODE.BLOCK },
    { domain: 'meter.test', mode: MODE.LIMIT, minutes: 20 },
  ]);
  // A restore leaves the lock as it was.
  expect(restored.lock).toEqual(lock);
});

test("the backup page explains a file it can't restore", async ({ page, extensionId }) => {
  await page.goto(`chrome-extension://${extensionId}/options.html`);
  await page.getByLabel('Choose a backup file').setInputFiles({
    name: 'notes.json',
    mimeType: 'application/json',
    buffer: Buffer.from('{"hello": "world"}'),
  });
  await expect(page.getByRole('alert')).toHaveText('This isn’t a Rei(g)n backup file.');
  await expect(page.getByRole('button', { name: 'Restore' })).toBeHidden();
});

test('the Support link in the popup opens Stripe checkout in a new tab', async ({ page, extensionId }) => {
  await page.goto(`chrome-extension://${extensionId}/popup.html`);
  const support = page.getByRole('link', { name: 'Support' });
  await expect(support).toHaveAttribute('href', /^https:\/\/(buy|donate)\.stripe\.com\//);
  await expect(support).toHaveAttribute('target', '_blank');
  await expect(support).toHaveAttribute('rel', 'noopener');
});
