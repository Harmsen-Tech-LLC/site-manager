import http from 'node:http';
import path from 'node:path';
import type { Worker } from '@playwright/test';
import { test as base, chromium, expect } from '@playwright/test';
import type { Site, Usage } from '../../extension/lib.ts';

// The built extension: `npm run test:e2e` runs `npm run build` first.
const EXTENSION = path.resolve(import.meta.dirname, '../../dist');
// Every *.test host resolves to the local server, so tests need no network.
const HOST_RULES = 'MAP *.test 127.0.0.1';

interface TestFixtures {
  /** The service worker, once its first update has run. */
  serviceWorker: Worker;
  extensionId: string;
  /** The URL of a page on the local test server, for any *.test host. */
  site: (host: string) => string;
  blockedPage: (domain: string) => string;
  setSites: (sites: Site[], usage?: Usage) => Promise<void>;
}

interface WorkerFixtures {
  port: number;
}

export const test = base.extend<TestFixtures, WorkerFixtures>({
  port: [
    // biome-ignore lint/correctness/noEmptyPattern: Playwright reads a fixture's dependencies from this pattern; this one has none.
    async ({}, use) => {
      const server = http.createServer((request, response) => {
        const host = request.headers.host ?? '';
        const headers: Record<string, string> = { 'content-type': 'text/html' };
        // strict.* hosts lock the page down the way sites like YouTube do.
        if (host.startsWith('strict.')) {
          headers['content-security-policy'] = "default-src 'none'; require-trusted-types-for 'script'";
        }
        response.writeHead(200, headers);
        response.end(`<title>${host}</title><h1>Welcome to ${host}</h1>`);
      });
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
      const address = server.address();
      if (!address || typeof address === 'string') throw new Error('The test server has no port');
      await use(address.port);
      server.close();
    },
    { scope: 'worker' },
  ],

  // deviceScaleFactor is Playwright's own option, 1 unless a file sets it.
  context: async ({ deviceScaleFactor }, use) => {
    const context = await chromium.launchPersistentContext('', {
      channel: 'chromium',
      locale: 'en-US',
      deviceScaleFactor,
      args: [
        `--disable-extensions-except=${EXTENSION}`,
        `--load-extension=${EXTENSION}`,
        `--host-resolver-rules=${HOST_RULES}`,
      ],
    });
    await use(context);
    await context.close();
  },

  // Ready once its first update has written usage, so a test that seeds usage
  // isn't overwritten by that update.
  serviceWorker: async ({ context }, use) => {
    const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
    await expect
      .poll(() => worker.evaluate(() => chrome.storage.local.get('usage').then(({ usage }) => Boolean(usage))))
      .toBe(true);
    await use(worker);
  },

  extensionId: async ({ serviceWorker }, use) => {
    await use(new URL(serviceWorker.url()).host);
  },

  site: async ({ port }, use) => {
    await use((host) => `http://${host}:${port}/`);
  },

  blockedPage: async ({ extensionId }, use) => {
    await use((domain) => `chrome-extension://${extensionId}/blocked.html?site=${domain}`);
  },

  // Writes the site list (and usage, if given) the way the popup does, then
  // waits until the service worker has turned it into blocking rules.
  setSites: async ({ serviceWorker }, use) => {
    await use(async (sites, usage) => {
      await serviceWorker.evaluate(
        async ({ sites, usage }) => {
          // Usage first: the new sites wake the service worker, which must find it.
          if (usage) await chrome.storage.local.set({ usage });
          await chrome.storage.sync.set({ sites });
        },
        { sites, usage },
      );
      await expect
        .poll(() => serviceWorker.evaluate(() => chrome.declarativeNetRequest.getDynamicRules().then((r) => r.length)))
        .toBe(sites.length);
    });
  },
});

export { expect };
