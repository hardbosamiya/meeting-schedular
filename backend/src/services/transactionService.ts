import mongoose, { type ClientSession } from 'mongoose';
import { logger } from '../utils/logger.js';

/** Thrown inside a transaction when a concurrent change means the work should simply be retried. */
export class RetryableConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RetryableConflictError';
  }
}

const MAX_ATTEMPTS = 6;

function isRetryable(err: unknown): boolean {
  if (err instanceof RetryableConflictError) return true;
  const e = err as { code?: number; codeName?: string; hasErrorLabel?: (label: string) => boolean; errorLabelSet?: Set<string> };
  if (e?.code === 112 || e?.codeName === 'WriteConflict') return true;
  if (typeof e?.hasErrorLabel === 'function') {
    return e.hasErrorLabel('TransientTransactionError') || e.hasErrorLabel('UnknownTransactionCommitResult');
  }
  return false;
}

/**
 * Run `work` in a MongoDB multi-document transaction, retrying a bounded number of
 * times on write conflicts and transient errors (with a short randomised back-off).
 * Business errors (AppError, duplicate keys that mean "taken") are not retried here;
 * callers decide how to interpret them.
 */
export async function runTransaction<T>(work: (session: ClientSession) => Promise<T>): Promise<T> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    const session = await mongoose.startSession();
    try {
      let result!: T;
      await session.withTransaction(
        async () => {
          result = await work(session);
        },
        { readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' } },
      );
      return result;
    } catch (err) {
      lastError = err;
      if (!isRetryable(err) || attempt === MAX_ATTEMPTS) throw err;
      await new Promise((r) => setTimeout(r, 15 * attempt + Math.random() * 40));
    } finally {
      await session.endSession();
    }
  }
  logger.error('transaction_retries_exhausted');
  throw lastError;
}
