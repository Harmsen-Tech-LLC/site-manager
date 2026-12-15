// The service worker: keeps Chrome's blocking rules in step with the site list
// and counts time on limited sites.
//
// State lives in storage, since Chrome stops this worker when it's idle; see
// state.js for what's kept.

import {
  MODE,
  blockedDomains,
  blockedPagePath,
  buildRules,
  findSite,
  lockHolds,
  remainingMs,
  withTrackedTime,
} from './lib.js';
import { loadState, rulesChanged } from './state.js';

const ALARM = Object.freeze({ TICK: 'tick', LIMIT: 'limit', RESET: 'reset' });
const TICK_PERIOD_MINUTES = 1;
// Without keyboard or mouse input for this long, time stops counting, unless
// the tab is playing sound (someone watching a video doesn't touch anything).
const IDLE_AFTER_SECONDS = 60;
const WEB_TABS = { url: ['http://*/*', 'https://*/*'] };

chrome.idle.setDetectionInterval(IDLE_AFTER_SECONDS);
// Let the on-page timer, a content script, see which site is being timed.
chrome.storage.session.setAccessLevel({ accessLevel: 'TRUSTED_AND_UNTRUSTED_CONTEXTS' });

// Updates run one at a time: two at once would count the same time twice.
let pending = Promise.resolve();
let appliedRules = null;

function refresh() {
  const run = pending.then(update);
  pending = run.catch((error) => console.error('Site Blocker could not update', error));
  return run;
}

async function update() {
  const now = Date.now();
  const { sites, resetMinutes, usage, tracking, lock } = await loadState();
  // The minute tick clears a lock whose "Forgot code" wait has run out.
  if (lock && !lockHolds(lock, now)) await chrome.storage.local.set({ lock: null });

  const today = withTrackedTime(usage, tracking, now, resetMinutes);
  const blocked = blockedDomains(sites, today);
  await applyRules(buildRules(sites, blocked));
  await redirectBlockedTabs(sites, blocked);

  const site = await limitedSiteInFront(sites, blocked);
  await chrome.storage.local.set({ usage: today });
  await chrome.storage.session.set({ tracking: site ? { domain: site.domain, since: now } : null });
  await scheduleAlarms(site, today, now);
}

async function applyRules(rules) {
  const json = JSON.stringify(rules);
  if (json === appliedRules) return;
  const existing = await chrome.declarativeNetRequest.getDynamicRules();
  await chrome.declarativeNetRequest.updateDynamicRules({
    removeRuleIds: existing.map((rule) => rule.id),
    addRules: rules,
  });
  appliedRules = json;
}

// Rules only catch new page loads, so tabs already open on a site that just
// got blocked are sent to the blocked page here.
async function redirectBlockedTabs(sites, blocked) {
  if (blocked.size === 0) return;
  const tabs = await chrome.tabs.query(WEB_TABS);
  await Promise.allSettled(
    tabs.map((tab) => {
      const site = findSite(sites, tab.url);
      if (!site || !blocked.has(site.domain)) return null;
      return chrome.tabs.update(tab.id, { url: chrome.runtime.getURL(blockedPagePath(site.domain)) });
    }),
  );
}

// The limited site whose time is running now: the active tab of the focused
// Chrome window, while the person is at the computer.
async function limitedSiteInFront(sites, blocked) {
  const win = await chrome.windows.getLastFocused().catch(() => null);
  if (!win?.focused) return null;
  const [tab] = await chrome.tabs.query({ active: true, windowId: win.id });
  const site = tab?.url ? findSite(sites, tab.url) : null;
  if (site?.mode !== MODE.LIMIT || blocked.has(site.domain)) return null;
  const idle = await chrome.idle.queryState(IDLE_AFTER_SECONDS);
  const present = idle === 'active' || (idle === 'idle' && tab.audible);
  return present ? site : null;
}

async function scheduleAlarms(site, usage, now) {
  await chrome.alarms.create(ALARM.RESET, { when: usage.resetAt });
  if (site) {
    await chrome.alarms.create(ALARM.LIMIT, { when: now + remainingMs(site, usage) });
  } else {
    await chrome.alarms.clear(ALARM.LIMIT);
  }
}

// The tick flushes tracked time every minute. Re-creating it would restart its
// period, so it's only created when missing.
async function ensureTick() {
  if (!(await chrome.alarms.get(ALARM.TICK))) {
    await chrome.alarms.create(ALARM.TICK, { periodInMinutes: TICK_PERIOD_MINUTES });
  }
}

ensureTick();

chrome.runtime.onInstalled.addListener(() => refresh());
chrome.runtime.onStartup.addListener(() => refresh());
chrome.alarms.onAlarm.addListener(() => refresh());
chrome.tabs.onActivated.addListener(() => refresh());
chrome.tabs.onUpdated.addListener((tabId, change) => {
  if (change.url || 'audible' in change) refresh();
});
chrome.windows.onFocusChanged.addListener(() => refresh());
chrome.idle.onStateChanged.addListener(() => refresh());
chrome.storage.onChanged.addListener((changes, area) => {
  if (rulesChanged(changes, area)) refresh();
});
