import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HOUR_MS, MODE, governingSite } from '../../extension/lib.ts';
import type { Site } from '../../extension/lib.ts';
import {
  LOCK_RESET_WAIT_MS,
  cancelLockReset,
  lockHolds,
  loosens,
  makeLock,
  matchesLock,
  puttingLoosens,
  startLockReset,
} from '../../extension/lock.ts';

test('loosens: removing a site, turning a block into a limit, or raising a limit', () => {
  const blocked = { domain: 'a.com', mode: MODE.BLOCK };
  const limited = { domain: 'a.com', mode: MODE.LIMIT, minutes: 20 };
  assert.equal(loosens(blocked, null), true);
  assert.equal(loosens(limited, null), true);
  assert.equal(loosens(blocked, limited), true);
  assert.equal(loosens(limited, { ...limited, minutes: 21 }), true);

  assert.equal(loosens(null, blocked), false);
  assert.equal(loosens(null, limited), false);
  assert.equal(loosens(limited, blocked), false);
  assert.equal(loosens(limited, { ...limited, minutes: 19 }), false);
  assert.equal(loosens(blocked, blocked), false);
});

test('a lock keeps only a salted hash, and matches only its own code', async () => {
  const lock = await makeLock('4321');
  assert.deepEqual(Object.keys(lock).sort(), ['hash', 'salt']);
  assert.ok(!JSON.stringify(lock).includes('4321'));
  assert.equal(await matchesLock(lock, '4321'), true);
  assert.equal(await matchesLock(lock, '1234'), false);
  assert.notEqual((await makeLock('4321')).hash, lock.hash);
});

test('"Forgot code" clears the lock only once its 24-hour wait runs out', () => {
  const lock = { salt: 's', hash: 'h' };
  const now = Date.UTC(2026, 0, 1);
  assert.equal(lockHolds(null, now), false);
  assert.equal(lockHolds(lock, now), true);

  const resetting = startLockReset(lock, now);
  assert.equal(resetting.resetAt, now + LOCK_RESET_WAIT_MS);
  assert.equal(LOCK_RESET_WAIT_MS, 24 * HOUR_MS);
  assert.equal(lockHolds(resetting, now + LOCK_RESET_WAIT_MS - 1), true);
  assert.equal(lockHolds(resetting, now + LOCK_RESET_WAIT_MS), false);
  assert.deepEqual(cancelLockReset(resetting), lock);
});

test('puttingLoosens: a new limit under a listed parent loosens it', () => {
  const sites = [
    { domain: 'wall.com', mode: MODE.BLOCK },
    { domain: 'meter.com', mode: MODE.LIMIT, minutes: 20 },
  ];
  const limit = (domain: string, minutes = 5): Site => ({ domain, mode: MODE.LIMIT, minutes });
  const block = (domain: string): Site => ({ domain, mode: MODE.BLOCK });

  assert.equal(governingSite(sites, 'm.wall.com')?.domain, 'wall.com');
  assert.equal(puttingLoosens(sites, limit('m.wall.com')), true);
  assert.equal(puttingLoosens(sites, limit('m.meter.com')), true);
  assert.equal(puttingLoosens(sites, limit('wall.com')), true);
  assert.equal(puttingLoosens(sites, limit('meter.com', 30)), true);

  assert.equal(puttingLoosens(sites, block('m.meter.com')), false);
  assert.equal(puttingLoosens(sites, block('m.wall.com')), false);
  assert.equal(puttingLoosens(sites, limit('meter.com', 10)), false);
  assert.equal(puttingLoosens(sites, limit('other.com')), false);
  assert.equal(puttingLoosens(sites, limit('wallcom.com')), false);
});
