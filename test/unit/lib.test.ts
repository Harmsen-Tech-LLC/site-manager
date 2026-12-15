import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  HOUR_MS,
  MAX_TRACKED_GAP_MS,
  MINUTE_MS,
  MODE,
  anchorFor,
  blockedDomains,
  blockedPageSite,
  buildRules,
  findSite,
  formatClock,
  formatMinutes,
  formatResetTime,
  LOCK_RESET_WAIT_MS,
  cancelLockReset,
  lockHolds,
  governingSite,
  loosens,
  puttingLoosens,
  makeLock,
  matchesLock,
  startLockReset,
  lastReset,
  nextReset,
  normalizeDomain,
  parseMinutes,
  parseTimeInput,
  remainingMs,
  timeInputValue,
  timeLeft,
  usageFor,
  withTrackedTime,
} from '../../extension/lib.ts';
import type { LimitedSite, Site } from '../../extension/lib.ts';

const at = (day: number, hour: number, minute = 0) => new Date(2026, 11, day, hour, minute).getTime();
const NOON = at(15, 12);
const MIDNIGHT = 0;
const FOUR_AM = 4 * 60;
const TONIGHT = at(16, 0);

test('normalizeDomain keeps the host and drops www', () => {
  assert.equal(normalizeDomain('https://www.YouTube.com/watch?v=1'), 'youtube.com');
  assert.equal(normalizeDomain('  reddit.com/r/all '), 'reddit.com');
  assert.equal(normalizeDomain('mail.google.com'), 'mail.google.com');
  assert.equal(normalizeDomain('reddit'), null);
  assert.equal(normalizeDomain(''), null);
  assert.equal(normalizeDomain('http://'), null);
});

test('findSite matches subdomains and prefers the most specific site', () => {
  const sites = [
    { domain: 'google.com', mode: MODE.BLOCK },
    { domain: 'mail.google.com', mode: MODE.LIMIT, minutes: 10 },
  ];
  assert.equal(findSite(sites, 'https://www.google.com/')?.domain, 'google.com');
  assert.equal(findSite(sites, 'https://mail.google.com/u/0')?.domain, 'mail.google.com');
  assert.equal(findSite(sites, 'https://notgoogle.com/'), null);
  assert.equal(findSite(sites, 'chrome://extensions'), null);
});

test('parseMinutes accepts whole minutes up to a day', () => {
  assert.equal(parseMinutes('30'), 30);
  assert.equal(parseMinutes('0'), null);
  assert.equal(parseMinutes('1.5'), null);
  assert.equal(parseMinutes('1441'), null);
  assert.equal(parseMinutes('abc'), null);
});

test('withTrackedTime adds time since the last flush', () => {
  const usage = { resetAt: TONIGHT, ms: { 'youtube.com': MINUTE_MS } };
  const tracking = { domain: 'youtube.com', since: NOON - 30_000 };
  assert.equal(withTrackedTime(usage, tracking, NOON, MIDNIGHT).ms['youtube.com'], MINUTE_MS + 30_000);
});

test('withTrackedTime caps a long gap, as after sleep', () => {
  const tracking = { domain: 'youtube.com', since: NOON - 3 * HOUR_MS };
  assert.equal(withTrackedTime(null, tracking, NOON, MIDNIGHT).ms['youtube.com'], MAX_TRACKED_GAP_MS);
});

test('usage past its reset counts as nothing', () => {
  const yesterday = { resetAt: at(15, 0), ms: { 'youtube.com': 999 * MINUTE_MS } };
  assert.deepEqual(usageFor(yesterday, NOON, MIDNIGHT), { resetAt: TONIGHT, ms: {} });
});

test('tracked time before a reset does not count toward the new day', () => {
  const tracking = { domain: 'youtube.com', since: at(16, 3, 59) };
  assert.equal(withTrackedTime(null, tracking, at(16, 4) + 10_000, FOUR_AM).ms['youtube.com'], 10_000);
});

test('the reset falls at the chosen time, today or tomorrow', () => {
  assert.equal(nextReset(at(15, 2), FOUR_AM), at(15, 4));
  assert.equal(nextReset(at(15, 4), FOUR_AM), at(16, 4));
  assert.equal(lastReset(at(15, 2), FOUR_AM), at(14, 4));
  assert.equal(lastReset(NOON, FOUR_AM), at(15, 4));
  assert.equal(nextReset(NOON, MIDNIGHT), TONIGHT);
});

