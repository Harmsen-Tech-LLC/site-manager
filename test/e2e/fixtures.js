import http from 'node:http';
import path from 'node:path';
import { test as base, chromium, expect } from '@playwright/test';

const EXTENSION = path.resolve(import.meta.dirname, '../../extension');
// Every *.test host resolves to the local server, so tests need no network.
const HOST_RULES = 'MAP *.test 127.0.0.1';

export const test = base.extend({
  port: [
    async ({}, use) => {
      const server = http.createServer((request, response) => {
        const headers = { 'content-type': 'text/html' };
        // strict.* hosts lock the page down the way sites like YouTube do.
        if (request.headers.host.startsWith('strict.')) {
          headers['content-security-policy'] = "default-src 'none'; require-trusted-types-for 'script'";
        }
        response.writeHead(200, headers);
        response.end(`<title>${request.headers.host}</title><h1>Welcome to ${request.headers.host}</h1>`);
      });
      await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
      await use(server.address().port);
      server.close();
    },
    { scope: 'worker' },
  ],

  context: async ({}, use) => {
    const context = await chromium.launchPersistentContext('', {
      channel: 'chromium',
      locale: 'en-US',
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
      await serviceWorker.evaluate((data) => chrome.storage.local.set(data), usage ? { sites, usage } : { sites });
      await expect
        .poll(() => serviceWorker.evaluate(() => chrome.declarativeNetRequest.getDynamicRules().then((r) => r.length)))
        .toBe(sites.length);
    });
  },
});

export { expect };
