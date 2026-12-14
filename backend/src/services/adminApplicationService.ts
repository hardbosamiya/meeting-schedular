import { Types, type PipelineStage } from 'mongoose';
import {
  OTHER_FIELD_SLUG,
  getSlot,
  type AdminApplicationDetail,
  type AdminApplicationListQuery,
  type AdminApplicationRow,
  type AdminUpdateApplicationInput,
  type Paginated,
} from '@dv/shared';
import {
  AiFieldModel,
  ApplicationModel,
  AuditLogModel,
  DomainModel,
  EmailLogModel,
  InterviewBookingModel,
  InterviewEvaluationModel,
  InterviewerReservationModel,
  UserModel,
  type UserDoc,
} from '../models/index.js';
import { AppError } from '../utils/errors.js';
import { runTransaction } from './transactionService.js';
import { eligibilityDomainIdsFor, resolveEligibility } from './eligibilityService.js';
import { revokeCandidateTokens } from './candidateAccessService.js';
import { openResumeDownloadStream, resumeFileLength } from './resumeStorageService.js';

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

async function catalogNames() {
  const [domains, fields] = await Promise.all([
    DomainModel.find().select({ name: 1, slug: 1 }).lean(),
    AiFieldModel.find().select({ name: 1, slug: 1 }).lean(),
  ]);
  return {
    domain: new Map(domains.map((d) => [String(d._id), d])),
    field: new Map(fields.map((f) => [String(f._id), f])),
  };
}

type Catalog = Awaited<ReturnType<typeof catalogNames>>;

function namesOf(
  app: { applicationType: string; selectedDomainIds: Types.ObjectId[]; selectedFieldIds: Types.ObjectId[]; customField?: string | null },
  cat: Catalog,
) {
  if (app.applicationType === 'internship_domain') return app.selectedDomainIds.map((id) => cat.domain.get(String(id))?.name ?? 'Unknown');
  return app.selectedFieldIds.map((id) => {
    const f = cat.field.get(String(id));
    return f?.slug === OTHER_FIELD_SLUG && app.customField ? `Other (${app.customField})` : (f?.name ?? 'Unknown');
  });
}

interface Row {
  _id: Types.ObjectId;
  applicationId: string;
  fullName: string;
  email: string;
  phone: string;
  applicationType: 'internship_domain' | 'ai_in_my_field';
  selectedDomainIds: Types.ObjectId[];
  selectedFieldIds: Types.ObjectId[];
  customField?: string | null;
  createdAt: Date;
  status: AdminApplicationRow['status'];
  isActive: boolean;
  bk?: { bookingId: string; interviewDate: string; slotId: number; interviewMode: 'online' | 'offline'; bookingStatus: AdminApplicationRow['booking'] extends infer B ? (B extends { status: infer S } ? S : never) : never; _id: Types.ObjectId }[];
  ivName?: string | null;
  sel?: string | null;
}

function toRow(r: Row, cat: Catalog): AdminApplicationRow {
  const b = r.bk?.[0];
  return {
    id: String(r._id),
    applicationId: r.applicationId,
    fullName: r.fullName,
    email: r.email,
    phone: r.phone,
    applicationType: r.applicationType,
    selections: namesOf(r, cat),
    createdAt: new Date(r.createdAt).toISOString(),
    status: r.status,
    isActive: r.isActive,
    booking: b
      ? { bookingId: b.bookingId, interviewDate: b.interviewDate, timeLabel: getSlot(b.slotId)?.label ?? '', interviewMode: b.interviewMode, status: b.bookingStatus }
      : null,
    interviewerName: r.ivName ?? null,
    selectionStatus: (r.sel as AdminApplicationRow['selectionStatus']) ?? null,
  };
}

/** The most relevant booking of each application (active first, then newest), with interviewer and decision. */
const bookingLookup: PipelineStage[] = [
  {
    $lookup: {
      from: 'interview_bookings',
      localField: '_id',
      foreignField: 'applicationId',
      as: 'bk',
      pipeline: [
        { $sort: { isActive: -1, createdAt: -1 } },
        { $limit: 1 },
        { $project: { bookingId: 1, interviewDate: 1, slotId: 1, interviewMode: 1, bookingStatus: 1, interviewerId: 1 } },
      ],
    },
  },
  { $lookup: { from: 'users', localField: 'bk.interviewerId', foreignField: '_id', as: 'iv', pipeline: [{ $project: { name: 1 } }] } },
  { $lookup: { from: 'interview_evaluations', localField: 'bk._id', foreignField: 'bookingId', as: 'ev', pipeline: [{ $project: { selectionStatus: 1, attendance: 1 } }] } },
  {
    $addFields: {
      ivName: { $ifNull: [{ $first: '$iv.name' }, null] },
      sel: {
        $let: {
          vars: { e: { $first: '$ev' } },
          in: { $cond: [{ $eq: ['$$e.attendance', 'absent'] }, 'rejected', { $ifNull: ['$$e.selectionStatus', null] }] },
        },
      },
    },
  },
];

