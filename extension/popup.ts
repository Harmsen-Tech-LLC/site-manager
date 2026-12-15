import { byId, cloneTemplate, fill, find } from './dom.ts';
import type { Mode, Site } from './lib.ts';
import {
  BLOCKED_PAGE,
  blockedPageSite,
  DEFAULT_LIMIT_MINUTES,
  findSite,
  formatClock,
  governingSite,
  hostOf,
  MAX_LIMIT_MINUTES,
  MODE,
  normalizeDomain,
  parseMinutes,
  parseTimeInput,
  SECOND_MS,
  timeInputValue,
  timeLeft,
} from './lib.ts';
import {
  cancelLockReset,
  lockHolds,
  loosens,
  MIN_LOCK_CODE_LENGTH,
  makeLock,
  matchesLock,
  puttingLoosens,
  startLockReset,
} from './lock.ts';
import type { State } from './state.ts';
import { applyChanges, changed, loadState, save } from './state.ts';

const BLOCKED_PAGE_URL = chrome.runtime.getURL(BLOCKED_PAGE);
const MESSAGE = Object.freeze({
  badDomain: 'Enter a website address, like example.com.',
  badMinutes: `Enter a limit from 1 to ${MAX_LIMIT_MINUTES} minutes.`,
  shortCode: `Use at least ${MIN_LOCK_CODE_LENGTH} characters.`,
  wrongCode: 'That isn’t the code.',
  locked: 'Unlock first: the lock stops you raising limits.',
  lockedAdd: (domain: string) => `Unlock first: that would loosen the rule on ${domain}.`,
  saveFailed: 'Couldn’t save your sites. Chrome sync holds about 150 sites; remove some and try again.',
});

let state: State;
let tabUrl: string | null = null;
// With a lock code set, the popup opens locked; entering the code unlocks it
// until the popup closes.
let unlocked = false;
const isLocked = () => lockHolds(state.lock, Date.now()) && !unlocked;
const formatResetAt = (time: number) =>
  new Date(time).toLocaleString(undefined, { weekday: 'long', hour: 'numeric', minute: '2-digit' });

const current = byId('current', HTMLElement);
const groups = document.querySelectorAll<HTMLDetailsElement>('[data-group]');
const empty = byId('empty', HTMLParagraphElement);
const addForm = byId('add-form', HTMLFormElement);
const addDomain = find(addForm, '[name="domain"]', HTMLInputElement);
const addMinutes = find(addForm, '[name="minutes"]', HTMLInputElement);
const addError = byId('add-error', HTMLParagraphElement);
const resetTime = byId('reset-time', HTMLInputElement);
const lockView = byId('lock-view', HTMLDivElement);
const lockError = byId('lock-error', HTMLParagraphElement);

// Backups live on their own page: the popup closes when a file picker opens on macOS.
byId('open-backups', HTMLButtonElement).addEventListener('click', () => chrome.runtime.openOptionsPage());

const siteFor = (domain: string) => state.sites.find((site) => site.domain === domain);
// The mode an element names in its data attribute; anything else is a block.
const modeOf = (value: string | undefined): Mode => (value === MODE.LIMIT ? MODE.LIMIT : MODE.BLOCK);
const addMode = () => modeOf(find(addForm, '[name="mode"]:checked', HTMLInputElement).value);

// Only the popup writes the site list; the service worker reacts to the change.
async function saveSites(change: (sites: Site[]) => Site[]): Promise<void> {
  const { sites } = await loadState();
  try {
    await save({ sites: change(sites) });
  } catch (error) {
    // Chrome sync caps each stored value at 8 KB, which a very long list can pass.
    console.error('Rei(g)n could not save sites', error);
    addError.textContent = MESSAGE.saveFailed;
  }
}

function putSite(site: Site): Promise<void> {
  return saveSites((sites) => [...sites.filter((s) => s.domain !== site.domain), site]);
}

// What the active tab is about: a site to act on, or the blocked page's site.
function currentTarget(): { domain: string; site: Site | null } | null {
  const url = tabUrl;
  if (!url) return null;
  if (url.startsWith(BLOCKED_PAGE_URL)) {
    const domain = blockedPageSite(url);
    return domain ? { domain, site: siteFor(domain) ?? null } : null;
  }
  const site = findSite(state.sites, url);
  const domain = site?.domain ?? normalizeDomain(hostOf(url));
  return domain ? { domain, site } : null;
}

