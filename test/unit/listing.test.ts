import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const SUPPORT_LINK = /https:\/\/(?:buy|donate)\.stripe\.com\/[\w-]+/g;

test('the store listing and the popup point at the same Support link', () => {
  const inPopup = readFileSync('extension/popup.html', 'utf8').match(SUPPORT_LINK);
  const inListing = readFileSync('docs/store-listing.md', 'utf8').match(SUPPORT_LINK);
  assert.equal(inPopup?.length, 1, 'the popup has one Support link');
  assert.deepEqual(inListing, inPopup);
});
