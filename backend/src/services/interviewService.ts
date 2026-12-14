import { Types, type PipelineStage } from 'mongoose';
import {
  AI_IN_MY_FIELD_DOMAIN,
  OTHER_FIELD_SLUG,
  getSlot,
  istDateString,
  type EvaluationInput,
  type InterviewDetail,
  type InterviewListItem,
  type InterviewListQuery,
  type InterviewerDashboard,
  type Paginated,
} from '@dv/shared';
import {
  AiFieldModel,
  ApplicationModel,
  AuditLogModel,
  DomainModel,
  InterviewBookingModel,
  InterviewEvaluationModel,
  UserModel,
  type UserDoc,
} from '../models/index.js';
import { AppError } from '../utils/errors.js';
import { runTransaction } from './transactionService.js';
import { sendEmail } from './emailService.js';
import { openResumeDownloadStream, resumeFileLength } from './resumeStorageService.js';
import { issueCandidateToken } from './candidateAccessService.js';
import { candidateBookingUrl } from '../templates/candidateEmails.js';
import { meetingLinkEmail } from '../templates/bookingEmails.js';

/**
 * Interview data for staff. Every query is scoped: an interviewer only ever reaches
 * bookings assigned to them (object-level authorisation); administrators pass no scope.
 */

export interface StaffScope {
  /** Restrict to this interviewer's bookings. Omitted for administrators. */
  interviewerId?: Types.ObjectId;
}

export function scopeFor(user: UserDoc): StaffScope {
  return user.role === 'admin' ? {} : { interviewerId: user._id };
}

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

interface Catalog {
  domains: Map<string, string>;
  fields: Map<string, { slug: string; name: string }>;
}

async function loadCatalog(): Promise<Catalog> {
  const [domains, fields] = await Promise.all([
    DomainModel.find().select({ name: 1 }).lean(),
    AiFieldModel.find().select({ name: 1, slug: 1 }).lean(),
  ]);
  return {
    domains: new Map(domains.map((d) => [String(d._id), d.name])),
    fields: new Map(fields.map((f) => [String(f._id), { slug: f.slug, name: f.name }])),
  };
}

interface AppLike {
  applicationType: 'internship_domain' | 'ai_in_my_field';
  selectedDomainIds: Types.ObjectId[];
  selectedFieldIds: Types.ObjectId[];
  customField?: string | null;
}

function selectionNamesFor(app: AppLike, catalog: Catalog): string[] {
  if (app.applicationType === 'internship_domain') {
    return app.selectedDomainIds.map((id) => catalog.domains.get(String(id)) ?? 'Unknown domain');
  }
  return app.selectedFieldIds.map((id) => {
    const f = catalog.fields.get(String(id));
    if (!f) return 'Unknown field';
    return f.slug === OTHER_FIELD_SLUG && app.customField ? `${f.name} (${app.customField})` : f.name;
  });
}

interface BookingRow {
  _id: Types.ObjectId;
  bookingId: string;
  interviewDate: string;
  slotId: number;
  startTime: Date;
  endTime: Date;
  interviewMode: 'online' | 'offline';
  bookingStatus: 'confirmed' | 'completed' | 'cancelled' | 'no_show';
  isActive: boolean;
  meetingLink: string | null;
  app: AppLike & { fullName: string; applicationId: string };
  evaluated: boolean;
  interviewerId?: Types.ObjectId;
  interviewerName?: string | null;
}

function toListItem(row: BookingRow, catalog: Catalog): InterviewListItem {
  return {
    bookingId: row.bookingId,
    candidateName: row.app.fullName,
    applicationId: row.app.applicationId,
    applicationType: row.app.applicationType,
    selections: selectionNamesFor(row.app, catalog),
    interviewDate: row.interviewDate,
    slotId: row.slotId,
    timeLabel: getSlot(row.slotId)?.label ?? '',
    startTime: row.startTime.toISOString(),
    interviewMode: row.interviewMode,
    bookingStatus: row.bookingStatus,
    isActive: row.isActive,
    meetingLinkStatus: row.interviewMode === 'offline' ? 'not_required' : row.meetingLink ? 'added' : 'pending',
    evaluationStatus: row.evaluated ? 'evaluated' : 'pending',
    ...(row.interviewerName !== undefined
      ? { interviewerName: row.interviewerName ?? 'Unknown', interviewerId: row.interviewerId ? String(row.interviewerId) : undefined }
      : {}),
  };
}

