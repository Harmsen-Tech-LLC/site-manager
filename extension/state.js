// Reads everything the extension keeps, with defaults, for every page, the
// on-page timer, and the service worker alike.
//   local.sites         [{ domain, mode: 'block' }, { domain, mode: 'limit', minutes }]
//   local.resetMinutes  when limits reset, in minutes past local midnight
//   local.usage         { resetAt, ms: { [domain]: milliseconds since the last reset } }
//   local.timerPosition where the on-page timer sits (see anchorFor in lib.js)
//   local.openGroups    { block, limit }: which site groups the popup shows open
//   local.lock          { salt, hash, resetAt? } of the lock code (see makeLock in lib.js), or
//                       null; resetAt is when a "Forgot code" wait clears it
//   session.tracking    { domain, since } for the limited site in front right now
// The popup writes sites, resetMinutes, openGroups, and lock, the on-page timer writes its
// position, the service worker writes usage and tracking, and clears lock when its wait ends.

import { DEFAULT_OPEN_GROUPS, DEFAULT_RESET_MINUTES, DEFAULT_TIMER_POSITION } from './lib.js';

const DEFAULTS = Object.freeze({
  local: {
    sites: [],
    resetMinutes: DEFAULT_RESET_MINUTES,
    usage: null,
    timerPosition: DEFAULT_TIMER_POSITION,
    openGroups: DEFAULT_OPEN_GROUPS,
    lock: null,
  },
  session: { tracking: null },
});

// Changes to these make the service worker rebuild its blocking rules.
const RULE_KEYS = Object.freeze(['sites', 'resetMinutes']);

export async function loadState() {
  const [local, session] = await Promise.all([
    chrome.storage.local.get(DEFAULTS.local),
    // A content script can read session storage only once the service worker
    // has opened it up; until then, nothing is being timed as far as it knows.
    chrome.storage.session.get(DEFAULTS.session).catch(() => DEFAULTS.session),
  ]);
  return { ...local, ...session };
}

/** Folds a chrome.storage.onChanged event into a state from loadState(). */
export function applyChanges(state, changes, area) {
  for (const [key, fallback] of Object.entries(DEFAULTS[area] ?? {})) {
    if (key in changes) state[key] = changes[key].newValue ?? fallback;
  }
}

/** True when a storage change touches the sites or the reset time. */
export function rulesChanged(changes, area) {
  return area === 'local' && RULE_KEYS.some((key) => key in changes);
}
