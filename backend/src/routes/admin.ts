import { Router } from 'express';
import { z } from 'zod';
import {
  adminApplicationListSchema,
  adminEvaluationListSchema,
  adminRescheduleSchema,
  adminSelectionUpdateSchema,
  adminUpdateApplicationSchema,
  auditListSchema,
  calendarQuerySchema,
  cancelBookingSchema,
  createInterviewerSchema,
  emailLogListSchema,
  interviewListQuerySchema,
  objectIdSchema,
  reassignSchema,
  reportQuerySchema,
  retentionSchema,
  rotationOrderSchema,
  updateEligibilitySchema,
  updateInterviewerSchema,
  updateSettingsSchema,
  type AdminApplicationListQuery,
  type AdminUpdateApplicationInput,
  type InterviewListQuery,
  type ReportQuery,
  type SelectionStatus,
  type UpdateEligibilityInput,
  type UpdateSettingsInput,
} from '@dv/shared';
import { validateBody, validateParams, validateQuery } from '../middleware/validate.js';
import { rateLimit } from '../middleware/rateLimit.js';
import type { UserDoc } from '../models/index.js';
import { requireStaff } from '../services/authService.js';
import { createInterviewer, listInterviewers, sendInterviewerPasswordLink, updateInterviewer } from '../services/interviewerAccountService.js';
import { getAdminDashboard } from '../services/adminDashboardService.js';
import {
  archiveApplication,
  getApplicationDetail,
  listApplications,
  openApplicationResume,
  recoverApplication,
  updateApplication,
} from '../services/adminApplicationService.js';
import { adminReschedule, cancelBooking, getCalendar, reassignBooking, reassignOptions } from '../services/adminBookingService.js';
import { getEligibilityMatrix, setRotationOrder, updateEligibility } from '../services/adminEligibilityService.js';
import {
  applyRetention,
  getAdminSettings,
  listAuditLogs,
  listEmailLogs,
  listEvaluations,
  retryEmail,
  updateAdminSettings,
  updateSelection,
} from '../services/adminMiscService.js';
import { buildReport } from '../services/reportService.js';
import { buildTestEmail, emailConfigStatus, sendEmail, verifySmtp } from '../services/emailService.js';
import { runDailyMaintenance } from '../services/maintenanceService.js';
import { emailSchema } from '@dv/shared';
import { getInterviewDetail, listInterviews, openResume } from '../services/interviewService.js';
import { streamResume } from './interviewer.js';

const idParams = z.object({ id: objectIdSchema });
const appParams = z.object({ id: z.string().regex(/^([a-f0-9]{24}|DV-[0-9A-Z]{8})$/i, 'Invalid application id') });
const bookingParams = z.object({ id: z.string().regex(/^BK-[0-9A-Z]{8}$/, 'Invalid booking id') });
const me = (res: { locals: Record<string, unknown> }) => res.locals.staff as UserDoc;
const p = (res: { locals: Record<string, unknown> }) => (res.locals.params as { id: string }).id;