export async function listInterviews(scope: StaffScope, query: InterviewListQuery, now = new Date()): Promise<Paginated<InterviewListItem>> {
  const base: Record<string, unknown> = {};
  // An interviewer's own scope always wins; only administrators may filter by interviewer.
  if (scope.interviewerId) base.interviewerId = scope.interviewerId;
  else if (query.interviewerId) base.interviewerId = new Types.ObjectId(query.interviewerId);
  const isAdminView = !scope.interviewerId;
  let sort: Record<string, 1 | -1> = { startTime: -1 };

  switch (query.view) {
    case 'today':
      Object.assign(base, { interviewDate: istDateString(now), isActive: true });
      sort = { startTime: 1 };
      break;
    case 'upcoming':
      Object.assign(base, { isActive: true, bookingStatus: 'confirmed', startTime: { $gt: now } });
      sort = { startTime: 1 };
      break;
    case 'completed':
      Object.assign(base, { bookingStatus: { $in: ['completed', 'no_show'] } });
      break;
    case 'evaluations':
      Object.assign(base, { isActive: true, startTime: { $lte: now } });
      break;
    default:
      break;
  }
  if (query.date) base.interviewDate = query.date;
  if (query.mode) base.interviewMode = query.mode;
  if (query.bookingStatus) base.bookingStatus = query.bookingStatus;

  const appMatch: Record<string, unknown> = {};
  if (query.domain) {
    if (query.domain === AI_IN_MY_FIELD_DOMAIN.slug) {
      appMatch['app.applicationType'] = 'ai_in_my_field';
    } else {
      const domain = await DomainModel.findOne({ slug: query.domain }).select({ _id: 1 }).lean();
      appMatch['app.selectedDomainIds'] = domain?._id ?? new Types.ObjectId(); // unknown slug → no results
    }
  }
  if (query.q) {
    const rx = new RegExp(escapeRegex(query.q), 'i');
    appMatch.$or = [{ 'app.fullName': rx }, { 'app.email': rx }, { 'app.applicationId': rx }, { bookingId: rx }];
  }
  if (query.evaluationStatus) appMatch.evaluated = query.evaluationStatus === 'evaluated';

  const pipeline: PipelineStage[] = [
    { $match: base },
    {
      $lookup: {
        from: 'applications',
        localField: 'applicationId',
        foreignField: '_id',
        as: 'app',
        pipeline: [{ $project: { fullName: 1, email: 1, applicationId: 1, applicationType: 1, selectedDomainIds: 1, selectedFieldIds: 1, customField: 1 } }],
      },
    },
    { $unwind: '$app' },
    { $lookup: { from: 'interview_evaluations', localField: '_id', foreignField: 'bookingId', as: 'ev', pipeline: [{ $project: { _id: 1 } }] } },
    { $addFields: { evaluated: { $gt: [{ $size: '$ev' }, 0] } } },
    ...(isAdminView
      ? ([
          { $lookup: { from: 'users', localField: 'interviewerId', foreignField: '_id', as: 'iv', pipeline: [{ $project: { name: 1 } }] } },
          { $addFields: { interviewerName: { $ifNull: [{ $first: '$iv.name' }, null] } } },
        ] as PipelineStage[])
      : []),
    { $match: appMatch },
    { $sort: sort },
    {
      $facet: {
        items: [{ $skip: (query.page - 1) * query.pageSize }, { $limit: query.pageSize }],
        total: [{ $count: 'n' }],
      },
    },
  ];
  const [result] = await InterviewBookingModel.aggregate<{ items: BookingRow[]; total: { n: number }[] }>(pipeline);
  const catalog = await loadCatalog();
  return {
    items: (result?.items ?? []).map((r) => toListItem(r, catalog)),
    page: query.page,
    pageSize: query.pageSize,
    total: result?.total[0]?.n ?? 0,
  };
}

async function findScopedBooking(bookingId: string, scope: StaffScope) {
  const filter: Record<string, unknown> = { bookingId };
  if (scope.interviewerId) filter.interviewerId = scope.interviewerId;
  const booking = await InterviewBookingModel.findOne(filter);
  // Same answer for "does not exist" and "not yours": no information leaks.
  if (!booking) throw new AppError(404, 'NOT_FOUND', 'Interview not found.');
  return booking;
}

