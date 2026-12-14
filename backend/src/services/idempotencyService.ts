import type { Request, Response } from 'express';
import { IDEMPOTENCY_HEADER } from '@dv/shared';
import { IdempotencyKeyModel } from '../models/index.js';
import { AppError } from '../utils/errors.js';
import { sha256 } from '../utils/crypto.js';

const TTL_MS = 24 * 3600 * 1000;

/**
 * Run a state-changing operation at most once per client Idempotency-Key.
 *
 * - first request: the key is claimed (unique index), the operation runs, and its
 *   response is stored;
 * - a retry with the same key and payload replays the stored response;
 * - a retry while the first is still running gets 409;
 * - if the operation fails, the key is released so the client may retry.
 *
 * `scope` ties the key to a caller (e.g. "booking-confirm:<applicationId>"), so keys
 * from different candidates can never collide.
 */
export async function runIdempotent(
  req: Request,
  res: Response,
  scope: string,
  operation: () => Promise<{ status: number; body: unknown }>,
): Promise<void> {
  const clientKey = req.get(IDEMPOTENCY_HEADER);
  if (!clientKey) {
    const result = await operation();
    res.status(result.status).json(result.body);
    return;
  }
  if (clientKey.length < 8 || clientKey.length > 128) {
    throw new AppError(400, 'BAD_REQUEST', 'Invalid Idempotency-Key header.');
  }
  const keyHash = sha256(`${scope}:${clientKey}`);
  const requestHash = sha256(JSON.stringify(req.body ?? null));

  try {
    await IdempotencyKeyModel.create({ keyHash, scope, requestHash, state: 'in_progress', expiresAt: new Date(Date.now() + TTL_MS) });
  } catch (err) {
    if ((err as { code?: number }).code !== 11000) throw err;
    const existing = await IdempotencyKeyModel.findOne({ keyHash }).lean();
    if (!existing) throw new AppError(409, 'CONFLICT', 'Please try again.');
    if (existing.requestHash !== requestHash) {
      throw new AppError(409, 'CONFLICT', 'This request key was already used for a different request.');
    }
    if (existing.state === 'completed') {
      res.setHeader('Idempotent-Replayed', 'true');
      res.status(existing.responseStatus ?? 200).json(existing.responseBody);
      return;
    }
    throw new AppError(409, 'CONFLICT', 'Your previous request is still being processed. Please wait a moment.');
  }

  try {
    const result = await operation();
    await IdempotencyKeyModel.updateOne(
      { keyHash },
      { $set: { state: 'completed', responseStatus: result.status, responseBody: result.body } },
    );
    res.status(result.status).json(result.body);
  } catch (err) {
    await IdempotencyKeyModel.deleteOne({ keyHash });
    throw err;
  }
}
