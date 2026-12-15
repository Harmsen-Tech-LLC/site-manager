// Content script: shows the time left on a limited site in a corner of the
// page. Drag it anywhere; it anchors to the nearest corner, and every tab puts
// it in the same place.
//
// `npm run build` bundles this file with the code it imports and its CSS into
// one dist/timer.js (see scripts/build.ts), so the extension exposes nothing
// to websites.
import { MODE, SECOND_MS, anchorFor, findSite, formatClock, timeLeft } from './lib.ts';
import { applyChanges, loadState } from './state.ts';
import tokensCss from './tokens.css';
import timerCss from './timer.css';

interface Widget {
  host: HTMLElement;
  timer: HTMLDivElement;
  clock: HTMLParagraphElement;
  meter: HTMLDivElement;
  ticker: ReturnType<typeof setInterval>;
}

(async () => {

  const state = await loadState();
  let widget: Widget | null = null;

  const limitedSite = () => {
    const site = findSite(state.sites, location.href);
    return site?.mode === MODE.LIMIT ? site : null;
  };
  const viewport = () => ({
    width: document.documentElement.clientWidth,
    height: document.documentElement.clientHeight,
  });
  const clamp = (value: number, max: number) => Math.min(Math.max(value, 0), Math.max(max, 0));

  function mount(): Widget {
    const sheets = [tokensCss, timerCss].map((css) => {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(css);
      return sheet;
    });
    const host = document.createElement('site-blocker-timer');
    const root = host.attachShadow({ mode: 'open' });
    root.adoptedStyleSheets = sheets;

    const timer = document.createElement('div');
    timer.className = 'timer';
    timer.setAttribute('role', 'timer');
    const clock = document.createElement('p');
    clock.className = 'clock';
    const meter = document.createElement('div');
    meter.className = 'meter';
    timer.append(clock, meter);
    root.append(timer);
    document.documentElement.append(host);

    const built = { host, timer, clock, meter, ticker: setInterval(render, SECOND_MS) };
    timer.addEventListener('pointerdown', (event) => startDrag(built, event));
    timer.addEventListener('click', (event) => event.stopPropagation());
    return built;
  }

  function unmount(): void {
    if (!widget) return;
    clearInterval(widget.ticker);
    widget.host.remove();
    widget = null;
  }

  // Shows the timer on a limited site and removes it elsewhere.
  function sync(): void {
    const site = limitedSite();
    if (!site) {
      unmount();
      return;
    }
    widget ??= mount();
    widget.timer.title = `Time left on ${site.domain} today. Drag to move.`;
    widget.timer.setAttribute('aria-label', `Time left on ${site.domain} today`);
    place();
    render();
  }

  function render(): void {
    const site = limitedSite();
    if (!site || !widget) return;
    const { ms, share, spent } = timeLeft(site, state, Date.now());
    widget.clock.textContent = formatClock(ms);
    widget.meter.style.setProperty('--left', String(share));
    widget.timer.classList.toggle('is-spent', spent);
  }

  // Puts the timer at its saved anchor, pulled back inside a smaller window.
  function place(): void {
    if (!widget) return;
    const { horizontal, vertical, x, y } = state.timerPosition;
    const { width, height } = widget.host.getBoundingClientRect();
    const view = viewport();
    Object.assign(widget.host.style, { left: 'auto', right: 'auto', top: 'auto', bottom: 'auto' });
    widget.host.style[horizontal] = `${clamp(x, view.width - width)}px`;
    widget.host.style[vertical] = `${clamp(y, view.height - height)}px`;
  }

  function startDrag({ host, timer }: Widget, event: PointerEvent): void {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    const start = host.getBoundingClientRect();
    const grab = { x: event.clientX - start.left, y: event.clientY - start.top };
    const drag = new AbortController();
    timer.setPointerCapture(event.pointerId);
    timer.classList.add('is-dragging');

    timer.addEventListener(
      'pointermove',
      (move) => {
        const view = viewport();
        Object.assign(host.style, {
          left: `${clamp(move.clientX - grab.x, view.width - start.width)}px`,
          top: `${clamp(move.clientY - grab.y, view.height - start.height)}px`,
          right: 'auto',
          bottom: 'auto',
        });
      },
      { signal: drag.signal },
    );
    const drop = () => {
      drag.abort();
      timer.classList.remove('is-dragging');
      state.timerPosition = anchorFor(host.getBoundingClientRect(), viewport());
      place();
      chrome.storage.local.set({ timerPosition: state.timerPosition });
    };
    timer.addEventListener('pointerup', drop, { signal: drag.signal });
    timer.addEventListener('pointercancel', drop, { signal: drag.signal });
  }

  chrome.storage.onChanged.addListener((changes, area) => {
    applyChanges(state, changes, area);
    if (area === 'local' && (changes.sites || changes.timerPosition)) sync();
    else render();
  });
  addEventListener('resize', place);

  sync();
})();
