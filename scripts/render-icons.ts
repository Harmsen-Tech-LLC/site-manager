// Renders the logo into the PNG sizes Chrome asks for (manifest icons and the
// toolbar button take PNG, not SVG). Run it after changing logo.svg:
// npm run icons.
import { readFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';

const DIR = 'extension/icons';
const SIZES = [16, 32, 48, 128];

const svg = await readFile(`${DIR}/logo.svg`, 'utf8');
const browser = await chromium.launch();
const page = await browser.newPage();
for (const size of SIZES) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(
    `<style>html,body{margin:0;background:transparent}svg{display:block;width:${size}px;height:${size}px}</style>${svg}`,
  );
  await page.screenshot({ path: `${DIR}/icon-${size}.png`, omitBackground: true });
}
await browser.close();
