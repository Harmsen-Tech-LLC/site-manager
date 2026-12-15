import { MODE, formatMinutes, formatResetTime, isBlocked, normalizeDomain, usageFor } from './lib.js';
import { loadState, rulesChanged } from './state.js';

// Any website can open this page with any ?site=, so only a plain domain is
// shown or linked: "evil.test/login" must not become a link from this page.
const requested = new URLSearchParams(location.search).get('site');
const domain = normalizeDomain(requested) === requested ? requested : null;
const page = document.getElementById('page');

// Says why the site is blocked, and notices when it stops being blocked:
// the site was removed, its limit raised, or the daily reset came.
async function render() {
  if (!domain) {
    page.replaceChildren(document.getElementById('state-unknown').content.cloneNode(true));
    return;
  }
  const { sites, resetMinutes, usage } = await loadState();
  const site = sites.find((s) => s.domain === domain);
  const blocked = site && isBlocked(site, usageFor(usage, Date.now(), resetMinutes));

  let view;
  if (!blocked) {
    view = document.getElementById('state-open').content.cloneNode(true);
    view.querySelector('[data-field="link"]').href = `https://${domain}/`;
  } else if (site.mode === MODE.BLOCK) {
    view = document.getElementById('state-blocked').content.cloneNode(true);
  } else {
    view = document.getElementById('state-spent').content.cloneNode(true);
    view.querySelector('[data-field="limit"]').textContent = formatMinutes(site.minutes);
    view.querySelector('[data-field="reset"]').textContent = formatResetTime(resetMinutes);
  }
  for (const node of view.querySelectorAll('[data-field="domain"]')) node.textContent = domain;
  document.title = blocked ? `${domain} is blocked` : `${domain} is open again`;
  page.replaceChildren(view);
}

chrome.storage.onChanged.addListener((changes, area) => {
  if (rulesChanged(changes, area) || (area === 'local' && changes.usage)) render();
});

render();
