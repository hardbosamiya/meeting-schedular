import express, { Router } from 'express';
import {
  RESUME_MAX_BYTES,
  createApplicationSchema,
  recoverApplicationSchema,
  type CreateApplicationInput,
  type RecoverApplicationInput,
  type ResumeUploadResponse,
} from '@dv/shared';
import { rateLimit } from '../middleware/rateLimit.js';
import { validateBody } from '../middleware/validate.js';
import { AppError } from '../utils/errors.js';
import { cleanupStaleUploads, storeResume } from '../services/resumeStorageService.js';
import { createApplication, requestApplicationRecovery } from '../services/applicationService.js';
import { setCandidateCookie } from '../services/candidateAccessService.js';
import { logger } from '../utils/logger.js';

export function buildApplicationRouter(): Router {
  const router = Router();

  /**
   * POST /api/uploads/resume
   * Body: the raw PDF bytes (Content-Type: application/pdf), at most 4 MB.
   * Header X-Upload-Filename: URI-encoded original filename.
   * Raw bytes (not multipart or Base64) keep the request inside Vercel's 4.5 MB body limit.
   */
  router.post(
    '/uploads/resume',
    rateLimit({ name: 'resume-upload', limit: 15, windowSeconds: 600 }),
    express.raw({ type: () => true, limit: RESUME_MAX_BYTES }),
    async (req, res) => {
      // Opportunistic, bounded clean-up of abandoned uploads (no background jobs on serverless).
      await cleanupStaleUploads().catch(() => logger.warn('upload_cleanup_failed'));
      if (!Buffer.isBuffer(req.body)) throw new AppError(400, 'BAD_REQUEST', 'Please choose a PDF file to upload.');
      const stored = await storeResume(req.body, req.get('x-upload-filename'), req.get('content-type'));
      const body: ResumeUploadResponse = stored;
      res.status(201).json(body);
    },
  );

  /** POST /api/applications — create an application (see API_DOCUMENTATION.md). */
  router.post(
    '/applications',
    rateLimit({ name: 'application-submit', limit: 10, windowSeconds: 600 }),
    validateBody(createApplicationSchema),
    async (_req, res) => {
      const result = await createApplication(res.locals.body as CreateApplicationInput);
      setCandidateCookie(res, result.candidateToken.token, result.candidateToken.expiresAt);
      res.status(result.replayed ? 200 : 201).json(result.response);
    },
  );

  /** POST /api/applications/recover — always answers the same way, whether or not an application exists. */
  router.post(
    '/applications/recover',
    rateLimit({ name: 'recover-ip', limit: 5, windowSeconds: 900 }),
    rateLimit({
      name: 'recover-identity',
      limit: 3,
      windowSeconds: 3600,
      perIp: false,
      keyFrom: (req) => `${String(req.body?.email ?? '').toLowerCase()}|${String(req.body?.phone ?? '')}`,
    }),
    validateBody(recoverApplicationSchema),
    async (_req, res) => {
      await requestApplicationRecovery(res.locals.body as RecoverApplicationInput);
      res.json({
        message: 'If an active application matches these details, we have sent a secure link to its registered email address.',
      });
    },
  );

  return router;
}
