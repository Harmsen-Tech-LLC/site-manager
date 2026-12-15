// Reads and writes everything the extension keeps, with defaults, for every
// page, the on-page timer, and the service worker alike.
//
// The rules (SyncedState) live in Chrome sync, so they follow the person to
// any computer signed in to the same Google account. With sync off, Chrome
// keeps them like local storage. What belongs to one device (LocalState,
// SessionState) stays on it.
//
// Who writes what:
//   the popup           sites, resetMinutes, lock, and openGroups
//   the on-page timer   timerPosition
//   the service worker  usage and tracking, and clears a lock whose "Forgot code" wait ended

import type { Mode, Site, TimerPosition, Tracking, Usage } from './lib.ts';
import { DEFAULT_OPEN_GROUPS, DEFAULT_RESET_MINUTES, DEFAULT_TIMER_POSITION } from './lib.ts';
import type { Lock } from './lock.ts';

export interface SyncedState {
  sites: Site[];
  /** When limits reset, in minutes past local midnight. */
  resetMinutes: number;
  /** The lock code's hash (see makeLock in lock.ts), or null with no lock. */
  lock: Lock | null;
}

export interface LocalState {
  /** Time used today on this device. */
  usage: Usage | null;
  /** Where the on-page timer sits (see anchorFor in lib.ts); screens differ, so it stays here. */
  timerPosition: TimerPosition;
  /** Which site groups the popup shows open. */
  openGroups: Record<Mode, boolean>;
}

export interface SessionState {
  /** The limited site in front right now; session storage, so it ends with Chrome. */
  tracking: Tracking | null;
}

export type State = SyncedState & LocalState & SessionState;
type Key = keyof State;
type Area = 'sync' | 'local' | 'session';
type Changes = Record<string, chrome.storage.StorageChange>;

const DEFAULTS: Readonly<{ sync: SyncedState; local: LocalState; session: SessionState }> = Object.freeze({
  sync: { sites: [], resetMinutes: DEFAULT_RESET_MINUTES, lock: null },
  local: { usage: null, timerPosition: DEFAULT_TIMER_POSITION, openGroups: DEFAULT_OPEN_GROUPS },
  session: { tracking: null },
});

/** The storage area each value lives in. */
const AREA_OF = Object.freeze(
  Object.fromEntries(
    (Object.entries(DEFAULTS) as [Area, object][]).flatMap(([area, values]) =>
      Object.keys(values).map((key) => [key, area]),
    ),
  ) as Record<Key, Area>,
);

export const SYNCED_KEYS = Object.freeze(Object.keys(DEFAULTS.sync) as (keyof SyncedState)[]);

// Changes to these make the service worker rebuild its blocking rules.
const RULE_KEYS: readonly Key[] = Object.freeze(['sites', 'resetMinutes']);

// Storage holds only what the extension's own pages and worker wrote, in these
// shapes, so it's read as them without checking each value.
export async function loadState(): Promise<State> {
  const [synced, local, session] = await Promise.all([
    chrome.storage.sync.get<SyncedState>(DEFAULTS.sync),
    chrome.storage.local.get<LocalState>(DEFAULTS.local),
    // A content script can read session storage only once the service worker
    // has opened it up; until then, nothing is being timed as far as it knows.
    chrome.storage.session.get<SessionState>(DEFAULTS.session).catch(() => DEFAULTS.session),
  ]);
  return { ...synced, ...local, ...session };
}

/** Saves values, each to its own storage area. */
export async function save(values: Partial<State>): Promise<void> {
  const byArea: Partial<Record<Area, Record<string, unknown>>> = {};
  for (const [key, value] of Object.entries(values)) {
    const area = AREA_OF[key as Key];
    byArea[area] = { ...byArea[area], [key]: value };
  }
  await Promise.all(
    (Object.entries(byArea) as [Area, Record<string, unknown>][]).map(([area, items]) =>
      chrome.storage[area].set(items),
    ),
  );
}

/** True when a chrome.storage.onChanged event changed any of these values. */
export function changed(changes: Changes, area: chrome.storage.AreaName, ...keys: Key[]): boolean {
  return keys.some((key) => AREA_OF[key] === area && key in changes);
}

/** Folds a chrome.storage.onChanged event into a state from loadState(). */
export function applyChanges(state: State, changes: Changes, area: chrome.storage.AreaName): void {
  const defaults = area === 'sync' || area === 'local' || area === 'session' ? DEFAULTS[area] : {};
  for (const [key, fallback] of Object.entries(defaults)) {
    const change = changes[key];
    if (change) (state as unknown as Record<string, unknown>)[key] = change.newValue ?? fallback;
  }
}

/** True when a storage change touches the sites or the reset time. */
export function rulesChanged(changes: Changes, area: chrome.storage.AreaName): boolean {
  return changed(changes, area, ...RULE_KEYS);
}

type StorageArea = Pick<chrome.storage.StorageArea, 'get' | 'set' | 'remove'>;

/**
 * The rules used to live in local storage. Moves any found there into sync,
 * once. If sync already has rules (another computer got there first), those
 * win and the local copy is dropped.
 */
export async function moveRulesToSync(
  local: StorageArea = chrome.storage.local,
  sync: StorageArea = chrome.storage.sync,
): Promise<void> {
  const old = await local.get([...SYNCED_KEYS]);
  if (Object.keys(old).length === 0) return;
  const synced = await sync.get([...SYNCED_KEYS]);
  await sync.set({ ...old, ...synced });
  await local.remove([...SYNCED_KEYS]);
}
