// Reads everything the extension keeps, with defaults, for every page, the
// on-page timer, and the service worker alike: LocalState and SessionState
// below. Who writes what:
//   the popup           sites, resetMinutes, openGroups, and lock
//   the on-page timer   timerPosition
//   the service worker  usage and tracking, and clears a lock whose "Forgot code" wait ended

import type { Mode, Site, TimerPosition, Tracking, Usage } from './lib.ts';
import { DEFAULT_OPEN_GROUPS, DEFAULT_RESET_MINUTES, DEFAULT_TIMER_POSITION } from './lib.ts';
import type { Lock } from './lock.ts';

export interface LocalState {
  sites: Site[];
  /** When limits reset, in minutes past local midnight. */
  resetMinutes: number;
  usage: Usage | null;
  /** Where the on-page timer sits (see anchorFor in lib.ts). */
  timerPosition: TimerPosition;
  /** Which site groups the popup shows open. */
  openGroups: Record<Mode, boolean>;
  /** The lock code's hash (see makeLock in lock.ts), or null with no lock. */
  lock: Lock | null;
}

export interface SessionState {
  /** The limited site in front right now; session storage, so it ends with Chrome. */
  tracking: Tracking | null;
}

export type State = LocalState & SessionState;

type Changes = Record<string, chrome.storage.StorageChange>;

const DEFAULTS: Readonly<{ local: LocalState; session: SessionState }> = Object.freeze({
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

// Storage holds only what the extension's own pages and worker wrote, in these
// shapes, so it's read as them without checking each value.
export async function loadState(): Promise<State> {
  const [local, session] = await Promise.all([
    chrome.storage.local.get<LocalState>(DEFAULTS.local),
    // A content script can read session storage only once the service worker
    // has opened it up; until then, nothing is being timed as far as it knows.
    chrome.storage.session.get<SessionState>(DEFAULTS.session).catch(() => DEFAULTS.session),
  ]);
  return { ...local, ...session };
}

/** Folds a chrome.storage.onChanged event into a state from loadState(). */
export function applyChanges(state: State, changes: Changes, area: chrome.storage.AreaName): void {
  const defaults = area === 'local' || area === 'session' ? DEFAULTS[area] : {};
  for (const [key, fallback] of Object.entries(defaults)) {
    const change = changes[key];
    if (change) (state as unknown as Record<string, unknown>)[key] = change.newValue ?? fallback;
  }
}

/** True when a storage change touches the sites or the reset time. */
export function rulesChanged(changes: Changes, area: chrome.storage.AreaName): boolean {
  return area === 'local' && RULE_KEYS.some((key) => key in changes);
}
