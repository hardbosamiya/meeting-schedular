import { hash, verify } from '@node-rs/argon2';

// Algorithm.Argon2id from @node-rs/argon2 (a const enum, so referenced by value under isolatedModules).
const ARGON2ID = 2;

/**
 * Argon2id password hashing (OWASP-recommended parameters: 19 MiB memory,
 * 2 iterations, parallelism 1). @node-rs/argon2 ships prebuilt binaries that run on Vercel.
 */
const OPTIONS = {
  algorithm: ARGON2ID,
  memoryCost: 19456,
  timeCost: 2,
  parallelism: 1,
} as const;

export function hashPassword(password: string): Promise<string> {
  return hash(password, OPTIONS);
}

export async function verifyPassword(passwordHash: string | null | undefined, password: string): Promise<boolean> {
  if (!passwordHash) return false;
  try {
    return await verify(passwordHash, password);
  } catch {
    return false;
  }
}
