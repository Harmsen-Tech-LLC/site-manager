// Backup files: the rules (sites and reset time) as JSON a person keeps
// themselves. Removing the extension erases its storage, synced copy most
// likely included, so a file is the one copy that survives a reinstall.
// The lock code stays out: a file can be copied anywhere, and a short code
// can be guessed from its hash, so a restore keeps whatever lock is set.
// Pure logic, like lib.ts, so the unit tests run it in Node.

import type { Site } from './lib.ts';
import { MINUTES_PER_DAY, MODE, normalizeDomain, parseMinutes } from './lib.ts';

const FORMAT = 'reign-backup';
// Version 1 files also held the lock's hash. It's ignored now, and version 2
// tells an older Rei(g)n to update instead of reading a file with no lock.
const VERSION = 2;

/** What a backup restores. */
export interface Backup {
  sites: Site[];
  resetMinutes: number;
}

export const BACKUP_ERROR = Object.freeze({
  notBackup: 'This isn’t a Rei(g)n backup file.',
  newer: 'This backup is from a newer version of Rei(g)n. Update the extension, then try again.',
  badSite: (value: string) => `This backup has a site Rei(g)n can’t read: ${value}.`,
  duplicate: (domain: string) => `This backup lists ${domain} twice.`,
  badReset: 'This backup’s daily reset time isn’t a time of day.',
});

/** The backup file's text. */
export function backupText({ sites, resetMinutes }: Backup, now: Date): string {
  return `${JSON.stringify({ format: FORMAT, version: VERSION, savedAt: now.toISOString(), sites, resetMinutes }, null, 2)}\n`;
}

/** "reign-backup-2026-12-15.json", in the person's own time zone. */
export function backupFileName(now: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${FORMAT}-${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}.json`;
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function readSite(value: unknown): Site | null {
  if (!isObject(value) || typeof value.domain !== 'string') return null;
  const { domain, mode } = value;
  if (normalizeDomain(domain) !== domain) return null;
  if (mode === MODE.BLOCK) return { domain, mode };
  if (mode === MODE.LIMIT && parseMinutes(value.minutes) === value.minutes) {
    return { domain, mode, minutes: value.minutes as number };
  }
  return null;
}

/**
 * The backup in a file's text, or why it can't be restored. Anything can be
 * chosen in a file picker, so every value is checked before it's trusted.
 */
export function parseBackup(text: string): { backup: Backup } | { error: string } {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return { error: BACKUP_ERROR.notBackup };
  }
  if (!isObject(data) || data.format !== FORMAT || typeof data.version !== 'number' || !Array.isArray(data.sites)) {
    return { error: BACKUP_ERROR.notBackup };
  }
  if (data.version > VERSION) return { error: BACKUP_ERROR.newer };

  const sites: Site[] = [];
  const seen = new Set<string>();
  for (const value of data.sites) {
    const site = readSite(value);
    if (!site) return { error: BACKUP_ERROR.badSite(JSON.stringify(value)) };
    if (seen.has(site.domain)) return { error: BACKUP_ERROR.duplicate(site.domain) };
    seen.add(site.domain);
    sites.push(site);
  }

  const { resetMinutes } = data;
  const isTimeOfDay =
    typeof resetMinutes === 'number' &&
    Number.isInteger(resetMinutes) &&
    resetMinutes >= 0 &&
    resetMinutes < MINUTES_PER_DAY;
  if (!isTimeOfDay) {
    return { error: BACKUP_ERROR.badReset };
  }
  return { backup: { sites, resetMinutes: resetMinutes as number } };
}
