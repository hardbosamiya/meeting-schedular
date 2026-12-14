import { Router, type Response } from 'express';
import { z } from 'zod';
import { evaluationSchema, interviewListQuerySchema, meetingLinkSchema, type EvaluationInput, type InterviewListQuery } from '@dv/shared';
import { validateBody, validateParams, validateQuery } from '../middleware/validate.js';
import type { UserDoc } from '../models/index.js';
import { requireStaff } from '../services/authService.js';
import {
  getInterviewDetail,
  getInterviewerDashboard,
  listInterviews,
  openResume,
  saveEvaluation,
  scopeFor,
  setMeetingLink,
} from '../services/interviewService.js';
import { logger } from '../utils/logger.js';

const bookingParams = z.object({ id: z.string().regex(/^BK-[0-9A-Z]{8}$/, 'Invalid booking id') });

/** Stream a resume PDF with headers that stop it being cached, sniffed or run as active content. */
export async function streamResume(res: Response, file: Awaited<ReturnType<typeof openResume>>, download: boolean) {
  const safeName = file.filename.replace(/["\\\r\n]/g, '');
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Length', String(file.size));
  res.setHeader('Content-Disposition', `${download ? 'attachment' : 'inline'}; filename="${safeName}"; filename*=UTF-8''${encodeURIComponent(safeName)}`);
  res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
  res.setHeader('Cache-Control', 'private, no-store');
  await new Promise<void>((resolve, reject) => {
    file.stream.on('error', (err) => {
      logger.error('resume_stream_failed', { name: err.name });
      if (!res.headersSent) res.status(404);
      res.end();
      reject(err);
    });
    file.stream.on('end', () => resolve());
    file.stream.pipe(res);
  }).catch(() => undefined);
}

/**
 * Interviewer API. Routes are reachable by interviewers (their own bookings only).
 * Administrators use the equivalent /api/admin routes.
 */
export function buildInterviewerRouter(): Router {
  const router = Router();
  router.use('/interviewer', requireStaff('interviewer'));

  router.get('/interviewer/dashboard', async (_req, res) => {
    res.json(await getInterviewerDashboard(res.locals.staff as UserDoc));
  });

  router.get('/interviewer/interviews', validateQuery(interviewListQuerySchema), async (_req, res) => {
    const user = res.locals.staff as UserDoc;
    res.json(await listInterviews(scopeFor(user), res.locals.query as InterviewListQuery));
  });

  router.get('/interviewer/interviews/:id', validateParams(bookingParams), async (_req, res) => {
    const user = res.locals.staff as UserDoc;
    res.json(await getInterviewDetail((res.locals.params as { id: string }).id, scopeFor(user)));
  });

  router.patch('/interviewer/interviews/:id/meeting-link', validateParams(bookingParams), validateBody(meetingLinkSchema), async (_req, res) => {
    const user = res.locals.staff as UserDoc;
    const { id } = res.locals.params as { id: string };
    res.json(await setMeetingLink(user, id, (res.locals.body as { meetingLink: string }).meetingLink));
  });

  /** POST creates and PATCH updates the evaluation; both are accepted and behave as "save". */
  for (const method of ['post', 'patch'] as const) {
    router[method]('/interviewer/interviews/:id/evaluation', validateParams(bookingParams), validateBody(evaluationSchema), async (_req, res) => {
      const user = res.locals.staff as UserDoc;
      const { id } = res.locals.params as { id: string };
      res.json(await saveEvaluation(user, id, res.locals.body as EvaluationInput));
    });
  }

  /** GET /api/interviewer/resumes/:id?download=1 — the candidate resume of one of my interviews. */
  router.get('/interviewer/resumes/:id', validateParams(bookingParams), async (req, res) => {
    const user = res.locals.staff as UserDoc;
    const file = await openResume((res.locals.params as { id: string }).id, scopeFor(user));
    await streamResume(res, file, req.query.download === '1');
  });

  return router;
}
