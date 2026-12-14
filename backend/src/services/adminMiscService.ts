import { Types, type PipelineStage } from 'mongoose';
import {
  AI_IN_MY_FIELD_DOMAIN,
  OTHER_FIELD_SLUG,
  type AdminEvaluationRow,
  type AdminSettings,
  type AuditRow,
  type EmailLogRow,
  type Paginated,
  type RetentionReport,
  type SelectionStatus,
  type UpdateSettingsInput,
} from '@dv/shared';
import {
  AiFieldModel,
  ApplicationModel,
  AuditLogModel,
  DomainModel,
  EmailLogModel,
  InterviewBookingModel,
  InterviewEvaluationModel,
  SystemSettingsModel,
  UserModel,
  type UserDoc,
} from '../models/index.js';
import { AppError } from '../utils/errors.js';
import { deliver, type OutgoingEmail } from './emailService.js';
import { issueCandidateToken } from './candidateAccessService.js';
import { emailData } from './bookingService.js';
import { getOfficeSettings } from './availabilityService.js';
import { loadSelections, selectionNames } from './applicationService.js';
import { buildPasswordLinkEmail } from './authService.js';
import { buildCancellationEmail } from './adminBookingService.js';
import { cleanupStaleUploads, deleteResumeFile } from './resumeStorageService.js';
import { applicationAcknowledgmentEmail, bookingRecoveryEmail, candidateBookingUrl } from '../templates/candidateEmails.js';
import { bookingConfirmationEmail, meetingLinkEmail, rescheduleConfirmationEmail } from '../templates/bookingEmails.js';

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const page = <T>(items: T[], p: number, size: number, total: number): Paginated<T> => ({ items, page: p, pageSize: size, total });

// ---------------------------------------------------------------- Evaluations

export async function listEvaluations(q: {
  selectionStatus?: SelectionStatus;
  attendance?: 'present' | 'absent';
  interviewerId?: string;
  domain?: string;
  q?: string;
  page: number;
  pageSize: number;
}): Promise<Paginated<AdminEvaluationRow>> {
  const match: Record<string, unknown> = {};
  if (q.selectionStatus) match.selectionStatus = q.selectionStatus;
  if (q.attendance) match.attendance = q.attendance;
  if (q.interviewerId) match.interviewerId = new Types.ObjectId(q.interviewerId);
  const appMatch: Record<string, unknown> = {};
  if (q.domain) {
    if (q.domain === AI_IN_MY_FIELD_DOMAIN.slug) appMatch['app.applicationType'] = 'ai_in_my_field';
    else appMatch['app.selectedDomainIds'] = (await DomainModel.findOne({ slug: q.domain }).select({ _id: 1 }).lean())?._id ?? new Types.ObjectId();
  }
  if (q.q) {
    const rx = new RegExp(escapeRegex(q.q), 'i');
    appMatch.$or = [{ 'app.fullName': rx }, { 'app.email': rx }, { 'app.applicationId': rx }];
  }
  const pipeline: PipelineStage[] = [
    { $match: match },
    { $lookup: { from: 'applications', localField: 'applicationId', foreignField: '_id', as: 'app' } },
    { $unwind: '$app' },
    { $lookup: { from: 'interview_bookings', localField: 'bookingId', foreignField: '_id', as: 'bk', pipeline: [{ $project: { bookingId: 1, interviewDate: 1 } }] } },
    { $unwind: '$bk' },
    { $lookup: { from: 'users', localField: 'interviewerId', foreignField: '_id', as: 'iv', pipeline: [{ $project: { name: 1 } }] } },
    { $match: appMatch },
    { $sort: { 'bk.interviewDate': -1, updatedAt: -1 } },
    { $facet: { items: [{ $skip: (q.page - 1) * q.pageSize }, { $limit: q.pageSize }], total: [{ $count: 'n' }] } },
  ];
  const [res] = await InterviewEvaluationModel.aggregate(pipeline);
  const [domains, fields] = await Promise.all([DomainModel.find().select({ name: 1 }).lean(), AiFieldModel.find().select({ name: 1, slug: 1 }).lean()]);
  const dn = new Map(domains.map((d) => [String(d._id), d.name]));
  const fn = new Map(fields.map((f) => [String(f._id), f]));
  const items: AdminEvaluationRow[] = (res?.items ?? []).map((r: Record<string, any>) => ({
    bookingId: r.bk.bookingId,
    applicationId: r.app.applicationId,
    candidateName: r.app.fullName,
    email: r.app.email,
    selections:
      r.app.applicationType === 'internship_domain'
        ? r.app.selectedDomainIds.map((id: unknown) => dn.get(String(id)) ?? '?')
        : r.app.selectedFieldIds.map((id: unknown) => {
            const f = fn.get(String(id));
            return f?.slug === OTHER_FIELD_SLUG && r.app.customField ? `Other (${r.app.customField})` : (f?.name ?? '?');
          }),
    interviewDate: r.bk.interviewDate,
    interviewerName: r.iv?.[0]?.name ?? 'Unknown',
    attendance: r.attendance,
    marks: r.marks ?? null,
    feedback: r.feedback ?? null,
    selectionStatus: r.selectionStatus,
    updatedAt: new Date(r.updatedAt).toISOString(),
  }));
  return page(items, q.page, q.pageSize, res?.total?.[0]?.n ?? 0);
}

