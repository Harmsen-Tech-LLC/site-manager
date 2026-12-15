import { byId, cloneTemplate, fill, find } from './dom.ts';
import { blockedPageSite, formatMinutes, formatResetTime, isBlocked, MODE, usageFor } from './lib.ts';
import { changed, loadState, rulesChanged } from './state.ts';

const domain = blockedPageSite(location.href);
const page = byId('page', HTMLElement);

// Says why the site is blocked, and notices when it stops being blocked:
// the site was removed, its limit raised, or the daily reset came.
async function render(): Promise<void> {
  if (!domain) {
    page.replaceChildren(cloneTemplate('state-unknown'));
    return;
  }
  const { sites, resetMinutes, usage } = await loadState();
  const site = sites.find((s) => s.domain === domain);

  let view: DocumentFragment;
  if (!site || !isBlocked(site, usageFor(usage, Date.now(), resetMinutes))) {
    view = cloneTemplate('state-open');
    find(view, '[data-field="link"]', HTMLAnchorElement).href = `https://${domain}/`;
    document.title = `${domain} is open again`;
  } else if (site.mode === MODE.BLOCK) {
    view = cloneTemplate('state-blocked');
    document.title = `${domain} is blocked`;
  } else {
    view = cloneTemplate('state-spent');
    fill(view, 'limit', formatMinutes(site.minutes));
    fill(view, 'reset', formatResetTime(resetMinutes));
    document.title = `${domain} is blocked`;
  }
  fill(view, 'domain', domain);
  page.replaceChildren(view);
}

chrome.storage.onChanged.addListener((changes, area) => {
  if (rulesChanged(changes, area) || changed(changes, area, 'usage')) render();
});

render();
