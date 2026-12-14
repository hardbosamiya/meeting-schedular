import { Router } from 'express';
import type { Types } from 'mongoose';
import { changePasswordSchema, forgotPasswordSchema, loginSchema, resetPasswordSchema } from '@dv/shared';
import { rateLimit } from '../middleware/rateLimit.js';
import { validateBody } from '../middleware/validate.js';
import { AppError } from '../utils/errors.js';
import type { UserDoc } from '../models/index.js';
import {
  STAFF_COOKIE,
  changePassword,
  login,
  logout,
  requestPasswordReset,
  resetPassword,
  toStaffUser,
} from '../services/authService.js';

const GENERIC_RESET_MESSAGE = 'If an active staff account uses this email, we have sent it a password reset link.';

export function buildAuthRouter(): Router {
  const router = Router();

  /** POST /api/auth/login — limited per IP and per email (the same answer whether or not the account exists). */
  router.post(
    '/auth/login',
    rateLimit({ name: 'login-ip', limit: 30, windowSeconds: 900 }),
    rateLimit({ name: 'login-email', limit: 8, windowSeconds: 900, perIp: false, keyFrom: (req) => String(req.body?.email ?? '').trim().toLowerCase() }),
    validateBody(loginSchema),
    async (_req, res) => {
      const { email, password } = res.locals.body as { email: string; password: string };
      res.json({ user: await login(email, password, res) });
    },
  );

  router.post('/auth/logout', async (req, res) => {
    await logout(req.cookies?.[STAFF_COOKIE], res);
    res.status(204).end();
  });

  /** GET /api/auth/me — the signed-in staff member (also while a password change is required). */
  router.get('/auth/me', (_req, res) => {
    const user = res.locals.staff as UserDoc | undefined;
    if (!user) throw new AppError(401, 'UNAUTHENTICATED', 'Please sign in to continue.');
    res.json({ user: toStaffUser(user) });
  });

  router.post(
    '/auth/change-password',
    rateLimit({ name: 'change-password', limit: 10, windowSeconds: 900 }),
    validateBody(changePasswordSchema),
    async (_req, res) => {
      const user = res.locals.staff as UserDoc | undefined;
      if (!user) throw new AppError(401, 'UNAUTHENTICATED', 'Please sign in to continue.');
      const { currentPassword, newPassword } = res.locals.body as { currentPassword: string; newPassword: string };
      res.json({ user: await changePassword(user, currentPassword, newPassword, res.locals.sessionId as Types.ObjectId) });
    },
  );

  router.post(
    '/auth/forgot-password',
    rateLimit({ name: 'forgot-ip', limit: 5, windowSeconds: 900 }),
    rateLimit({ name: 'forgot-email', limit: 3, windowSeconds: 3600, perIp: false, keyFrom: (req) => String(req.body?.email ?? '').trim().toLowerCase() }),
    validateBody(forgotPasswordSchema),
    async (_req, res) => {
      await requestPasswordReset((res.locals.body as { email: string }).email);
      res.json({ message: GENERIC_RESET_MESSAGE });
    },
  );

  /** POST /api/auth/reset-password — completes both account-setup and password-reset links. */
  router.post(
    '/auth/reset-password',
    rateLimit({ name: 'reset-password', limit: 10, windowSeconds: 900 }),
    validateBody(resetPasswordSchema),
    async (_req, res) => {
      const { token, newPassword } = res.locals.body as { token: string; newPassword: string };
      await resetPassword(token, newPassword);
      res.json({ message: 'Your password has been set. You can now sign in.' });
    },
  );

  return router;
}
