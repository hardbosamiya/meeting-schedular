import type { RequestHandler, Response } from 'express';
import type { ClientSession, Types } from 'mongoose';
import { AccessTokenModel, ApplicationModel, type ApplicationDoc } from '../models/index.js';
import { isProduction } from '../config/env.js';
import { AppError } from '../utils/errors.js';
import { generateToken, sha256 } from '../utils/crypto.js';

/**
 * Candidate access without accounts or passwords.
 *
 * A 256-bit random token is issued per application. Only its SHA-256 hash is stored,
 * with an expiry and optional revocation. The raw token reaches the candidate two ways:
 *   - in an HttpOnly cookie immediately after applying (booking continues in the same browser);
 *   - in the email link fragment (/booking#t=...), which the booking page exchanges for the
 *     same cookie. Fragments are never sent to servers or in Referer headers.
 */

export const CANDIDATE_COOKIE = 'dv_cand';
export const CANDIDATE_TOKEN_TTL_MS = 30 * 24 * 3600 * 1000;

export async function issueCandidateToken(
  applicationId: Types.ObjectId,
  session?: ClientSession,
  now = Date.now(),
): Promise<{ token: string; expiresAt: Date }> {
  const token = generateToken(32);
  const expiresAt = new Date(now + CANDIDATE_TOKEN_TTL_MS);
  await AccessTokenModel.create(
    [{ tokenHash: sha256(token), purpose: 'candidate_booking', applicationId, expiresAt }],
    session ? { session } : {},
  );
  return { token, expiresAt };
}

export function setCandidateCookie(res: Response, token: string, expiresAt: Date): void {
  res.cookie(CANDIDATE_COOKIE, token, {
    httpOnly: true,
    secure: isProduction(),
    sameSite: 'strict',
    path: '/api',
    expires: expiresAt,
  });
}

/** Resolve a raw candidate token to its active application, or null. */
export async function resolveCandidateToken(
  token: string,
  now = new Date(),
): Promise<{ application: ApplicationDoc; expiresAt: Date } | null> {
  if (typeof token !== 'string' || token.length < 20 || token.length > 200) return null;
  const record = await AccessTokenModel.findOne({ tokenHash: sha256(token), purpose: 'candidate_booking' }).lean();
  if (!record || record.revokedAt || record.expiresAt <= now || !record.applicationId) return null;
  const application = await ApplicationModel.findOne({ _id: record.applicationId, isActive: true });
  if (!application) return null;
  await AccessTokenModel.updateOne({ _id: record._id }, { $set: { lastUsedAt: now } });
  return { application, expiresAt: record.expiresAt };
}

/** Revoke every booking link of an application (e.g. when an administrator archives it). */
export async function revokeCandidateTokens(applicationId: Types.ObjectId, now = new Date()): Promise<void> {
  await AccessTokenModel.updateMany(
    { applicationId, purpose: 'candidate_booking', revokedAt: null },
    { $set: { revokedAt: now } },
  );
}

/** Route guard: the request must carry a valid candidate cookie. Sets res.locals.application. */
export const requireCandidate: RequestHandler = async (req, res, next) => {
  const token = req.cookies?.[CANDIDATE_COOKIE];
  const resolved = typeof token === 'string' ? await resolveCandidateToken(token) : null;
  if (!resolved) {
    next(new AppError(401, 'UNAUTHENTICATED', 'Your booking link has expired or is invalid. Please request a new link.'));
    return;
  }
  res.locals.application = resolved.application;
  next();
};
