// Writes docs/store-listing.md from the facts in listing/. Run it after
// changing them or the manifest: npm run listing.
import { writeFile } from 'node:fs/promises';
import { TABS } from '../listing/fields.ts';
import { LISTING_FILE, renderListing } from '../listing/render.ts';

await writeFile(LISTING_FILE, renderListing(TABS));
