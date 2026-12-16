// The backup page: saves the rules to a file and restores them from one. It's
// a full tab, not the popup, because the popup closes when a file picker
// opens on macOS, before the chosen file arrives.

import type { Backup } from './backup.ts';
import { backupFileName, backupText, parseBackup } from './backup.ts';
import { byId, find } from './dom.ts';
import { formatResetTime, MODE } from './lib.ts';
import { lockHolds, matchesLock } from './lock.ts';
import { loadState, save } from './state.ts';

const MESSAGE = Object.freeze({
  saved: (name: string) => `Saved ${name} to your downloads.`,
  restored: (count: number) => `Restored ${count === 1 ? '1 site' : `${count} sites`}.`,
  wrongCode: 'That isn’t your lock code. A restore can loosen your rules, so it needs the code.',
});

const saveButton = byId('save-backup', HTMLButtonElement);
const saveStatus = byId('save-status', HTMLParagraphElement);
const fileInput = byId('backup-file', HTMLInputElement);
const restoreForm = byId('restore-form', HTMLFormElement);
const summary = byId('restore-summary', HTMLParagraphElement);
const codeField = byId('restore-code-field', HTMLLabelElement);
const codeInput = find(codeField, 'input', HTMLInputElement);
const restoreStatus = byId('restore-status', HTMLParagraphElement);

let chosen: Backup | null = null;

function showStatus(node: HTMLElement, text: string, isError = false): void {
  node.textContent = text;
  node.classList.toggle('is-error', isError);
}

saveButton.addEventListener('click', async () => {
  const { sites, resetMinutes, lock } = await loadState();
  const now = new Date();
  const name = backupFileName(now);
  const url = URL.createObjectURL(
    new Blob([backupText({ sites, resetMinutes, lock }, now)], { type: 'application/json' }),
  );
  const link = Object.assign(document.createElement('a'), { href: url, download: name });
  link.click();
  URL.revokeObjectURL(url);
  showStatus(saveStatus, MESSAGE.saved(name));
});

/** "12 sites (8 blocked, 4 limited), resetting at 4:00 AM, with a lock code." */
function describe({ sites, resetMinutes, lock }: Backup): string {
  const blocked = sites.filter((site) => site.mode === MODE.BLOCK).length;
  const count = sites.length === 1 ? '1 site' : `${sites.length} sites`;
  const lockText = lock ? ', with a lock code' : ', with no lock code';
  return `This backup has ${count} (${blocked} blocked, ${sites.length - blocked} limited), resetting at ${formatResetTime(resetMinutes)}${lockText}.`;
}

fileInput.addEventListener('change', async () => {
  chosen = null;
  restoreForm.hidden = true;
  showStatus(restoreStatus, '');
  const file = fileInput.files?.[0];
  if (!file) return;
  const result = parseBackup(await file.text());
  if ('error' in result) {
    showStatus(restoreStatus, result.error, true);
    return;
  }
  chosen = result.backup;
  const { lock } = await loadState();
  summary.textContent = describe(chosen);
  // Restoring can remove sites or raise limits, so a lock that holds asks for its code.
  codeField.hidden = !lockHolds(lock, Date.now());
  restoreForm.hidden = false;
});

restoreForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (!chosen) return;
  const { lock } = await loadState();
  if (lock && lockHolds(lock, Date.now()) && !(await matchesLock(lock, codeInput.value))) {
    showStatus(restoreStatus, MESSAGE.wrongCode, true);
    codeInput.select();
    return;
  }
  await save({ sites: chosen.sites, resetMinutes: chosen.resetMinutes, lock: chosen.lock });
  showStatus(restoreStatus, MESSAGE.restored(chosen.sites.length));
  restoreForm.hidden = true;
  fileInput.value = '';
  chosen = null;
});
