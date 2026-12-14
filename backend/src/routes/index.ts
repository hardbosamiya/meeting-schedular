import { Router } from 'express';
import mongoose from 'mongoose';
import { issueCsrfToken } from '../middleware/security.js';
import { rateLimit } from '../middleware/rateLimit.js';
import { buildApplicationRouter } from './applications.js';
import { buildBookingRouter } from './booking.js';
import { buildAuthRouter } from './auth.js';
import { buildInterviewerRouter } from './interviewer.js';
import { buildAdminRouter } from './admin.js';
import { getLegalDocument, getPublicSettings, listPublicDomains, listPublicFields } from '../services/publicService.js';

/**
 * API routes. Phase 2 provides health, CSRF and the public read endpoints; later
 * phases mount applications, booking, auth, interviewer and admin routers here.
 */
export function buildApiRouter(): Router {
  const api = Router();

  api.get('/health', async (_req, res) => {
    const db = mongoose.connection.db;
    const started = Date.now();
    await db!.admin().ping();
    res.json({ status: 'ok', database: 'ok', latencyMs: Date.now() - started });
  });

  api.get('/csrf', issueCsrfToken);

  const publicRead = rateLimit({ name: 'public-read', limit: 300, windowSeconds: 60 });

  api.get('/public/domains', publicRead, async (_req, res) => {
    res.json({ items: await listPublicDomains() });
  });

  api.get('/public/fields', publicRead, async (_req, res) => {
    res.json({ items: await listPublicFields() });
  });

  api.get('/public/settings', publicRead, async (_req, res) => {
    res.json(await getPublicSettings());
  });

  api.get('/public/legal/:kind', publicRead, async (req, res) => {
    const kind = req.params.kind === 'terms' ? 'terms' : req.params.kind === 'privacy' ? 'privacy' : null;
    if (!kind) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Not found.' } });
      return;
    }
    res.json(await getLegalDocument(kind));
  });

  api.use(buildApplicationRouter());
  api.use(buildBookingRouter());
  api.use(buildAuthRouter());
  api.use(buildInterviewerRouter());
  api.use(buildAdminRouter());

  return api;
}
