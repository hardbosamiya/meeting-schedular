import type { RequestHandler, Response } from 'express';
import { Types } from 'mongoose';
import type { Role, StaffUser } from '@dv/shared';
import { AccessTokenModel, AuditLogModel, SessionModel, UserModel, type UserDoc } from '../models/index.js';
import { env, isProduction } from '../config/env.js';
import { AppError } from '../utils/errors.js';
import { generateToken, sha256 } from '../utils/crypto.js';
import { hashPassword, verifyPassword } from './passwordService.js';
import { sendEmail } from './emailService.js';
import { renderEmail } from '../templates/layout.js';

/**
 * Staff authentication (administrators and interviewers).
 *
 * Sessions are opaque random tokens in an HttpOnly, SameSite=Strict cookie; only the
 * SHA-256 hash is stored in MongoDB, so sessions can be revoked and survive serverless
 * cold starts. There is no public registration: accounts are created by an administrator.
 */

export const STAFF_COOKIE = 'dv_staff';
const SESSION_TTL_MS = 12 * 3600 * 1000;
const RESET_TTL_MS = 60 * 60 * 1000;
const SETUP_TTL_MS = 72 * 3600 * 1000;

/** A valid Argon2id hash of a random value, verified when the email is unknown so timing does not reveal accounts. */
let dummyHash: Promise<string> | null = null;
function getDummyHash(): Promise<string> {
  dummyHash ??= hashPassword(generateToken(16));
  return dummyHash;
}

export function toStaffUser(u: Pick<UserDoc, '_id' | 'name' | 'email' | 'role' | 'mustChangePassword' | 'lastLoginAt'>): StaffUser {
  return {
    id: String(u._id),
    name: u.name,
    email: u.email,
    role: u.role,
    mustChangePassword: Boolean(u.mustChangePassword),
    lastLoginAt: u.lastLoginAt ? new Date(u.lastLoginAt).toISOString() : null,
  };
}

function setSessionCookie(res: Response, token: string, expiresAt: Date): void {
  res.cookie(STAFF_COOKIE, token, { httpOnly: true, secure: isProduction(), sameSite: 'strict', path: '/api', expires: expiresAt });
}

export function clearSessionCookie(res: Response): void {
  res.clearCookie(STAFF_COOKIE, { httpOnly: true, secure: isProduction(), sameSite: 'strict', path: '/api' });
}

async function audit(actorId: Types.ObjectId | null, actorRole: Role | 'system', action: string, entityId: string, summary?: Record<string, unknown>) {
  await AuditLogModel.create({ actorId, actorRole, action, entityType: 'user', entityId, sanitizedChangeSummary: summary ?? null });
}

export async function login(email: string, password: string, res: Response): Promise<StaffUser> {
  const user = await UserModel.findOne({ email }).select('+passwordHash');
  const ok = user ? await verifyPassword(user.passwordHash, password) : await verifyPassword(await getDummyHash(), `${password}x`);
  if (!user || !ok || !user.isActive) {
    if (user) await audit(user._id, user.role, 'auth.login_failed', String(user._id));
    throw new AppError(401, 'UNAUTHENTICATED', 'Invalid email or password.');
  }
  const token = generateToken(32);
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
  await SessionModel.create({ tokenHash: sha256(token), userId: user._id, role: user.role, expiresAt });
  user.lastLoginAt = new Date();
  await user.save();
  setSessionCookie(res, token, expiresAt);
  await audit(user._id, user.role, 'auth.login', String(user._id));
  return toStaffUser(user);
}

export async function logout(token: string | undefined, res: Response): Promise<void> {
  if (token) await SessionModel.deleteOne({ tokenHash: sha256(token) });
  clearSessionCookie(res);
}

/** Resolve the staff session cookie. Inactive users and expired sessions are rejected. */
export const loadStaff: RequestHandler = async (req, res, next) => {
  const token = req.cookies?.[STAFF_COOKIE];
  if (typeof token === 'string' && token.length >= 20 && token.length <= 200) {
    const session = await SessionModel.findOne({ tokenHash: sha256(token), expiresAt: { $gt: new Date() } }).lean();
    if (session) {
      const user = await UserModel.findOne({ _id: session.userId, isActive: true });
      if (user) {
        res.locals.staff = user;
        res.locals.sessionId = session._id;
      }
    }
  }
  next();
};

/** Requires a signed-in staff member; while a password change is pending only auth routes are allowed. */
export function requireStaff(...roles: Role[]): RequestHandler {
  return (req, res, next) => {
    const user = res.locals.staff as UserDoc | undefined;
    if (!user) {
      next(new AppError(401, 'UNAUTHENTICATED', 'Please sign in to continue.'));
      return;
    }
    if (roles.length && !roles.includes(user.role)) {
      next(new AppError(403, 'FORBIDDEN', 'You do not have permission to do that.'));
      return;
    }
    if (user.mustChangePassword) {
      next(new AppError(403, 'FORBIDDEN', 'Please change your password before continuing.'));
      return;
    }
    next();
  };
}