export async function listApplications(q: AdminApplicationListQuery): Promise<Paginated<AdminApplicationRow>> {
  const match: Record<string, unknown> = {};
  if (q.archived === 'active') match.isActive = true;
  if (q.archived === 'archived') match.isActive = false;
  if (q.type) match.applicationType = q.type;
  if (q.status) match.status = q.status;
  if (q.from || q.to) {
    match.createdAt = {
      ...(q.from ? { $gte: new Date(`${q.from}T00:00:00+05:30`) } : {}),
      ...(q.to ? { $lte: new Date(`${q.to}T23:59:59.999+05:30`) } : {}),
    };
  }
  if (q.domain) {
    const d = await DomainModel.findOne({ slug: q.domain }).select({ _id: 1 }).lean();
    match.selectedDomainIds = d?._id ?? new Types.ObjectId();
  }
  if (q.field) {
    const f = await AiFieldModel.findOne({ slug: q.field }).select({ _id: 1 }).lean();
    match.selectedFieldIds = f?._id ?? new Types.ObjectId();
  }
  if (q.q) {
    const rx = new RegExp(escapeRegex(q.q), 'i');
    match.$or = [{ fullName: rx }, { email: rx }, { applicationId: rx }, { normalizedPhone: rx }];
  }
  const [res] = await ApplicationModel.aggregate<{ items: Row[]; total: { n: number }[] }>([
    { $match: match },
    { $sort: { createdAt: -1 } },
    {
      $facet: {
        items: [{ $skip: (q.page - 1) * q.pageSize }, { $limit: q.pageSize }, ...(bookingLookup as PipelineStage.FacetPipelineStage[])],
        total: [{ $count: 'n' }],
      },
    },
  ]);
  const cat = await catalogNames();
  return { items: (res?.items ?? []).map((r) => toRow(r, cat)), page: q.page, pageSize: q.pageSize, total: res?.total[0]?.n ?? 0 };
}

async function findApplication(id: string) {
  const filter = /^[a-f0-9]{24}$/i.test(id) ? { _id: id } : { applicationId: id };
  const app = await ApplicationModel.findOne(filter);
  if (!app) throw new AppError(404, 'NOT_FOUND', 'Application not found.');
  return app;
}

export async function getApplicationDetail(id: string): Promise<AdminApplicationDetail> {
  const app = await findApplication(id);
  const [rows, bookings, emails, cat] = await Promise.all([
    ApplicationModel.aggregate<Row>([{ $match: { _id: app._id } }, ...bookingLookup]),
    InterviewBookingModel.find({ applicationId: app._id }).sort({ createdAt: -1 }).lean(),
    EmailLogModel.find({ relatedApplicationId: app._id }).sort({ createdAt: -1 }).limit(50).lean(),
    catalogNames(),
  ]);
  const users = await UserModel.find({ _id: { $in: bookings.map((b) => b.interviewerId) } }).select({ name: 1 }).lean();
  const userName = (uid: unknown) => users.find((u) => String(u._id) === String(uid))?.name ?? null;
  const current = bookings.find((b) => b.isActive) ?? bookings[0];
  const evaluation = current ? await InterviewEvaluationModel.findOne({ bookingId: current._id }).lean() : null;
  const evaluator = evaluation ? await UserModel.findById(evaluation.updatedBy).select({ name: 1 }).lean() : null;
  const selectionSlugs =
    app.applicationType === 'internship_domain'
      ? app.selectedDomainIds.map((d) => cat.domain.get(String(d))?.slug ?? '')
      : app.selectedFieldIds.map((f) => cat.field.get(String(f))?.slug ?? '');

  return {
    ...toRow(rows[0]!, cat),
    selectionSlugs: selectionSlugs.filter(Boolean),
    customField: app.customField ?? null,
    additionalInformation: app.additionalInformation ?? null,
    resumeFilename: app.resumeFilename,
    resumeSize: app.resumeSize,
    archivedAt: app.archivedAt ? app.archivedAt.toISOString() : null,
    bookingHistory: bookings.map((b) => ({
      bookingId: b.bookingId,
      interviewDate: b.interviewDate,
      timeLabel: getSlot(b.slotId)?.label ?? '',
      status: b.bookingStatus,
      interviewerName: userName(b.interviewerId),
      cancellationReason: b.cancellationReason ?? null,
    })),
    evaluation: evaluation
      ? {
          attendance: evaluation.attendance,
          marks: evaluation.marks ?? null,
          feedback: evaluation.feedback ?? null,
          selectionStatus: evaluation.selectionStatus,
          evaluatorName: evaluator?.name ?? null,
          updatedAt: new Date(evaluation.updatedAt).toISOString(),
        }
      : null,
    emails: emails.map((e) => ({ id: String(e._id), emailType: e.emailType, status: e.status, attempts: e.attempts, createdAt: new Date(e.createdAt).toISOString() })),
  };
}

