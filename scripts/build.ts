// Builds the extension into dist/, the folder Chrome loads: each script is
// bundled with everything it imports, and the pages, styles, and manifest are
// copied as they are.
//
// One self-contained file per script means content scripts (which can't be
// modules) work, and websites can't fetch a shared file to tell the extension
// is installed.
import { cp, rm } from 'node:fs/promises';
import { build } from 'esbuild';

const SOURCE = 'extension';
const OUT = 'dist';
const SCRIPTS = ['background', 'popup', 'blocked', 'options', 'timer'];
// The oldest Chrome the manifest accepts (minimum_chrome_version).
const TARGET = 'chrome120';

await rm(OUT, { recursive: true, force: true });
await build({
  entryPoints: SCRIPTS.map((name) => `${SOURCE}/${name}.ts`),
  outdir: OUT,
  bundle: true,
  format: 'iife',
  target: TARGET,
  // The on-page timer imports its styles as text, for its shadow root.
  loader: { '.css': 'text' },
  logLevel: 'warning',
});
await cp(SOURCE, OUT, { recursive: true, filter: (path) => !path.endsWith('.ts') });
