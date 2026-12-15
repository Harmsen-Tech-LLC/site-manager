// Pure logic shared by the service worker, the popup, and the blocked page.
// Nothing here touches the chrome.* APIs, so the unit tests can run it in Node.

export const MODE = Object.freeze({ BLOCK: 'block', LIMIT: 'limit' });

export const SECOND_MS = 1000;
export const MINUTE_MS = 60 * SECOND_MS;
export const HOUR_MS = 60 * MINUTE_MS;

export const MINUTES_PER_HOUR = 60;
export const MINUTES_PER_DAY = 24 * MINUTES_PER_HOUR;
export const DEFAULT_LIMIT_MINUTES = 30;
export const MAX_LIMIT_MINUTES = MINUTES_PER_DAY;
// When limits reset, in minutes past local midnight. People can change it.
export const DEFAULT_RESET_MINUTES = 0;

// The service worker flushes tracked time at least once a minute. A longer gap
// means the computer slept or Chrome was suspended, so only this much counts.
export const MAX_TRACKED_GAP_MS = 2 * MINUTE_MS;

export const BLOCKED_PAGE = '/blocked.html';

// The popup's Blocked and Limited groups start open.
export const DEFAULT_OPEN_GROUPS = Object.freeze({ [MODE.BLOCK]: true, [MODE.LIMIT]: true });

const WEB_PROTOCOLS = new Set(['http:', 'https:']);
const HAS_SCHEME = /^[a-z][a-z0-9+.-]*:\/\//;

/** "https://www.YouTube.com/watch?v=1" → "youtube.com"; null if it isn't a site. */
export function normalizeDomain(input) {
  const text = String(input ?? '').trim().toLowerCase();
  if (!text) return null;
  let host;
  try {
    host = new URL(HAS_SCHEME.test(text) ? text : `https://${text}`).hostname;
  } catch {
    return null;
  }
  host = host.replace(/\.$/, '').replace(/^www\./, '');
  return host.includes('.') ? host : null;
}

/** The hostname of a web page's URL, or null for anything that isn't http(s). */
export function hostOf(url) {
  try {
    const parsed = new URL(url);
    return WEB_PROTOCOLS.has(parsed.protocol) ? parsed.hostname.replace(/\.$/, '') : null;
  } catch {
    return null;
  }
}

/** A listed domain covers itself and all of its subdomains. */
export function coversHost(domain, host) {
  return host === domain || host.endsWith(`.${domain}`);
}

export function labelCount(domain) {
  return domain.split('.').length;
}

/**
 * The listed site that governs a host: the most specific domain covering it,
 * so a limit on mail.google.com wins over a block on google.com.
 */
export function governingSite(sites, host) {
  let best = null;
  for (const site of sites) {
    if (coversHost(site.domain, host) && (!best || labelCount(site.domain) > labelCount(best.domain))) {
      best = site;
    }
  }
  return best;
}

/** The listed site that governs a web page's URL (see governingSite). */
export function findSite(sites, url) {
  const host = hostOf(url);
  return host ? governingSite(sites, host) : null;
}

/** Whole minutes from a form field, or null when out of range. */
export function parseMinutes(value) {
  const minutes = Number(value);
  return Number.isInteger(minutes) && minutes >= 1 && minutes <= MAX_LIMIT_MINUTES ? minutes : null;
}

const pad = (n) => String(n).padStart(2, '0');

// The reset time on the day `time` falls in, `offsetDays` days later. The Date
// constructor takes minutes past 59, and handles daylight saving time.
function resetOnDay(time, resetMinutes, offsetDays) {
  const d = new Date(time);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + offsetDays, 0, resetMinutes).getTime();
}

/** The latest reset at or before `time`: when today's limits started. */
export function lastReset(time, resetMinutes) {
  const today = resetOnDay(time, resetMinutes, 0);
  return time >= today ? today : resetOnDay(time, resetMinutes, -1);
}

/** The first reset after `time`. */
export function nextReset(time, resetMinutes) {
  const today = resetOnDay(time, resetMinutes, 0);
  return time < today ? today : resetOnDay(time, resetMinutes, 1);
}