/**
 * Edit candidate details and selections. Changing selections re-validates interviewer
 * eligibility for an upcoming interview; if the current interviewer would no longer be
 * eligible, a valid reassignment must be supplied in the same request (or the change is refused).
 */
export async function updateApplication(admin: UserDoc, id: string, input: AdminUpdateApplicationInput, now = new Date()) {
  const app = await findApplication(id);
  if (!app.isActive) throw new AppError(409, 'CONFLICT', 'Recover the application before editing it.');

  const set: Record<string, unknown> = {};
  const changed: string[] = [];
  if (input.fullName && input.fullName !== app.fullName) (set.fullName = input.fullName), changed.push('fullName');
  if (input.email && input.email !== app.normalizedEmail) Object.assign(set, { email: input.email, normalizedEmail: input.email }), changed.push('email');
  if (input.phone && input.phone !== app.normalizedPhone) Object.assign(set, { phone: input.phone, normalizedPhone: input.phone }), changed.push('phone');
  if (input.additionalInformation !== undefined && (input.additionalInformation || null) !== (app.additionalInformation ?? null)) {
    set.additionalInformation = input.additionalInformation || null;
    changed.push('additionalInformation');
  }

  let newDomainIds: Types.ObjectId[] | null = null;
  if (app.applicationType === 'internship_domain' && input.domainSlugs) {
    const docs = await DomainModel.find({ slug: { $in: input.domainSlugs }, category: 'internship', isActive: true }).select({ _id: 1 }).lean();
    if (docs.length !== input.domainSlugs.length) throw new AppError(400, 'VALIDATION_ERROR', 'Please correct the highlighted fields.', { domainSlugs: 'One or more domains are not available.' });
    newDomainIds = docs.map((d) => d._id);
    if (newDomainIds.map(String).sort().join() !== app.selectedDomainIds.map(String).sort().join()) {
      set.selectedDomainIds = newDomainIds;
      changed.push('selectedDomains');
    }
  }
  if (app.applicationType === 'ai_in_my_field' && input.fieldSlugs) {
    const docs = await AiFieldModel.find({ slug: { $in: input.fieldSlugs }, isActive: true }).select({ _id: 1, slug: 1 }).lean();
    if (docs.length !== input.fieldSlugs.length) throw new AppError(400, 'VALIDATION_ERROR', 'Please correct the highlighted fields.', { fieldSlugs: 'One or more fields are not available.' });
    const hasOther = docs.some((d) => d.slug === OTHER_FIELD_SLUG);
    const custom = hasOther ? (input.customField ?? app.customField ?? '').trim() : null;
    if (hasOther && (!custom || custom.length < 2)) throw new AppError(400, 'VALIDATION_ERROR', 'Please correct the highlighted fields.', { customField: 'Please specify the field' });
    set.selectedFieldIds = docs.map((d) => d._id);
    set.customField = custom;
    changed.push('selectedFields');
  }
  if (!changed.length) return getApplicationDetail(String(app._id));

  const booking = await InterviewBookingModel.findOne({ applicationId: app._id, isActive: true, bookingStatus: 'confirmed', startTime: { $gt: now } });
  let reassignTo: Types.ObjectId | null = null;
  if (newDomainIds && set.selectedDomainIds && booking) {
    const eligibility = await resolveEligibility(await eligibilityDomainIdsFor('internship_domain', newDomainIds));
    if (!eligibility.configured || eligibility.interviewerIds.length === 0) {
      throw new AppError(409, 'CONFLICT', 'No interviewer can currently cover the new selection in one interview. Cancel or keep the booking before changing domains.');
    }
    const eligibleIds = eligibility.interviewerIds.map(String);
    if (!eligibleIds.includes(String(booking.interviewerId))) {
      if (!input.reassignInterviewerId) {
        throw new AppError(409, 'CONFLICT', 'The assigned interviewer is not eligible for the new domains. Choose an eligible interviewer to reassign the interview, or reschedule it first.');
      }
      if (!eligibleIds.includes(input.reassignInterviewerId)) {
        throw new AppError(400, 'BAD_REQUEST', 'The chosen interviewer is not eligible for the new domains.');
      }
      reassignTo = new Types.ObjectId(input.reassignInterviewerId);
    }
  }

  try {
    await runTransaction(async (session) => {
      await ApplicationModel.updateOne({ _id: app._id }, { $set: set }, { session });
      if (booking && reassignTo) {
        const taken = await InterviewerReservationModel.exists({ interviewerId: reassignTo, date: booking.interviewDate, slotId: booking.slotId }).session(session);
        if (taken) throw new AppError(409, 'CONFLICT', 'The chosen interviewer already has an interview in that slot.');
        await InterviewerReservationModel.updateOne({ bookingId: booking._id }, { $set: { interviewerId: reassignTo } }, { session });
        await InterviewBookingModel.updateOne(
          { _id: booking._id },
          {
            $set: { interviewerId: reassignTo, meetingLink: null, meetingLinkUpdatedAt: null },
            $push: {
              previousBookingHistory: {
                interviewDate: booking.interviewDate, slotId: booking.slotId, interviewerId: booking.interviewerId, interviewMode: booking.interviewMode,
                changedAt: now, changedByRole: 'admin', changedById: admin._id, change: 'reassigned', reason: 'Domains changed by administrator',
              },
            },
          },
          { session },
        );
      }
      await AuditLogModel.create(
        [{ actorId: admin._id, actorRole: 'admin', action: 'application.updated', entityType: 'application', entityId: app.applicationId, sanitizedChangeSummary: { fields: changed, reassigned: Boolean(reassignTo) } }],
        { session },
      );
    });
  } catch (err) {
    const e = err as { code?: number; keyPattern?: Record<string, unknown> };
    if (e.code === 11000 && e.keyPattern && ('normalizedEmail' in e.keyPattern || 'normalizedPhone' in e.keyPattern)) {
      throw new AppError(409, 'DUPLICATE_APPLICATION', 'Another active application already uses this email address or phone number.');
    }
    throw err;
  }
  return getApplicationDetail(String(app._id));
}

