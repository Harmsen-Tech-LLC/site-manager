// Packages dist/ as the ZIP the Chrome Web Store takes, named for the
// manifest's version, like reign-1.0.0.zip. `npm run package` runs every test
// against a fresh build first, so the ZIP is exactly what the tests checked.
import { execFileSync } from 'node:child_process';
import { readFileSync, rmSync } from 'node:fs';

const OUT = 'dist';
const { version } = JSON.parse(readFileSync(`${OUT}/manifest.json`, 'utf8'));
const zip = `reign-${version}.zip`;

rmSync(zip, { force: true });
// -X leaves out macOS file attributes; -x leaves out Finder's .DS_Store files.
execFileSync('zip', ['-qrX', `../${zip}`, '.', '-x', '*.DS_Store'], { cwd: OUT, stdio: 'inherit' });
console.log(`Packaged ${zip} for the Chrome Web Store.`);