export async function getInterviewDetail(bookingId: string, scope: StaffScope, now = new Date()): Promise<InterviewDetail> {
  const booking = await findScopedBooking(bookingId, scope);
  const [app, evaluation, catalog] = await Promise.all([
    ApplicationModel.findById(booking.applicationId).lean(),
    InterviewEvaluationModel.findOne({ bookingId: booking._id }).lean(),
    loadCatalog(),
  ]);
  if (!app) throw new AppError(404, 'NOT_FOUND', 'Interview not found.');
  const evaluator = evaluation ? await UserModel.findById(evaluation.updatedBy).select({ name: 1 }).lean() : null;
  const interviewer = scope.interviewerId ? null : await UserModel.findById(booking.interviewerId).select({ name: 1 }).lean();
  const row: BookingRow = {
    ...(booking.toObject() as unknown as BookingRow),
    app,
    evaluated: Boolean(evaluation),
    ...(scope.interviewerId ? {} : { interviewerName: interviewer?.name ?? null }),
  };
  const selections = selectionNamesFor(app, catalog);
  return {
    ...toListItem(row, catalog),
    endTime: booking.endTime.toISOString(),
    meetingLink: booking.interviewMode === 'online' ? (booking.meetingLink ?? null) : null,
    officeAddress: booking.interviewMode === 'offline' ? (booking.officeAddressSnapshot ?? null) : null,
    candidate: {
      fullName: app.fullName,
      email: app.email,
      phone: app.phone,
      applicationType: app.applicationType,
      selections,
      additionalInformation: app.additionalInformation ?? null,
      resumeFilename: app.resumeFilename,
      resumeSize: app.resumeSize,
      appliedAt: new Date(app.createdAt).toISOString(),
    },
    history: booking.previousBookingHistory.map((h) => ({
      interviewDate: h.interviewDate,
      timeLabel: getSlot(h.slotId)?.label ?? '',
      interviewMode: h.interviewMode,
      change: h.change,
      changedByRole: h.changedByRole,
      changedAt: h.changedAt.toISOString(),
    })),
    evaluation: evaluation
      ? {
          attendance: evaluation.attendance,
          marks: evaluation.marks ?? null,
          feedback: evaluation.feedback ?? null,
          selectionStatus: evaluation.selectionStatus,
          evaluatorName: evaluator?.name ?? null,
          createdAt: new Date(evaluation.createdAt).toISOString(),
          updatedAt: new Date(evaluation.updatedAt).toISOString(),
        }
      : null,
    canEvaluate: booking.isActive && booking.bookingStatus !== 'cancelled' && booking.startTime <= now,
  };
}

export async function getInterviewerDashboard(user: UserDoc, now = new Date()): Promise<InterviewerDashboard> {
  const me = user._id;
  const myBookingIds = await InterviewBookingModel.find({ interviewerId: me }).distinct('_id');
  const [todays, upcoming, completed, pending, evalCounts, today] = await Promise.all([
    InterviewBookingModel.countDocuments({ interviewerId: me, isActive: true, interviewDate: istDateString(now) }),
    InterviewBookingModel.countDocuments({ interviewerId: me, isActive: true, bookingStatus: 'confirmed', startTime: { $gt: now } }),
    InterviewBookingModel.countDocuments({ interviewerId: me, bookingStatus: { $in: ['completed', 'no_show'] } }),
    InterviewBookingModel.countDocuments({ interviewerId: me, isActive: true, bookingStatus: 'confirmed', startTime: { $lte: now } }),
    InterviewEvaluationModel.aggregate<{ _id: string; n: number }>([
      { $match: { bookingId: { $in: myBookingIds } } },
      { $group: { _id: { $cond: [{ $eq: ['$attendance', 'absent'] }, 'absent', '$selectionStatus'] }, n: { $sum: 1 } } },
    ]),
    listInterviews({ interviewerId: me }, { view: 'today', page: 1, pageSize: 20 }, now),
  ]);
  const count = (k: string) => evalCounts.find((e) => e._id === k)?.n ?? 0;
  return {
    todaysInterviews: todays,
    upcomingInterviews: upcoming,
    completedInterviews: completed,
    pendingEvaluations: pending,
    selected: count('selected'),
    rejected: count('rejected'),
    onHold: count('on_hold'),
    absent: count('absent'),
    today: today.items,
  };
}

/** Open the candidate's resume for an authorised staff member. */
export async function openResume(bookingId: string, scope: StaffScope) {
  const booking = await findScopedBooking(bookingId, scope);
  const app = await ApplicationModel.findById(booking.applicationId).select({ resumeFileId: 1, resumeFilename: 1, resumeSize: 1 }).lean();
  if (!app) throw new AppError(404, 'NOT_FOUND', 'Resume not found.');
  // Use the stored file's real length for Content-Length (never a value copied elsewhere).
  const length = await resumeFileLength(app.resumeFileId);
  if (length === null) throw new AppError(404, 'NOT_FOUND', 'Resume not found.');
  return { stream: openResumeDownloadStream(app.resumeFileId), filename: app.resumeFilename, size: length };
}