export async function changePassword(user: UserDoc, currentPassword: string, newPassword: string, currentSessionId: Types.ObjectId): Promise<StaffUser> {
  const withHash = await UserModel.findById(user._id).select('+passwordHash');
  if (!withHash || !(await verifyPassword(withHash.passwordHash, currentPassword))) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Please correct the highlighted fields.', { currentPassword: 'Current password is incorrect' });
  }
  withHash.passwordHash = await hashPassword(newPassword);
  withHash.mustChangePassword = false;
  withHash.passwordChangedAt = new Date();
  await withHash.save();
  // Sign out every other session of this account.
  await SessionModel.deleteMany({ userId: user._id, _id: { $ne: currentSessionId } });
  await audit(user._id, user.role, 'auth.password_changed', String(user._id));
  return toStaffUser(withHash);
}

function staffLinkUrl(token: string): string {
  return `${env().FRONTEND_URL.replace(/\/$/, '')}/staff/reset-password#t=${encodeURIComponent(token)}`;
}

/** Issue a single-use set-password link and email it. Used for new accounts and password resets. */
export async function sendPasswordLink(user: Pick<UserDoc, '_id' | 'name' | 'email'>, purpose: 'staff_account_setup' | 'staff_password_reset') {
  return sendEmail(await buildPasswordLinkEmail(user, purpose));
}

/** Build the set-password email with a fresh link (older links of the same purpose are revoked). */
export async function buildPasswordLinkEmail(user: Pick<UserDoc, '_id' | 'name' | 'email'>, purpose: 'staff_account_setup' | 'staff_password_reset') {
  // Only the newest link of a purpose stays valid.
  await AccessTokenModel.updateMany({ userId: user._id, purpose, revokedAt: null, usedAt: null }, { $set: { revokedAt: new Date() } });
  const token = generateToken(32);
  const ttl = purpose === 'staff_account_setup' ? SETUP_TTL_MS : RESET_TTL_MS;
  await AccessTokenModel.create({ tokenHash: sha256(token), purpose, userId: user._id, expiresAt: new Date(Date.now() + ttl) });
  return { ...renderPasswordLinkEmail(user, purpose, staffLinkUrl(token)), relatedUserId: user._id };
}

/** Pure rendering of the set-password / reset email (no database access). */
export function renderPasswordLinkEmail(user: { name: string; email: string }, purpose: 'staff_account_setup' | 'staff_password_reset', url: string) {
  const setup = purpose === 'staff_account_setup';
  const content = renderEmail({
    preheader: setup ? 'Set up your DATA VIDWAN staff account.' : 'Reset your DATA VIDWAN staff password.',
    heading: setup ? 'Your DATA VIDWAN interviewer account' : 'Reset your password',
    paragraphs: setup
      ? [`Dear ${user.name},`, 'An interviewer account has been created for you on the DATA VIDWAN recruitment system. Use the button below to choose your password and sign in.']
      : [`Dear ${user.name},`, 'We received a request to reset the password of your DATA VIDWAN staff account. Use the button below to choose a new password.'],
    details: [{ label: 'Sign-in email', value: user.email }],
    action: { label: setup ? 'Set your password' : 'Reset password', url },
    footnote: setup
      ? 'This link is valid for 72 hours and can be used once.'
      : 'This link is valid for 1 hour and can be used once. If you did not request a reset, you can ignore this email.',
  });
  return {
    type: setup ? ('staff_account_setup' as const) : ('staff_password_reset' as const),
    to: user.email,
    subject: setup ? 'Set up your DATA VIDWAN interviewer account' : 'Reset your DATA VIDWAN password',
    ...content,
  };
}

/** Forgot password: always the same answer, whether or not the email exists. */
export async function requestPasswordReset(email: string): Promise<void> {
  const user = await UserModel.findOne({ email, isActive: true }).select('+passwordHash');
  if (user) await sendPasswordLink(user, user.passwordHash ? 'staff_password_reset' : 'staff_account_setup');
}

/** Complete an account-setup or password-reset link. The token is single-use. */
export async function resetPassword(token: string, newPassword: string): Promise<void> {
  const now = new Date();
  const record = await AccessTokenModel.findOneAndUpdate(
    {
      tokenHash: sha256(token),
      purpose: { $in: ['staff_account_setup', 'staff_password_reset'] },
      revokedAt: null,
      usedAt: null,
      expiresAt: { $gt: now },
    },
    { $set: { usedAt: now } },
    { returnDocument: 'after' },
  ).lean();
  if (!record?.userId) throw new AppError(400, 'BAD_REQUEST', 'This link has expired or has already been used. Please request a new one.');
  const user = await UserModel.findOne({ _id: record.userId, isActive: true });
  if (!user) throw new AppError(400, 'BAD_REQUEST', 'This link has expired or has already been used. Please request a new one.');
  user.passwordHash = await hashPassword(newPassword);
  user.mustChangePassword = false;
  user.passwordChangedAt = now;
  await user.save();
  await SessionModel.deleteMany({ userId: user._id }); // sign out everywhere
  await audit(user._id, user.role, record.purpose === 'staff_account_setup' ? 'auth.account_setup' : 'auth.password_reset', String(user._id));
}