/** Administrators manage the final selection decision. Absent candidates cannot be selected. Internal only. */
export async function updateSelection(admin: UserDoc, bookingId: string, selectionStatus: SelectionStatus) {
  const booking = await InterviewBookingModel.findOne({ bookingId }).select({ _id: 1 }).lean();
  const evaluation = booking ? await InterviewEvaluationModel.findOne({ bookingId: booking._id }) : null;
  if (!evaluation) throw new AppError(404, 'NOT_FOUND', 'No evaluation has been recorded for this interview yet.');
  if (evaluation.attendance === 'absent' && (selectionStatus === 'selected' || selectionStatus === 'on_hold')) {
    throw new AppError(400, 'BAD_REQUEST', 'An absent candidate can only be Pending or Rejected.');
  }
  const from = evaluation.selectionStatus;
  evaluation.selectionStatus = selectionStatus;
  evaluation.updatedBy = admin._id;
  await evaluation.save();
  await AuditLogModel.create({ actorId: admin._id, actorRole: 'admin', action: 'evaluation.selection_changed', entityType: 'interview_booking', entityId: bookingId, sanitizedChangeSummary: { from, to: selectionStatus } });
  return { selectionStatus };
}

// ---------------------------------------------------------------- Email logs

export const RETRYABLE_TYPES = new Set([
  'application_acknowledgment', 'booking_recovery', 'booking_confirmation', 'reschedule_confirmation',
  'meeting_link', 'cancellation', 'staff_account_setup', 'staff_password_reset',
]);

export async function listEmailLogs(q: { status?: string; type?: string; q?: string; page: number; pageSize: number }): Promise<Paginated<EmailLogRow>> {
  const filter: Record<string, unknown> = {};
  if (q.status) filter.status = q.status;
  if (q.type) filter.emailType = q.type;
  if (q.q) filter.recipient = new RegExp(escapeRegex(q.q), 'i');
  const [rows, total] = await Promise.all([
    EmailLogModel.find(filter).sort({ createdAt: -1 }).skip((q.page - 1) * q.pageSize).limit(q.pageSize).lean(),
    EmailLogModel.countDocuments(filter),
  ]);
  return page(
    rows.map((r) => ({
      id: String(r._id),
      recipient: r.recipient,
      emailType: r.emailType,
      subject: r.subject,
      status: r.status,
      attempts: r.attempts,
      failureReason: r.failureReason ?? null,
      sentAt: r.sentAt ? r.sentAt.toISOString() : null,
      createdAt: new Date(r.createdAt).toISOString(),
      retryable: r.status !== 'sent' && RETRYABLE_TYPES.has(r.emailType),
    })),
    q.page,
    q.pageSize,
    total,
  );
}

/**
 * Rebuild an email from the current state of its application/booking/user (with a fresh
 * secure link where the email contains one) and send it again on the same log entry.
 */
