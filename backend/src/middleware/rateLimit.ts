import type { Request, RequestHandler } from 'express';
import { RateLimitModel } from '../models/index.js';
import { AppError } from '../utils/errors.js';
import { sha256 } from '../utils/crypto.js';

export interface RateLimitOptions {
  /** Bucket name, e.g. "login" or "application-submit". */
  name: string;
  /** Maximum requests per window. */
  limit: number;
  windowSeconds: number;
  /** Extra discriminator, e.g. the submitted email for per-account limits. */
  keyFrom?: (req: Request) => string | undefined;
  /** When false, the limit applies to the keyFrom value across all IP addresses. Default true. */
  perIp?: boolean;
}

/**
 * Client IP for rate limiting.
 * On Vercel, `x-vercel-forwarded-for` is set by the platform (clients cannot spoof it, and it survives
 * an extra proxy in front). Elsewhere Express's req.ip is used (trust proxy = 1 in app.ts).
 */
export function clientIp(req: Request): string {
  if (process.env.VERCEL) {
    const vercel = req.get('x-vercel-forwarded-for')?.split(',')[0]?.trim();
    if (vercel) return vercel;
  }
  return req.ip ?? req.socket.remoteAddress ?? 'unknown';
}

/**
 * Consume one unit from a fixed-window counter stored in MongoDB.
 * Works across all serverless instances; expired windows are removed by a TTL index.
 * Returns the number of seconds until the window resets if the limit is exceeded.
 */
export async function consumeRateLimit(
  name: string,
  subject: string,
  limit: number,
  windowSeconds: number,
  now = Date.now(),
): Promise<{ allowed: boolean; retryAfterSeconds: number }> {
  const windowStart = Math.floor(now / (windowSeconds * 1000)) * windowSeconds * 1000;
  const expiresAt = new Date(windowStart + windowSeconds * 1000);
  // Hash the subject so IP addresses and emails are not stored in plain text.
  const key = `${name}:${windowStart}:${sha256(subject)}`;

  let doc;
  try {
    doc = await RateLimitModel.findOneAndUpdate(
      { key },
      { $inc: { count: 1 }, $setOnInsert: { expiresAt } },
      { upsert: true, returnDocument: 'after' },
    ).lean();
  } catch (err: unknown) {
    // Two first-requests racing on the upsert: one wins the insert, retry as an update.
    if ((err as { code?: number }).code !== 11000) throw err;
    doc = await RateLimitModel.findOneAndUpdate({ key }, { $inc: { count: 1 } }, { returnDocument: 'after' }).lean();
  }
  const count = doc?.count ?? 1;
  return {
    allowed: count <= limit,
    retryAfterSeconds: Math.max(1, Math.ceil((expiresAt.getTime() - now) / 1000)),
  };
}

export function rateLimit(options: RateLimitOptions): RequestHandler {
  return async (req, res, next) => {
    const extra = options.keyFrom?.(req);
    const subject = extra ? (options.perIp === false ? extra : `${clientIp(req)}|${extra}`) : clientIp(req);
    const { allowed, retryAfterSeconds } = await consumeRateLimit(
      options.name,
      subject,
      options.limit,
      options.windowSeconds,
    );
    if (!allowed) {
      res.setHeader('Retry-After', String(retryAfterSeconds));
      next(new AppError(429, 'RATE_LIMITED', 'Too many requests. Please wait a little and try again.'));
      return;
    }
    next();
  };
}