test('a later reset time keeps the time already used', () => {
  const used = { resetAt: TONIGHT, ms: { 'youtube.com': 20 * MINUTE_MS } };
  assert.deepEqual(usageFor(used, at(15, 23), FOUR_AM), { resetAt: at(16, 4), ms: used.ms });
  assert.deepEqual(usageFor(used, at(16, 1), FOUR_AM), { resetAt: at(16, 4), ms: {} });
});

test('reset times convert to and from a time input', () => {
  assert.equal(timeInputValue(FOUR_AM + 30), '04:30');
  assert.equal(timeInputValue(MIDNIGHT), '00:00');
  assert.equal(parseTimeInput('04:30'), FOUR_AM + 30);
  assert.equal(parseTimeInput('23:59'), 23 * 60 + 59);
  assert.equal(parseTimeInput('24:00'), null);
  assert.equal(parseTimeInput(''), null);
  assert.equal(formatResetTime(MIDNIGHT), 'midnight');
  assert.equal(formatResetTime(FOUR_AM + 30, 'en-US'), '4:30 AM');
});

test('a site is blocked when listed as blocked or out of time', () => {
  const withTimeLeft: LimitedSite = { domain: 'c.com', mode: MODE.LIMIT, minutes: 5 };
  const sites: Site[] = [
    { domain: 'a.com', mode: MODE.BLOCK },
    { domain: 'b.com', mode: MODE.LIMIT, minutes: 5 },
    withTimeLeft,
  ];
  const usage = { resetAt: TONIGHT, ms: { 'b.com': 5 * MINUTE_MS, 'c.com': 4 * MINUTE_MS } };
  assert.deepEqual([...blockedDomains(sites, usage)], ['a.com', 'b.com']);
  assert.equal(remainingMs(withTimeLeft, usage), MINUTE_MS);
});

test('buildRules redirects blocked sites and lets a specific site outrank its parent', () => {
  const sites: Site[] = [
    { domain: 'google.com', mode: MODE.BLOCK },
    { domain: 'mail.google.com', mode: MODE.LIMIT, minutes: 10 },
  ];
  const [parent, child] = buildRules(sites, new Set(['google.com']));
  assert.ok(parent && child);
  assert.deepEqual(parent.action, {
    type: 'redirect',
    redirect: { extensionPath: '/blocked.html?site=google.com' },
  });
  assert.deepEqual(child.action, { type: 'allow' });
  assert.ok((child.priority ?? 0) > (parent.priority ?? 0));
  assert.notEqual(parent.id, child.id);
});

test('formatClock and formatMinutes read naturally', () => {
  assert.equal(formatClock(18 * MINUTE_MS + 41_200), '18:42');
  assert.equal(formatClock(65 * MINUTE_MS + 9_000), '1:05:09');
  assert.equal(formatClock(-5), '0:00');
  assert.equal(formatMinutes(1), '1 minute');
  assert.equal(formatMinutes(30), '30 minutes');
});

test('timeLeft counts the live session and reports the share left', () => {
  const site = { domain: 'youtube.com', mode: MODE.LIMIT, minutes: 10 };
  const state = {
    usage: { resetAt: TONIGHT, ms: { 'youtube.com': 4 * MINUTE_MS } },
    tracking: { domain: 'youtube.com', since: NOON - MINUTE_MS },
    resetMinutes: MIDNIGHT,
  };
  assert.deepEqual(timeLeft(site, state, NOON), { ms: 5 * MINUTE_MS, share: 0.5, spent: false });
  const spent = { ...state, usage: { resetAt: TONIGHT, ms: { 'youtube.com': 10 * MINUTE_MS } } };
  assert.deepEqual(timeLeft(site, spent, NOON), { ms: 0, share: 0, spent: true });
});