export async function retryEmail(admin: UserDoc | null, logId: string) {
  const log = await EmailLogModel.findById(logId);
  if (!log) throw new AppError(404, 'NOT_FOUND', 'Email log not found.');
  if (log.status === 'sent') throw new AppError(409, 'CONFLICT', 'This email has already been sent.');

  let email: OutgoingEmail | null = null;
  const app = log.relatedApplicationId ? await ApplicationModel.findById(log.relatedApplicationId) : null;
  const booking = log.relatedBookingId ? await InterviewBookingModel.findById(log.relatedBookingId).lean() : null;
  const office = await getOfficeSettings();
  const appActive = Boolean(app?.isActive && !app.anonymizedAt);

  switch (log.emailType) {
    case 'application_acknowledgment':
    case 'booking_recovery':
      if (appActive && app) {
        const url = candidateBookingUrl((await issueCandidateToken(app._id)).token);
        const sel = selectionNames(await loadSelections(app), app.customField);
        const content =
          log.emailType === 'application_acknowledgment'
            ? applicationAcknowledgmentEmail({ fullName: app.fullName, applicationId: app.applicationId, selectionLabel: app.applicationType === 'internship_domain' ? 'Internship domains' : 'Fields', selections: sel, bookingUrl: url })
            : bookingRecoveryEmail({ fullName: app.fullName, applicationId: app.applicationId, bookingUrl: url });
        email = { type: log.emailType, to: app.email, ...content, relatedApplicationId: app._id };
      }
      break;
    case 'booking_confirmation':
      if (appActive && app && booking?.isActive) {
        email = { type: 'booking_confirmation', to: app.email, ...bookingConfirmationEmail(await emailData(app, booking, office)), relatedApplicationId: app._id, relatedBookingId: booking._id };
      }
      break;
    case 'reschedule_confirmation': {
      const prev = booking?.previousBookingHistory.filter((h) => h.change === 'rescheduled').at(-1);
      if (appActive && app && booking?.isActive && prev) {
        email = {
          type: 'reschedule_confirmation',
          to: app.email,
          ...rescheduleConfirmationEmail({ ...(await emailData(app, booking, office)), previousDate: prev.interviewDate, previousSlotId: prev.slotId }),
          relatedApplicationId: app._id,
          relatedBookingId: booking._id,
        };
      }
      break;
    }
    case 'meeting_link':
      if (appActive && app && booking?.isActive && booking.meetingLink) {
        email = {
          type: 'meeting_link',
          to: app.email,
          ...meetingLinkEmail({ fullName: app.fullName, interviewDate: booking.interviewDate, slotId: booking.slotId, meetingLink: booking.meetingLink, updated: false, manageUrl: candidateBookingUrl((await issueCandidateToken(app._id)).token) }),
          relatedApplicationId: app._id,
          relatedBookingId: booking._id,
        };
      }
      break;
    case 'cancellation':
      if (app && !app.anonymizedAt && booking && booking.bookingStatus === 'cancelled') {
        email = await buildCancellationEmail(app, booking, booking.cancellationReason ?? 'Administrative reasons', app.status === 'pending_interview_booking');
      }
      break;
    case 'staff_account_setup':
    case 'staff_password_reset': {
      const user = log.relatedUserId ? await UserModel.findOne({ _id: log.relatedUserId, isActive: true }) : null;
      if (user) email = await buildPasswordLinkEmail(user, log.emailType);
      break;
    }
    default:
      break;
  }
  if (!email) throw new AppError(409, 'CONFLICT', 'This email can no longer be resent because the related record has changed or been removed.');

  if (email.to !== log.recipient || email.subject !== log.subject) {
    log.recipient = email.to;
    log.subject = email.subject;
    await log.save();
  }
  const result = await deliver(String(log._id), email);
  await AuditLogModel.create({
    actorId: admin?._id ?? null,
    actorRole: admin ? 'admin' : 'system',
    action: admin ? 'email.retried' : 'email.auto_retried',
    entityType: 'email_log',
    entityId: String(log._id),
    sanitizedChangeSummary: { type: log.emailType, result: result.status },
  });
  return result;
}

// ---------------------------------------------------------------- Settings

export async function getAdminSettings(): Promise<AdminSettings> {
  const s = await SystemSettingsModel.findOne({ key: 'global' }).lean();
  if (!s) throw new AppError(503, 'SERVICE_UNAVAILABLE', 'Settings are missing; run npm run db:setup.');
  return {
    companyName: s.companyName ?? 'DATA VIDWAN',
    companyEmail: s.companyEmail ?? null,
    companyPhone: s.companyPhone ?? null,
    officeAddress: s.officeAddress ?? null,
    officeMapUrl: s.officeMapUrl ?? null,
    about: { heading: s.about?.heading ?? '', body: s.about?.body ?? '', isPlaceholder: s.about?.isPlaceholder ?? true },
    faqs: (s.faqs ?? []).map((f) => ({ question: f.question, answer: f.answer })),
    privacyPolicy: s.privacyPolicy ?? '',
    termsAndConditions: s.termsAndConditions ?? '',
    dataRetentionMonths: s.dataRetentionMonths ?? 12,
    emailNotes: (s.emailNotes ?? {}) as AdminSettings['emailNotes'],
    updatedAt: s.updatedAt ? new Date(s.updatedAt).toISOString() : null,
  };
}

