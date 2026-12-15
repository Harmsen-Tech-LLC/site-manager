// The lock code: what it guards, how the code is stored, and the "Forgot
// code" wait. Pure logic, like lib.ts, so the unit tests run it in Node.

import { HOUR_MS, MODE, governingSite } from './lib.ts';
import type { Site } from './lib.ts';

/**
 * True when changing a site's rule from `before` to `after` makes it easier to
 * visit: removing it, turning a block into a limit, or raising a limit. With a
 * lock code set, only these changes need the code.
 */
export function loosens(before: Site | null | undefined, after: Site | null | undefined): boolean {
  if (!before) return false;
  if (!after) return true;
  if (before.mode === MODE.BLOCK) return after.mode !== MODE.BLOCK;
  return after.mode === MODE.LIMIT && after.minutes > before.minutes;
}

/**
 * True when putting `site` into `sites` makes anything easier to visit. A rule
 * on a subdomain outranks its parent's, so a new limit under a listed parent
 * loosens it: m.youtube.com with a limit opens a blocked youtube.com, or adds
 * a second daily budget to a limited one. A new block never loosens anything.
 */
export function puttingLoosens(sites: readonly Site[], site: Site): boolean {
  const governing = governingSite(sites, site.domain);
  if (governing?.domain === site.domain) return loosens(governing, site);
  return Boolean(governing) && site.mode === MODE.LIMIT;
}

/** The stored form of a lock code; resetAt is when a "Forgot code" wait clears it. */
export interface Lock {
  salt: string;
  hash: string;
  resetAt?: number;
}

export const MIN_LOCK_CODE_LENGTH = 4;
// OWASP's recommended PBKDF2-SHA256 work factor. The lock is a speed bump, not
// a vault (anyone can clear it from DevTools), but the code may be one used
// elsewhere, so it's stored only as a slow, salted hash.
const LOCK_HASH_ITERATIONS = 600_000;
const LOCK_SALT_BYTES = 16;
const LOCK_HASH_BITS = 256;

const toBase64 = (bytes: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(bytes)));
const fromBase64 = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

async function hashCode(code: string, salt: Uint8Array<ArrayBuffer>): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(code), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations: LOCK_HASH_ITERATIONS },
    key,
    LOCK_HASH_BITS,
  );
  return toBase64(bits);
}

/** The stored form of a lock code: { salt, hash }, never the code itself. */
export async function makeLock(code: string): Promise<Lock> {
  const salt = crypto.getRandomValues(new Uint8Array(LOCK_SALT_BYTES));
  return { salt: toBase64(salt), hash: await hashCode(code, salt) };
}

// Forgetting the code is no reason to lose every site: "Forgot code" clears
// the lock after this wait, long enough that a craving passes first.
export const LOCK_RESET_WAIT_MS = 24 * HOUR_MS;

/** The lock with its "Forgot code" wait started at `now`. */
export function startLockReset(lock: Lock, now: number): Lock {
  return { ...lock, resetAt: now + LOCK_RESET_WAIT_MS };
}

/** The lock with no "Forgot code" wait running. */
export function cancelLockReset({ resetAt, ...lock }: Lock): Lock {
  return lock;
}

/** True when a lock is set and its "Forgot code" wait, if any, hasn't run out. */
export function lockHolds(lock: Lock | null, now: number): boolean {
  return lock !== null && (lock.resetAt === undefined || now < lock.resetAt);
}

/** True when `code` is the one `lock` was made from. */
export async function matchesLock(lock: Lock, code: string): Promise<boolean> {
  return (await hashCode(code, fromBase64(lock.salt))) === lock.hash;
}