/** Add or change the meeting link of an online interview, and notify the candidate. */
export async function setMeetingLink(user: UserDoc, bookingId: string, meetingLink: string, now = new Date()) {
  const booking = await findScopedBooking(bookingId, scopeFor(user));
  if (booking.interviewMode !== 'online') throw new AppError(400, 'BAD_REQUEST', 'Offline interviews do not need a meeting link.');
  if (!booking.isActive || booking.bookingStatus !== 'confirmed') {
    throw new AppError(409, 'CONFLICT', 'The meeting link can only be set for a confirmed upcoming interview.');
  }
  if (booking.endTime <= now) throw new AppError(409, 'CONFLICT', 'This interview has already ended.');
  if (booking.meetingLink === meetingLink) return { meetingLink, emailStatus: 'unchanged' as const };

  const previous = booking.meetingLink;
  booking.meetingLink = meetingLink;
  booking.meetingLinkUpdatedAt = now;
  await booking.save();
  await AuditLogModel.create({
    actorId: user._id,
    actorRole: user.role,
    action: previous ? 'booking.meeting_link_updated' : 'booking.meeting_link_added',
    entityType: 'interview_booking',
    entityId: booking.bookingId,
    sanitizedChangeSummary: { hadPreviousLink: Boolean(previous) },
  });

  const app = await ApplicationModel.findById(booking.applicationId).orFail();
  const token = await issueCandidateToken(app._id);
  const mail = meetingLinkEmail({
    fullName: app.fullName,
    interviewDate: booking.interviewDate,
    slotId: booking.slotId,
    meetingLink,
    updated: Boolean(previous),
    manageUrl: candidateBookingUrl(token.token),
  });
  const delivery = await sendEmail({ type: 'meeting_link', to: app.email, ...mail, relatedApplicationId: app._id, relatedBookingId: booking._id });
  return { meetingLink, emailStatus: delivery.status };
}

/**
 * Record or update the confidential evaluation of an interview (after it has started).
 * Updates the booking (completed / no-show) and application status. Nothing is sent to the candidate.
 */
export async function saveEvaluation(user: UserDoc, bookingId: string, input: EvaluationInput, now = new Date()) {
  const booking = await findScopedBooking(bookingId, scopeFor(user));
  if (!booking.isActive || booking.bookingStatus === 'cancelled') {
    throw new AppError(409, 'CONFLICT', 'This interview is cancelled and cannot be evaluated.');
  }
  if (booking.startTime > now) throw new AppError(409, 'CONFLICT', 'An interview can only be evaluated after it has started.');

  const marks = input.attendance === 'present' ? input.marks : null;
  const feedback = input.feedback?.trim() ? input.feedback.trim() : null;

  await runTransaction(async (session) => {
    const existing = await InterviewEvaluationModel.findOne({ bookingId: booking._id }).session(session);
    if (existing) {
      existing.set({ attendance: input.attendance, marks, feedback, selectionStatus: input.selectionStatus, updatedBy: user._id });
      await existing.save({ session });
    } else {
      await InterviewEvaluationModel.create(
        [
          {
            bookingId: booking._id,
            applicationId: booking.applicationId,
            interviewerId: booking.interviewerId,
            attendance: input.attendance,
            marks,
            feedback,
            selectionStatus: input.selectionStatus,
            createdBy: user._id,
            updatedBy: user._id,
          },
        ],
        { session },
      );
    }
    await InterviewBookingModel.updateOne(
      { _id: booking._id },
      { $set: { bookingStatus: input.attendance === 'present' ? 'completed' : 'no_show' } },
      { session },
    );
    await ApplicationModel.updateOne({ _id: booking.applicationId, isActive: true }, { $set: { status: 'interview_completed' } }, { session });
    await AuditLogModel.create(
      [
        {
          actorId: user._id,
          actorRole: user.role,
          action: existing ? 'evaluation.updated' : 'evaluation.created',
          entityType: 'interview_booking',
          entityId: booking.bookingId,
          // Marks and feedback are confidential: the audit records only that they changed.
          sanitizedChangeSummary: { attendance: input.attendance, selectionStatus: input.selectionStatus },
        },
      ],
      { session },
    );
  });
  return getInterviewDetail(bookingId, scopeFor(user), now);
}