export async function updateAdminSettings(admin: UserDoc, input: UpdateSettingsInput): Promise<AdminSettings> {
  const set: Record<string, unknown> = { updatedBy: admin._id };
  const blankToNull = (v: string | null | undefined) => (v === undefined ? undefined : v && v.trim() ? v.trim() : null);
  for (const key of ['companyName', 'about', 'faqs', 'privacyPolicy', 'termsAndConditions', 'dataRetentionMonths', 'emailNotes'] as const) {
    if (input[key] !== undefined) set[key] = input[key];
  }
  for (const key of ['companyEmail', 'companyPhone', 'officeAddress', 'officeMapUrl'] as const) {
    const v = blankToNull(input[key] as string | null | undefined);
    if (v !== undefined) set[key] = v;
  }
  await SystemSettingsModel.updateOne({ key: 'global' }, { $set: set });
  await AuditLogModel.create({ actorId: admin._id, actorRole: 'admin', action: 'settings.updated', entityType: 'settings', entityId: 'global', sanitizedChangeSummary: { fields: Object.keys(set).filter((k) => k !== 'updatedBy') } });
  return getAdminSettings();
}

// ---------------------------------------------------------------- Audit

export async function listAuditLogs(q: { action?: string; entityType?: string; page: number; pageSize: number }): Promise<Paginated<AuditRow>> {
  const filter: Record<string, unknown> = {};
  if (q.action) filter.action = new RegExp(`^${escapeRegex(q.action)}`, 'i');
  if (q.entityType) filter.entityType = q.entityType;
  const [rows, total] = await Promise.all([
    AuditLogModel.find(filter).sort({ createdAt: -1 }).skip((q.page - 1) * q.pageSize).limit(q.pageSize).lean(),
    AuditLogModel.countDocuments(filter),
  ]);
  const users = await UserModel.find({ _id: { $in: rows.map((r) => r.actorId).filter(Boolean) } }).select({ name: 1 }).lean();
  return page(
    rows.map((r) => ({
      id: String(r._id),
      createdAt: new Date(r.createdAt).toISOString(),
      actorRole: r.actorRole,
      actorName: users.find((u) => String(u._id) === String(r.actorId))?.name ?? null,
      action: r.action,
      entityType: r.entityType,
      entityId: r.entityId ?? null,
      summary: r.sanitizedChangeSummary ?? null,
    })),
    q.page,
    q.pageSize,
    total,
  );
}

// ---------------------------------------------------------------- Data retention

/**
 * Remove personal data of finished applications older than the retention period:
 * archived, cancelled, closed or completed applications whose last change is before the cutoff
 * and that have no upcoming interview. Resumes are deleted; name, contact details and free text
 * are replaced; interview feedback text is removed. Anonymous counts and marks are kept for statistics.
 */
export async function applyRetention(admin: UserDoc, dryRun: boolean, now = new Date()): Promise<RetentionReport> {
  const settings = await SystemSettingsModel.findOne({ key: 'global' }).select({ dataRetentionMonths: 1 }).lean();
  const months = settings?.dataRetentionMonths ?? 12;
  const cutoff = new Date(now);
  cutoff.setMonth(cutoff.getMonth() - months);

  const candidates = await ApplicationModel.find({
    anonymizedAt: null,
    updatedAt: { $lt: cutoff },
    status: { $in: ['archived', 'cancelled', 'closed', 'interview_completed'] },
  })
    .select({ _id: 1, resumeFileId: 1 })
    .lean();
  const withUpcoming = new Set(
    (await InterviewBookingModel.find({ applicationId: { $in: candidates.map((c) => c._id) }, bookingStatus: 'confirmed', startTime: { $gt: now } }).distinct('applicationId')).map(String),
  );
  const targets = candidates.filter((c) => !withUpcoming.has(String(c._id)));

  if (!dryRun) {
    for (const t of targets) {
      await deleteResumeFile(t.resumeFileId);
      const id = String(t._id);
      await ApplicationModel.updateOne(
        { _id: t._id },
        {
          $set: {
            fullName: 'Deleted candidate',
            email: `deleted-${id}@invalid`,
            normalizedEmail: `deleted-${id}@invalid`,
            phone: 'deleted',
            normalizedPhone: `deleted-${id}`,
            additionalInformation: null,
            customField: null,
            resumeFilename: 'deleted.pdf',
            isActive: false,
            anonymizedAt: now,
          },
        },
      );
      await InterviewEvaluationModel.updateMany({ applicationId: t._id }, { $set: { feedback: null } });
      await EmailLogModel.updateMany({ relatedApplicationId: t._id }, { $set: { recipient: 'deleted@invalid' } });
    }
    await cleanupStaleUploads(now.getTime(), 200);
    await AuditLogModel.create({ actorId: admin._id, actorRole: 'admin', action: 'retention.applied', entityType: 'application', entityId: null, sanitizedChangeSummary: { count: targets.length, months } });
  }
  return { dryRun, cutoff: cutoff.toISOString(), applications: targets.length, resumesDeleted: dryRun ? 0 : targets.length };
}
