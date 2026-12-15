import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { MODE } from '../../extension/lib.ts';
import { moveRulesToSync } from '../../extension/state.ts';

type Area = Parameters<typeof moveRulesToSync>[0];

// An in-memory stand-in for a chrome.storage area.
function fakeArea(initial: Record<string, unknown> = {}) {
  const data: Record<string, unknown> = { ...initial };
  const area = {
    get: async (keys: string[]) => Object.fromEntries(keys.filter((key) => key in data).map((key) => [key, data[key]])),
    set: async (items: Record<string, unknown>) => void Object.assign(data, items),
    remove: async (keys: string[]) => {
      for (const key of keys) delete data[key];
    },
  };
  return { data, area: area as unknown as Area };
}

const SITES = [{ domain: 'reddit.com', mode: MODE.BLOCK }];

test('moveRulesToSync moves rules an older version kept locally, and leaves the rest', async () => {
  const local = fakeArea({ sites: SITES, resetMinutes: 240, lock: null, usage: { resetAt: 1, ms: {} } });
  const sync = fakeArea();
  await moveRulesToSync(local.area, sync.area);
  assert.deepEqual(sync.data, { sites: SITES, resetMinutes: 240, lock: null });
  assert.deepEqual(local.data, { usage: { resetAt: 1, ms: {} } });
});

test('moveRulesToSync keeps rules already in sync, from another computer', async () => {
  const theirs = [{ domain: 'x.com', mode: MODE.BLOCK }];
  const local = fakeArea({ sites: SITES });
  const sync = fakeArea({ sites: theirs });
  await moveRulesToSync(local.area, sync.area);
  assert.deepEqual(sync.data, { sites: theirs });
  assert.deepEqual(local.data, {});
});

test('moveRulesToSync does nothing once the rules have moved', async () => {
  const sync = fakeArea({ sites: SITES });
  await moveRulesToSync(fakeArea().area, sync.area);
  assert.deepEqual(sync.data, { sites: SITES });
});

// state.ts decides which storage area each value lives in; anywhere else
// reading or writing an area directly could put a value in the wrong one.
test('only state.ts reads or writes chrome.storage areas', async () => {
  const dir = new URL('../../extension/', import.meta.url);
  const offenders = [];
  for (const file of await readdir(dir)) {
    if (!file.endsWith('.ts') || file === 'state.ts') continue;
    const source = await readFile(new URL(file, dir), 'utf8');
    if (/chrome\.storage\.(local|sync|session)\.(get|set|remove|clear)\(/.test(source)) offenders.push(file);
  }
  assert.deepEqual(offenders, []);
});
