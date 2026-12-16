import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Backup } from '../../extension/backup.ts';
import { BACKUP_ERROR, backupFileName, backupText, parseBackup } from '../../extension/backup.ts';
import { MODE } from '../../extension/lib.ts';

const BACKUP: Backup = {
  sites: [
    { domain: 'reddit.com', mode: MODE.BLOCK },
    { domain: 'youtube.com', mode: MODE.LIMIT, minutes: 30 },
  ],
  resetMinutes: 240,
};
const NOW = new Date(2026, 11, 15, 9, 30);
const withChanges = (changes: Record<string, unknown>) =>
  JSON.stringify({ ...JSON.parse(backupText(BACKUP, NOW)), ...changes });

test('a backup restores exactly what it saved', () => {
  assert.deepEqual(parseBackup(backupText(BACKUP, NOW)), { backup: BACKUP });
  assert.equal(backupFileName(NOW), 'reign-backup-2026-12-15.json');
});

test("a backup never holds the lock code, and an older file's lock is ignored", () => {
  assert.ok(!('lock' in JSON.parse(backupText(BACKUP, NOW))));
  const versionOne = withChanges({ version: 1, lock: { salt: 'c2FsdA==', hash: 'aGFzaA==' } });
  assert.deepEqual(parseBackup(versionOne), { backup: BACKUP });
});

test('parseBackup refuses files that are not Rei(g)n backups', () => {
  assert.deepEqual(parseBackup('not json'), { error: BACKUP_ERROR.notBackup });
  assert.deepEqual(parseBackup('{"sites": []}'), { error: BACKUP_ERROR.notBackup });
  assert.deepEqual(parseBackup(withChanges({ version: 99 })), { error: BACKUP_ERROR.newer });
});

test('parseBackup checks every value before trusting it', () => {
  const site = (value: unknown) => parseBackup(withChanges({ sites: [value] }));
  assert.deepEqual(site({ domain: 'evil.test/login', mode: 'block' }), {
    error: BACKUP_ERROR.badSite('{"domain":"evil.test/login","mode":"block"}'),
  });
  assert.ok('error' in site({ domain: 'a.com', mode: 'limit', minutes: 0 }));
  assert.ok('error' in site({ domain: 'a.com', mode: 'allow' }));
  assert.deepEqual(
    parseBackup(
      withChanges({
        sites: [
          { domain: 'a.com', mode: 'block' },
          { domain: 'a.com', mode: 'block' },
        ],
      }),
    ),
    { error: BACKUP_ERROR.duplicate('a.com') },
  );
  assert.deepEqual(parseBackup(withChanges({ resetMinutes: 1440 })), { error: BACKUP_ERROR.badReset });
});