function renderCurrent(): void {
  const target = currentTarget();
  current.replaceChildren();
  current.removeAttribute('data-clock');
  current.classList.remove('is-spent');
  if (!target) {
    current.append(cloneTemplate('current-none'));
    return;
  }

  const { domain, site } = target;
  if (site?.mode === MODE.LIMIT) {
    const view = cloneTemplate('current-limit');
    fill(view, 'domain', domain);
    current.dataset.clock = domain;
    current.append(view);
    return;
  }
  if (site) {
    const view = cloneTemplate('current-blocked');
    fill(view, 'domain', domain);
    current.append(view);
    return;
  }

  const view = cloneTemplate('current-new');
  fill(view, 'domain', domain);
  const limitForm = find(view, '[data-action="limit"]', HTMLFormElement);
  const minutesInput = find(limitForm, '[name="minutes"]', HTMLInputElement);
  minutesInput.value = String(DEFAULT_LIMIT_MINUTES);
  const error = find(view, '[data-field="error"]', HTMLParagraphElement);
  find(view, '[data-action="block"]', HTMLButtonElement).addEventListener('click', () => {
    putSite({ domain, mode: MODE.BLOCK });
  });
  limitForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const minutes = parseMinutes(minutesInput.value);
    error.textContent = minutes ? '' : MESSAGE.badMinutes;
    if (minutes) putSite({ domain, mode: MODE.LIMIT, minutes });
  });
  current.append(view);
}

// Sites go in two groups, Blocked and Limited, each opened or closed on its
// own; the popup remembers which are open.
function renderList(): void {
  const sites = [...state.sites].sort((a, b) => a.domain.localeCompare(b.domain));
  empty.hidden = sites.length > 0;
  for (const group of groups) {
    const mode = modeOf(group.dataset.group);
    const members = sites.filter((site) => site.mode === mode);
    group.hidden = members.length === 0;
    group.open = state.openGroups[mode];
    fill(group, 'count', members.length);
    find(group, '[data-field="list"]', HTMLUListElement).replaceChildren(...members.map(siteRow));
  }
  applyLock();
}

for (const group of groups) {
  group.addEventListener('toggle', () => {
    const mode = modeOf(group.dataset.group);
    // Setting `open` while rendering fires this too; only a real change is saved.
    if (group.open === state.openGroups[mode]) return;
    state.openGroups = { ...state.openGroups, [mode]: group.open };
    save({ openGroups: state.openGroups });
  });
}

function siteRow(site: Site): HTMLLIElement {
  const row = find(cloneTemplate('site-row'), 'li', HTMLLIElement);
  fill(row, 'domain', site.domain);
  const remove = find(row, '[data-action="remove"]', HTMLButtonElement);
  remove.setAttribute('aria-label', `Remove ${site.domain}`);
  remove.addEventListener('click', () => {
    saveSites((sites) => sites.filter((s) => s.domain !== site.domain));
  });

  if (site.mode !== MODE.LIMIT) {
    row.append(cloneTemplate('site-row-blocked'));
    return row;
  }

  row.dataset.clock = site.domain;
  row.append(cloneTemplate('site-row-limit'));
  const minutes = find(row, '[data-action="minutes"]', HTMLInputElement);
  minutes.value = String(site.minutes);
  minutes.setAttribute('aria-label', `Minutes a day on ${site.domain}`);
  minutes.addEventListener('change', () => {
    const value = parseMinutes(minutes.value);
    const raised = value !== null && isLocked() && loosens(site, { ...site, minutes: value });
    lockError.textContent = raised ? MESSAGE.locked : '';
    if (value === null || raised) {
      minutes.value = String(site.minutes);
      return;
    }
    saveSites((sites) => sites.map((s) => (s.domain === site.domain ? { ...s, minutes: value } : s)));
  });
  return row;
}

// Countdowns tick every second between storage updates.
function renderClocks(): void {
  const now = Date.now();
  for (const node of document.querySelectorAll<HTMLElement>('[data-clock]')) {
    const site = siteFor(node.dataset.clock ?? '');
    if (site?.mode !== MODE.LIMIT) continue;
    const { ms, share, spent } = timeLeft(site, state, now);
    fill(node, 'time', formatClock(ms));
    find(node, '[data-field="meter"]', HTMLElement).style.setProperty('--left', String(share));
    node.classList.toggle('is-spent', spent);
  }
}

