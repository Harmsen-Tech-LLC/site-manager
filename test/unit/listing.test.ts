import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import manifest from '../../extension/manifest.json' with { type: 'json' };
import { LINKS, PERMISSION_REASONS, SEARCH_PHRASES } from '../../listing/facts.ts';
import { DESCRIPTION, TABS } from '../../listing/fields.ts';
import { LISTING_FILE, renderListing } from '../../listing/render.ts';

const SUPPORT_LINK = /https:\/\/(?:buy|donate)\.stripe\.com\/[\w-]+/g;
// The store's example of keyword spam is the same keyword more than 5 times:
// https://developer.chrome.com/docs/webstore/program-policies/listing-requirements
const PHRASE_MAX = 5;

const FIELDS = TABS.flatMap(({ fields }) => fields);

test('the store listing and the popup point at the same Support link', () => {
  const inPopup = readFileSync('extension/popup.html', 'utf8').match(SUPPORT_LINK);
  assert.deepEqual(inPopup, [LINKS.support]);
});

test('every store field is filled in and fits its limit', () => {
  for (const { label, value, max = Number.POSITIVE_INFINITY } of FIELDS) {
    assert.ok(value.length > 0, `${label} is empty`);
    if (typeof value === 'string') assert.ok(value.length <= max, `${label} is ${value.length} of ${max} characters`);
  }
});

test('every file the listing uploads exists', () => {
  const files = FIELDS.flatMap(({ value }) => (Array.isArray(value) ? value : []));
  assert.deepEqual(
    files.filter((file) => !existsSync(file)),
    [],
  );
});

test('the listing gives a reason for exactly the permissions the manifest asks for', () => {
  assert.deepEqual(Object.keys(PERMISSION_REASONS).sort(), [...manifest.permissions].sort());
});

test('the description uses every search phrase, but none often enough to be keyword spam', () => {
  const text = DESCRIPTION.toLowerCase();
  for (const phrase of SEARCH_PHRASES) {
    const count = text.split(phrase).length - 1;
    assert.ok(count > 0, `"${phrase}" never appears`);
    assert.ok(count <= PHRASE_MAX, `"${phrase}" appears ${count} times`);
  }
});

test('docs/store-listing.md is up to date', () => {
  assert.equal(readFileSync(LISTING_FILE, 'utf8'), renderListing(TABS), 'run npm run listing');
});