/** Administrator API. Every route requires an administrator session (checked server-side). */
export function buildAdminRouter(): Router {
  const router = Router();
  router.use('/admin', requireStaff('admin'));

  // Dashboard
  router.get('/admin/dashboard', async (_req, res) => res.json(await getAdminDashboard()));

  // Interviewers
  router.get('/admin/interviewers', async (_req, res) => res.json({ items: await listInterviewers() }));
  router.post('/admin/interviewers', validateBody(createInterviewerSchema), async (_req, res) => {
    res.status(201).json(await createInterviewer(me(res), res.locals.body as { name: string; email: string }));
  });
  router.patch('/admin/interviewers/:id', validateParams(idParams), validateBody(updateInterviewerSchema), async (_req, res) => {
    res.json({ interviewer: await updateInterviewer(me(res), p(res), res.locals.body as { name?: string; isActive?: boolean }) });
  });
  router.post('/admin/interviewers/:id/password-link', validateParams(idParams), async (_req, res) => {
    res.json(await sendInterviewerPasswordLink(me(res), p(res)));
  });

  // Eligibility & rotation
  router.get('/admin/eligibility', async (_req, res) => res.json(await getEligibilityMatrix()));
  router.put('/admin/eligibility', validateBody(updateEligibilitySchema), async (_req, res) => {
    res.json(await updateEligibility(me(res), res.locals.body as UpdateEligibilityInput));
  });
  router.put('/admin/rotation', validateBody(rotationOrderSchema), async (_req, res) => {
    res.json(await setRotationOrder(me(res), (res.locals.body as { order: string[] }).order));
  });

  // Applications
  router.get('/admin/applications', validateQuery(adminApplicationListSchema), async (_req, res) => {
    res.json(await listApplications(res.locals.query as AdminApplicationListQuery));
  });
  router.get('/admin/applications/:id', validateParams(appParams), async (_req, res) => res.json(await getApplicationDetail(p(res))));
  router.patch('/admin/applications/:id', validateParams(appParams), validateBody(adminUpdateApplicationSchema), async (_req, res) => {
    res.json(await updateApplication(me(res), p(res), res.locals.body as AdminUpdateApplicationInput));
  });
  router.post('/admin/applications/:id/archive', validateParams(appParams), async (_req, res) => res.json(await archiveApplication(me(res), p(res))));
  router.post('/admin/applications/:id/recover', validateParams(appParams), async (_req, res) => res.json(await recoverApplication(me(res), p(res))));
  router.get('/admin/applications/:id/resume', validateParams(appParams), async (req, res) => {
    await streamResume(res, await openApplicationResume(p(res)), req.query.download === '1');
  });

  // Bookings
  router.get('/admin/bookings', validateQuery(interviewListQuerySchema), async (_req, res) => {
    res.json(await listInterviews({}, res.locals.query as InterviewListQuery));
  });
  router.get('/admin/bookings/:id', validateParams(bookingParams), async (_req, res) => res.json(await getInterviewDetail(p(res), {})));
  router.get('/admin/bookings/:id/resume', validateParams(bookingParams), async (req, res) => {
    await streamResume(res, await openResume(p(res), {}), req.query.download === '1');
  });
  router.get('/admin/bookings/:id/reassign-options', validateParams(bookingParams), async (_req, res) => res.json({ items: await reassignOptions(p(res)) }));
  router.patch('/admin/bookings/:id/reassign', validateParams(bookingParams), validateBody(reassignSchema), async (_req, res) => {
    const body = res.locals.body as { interviewerId: string; reason?: string };
    res.json(await reassignBooking(me(res), p(res), body.interviewerId, body.reason));
  });
  router.post('/admin/bookings/:id/reschedule', validateParams(bookingParams), validateBody(adminRescheduleSchema), async (_req, res) => {
    const result = await adminReschedule(me(res), p(res), res.locals.body as { date: string; slotId: number; mode?: 'online' | 'offline'; reason?: string });
    res.json({ booking: result.details.booking, emailStatus: result.emailStatus });
  });
  router.post('/admin/bookings/:id/cancel', validateParams(bookingParams), validateBody(cancelBookingSchema), async (_req, res) => {
    res.json(await cancelBooking(me(res), p(res), res.locals.body as { reason: string; allowRebook: boolean }));
  });
  router.get('/admin/calendar', validateQuery(calendarQuerySchema), async (_req, res) => {
    res.json({ days: await getCalendar(res.locals.query as Parameters<typeof getCalendar>[0]) });
  });

  // Evaluations
  router.get('/admin/evaluations', validateQuery(adminEvaluationListSchema), async (_req, res) => {
    res.json(await listEvaluations(res.locals.query as Parameters<typeof listEvaluations>[0]));
  });
  router.patch('/admin/evaluations/:id', validateParams(bookingParams), validateBody(adminSelectionUpdateSchema), async (_req, res) => {
    res.json(await updateSelection(me(res), p(res), (res.locals.body as { selectionStatus: SelectionStatus }).selectionStatus));
  });

  // Email logs
  router.get('/admin/email-logs', validateQuery(emailLogListSchema), async (_req, res) => {
    res.json(await listEmailLogs(res.locals.query as Parameters<typeof listEmailLogs>[0]));
  });
  router.post('/admin/email-logs/:id/retry', validateParams(idParams), rateLimit({ name: 'email-retry', limit: 60, windowSeconds: 600 }), async (_req, res) => {
    res.json(await retryEmail(me(res), p(res)));
  });

  // Email configuration (no secrets are returned)
  router.get('/admin/email/status', (_req, res) => res.json(emailConfigStatus()));
  router.post('/admin/email/verify', rateLimit({ name: 'smtp-verify', limit: 10, windowSeconds: 600 }), async (_req, res) => res.json(await verifySmtp()));
  router.post(
    '/admin/email/test',
    rateLimit({ name: 'smtp-test', limit: 5, windowSeconds: 600 }),
    validateBody(z.object({ to: emailSchema.optional() })),
    async (_req, res) => {
      const admin = me(res);
      const to = (res.locals.body as { to?: string }).to ?? admin.email;
      const result = await sendEmail(buildTestEmail(to, admin.name));
      res.json({ ...result, to });
    },
  );
  router.post('/admin/maintenance/daily', rateLimit({ name: 'maintenance', limit: 5, windowSeconds: 600 }), async (_req, res) => {
    res.json(await runDailyMaintenance());
  });

  // Reports
  router.get('/admin/reports/export', validateQuery(reportQuerySchema), rateLimit({ name: 'report-export', limit: 30, windowSeconds: 600 }), async (_req, res) => {
    const report = await buildReport(me(res), res.locals.query as ReportQuery);
    res.setHeader('Content-Type', report.contentType);
    res.setHeader('Content-Disposition', `attachment; filename="${report.filename}"`);
    res.setHeader('X-Row-Count', String(report.rows));
    res.send(report.body);
  });

  // Settings, audit, retention
  router.get('/admin/settings', async (_req, res) => res.json(await getAdminSettings()));
  router.patch('/admin/settings', validateBody(updateSettingsSchema), async (_req, res) => {
    res.json(await updateAdminSettings(me(res), res.locals.body as UpdateSettingsInput));
  });
  router.get('/admin/audit-logs', validateQuery(auditListSchema), async (_req, res) => {
    res.json(await listAuditLogs(res.locals.query as Parameters<typeof listAuditLogs>[0]));
  });
  router.post('/admin/maintenance/retention', validateBody(retentionSchema), async (_req, res) => {
    res.json(await applyRetention(me(res), (res.locals.body as { dryRun: boolean }).dryRun));
  });

  return router;
}
