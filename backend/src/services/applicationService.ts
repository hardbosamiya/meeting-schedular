import mongoose, { Types } from 'mongoose';
import type { ApplicationCreatedResponse, CreateApplicationInput, RecoverApplicationInput } from '@dv/shared';
import { OTHER_FIELD_SLUG } from '@dv/shared';
import { AiFieldModel, ApplicationModel, DomainModel, EmailLogModel, ResumeUploadModel, type ApplicationDoc } from '../models/index.js';
import { AppError } from '../utils/errors.js';
import { generatePublicId, safeEqual, sha256 } from '../utils/crypto.js';
import { logger } from '../utils/logger.js';
import { UPLOAD_CLAIM_WINDOW_MS } from './resumeStorageService.js';
import { eligibilityDomainIdsFor, resolveEligibility } from './eligibilityService.js';
import { issueCandidateToken } from './candidateAccessService.js';
import { sendEmail } from './emailService.js';
import { applicationAcknowledgmentEmail, bookingRecoveryEmail, candidateBookingUrl } from '../templates/candidateEmails.js';

const DUPLICATE_MESSAGE =
  'An application already exists for this email address or phone number. You can request a secure link to your registered email to view it.';

interface ResolvedSelection {
  domainIds: Types.ObjectId[];
  fieldIds: Types.ObjectId[];
  selections: { slug: string; name: string }[];
}

/** Validate every selected slug against active database values (unknown or inactive values are rejected). */
async function resolveSelection(input: CreateApplicationInput): Promise<ResolvedSelection> {
  if (input.applicationType === 'internship_domain') {
    const docs = await DomainModel.find({ slug: { $in: input.domainSlugs }, category: 'internship', isActive: true })
      .select({ slug: 1, name: 1, sortOrder: 1 })
      .sort({ sortOrder: 1 })
      .lean();
    if (docs.length !== input.domainSlugs.length) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Please correct the highlighted fields.', {
        domainSlugs: 'One or more selected domains are not available.',
      });
    }
    return { domainIds: docs.map((d) => d._id), fieldIds: [], selections: docs.map((d) => ({ slug: d.slug, name: d.name })) };
  }
  const docs = await AiFieldModel.find({ slug: { $in: input.fieldSlugs }, isActive: true })
    .select({ slug: 1, name: 1, sortOrder: 1 })
    .sort({ sortOrder: 1 })
    .lean();
  if (docs.length !== input.fieldSlugs.length) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Please correct the highlighted fields.', {
      fieldSlugs: 'One or more selected fields are not available.',
    });
  }
  return { domainIds: [], fieldIds: docs.map((d) => d._id), selections: docs.map((d) => ({ slug: d.slug, name: d.name })) };
}

/** Human-readable list of selections, e.g. "AI/ML, Data Science" or "Civil, Other (Agriculture)". */
export function selectionNames(selections: { slug: string; name: string }[], customField: string | null | undefined): string[] {
  return selections.map((s) => (s.slug === OTHER_FIELD_SLUG && customField ? `${s.name} (${customField})` : s.name));
}

/** Load the public selection list of an existing application. */
export async function loadSelections(app: Pick<ApplicationDoc, 'applicationType' | 'selectedDomainIds' | 'selectedFieldIds'>) {
  if (app.applicationType === 'internship_domain') {
    const docs = await DomainModel.find({ _id: { $in: app.selectedDomainIds } }).select({ slug: 1, name: 1 }).sort({ sortOrder: 1 }).lean();
    return docs.map((d) => ({ slug: d.slug, name: d.name }));
  }
  const docs = await AiFieldModel.find({ _id: { $in: app.selectedFieldIds } }).select({ slug: 1, name: 1 }).sort({ sortOrder: 1 }).lean();
  return docs.map((d) => ({ slug: d.slug, name: d.name }));
}

function isDuplicateApplicationError(err: unknown): boolean {
  const e = err as { code?: number; keyPattern?: Record<string, unknown> };
  return e.code === 11000 && Boolean(e.keyPattern && ('normalizedEmail' in e.keyPattern || 'normalizedPhone' in e.keyPattern));
}

function isApplicationIdCollision(err: unknown): boolean {
  const e = err as { code?: number; keyPattern?: Record<string, unknown> };
  return e.code === 11000 && Boolean(e.keyPattern && 'applicationId' in e.keyPattern);
}

export interface CreateApplicationResult {
  response: ApplicationCreatedResponse;
  candidateToken: { token: string; expiresAt: Date };
  replayed: boolean;
}

/**
 * Create an application.
 *
 * Idempotent per resume upload: the single-use upload id + token act as the
 * idempotency key, so a double click or network retry returns the original result
 * instead of failing or creating a second application.
 */