/**
 * Usage since the last reset: { resetAt, ms: { [domain]: milliseconds } }.
 * A record past its resetAt counts as empty. Changing the reset time moves the
 * next reset but keeps the time already used.
 */
export function usageFor(usage, now, resetMinutes) {
  const ms = usage && now < usage.resetAt ? usage.ms : {};
  return { resetAt: nextReset(now, resetMinutes), ms };
}

/** Time on the tracked site since the last flush, capped and clipped to the last reset. */
export function trackedMs(tracking, now, resetMinutes) {
  if (!tracking) return 0;
  const elapsed = now - Math.max(tracking.since, lastReset(now, resetMinutes));
  return Math.min(Math.max(elapsed, 0), MAX_TRACKED_GAP_MS);
}

/** Usage since the last reset, with the time tracked since the last flush added in. */
export function withTrackedTime(usage, tracking, now, resetMinutes) {
  const today = usageFor(usage, now, resetMinutes);
  const extra = trackedMs(tracking, now, resetMinutes);
  if (extra === 0) return today;
  const { domain } = tracking;
  return { ...today, ms: { ...today.ms, [domain]: (today.ms[domain] ?? 0) + extra } };
}

export function limitMs(site) {
  return site.minutes * MINUTE_MS;
}

export function remainingMs(site, usage) {
  return Math.max(limitMs(site) - (usage.ms[site.domain] ?? 0), 0);
}

/** How much of a limited site's time is left right now, from a loadState() state. */
export function timeLeft(site, { usage, tracking, resetMinutes }, now) {
  const ms = remainingMs(site, withTrackedTime(usage, tracking, now, resetMinutes));
  return { ms, share: ms / limitMs(site), spent: ms === 0 };
}

export function isBlocked(site, usage) {
  return site.mode === MODE.BLOCK || remainingMs(site, usage) === 0;
}

export function blockedDomains(sites, usage) {
  return new Set(sites.filter((site) => isBlocked(site, usage)).map((site) => site.domain));
}

export function blockedPagePath(domain) {
  return `${BLOCKED_PAGE}?site=${encodeURIComponent(domain)}`;
}

/**
 * The site a blocked page's URL names, or null unless it's a plain domain.
 * Any website can open the blocked page with any ?site=, so the value is never
 * trusted as is: "evil.test/login" must not be shown, linked, or saved.
 */
export function blockedPageSite(url) {
  const requested = new URL(url).searchParams.get('site');
  return normalizeDomain(requested) === requested ? requested : null;
}

/**
 * declarativeNetRequest rules: blocked sites redirect to the blocked page, and
 * every other listed site gets an allow rule so it outranks a blocked parent.
 * Priority grows with the number of labels: the most specific domain wins.
 */
export function buildRules(sites, blocked) {
  return sites.map((site, index) => ({
    id: index + 1,
    priority: labelCount(site.domain),
    action: blocked.has(site.domain)
      ? { type: 'redirect', redirect: { extensionPath: blockedPagePath(site.domain) } }
      : { type: 'allow' },
    condition: { requestDomains: [site.domain], resourceTypes: ['main_frame'] },
  }));
}

/** A countdown: "18:42", or "1:05:09" from an hour up. */
export function formatClock(ms) {
  const total = Math.ceil(Math.max(ms, 0) / SECOND_MS) * SECOND_MS;
  const hours = Math.floor(total / HOUR_MS);
  const minutes = Math.floor((total % HOUR_MS) / MINUTE_MS);
  const seconds = (total % MINUTE_MS) / SECOND_MS;
  return hours ? `${hours}:${pad(minutes)}:${pad(seconds)}` : `${minutes}:${pad(seconds)}`;
}

export function formatMinutes(minutes) {
  return `${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`;
}

/** "04:30", the value of an <input type="time">, from minutes past midnight. */
export function timeInputValue(minutes) {
  return `${pad(Math.floor(minutes / MINUTES_PER_HOUR))}:${pad(minutes % MINUTES_PER_HOUR)}`;
}

/** Minutes past midnight from an <input type="time"> value, or null. */
export function parseTimeInput(value) {
  const match = /^(\d{2}):(\d{2})$/.exec(value ?? '');
  if (!match) return null;
  const minutes = Number(match[1]) * MINUTES_PER_HOUR + Number(match[2]);
  return minutes < MINUTES_PER_DAY ? minutes : null;
}

