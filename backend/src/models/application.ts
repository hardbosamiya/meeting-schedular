import { Schema, model, type InferSchemaType, type HydratedDocument } from 'mongoose';
import { APPLICATION_STATUSES, APPLICATION_TYPES } from '@dv/shared';

/**
 * One application per candidate. Multiple selected domains/fields stay inside this
 * single document; they never create separate applications or interviews.
 */
const applicationSchema = new Schema(
  {
    /** Public, non-sequential identifier, e.g. DV-7KQ4M9XP. */
    applicationId: { type: String, required: true },
    applicationType: { type: String, enum: APPLICATION_TYPES, required: true },
    fullName: { type: String, required: true, trim: true, maxlength: 100 },
    email: { type: String, required: true, trim: true, maxlength: 254 },
    normalizedEmail: { type: String, required: true },
    phone: { type: String, required: true, trim: true, maxlength: 32 },
    /** E.164, e.g. +919876543210 */
    normalizedPhone: { type: String, required: true },
    selectedDomainIds: [{ type: Schema.Types.ObjectId, ref: 'Domain' }],
    selectedFieldIds: [{ type: Schema.Types.ObjectId, ref: 'AiField' }],
    customField: { type: String, default: null, maxlength: 100 },
    additionalInformation: { type: String, default: null, maxlength: 2000 },
    resumeFileId: { type: Schema.Types.ObjectId, required: true },
    resumeFilename: { type: String, required: true, maxlength: 255 },
    resumeSize: { type: Number, required: true, min: 1 },
    status: { type: String, enum: APPLICATION_STATUSES, default: 'pending_interview_booking' },
    /** Only active applications count for duplicate prevention. Archiving sets this false. */
    isActive: { type: Boolean, default: true },
    archivedAt: { type: Date, default: null },
    /** Status to restore when an archived application is recovered. */
    statusBeforeArchive: { type: String, enum: [...APPLICATION_STATUSES, null], default: null },
    /** Set when personal data was removed under the data-retention policy. */
    anonymizedAt: { type: Date, default: null },
  },
  { timestamps: true },
);

applicationSchema.index({ applicationId: 1 }, { unique: true });
// Database-level duplicate prevention: at most one ACTIVE application per email and per phone.
// These partial unique indexes make concurrent duplicate submissions impossible.
applicationSchema.index(
  { normalizedEmail: 1 },
  { unique: true, partialFilterExpression: { isActive: true }, name: 'uniq_active_email' },
);
applicationSchema.index(
  { normalizedPhone: 1 },
  { unique: true, partialFilterExpression: { isActive: true }, name: 'uniq_active_phone' },
);
applicationSchema.index({ status: 1, createdAt: -1 });
applicationSchema.index({ createdAt: -1 });
applicationSchema.index({ selectedDomainIds: 1 });
applicationSchema.index({ selectedFieldIds: 1 });

export type Application = InferSchemaType<typeof applicationSchema>;
export type ApplicationDoc = HydratedDocument<Application>;
export const ApplicationModel = model('Application', applicationSchema, 'applications');

/**
 * Staging record for an uploaded resume, created by the binary upload request and
 * claimed by the application-create request. Unclaimed uploads (and their GridFS
 * files) are removed by the cleanup routine.
 */
const resumeUploadSchema = new Schema(
  {
    fileId: { type: Schema.Types.ObjectId, required: true },
    filename: { type: String, required: true, maxlength: 255 },
    size: { type: Number, required: true, min: 1 },
    uploadTokenHash: { type: String, required: true },
    status: { type: String, enum: ['pending', 'attached'], default: 'pending' },
    applicationId: { type: Schema.Types.ObjectId, ref: 'Application', default: null },
  },
  { timestamps: true },
);
resumeUploadSchema.index({ fileId: 1 }, { unique: true });
resumeUploadSchema.index({ status: 1, createdAt: 1 });

export const ResumeUploadModel = model('ResumeUpload', resumeUploadSchema, 'resume_uploads');