export async function archiveApplication(admin: UserDoc, id: string, now = new Date()) {
  const app = await findApplication(id);
  if (!app.isActive) throw new AppError(409, 'CONFLICT', 'This application is already archived.');
  const upcoming = await InterviewBookingModel.exists({ applicationId: app._id, isActive: true, bookingStatus: 'confirmed', startTime: { $gt: now } });
  if (upcoming) throw new AppError(409, 'CONFLICT', 'Cancel the upcoming interview before archiving this application.');
  await ApplicationModel.updateOne({ _id: app._id }, { $set: { isActive: false, statusBeforeArchive: app.status, status: 'archived', archivedAt: now } });
  await revokeCandidateTokens(app._id, now);
  await AuditLogModel.create({ actorId: admin._id, actorRole: 'admin', action: 'application.archived', entityType: 'application', entityId: app.applicationId });
  return getApplicationDetail(String(app._id));
}

export async function recoverApplication(admin: UserDoc, id: string) {
  const app = await findApplication(id);
  if (app.isActive) throw new AppError(409, 'CONFLICT', 'This application is not archived.');
  try {
    await ApplicationModel.updateOne(
      { _id: app._id },
      { $set: { isActive: true, status: app.statusBeforeArchive ?? 'pending_interview_booking', statusBeforeArchive: null, archivedAt: null } },
    );
  } catch (err) {
    if ((err as { code?: number }).code === 11000) {
      throw new AppError(409, 'DUPLICATE_APPLICATION', 'Another active application now uses this email address or phone number, so this one cannot be recovered.');
    }
    throw err;
  }
  await AuditLogModel.create({ actorId: admin._id, actorRole: 'admin', action: 'application.recovered', entityType: 'application', entityId: app.applicationId });
  return getApplicationDetail(String(app._id));
}

export async function openApplicationResume(id: string) {
  const app = await findApplication(id);
  const size = await resumeFileLength(app.resumeFileId);
  if (size === null) throw new AppError(404, 'NOT_FOUND', 'Resume not found.');
  return { stream: openResumeDownloadStream(app.resumeFileId), filename: app.resumeFilename, size };
}
