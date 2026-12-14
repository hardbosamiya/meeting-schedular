import { Router } from 'express';
import {
  candidateSessionSchema,
  confirmBookingSchema,
  rescheduleBookingSchema,
  type ConfirmBookingInput,
  type RescheduleBookingInput,
} from '@dv/shared';
import { rateLimit } from '../middleware/rateLimit.js';
import { validateBody } from '../middleware/validate.js';
import { AppError } from '../utils/errors.js';
import type { ApplicationDoc } from '../models/index.js';
import { InterviewBookingModel } from '../models/index.js';
import { requireCandidate, resolveCandidateToken, setCandidateCookie } from '../services/candidateAccessService.js';
import { getCandidateAvailability } from '../services/availabilityService.js';
import { buildCandidateDetails, confirmBooking, rescheduleBooking } from '../services/bookingService.js';
import { runIdempotent } from '../services/idempotencyService.js';

/**
 * Candidate booking API. Every route except /booking/session requires the HttpOnly
 * candidate cookie. Responses never include marks, feedback, selection decisions,
 * interviewer identities or other candidates' information.
 */
export function buildBookingRouter(): Router {
  const router = Router();

  /** POST /api/booking/session — exchange the emailed link token (from the URL fragment) for the HttpOnly cookie. */
  router.post(
    '/booking/session',
    rateLimit({ name: 'booking-session', limit: 20, windowSeconds: 600 }),
    validateBody(candidateSessionSchema),
    async (_req, res) => {
      const { token } = res.locals.body as { token: string };
      const resolved = await resolveCandidateToken(token);
      if (!resolved) {
        throw new AppError(401, 'UNAUTHENTICATED', 'This link has expired or is no longer valid. Please request a new link.');
      }
      setCandidateCookie(res, token, resolved.expiresAt);
      res.json(await buildCandidateDetails(resolved.application));
    },
  );

  router.use('/booking', rateLimit({ name: 'booking-api', limit: 120, windowSeconds: 60 }));

  /** GET /api/booking/details */
  router.get('/booking/details', requireCandidate, async (_req, res) => {
    res.json(await buildCandidateDetails(res.locals.application as ApplicationDoc));
  });

  /** GET /api/booking/availability — candidate-specific seats for the 7-day window. */
  router.get('/booking/availability', requireCandidate, async (_req, res) => {
    const app = res.locals.application as ApplicationDoc;
    const current = await InterviewBookingModel.findOne({ applicationId: app._id, isActive: true })
      .select({ interviewDate: 1, slotId: 1 })
      .lean();
    res.json(await getCandidateAvailability(app, current ? { current: { interviewDate: current.interviewDate, slotId: current.slotId } } : {}));
  });

  /** POST /api/booking/confirm — Idempotency-Key header recommended. */
  router.post(
    '/booking/confirm',
    requireCandidate,
    rateLimit({ name: 'booking-confirm', limit: 20, windowSeconds: 600 }),
    validateBody(confirmBookingSchema),
    async (req, res) => {
      const app = res.locals.application as ApplicationDoc;
      await runIdempotent(req, res, `booking-confirm:${String(app._id)}`, async () => {
        const result = await confirmBooking(app, res.locals.body as ConfirmBookingInput);
        return { status: 201, body: { ...result.details, confirmationEmail: result.emailStatus } };
      });
    },
  );

  /** POST /api/booking/reschedule — candidates may reschedule once. */
  router.post(
    '/booking/reschedule',
    requireCandidate,
    rateLimit({ name: 'booking-reschedule', limit: 10, windowSeconds: 600 }),
    validateBody(rescheduleBookingSchema),
    async (req, res) => {
      const app = res.locals.application as ApplicationDoc;
      await runIdempotent(req, res, `booking-reschedule:${String(app._id)}`, async () => {
        const result = await rescheduleBooking(app, res.locals.body as RescheduleBookingInput, { role: 'candidate' });
        return { status: 200, body: { ...result.details, confirmationEmail: result.emailStatus } };
      });
    },
  );

  return router;
}
