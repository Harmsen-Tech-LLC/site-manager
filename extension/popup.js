import {
  BLOCKED_PAGE,
  DEFAULT_LIMIT_MINUTES,
  MAX_LIMIT_MINUTES,
  MODE,
  SECOND_MS,
  blockedPageSite,
  findSite,
  formatClock,
  MIN_LOCK_CODE_LENGTH,
  hostOf,
  governingSite,
  loosens,
  cancelLockReset,
  lockHolds,
  puttingLoosens,
  makeLock,
  matchesLock,
  startLockReset,
  normalizeDomain,
  parseMinutes,
  parseTimeInput,
  timeInputValue,
  timeLeft,
} from './lib.js';
import { applyChanges, loadState } from './state.js';

const BLOCKED_PAGE_URL = chrome.runtime.getURL(BLOCKED_PAGE);
const MESSAGE = Object.freeze({
  badDomain: 'Enter a website address, like example.com.',
  badMinutes: `Enter a limit from 1 to ${MAX_LIMIT_MINUTES} minutes.`,
  shortCode: `Use at least ${MIN_LOCK_CODE_LENGTH} characters.`,
  wrongCode: 'That isn’t the code.',
  locked: 'Unlock first: the lock stops you raising limits.',
  lockedAdd: (domain) => `Unlock first: that would loosen the rule on ${domain}.`,
});

let state = null;
let tabUrl = null;
// With a lock code set, the popup opens locked; entering the code unlocks it
// until the popup closes.
let unlocked = false;
const isLocked = () => lockHolds(state.lock, Date.now()) && !unlocked;
const formatResetAt = (time) =>
  new Date(time).toLocaleString(undefined, { weekday: 'long', hour: 'numeric', minute: '2-digit' });

const current = document.getElementById('current');
const groups = document.querySelectorAll('[data-group]');
const empty = document.getElementById('empty');
const addForm = document.getElementById('add-form');
const addError = document.getElementById('add-error');
const resetTime = document.getElementById('reset-time');
const lockView = document.getElementById('lock-view');
const lockError = document.getElementById('lock-error');

const clone = (id) => document.getElementById(id).content.cloneNode(true);
const fill = (root, field, text) => {
  for (const node of root.querySelectorAll(`[data-field="${field}"]`)) node.textContent = text;
};
const siteFor = (domain) => state.sites.find((site) => site.domain === domain);

// Only the popup writes the site list; the service worker reacts to the change.
async function saveSites(change) {
  const { sites = [] } = await chrome.storage.local.get('sites');
  await chrome.storage.local.set({ sites: change(sites) });
}

function putSite(site) {
  return saveSites((sites) => [...sites.filter((s) => s.domain !== site.domain), site]);
}

// What the active tab is about: a site to act on, or the blocked page's site.
function currentTarget() {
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

function renderCurrent() {
  const target = currentTarget();
  current.replaceChildren();
  current.removeAttribute('data-clock');
  current.classList.remove('is-spent');
  if (!target) {
    current.append(clone('current-none'));
    return;
  }

  const { domain, site } = target;
  if (site?.mode === MODE.LIMIT) {
    const view = clone('current-limit');
    fill(view, 'domain', domain);
    current.dataset.clock = domain;
    current.append(view);
    return;
  }
  if (site) {
    const view = clone('current-blocked');
    fill(view, 'domain', domain);
    current.append(view);
    return;
  }

  const view = clone('current-new');
  fill(view, 'domain', domain);
  const limitForm = view.querySelector('[data-action="limit"]');
  limitForm.minutes.value = DEFAULT_LIMIT_MINUTES;
  const error = view.querySelector('[data-field="error"]');
  view.querySelector('[data-action="block"]').addEventListener('click', () => {
    putSite({ domain, mode: MODE.BLOCK });
  });
  limitForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const minutes = parseMinutes(limitForm.minutes.value);
    error.textContent = minutes ? '' : MESSAGE.badMinutes;
    if (minutes) putSite({ domain, mode: MODE.LIMIT, minutes });
  });
  current.append(view);
}

// Sites go in two groups, Blocked and Limited, each opened or closed on its
// own; the popup remembers which are open.
function renderList() {
  const sites = [...state.sites].sort((a, b) => a.domain.localeCompare(b.domain));
  empty.hidden = sites.length > 0;
  for (const group of groups) {
    const mode = group.dataset.group;
    const members = sites.filter((site) => site.mode === mode);
    group.hidden = members.length === 0;
    group.open = state.openGroups[mode];
    fill(group, 'count', members.length);
    group.querySelector('[data-field="list"]').replaceChildren(...members.map(siteRow));
  }
  applyLock();
}

for (const group of groups) {
  group.addEventListener('toggle', () => {
    const mode = group.dataset.group;
    // Setting `open` while rendering fires this too; only a real change is saved.
    if (group.open === state.openGroups[mode]) return;
    state.openGroups = { ...state.openGroups, [mode]: group.open };
    chrome.storage.local.set({ openGroups: state.openGroups });
  });
}