test('anchorFor snaps a dropped timer to the nearest corner', () => {
  const viewport = { width: 1000, height: 800 };
  const box = (left: number, top: number) => ({ left, top, right: left + 100, bottom: top + 50, width: 100, height: 50 });
  assert.deepEqual(anchorFor(box(20, 30), viewport), { horizontal: 'left', vertical: 'top', x: 20, y: 30 });
  assert.deepEqual(anchorFor(box(880, 730), viewport), { horizontal: 'right', vertical: 'bottom', x: 20, y: 20 });
  assert.deepEqual(anchorFor(box(600, 100), viewport), { horizontal: 'right', vertical: 'top', x: 300, y: 100 });
});

test('loosens: removing a site, turning a block into a limit, or raising a limit', () => {
  const blocked = { domain: 'a.com', mode: MODE.BLOCK };
  const limited = { domain: 'a.com', mode: MODE.LIMIT, minutes: 20 };
  assert.equal(loosens(blocked, null), true);
  assert.equal(loosens(limited, null), true);
  assert.equal(loosens(blocked, limited), true);
  assert.equal(loosens(limited, { ...limited, minutes: 21 }), true);

  assert.equal(loosens(null, blocked), false);
  assert.equal(loosens(null, limited), false);
  assert.equal(loosens(limited, blocked), false);
  assert.equal(loosens(limited, { ...limited, minutes: 19 }), false);
  assert.equal(loosens(blocked, blocked), false);
});

test('a lock keeps only a salted hash, and matches only its own code', async () => {
  const lock = await makeLock('4321');
  assert.deepEqual(Object.keys(lock).sort(), ['hash', 'salt']);
  assert.ok(!JSON.stringify(lock).includes('4321'));
  assert.equal(await matchesLock(lock, '4321'), true);
  assert.equal(await matchesLock(lock, '1234'), false);
  assert.notEqual((await makeLock('4321')).hash, lock.hash);
});

test('"Forgot code" clears the lock only once its 24-hour wait runs out', () => {
  const lock = { salt: 's', hash: 'h' };
  const now = Date.UTC(2026, 0, 1);
  assert.equal(lockHolds(null, now), false);
  assert.equal(lockHolds(lock, now), true);

  const resetting = startLockReset(lock, now);
  assert.equal(resetting.resetAt, now + LOCK_RESET_WAIT_MS);
  assert.equal(LOCK_RESET_WAIT_MS, 24 * HOUR_MS);
  assert.equal(lockHolds(resetting, now + LOCK_RESET_WAIT_MS - 1), true);
  assert.equal(lockHolds(resetting, now + LOCK_RESET_WAIT_MS), false);
  assert.deepEqual(cancelLockReset(resetting), lock);
});

test('blockedPageSite trusts only a plain domain from the URL', () => {
  const page = (site: string) => `chrome-extension://id/blocked.html?site=${encodeURIComponent(site)}`;
  assert.equal(blockedPageSite(page('reddit.com')), 'reddit.com');
  assert.equal(blockedPageSite(page('evil.test/login')), null);
  assert.equal(blockedPageSite(page('google.com@evil.test')), null);
  assert.equal(blockedPageSite(page('Reddit.com')), null);
  assert.equal(blockedPageSite('chrome-extension://id/blocked.html'), null);
});

test('puttingLoosens: a new limit under a listed parent loosens it', () => {
  const sites = [
    { domain: 'wall.com', mode: MODE.BLOCK },
    { domain: 'meter.com', mode: MODE.LIMIT, minutes: 20 },
  ];
  const limit = (domain: string, minutes = 5): Site => ({ domain, mode: MODE.LIMIT, minutes });
  const block = (domain: string): Site => ({ domain, mode: MODE.BLOCK });

  assert.equal(governingSite(sites, 'm.wall.com')?.domain, 'wall.com');
  assert.equal(puttingLoosens(sites, limit('m.wall.com')), true);
  assert.equal(puttingLoosens(sites, limit('m.meter.com')), true);
  assert.equal(puttingLoosens(sites, limit('wall.com')), true);
  assert.equal(puttingLoosens(sites, limit('meter.com', 30)), true);

  assert.equal(puttingLoosens(sites, block('m.meter.com')), false);
  assert.equal(puttingLoosens(sites, block('m.wall.com')), false);
  assert.equal(puttingLoosens(sites, limit('meter.com', 10)), false);
  assert.equal(puttingLoosens(sites, limit('other.com')), false);
  assert.equal(puttingLoosens(sites, limit('wallcom.com')), false);
});

