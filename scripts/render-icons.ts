// Renders the logo into the PNG sizes Chrome asks for (manifest icons and
// the toolbar button take PNG, not SVG). The small sizes come from a bolder
// drawing, since the full one's details blur at 16 px. Run it after changing
// either SVG: npm run icons.
import { readFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';

const DIR = 'extension/icons';
const SOURCES = { 16: 'logo-small.svg', 32: 'logo-small.svg', 48: 'logo.svg', 128: 'logo.svg' };

const browser = await chromium.launch();
const page = await browser.newPage();
for (const [size, source] of Object.entries(SOURCES)) {
  const svg = await readFile(`${DIR}/${source}`, 'utf8');
  await page.setViewportSize({ width: Number(size), height: Number(size) });
  await page.setContent(
    `<style>html,body{margin:0;background:transparent}svg{display:block;width:${size}px;height:${size}px}</style>${svg}`,
  );
  await page.screenshot({ path: `${DIR}/icon-${size}.png`, omitBackground: true });
}
await browser.close();