function siteRow(site) {
  const row = clone('site-row').firstElementChild;
  fill(row, 'domain', site.domain);
  const remove = row.querySelector('[data-action="remove"]');
  remove.setAttribute('aria-label', `Remove ${site.domain}`);
  remove.addEventListener('click', () => {
    saveSites((sites) => sites.filter((s) => s.domain !== site.domain));
  });

  if (site.mode !== MODE.LIMIT) {
    row.append(clone('site-row-blocked'));
    return row;
  }

  row.dataset.clock = site.domain;
  row.append(clone('site-row-limit'));
  const minutes = row.querySelector('[data-action="minutes"]');
  minutes.value = site.minutes;
  minutes.setAttribute('aria-label', `Minutes a day on ${site.domain}`);
  minutes.addEventListener('change', () => {
    const value = parseMinutes(minutes.value);
    const raised = isLocked() && loosens(site, { ...site, minutes: value });
    lockError.textContent = raised ? MESSAGE.locked : '';
    if (!value || raised) {
      minutes.value = site.minutes;
      return;
    }
    saveSites((sites) => sites.map((s) => (s.domain === site.domain ? { ...s, minutes: value } : s)));
  });
  return row;
}

// Countdowns tick every second between storage updates.
function renderClocks() {
  const now = Date.now();
  for (const node of document.querySelectorAll('[data-clock]')) {
    const site = siteFor(node.dataset.clock);
    if (site?.mode !== MODE.LIMIT) continue;
    const { ms, share, spent } = timeLeft(site, state, now);
    fill(node, 'time', formatClock(ms));
    node.querySelector('[data-field="meter"]').style.setProperty('--left', share);
    node.classList.toggle('is-spent', spent);
  }
}

function syncAddMode() {
  addForm.querySelector('[data-field="minutes"]').hidden = addForm.mode.value !== MODE.LIMIT;
}

addForm.minutes.value = DEFAULT_LIMIT_MINUTES;
addForm.addEventListener('change', syncAddMode);
addForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const domain = normalizeDomain(addForm.domain.value);
  const mode = addForm.mode.value;
  const minutes = mode === MODE.LIMIT ? parseMinutes(addForm.minutes.value) : null;
  if (!domain) {
    addError.textContent = MESSAGE.badDomain;
  } else if (mode === MODE.LIMIT && !minutes) {
    addError.textContent = MESSAGE.badMinutes;
  } else if (isLocked() && puttingLoosens(state.sites, { domain, mode, minutes })) {
    addError.textContent = MESSAGE.lockedAdd(governingSite(state.sites, domain).domain);
  } else {
    addError.textContent = '';
    await putSite(mode === MODE.LIMIT ? { domain, mode, minutes } : { domain, mode });
    addForm.domain.value = '';
  }
});

function renderResetTime() {
  resetTime.value = timeInputValue(state.resetMinutes);
}

resetTime.addEventListener('change', () => {
  const minutes = parseTimeInput(resetTime.value);
  if (minutes === null) renderResetTime();
  else chrome.storage.local.set({ resetMinutes: minutes });
});

// Locked, the popup turns off what only loosens rules: Remove and the reset
// time. Limit fields stay on, since lowering a limit is fine.
function applyLock() {
  const locked = isLocked();
  for (const button of document.querySelectorAll('[data-action="remove"]')) button.disabled = locked;
  resetTime.disabled = locked;
}

function renderLock() {
  const lock = lockHolds(state.lock, Date.now()) ? state.lock : null;
  const id = !lock ? 'lock-none' : unlocked ? 'lock-open' : lock.resetAt ? 'lock-resetting' : 'lock-locked';
  const view = clone(id);
  if (lock?.resetAt) fill(view, 'reset-at', formatResetAt(lock.resetAt));
  lockView.replaceChildren(view);
  applyLock();
}

lockView.addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = event.target;
  const code = form.code.value;
  if (form.dataset.action === 'set-lock') {
    if (code.length < MIN_LOCK_CODE_LENGTH) {
      lockError.textContent = MESSAGE.shortCode;
      return;
    }
    lockError.textContent = '';
    await chrome.storage.local.set({ lock: await makeLock(code) });
  } else if (await matchesLock(state.lock, code)) {
    lockError.textContent = '';
    unlocked = true;
    // Remembering the code ends any "Forgot code" wait.
    if (state.lock.resetAt) await chrome.storage.local.set({ lock: cancelLockReset(state.lock) });
    renderLock();
  } else {
    lockError.textContent = MESSAGE.wrongCode;
    form.code.select();
  }
});

lockView.addEventListener('click', (event) => {
  const action = event.target.closest('button[data-action]')?.dataset.action;
  if (action === 'remove-lock' && unlocked) {
    unlocked = false;
    chrome.storage.local.set({ lock: null });
  } else if (action === 'forgot-code') {
    chrome.storage.local.set({ lock: startLockReset(state.lock, Date.now()) });
  } else if (action === 'keep-lock') {
    chrome.storage.local.set({ lock: cancelLockReset(state.lock) });
  }
});

function onStorageChanged(changes, area) {
  applyChanges(state, changes, area);
  if (area === 'local' && changes.resetMinutes) renderResetTime();
  if (area === 'local' && changes.lock) renderLock();
  // Re-render the list only when it changes, so typing in it isn't interrupted.
  if (area === 'local' && changes.sites) {
    renderCurrent();
    renderList();
  }
  renderClocks();
}

async function start() {
  const [stored, [tab]] = await Promise.all([
    loadState(),
    chrome.tabs.query({ active: true, currentWindow: true }),
  ]);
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