function syncAddMode(): void {
  find(addForm, '[data-field="minutes"]', HTMLElement).hidden = addMode() !== MODE.LIMIT;
}

addMinutes.value = String(DEFAULT_LIMIT_MINUTES);
addForm.addEventListener('change', syncAddMode);
addForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const domain = normalizeDomain(addDomain.value);
  const mode = addMode();
  const minutes = parseMinutes(addMinutes.value);
  if (!domain) {
    addError.textContent = MESSAGE.badDomain;
    return;
  }
  let site: Site;
  if (mode === MODE.BLOCK) site = { domain, mode };
  else if (minutes) site = { domain, mode, minutes };
  else {
    addError.textContent = MESSAGE.badMinutes;
    return;
  }
  if (isLocked() && puttingLoosens(state.sites, site)) {
    addError.textContent = MESSAGE.lockedAdd(governingSite(state.sites, domain)?.domain ?? domain);
    return;
  }
  addError.textContent = '';
  await putSite(site);
  addDomain.value = '';
});

function renderResetTime(): void {
  resetTime.value = timeInputValue(state.resetMinutes);
}

resetTime.addEventListener('change', () => {
  const minutes = parseTimeInput(resetTime.value);
  if (minutes === null) renderResetTime();
  else save({ resetMinutes: minutes });
});

// Locked, the popup turns off what only loosens rules: Remove and the reset
// time. Limit fields stay on, since lowering a limit is fine.
function applyLock(): void {
  const locked = isLocked();
  for (const button of document.querySelectorAll<HTMLButtonElement>('[data-action="remove"]')) {
    button.disabled = locked;
  }
  resetTime.disabled = locked;
}

function renderLock(): void {
  const lock = lockHolds(state.lock, Date.now()) ? state.lock : null;
  const id = !lock ? 'lock-none' : unlocked ? 'lock-open' : lock.resetAt ? 'lock-resetting' : 'lock-locked';
  const view = cloneTemplate(id);
  if (lock?.resetAt) fill(view, 'reset-at', formatResetAt(lock.resetAt));
  lockView.replaceChildren(view);
  applyLock();
}

lockView.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (!(event.target instanceof HTMLFormElement)) return;
  const form = event.target;
  const input = find(form, '[name="code"]', HTMLInputElement);
  const code = input.value;
  const lock = state.lock;
  if (form.dataset.action === 'set-lock') {
    if (code.length < MIN_LOCK_CODE_LENGTH) {
      lockError.textContent = MESSAGE.shortCode;
      return;
    }
    lockError.textContent = '';
    await save({ lock: await makeLock(code) });
  } else if (lock && (await matchesLock(lock, code))) {
    lockError.textContent = '';
    unlocked = true;
    // Remembering the code ends any "Forgot code" wait.
    if (lock.resetAt) await save({ lock: cancelLockReset(lock) });
    renderLock();
  } else {
    lockError.textContent = MESSAGE.wrongCode;
    input.select();
  }
});

lockView.addEventListener('click', (event) => {
  const button = event.target instanceof Element ? event.target.closest('button') : null;
  const action = button?.dataset.action;
  const lock = state.lock;
  if (action === 'remove-lock' && unlocked) {
    unlocked = false;
    save({ lock: null });
  } else if (action === 'forgot-code' && lock) {
    save({ lock: startLockReset(lock, Date.now()) });
  } else if (action === 'keep-lock' && lock) {
    save({ lock: cancelLockReset(lock) });
  }
});

function onStorageChanged(changes: Record<string, chrome.storage.StorageChange>, area: chrome.storage.AreaName): void {
  applyChanges(state, changes, area);
  if (changed(changes, area, 'resetMinutes')) renderResetTime();
  if (changed(changes, area, 'lock')) renderLock();
  // Re-render the list only when it changes, so typing in it isn't interrupted.
  if (changed(changes, area, 'sites')) {
    renderCurrent();
    renderList();
  }
  renderClocks();
}

async function start(): Promise<void> {
  const [stored, [tab]] = await Promise.all([loadState(), chrome.tabs.query({ active: true, currentWindow: true })]);
  state = stored;
  tabUrl = tab?.url ?? null;
  chrome.storage.onChanged.addListener(onStorageChanged);
  syncAddMode();
  renderResetTime();
  renderCurrent();
  renderList();
  renderLock();
  renderClocks();
  setInterval(renderClocks, SECOND_MS);
}

start();