export async function createApplication(input: CreateApplicationInput, now = new Date()): Promise<CreateApplicationResult> {
  const upload = await ResumeUploadModel.findById(input.resumeUploadId).lean();
  if (!upload || !safeEqual(upload.uploadTokenHash, sha256(input.resumeUploadToken))) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Please upload your resume again.', { resume: 'Please upload your resume again.' });
  }

  // Replay of an already-successful submission.
  if (upload.status === 'attached' && upload.applicationId) {
    const existing = await ApplicationModel.findOne({ _id: upload.applicationId, isActive: true });
    if (!existing) throw new AppError(409, 'CONFLICT', 'This resume upload has already been used. Please upload it again.');
    const selections = await loadSelections(existing);
    const candidateToken = await issueCandidateToken(existing._id);
    const ack = await EmailLogModel.findOne({ relatedApplicationId: existing._id, emailType: 'application_acknowledgment' })
      .sort({ createdAt: -1 })
      .select({ status: 1 })
      .lean();
    return {
      response: {
        application: {
          applicationId: existing.applicationId,
          fullName: existing.fullName,
          applicationType: existing.applicationType,
          selections,
          customField: existing.customField ?? null,
        },
        acknowledgmentEmail: ack?.status === 'sent' ? 'sent' : 'failed',
      },
      candidateToken,
      replayed: true,
    };
  }

  if (now.getTime() - new Date(upload.createdAt).getTime() > UPLOAD_CLAIM_WINDOW_MS) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Your resume upload has expired. Please upload it again.', {
      resume: 'Please upload your resume again.',
    });
  }

  const selection = await resolveSelection(input);

  // The single interview must be covered by one interviewer eligible for ALL selections.
  // Only a fully configured, empty intersection is a definite "cannot be covered".
  const eligibility = await resolveEligibility(await eligibilityDomainIdsFor(input.applicationType, selection.domainIds));
  if (eligibility.configured && eligibility.interviewerIds.length === 0) {
    throw new AppError(
      422,
      'NO_COMMON_INTERVIEWER',
      'This combination of domains cannot currently be covered in a single interview. Please change your selection.',
      { domainSlugs: 'This combination cannot currently be covered in one interview. Please remove one or more domains.' },
    );
  }

  // Friendly early answer; the partial unique indexes are the real guarantee.
  const duplicate = await ApplicationModel.exists({
    isActive: true,
    $or: [{ normalizedEmail: input.email }, { normalizedPhone: input.phone }],
  });
  if (duplicate) throw new AppError(409, 'DUPLICATE_APPLICATION', DUPLICATE_MESSAGE);

  const customField = input.applicationType === 'ai_in_my_field' ? (input.customField ?? null) : null;
  let created: ApplicationDoc | null = null;
  let candidateToken: { token: string; expiresAt: Date } | null = null;

  for (let attempt = 0; attempt < 3 && !created; attempt += 1) {
    try {
      await mongoose.connection.transaction(async (session) => {
        const applicationObjectId = new Types.ObjectId();
        const claim = await ResumeUploadModel.updateOne(
          { _id: upload._id, status: 'pending' },
          { $set: { status: 'attached', applicationId: applicationObjectId } },
          { session },
        );
        if (claim.modifiedCount !== 1) {
          throw new AppError(409, 'CONFLICT', 'This application is already being submitted. Please wait a moment.');
        }
        const [doc] = await ApplicationModel.create(
          [
            {
              _id: applicationObjectId,
              applicationId: generatePublicId('DV'),
              applicationType: input.applicationType,
              fullName: input.fullName,
              email: input.email,
              normalizedEmail: input.email,
              phone: input.phone,
              normalizedPhone: input.phone,
              selectedDomainIds: selection.domainIds,
              selectedFieldIds: selection.fieldIds,
              customField,
              additionalInformation: input.additionalInformation ?? null,
              resumeFileId: upload.fileId,
              resumeFilename: upload.filename,
              resumeSize: upload.size,
              status: 'pending_interview_booking',
              isActive: true,
            },
          ],
          { session },
        );
        candidateToken = await issueCandidateToken(applicationObjectId, session, now.getTime());
        created = doc ?? null;
      });
    } catch (err) {
      created = null;
      if (isDuplicateApplicationError(err)) throw new AppError(409, 'DUPLICATE_APPLICATION', DUPLICATE_MESSAGE);
      if (isApplicationIdCollision(err)) continue; // astronomically rare: generate a new id
      throw err;
    }
  }
  if (!created || !candidateToken) throw new Error('Could not allocate an application id');
  const app = created as ApplicationDoc;
  const token = candidateToken as { token: string; expiresAt: Date };

  const email = applicationAcknowledgmentEmail({
    fullName: app.fullName,
    applicationId: app.applicationId,
    selectionLabel: app.applicationType === 'internship_domain' ? 'Internship domains' : 'Fields',
    selections: selectionNames(selection.selections, customField),
    bookingUrl: candidateBookingUrl(token.token),
  });
  const delivery = await sendEmail({
    type: 'application_acknowledgment',
    to: app.email,
    ...email,
    relatedApplicationId: app._id,
  });

  logger.info('application_created', { applicationId: app.applicationId, type: app.applicationType });
  return {
    response: {
      application: {
        applicationId: app.applicationId,
        fullName: app.fullName,
        applicationType: app.applicationType,
        selections: selection.selections,
        customField,
      },
      acknowledgmentEmail: delivery.status,
    },
    candidateToken: token,
    replayed: false,
  };
}

/**
 * Send a fresh secure link to the email registered on the active application that
 * matches the given email or phone. The caller always receives the same generic
 * answer, so the endpoint does not reveal whether an application exists.
 */
export async function requestApplicationRecovery(input: RecoverApplicationInput): Promise<void> {
  const or: Record<string, string>[] = [];
  if (input.email) or.push({ normalizedEmail: input.email });
  if (input.phone) or.push({ normalizedPhone: input.phone });
  const app = await ApplicationModel.findOne({ isActive: true, $or: or });
  if (!app) return;

  const token = await issueCandidateToken(app._id);
  const email = bookingRecoveryEmail({
    fullName: app.fullName,
    applicationId: app.applicationId,
    bookingUrl: candidateBookingUrl(token.token),
  });
  await sendEmail({ type: 'booking_recovery', to: app.email, ...email, relatedApplicationId: app._id });
}
