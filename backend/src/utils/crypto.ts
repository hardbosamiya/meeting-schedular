import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

/** 256-bit URL-safe random token. Returned to the client once; only its hash is stored. */
export function generateToken(bytes = 32): string {
  return randomBytes(bytes).toString('base64url');
}

export function sha256(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

/** Constant-time comparison of two strings. */
export function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

// Crockford base32 without ambiguous characters (no I, L, O, U).
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

/**
 * Non-sequential public identifier, e.g. "DV-7KQ4M9XP" (40 bits of randomness).
 * Uniqueness is enforced by a unique index; callers retry on the (rare) collision.
 */
export function generatePublicId(prefix: string, length = 8): string {
  const bytes = randomBytes(length);
  let id = '';
  for (let i = 0; i < length; i += 1) id += ALPHABET[bytes[i]! % 32];
  return `${prefix}-${id}`;
}