/** "midnight", or the reset time as the locale writes it, like "4:30 AM". */
export function formatResetTime(minutes, locale) {
  if (minutes === 0) return 'midnight';
  // Any date works; January 1 has no daylight saving change to skip an hour.
  const time = new Date(2000, 0, 1, 0, minutes);
  return time.toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' });
}

// The on-page timer is anchored to a corner of the window: which one, and how
// far in from its two edges. Anchoring keeps it in place when the window resizes.
export const DEFAULT_TIMER_POSITION = Object.freeze({ horizontal: 'right', vertical: 'bottom', x: 16, y: 16 });

/** The anchor for a timer dropped at `rect`: the corner nearest its center. */
export function anchorFor(rect, viewport) {
  const horizontal = rect.left + rect.width / 2 < viewport.width / 2 ? 'left' : 'right';
  const vertical = rect.top + rect.height / 2 < viewport.height / 2 ? 'top' : 'bottom';
  return {
    horizontal,
    vertical,
    x: Math.round(horizontal === 'left' ? rect.left : viewport.width - rect.right),
    y: Math.round(vertical === 'top' ? rect.top : viewport.height - rect.bottom),
  };
}

/**
 * True when changing a site's rule from `before` to `after` makes it easier to
 * visit: removing it, turning a block into a limit, or raising a limit. With a
 * lock code set, only these changes need the code.
 */
export function loosens(before, after) {
  if (!before) return false;
  if (!after) return true;
  if (before.mode === MODE.BLOCK) return after.mode !== MODE.BLOCK;
  return after.mode === MODE.LIMIT && after.minutes > before.minutes;
}

/**
 * True when putting `site` into `sites` makes anything easier to visit. A rule
 * on a subdomain outranks its parent's, so a new limit under a listed parent
 * loosens it: m.youtube.com with a limit opens a blocked youtube.com, or adds
 * a second daily budget to a limited one. A new block never loosens anything.
 */
export function puttingLoosens(sites, site) {
  const governing = governingSite(sites, site.domain);
  if (governing?.domain === site.domain) return loosens(governing, site);
  return Boolean(governing) && site.mode === MODE.LIMIT;
}

export const MIN_LOCK_CODE_LENGTH = 4;
// OWASP's recommended PBKDF2-SHA256 work factor. The lock is a speed bump, not
// a vault (anyone can clear it from DevTools), but the code may be one used
// elsewhere, so it's stored only as a slow, salted hash.
const LOCK_HASH_ITERATIONS = 600_000;
const LOCK_SALT_BYTES = 16;
const LOCK_HASH_BITS = 256;

const toBase64 = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes)));
const fromBase64 = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

async function hashCode(code, salt) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(code), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations: LOCK_HASH_ITERATIONS },
    key,
    LOCK_HASH_BITS,
  );
  return toBase64(bits);
}

/** The stored form of a lock code: { salt, hash }, never the code itself. */
export async function makeLock(code) {
  const salt = crypto.getRandomValues(new Uint8Array(LOCK_SALT_BYTES));
  return { salt: toBase64(salt), hash: await hashCode(code, salt) };
}

// Forgetting the code is no reason to lose every site: "Forgot code" clears
// the lock after this wait, long enough that a craving passes first.
export const LOCK_RESET_WAIT_MS = 24 * HOUR_MS;

/** The lock with its "Forgot code" wait started at `now`. */
export function startLockReset(lock, now) {
  return { ...lock, resetAt: now + LOCK_RESET_WAIT_MS };
}

/** The lock with no "Forgot code" wait running. */
export function cancelLockReset({ resetAt, ...lock }) {
  return lock;
}

/** True when a lock is set and its "Forgot code" wait, if any, hasn't run out. */
export function lockHolds(lock, now) {
  return Boolean(lock) && !(lock.resetAt <= now);
}

/** True when `code` is the one `lock` was made from. */
export async function matchesLock(lock, code) {
  return (await hashCode(code, fromBase64(lock.salt))) === lock.hash;
}
