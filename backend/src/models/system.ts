import { Schema, model, type InferSchemaType } from 'mongoose';
import { EMAIL_STATUSES, EMAIL_TYPES, ROLES, TOKEN_PURPOSES } from '@dv/shared';

/**
 * Hashed single-purpose access tokens (candidate booking links, staff account setup
 * and password reset). The raw token exists only in the email; it is never stored or logged.
 */
const accessTokenSchema = new Schema(
  {
    tokenHash: { type: String, required: true },
    purpose: { type: String, enum: TOKEN_PURPOSES, required: true },
    applicationId: { type: Schema.Types.ObjectId, ref: 'Application', default: null },
    userId: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    expiresAt: { type: Date, required: true },
    revokedAt: { type: Date, default: null },
    usedAt: { type: Date, default: null },
    lastUsedAt: { type: Date, default: null },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);
accessTokenSchema.index({ tokenHash: 1 }, { unique: true });
accessTokenSchema.index({ applicationId: 1, purpose: 1 });
accessTokenSchema.index({ userId: 1, purpose: 1 });
// Expired tokens are deleted 30 days after expiry (kept briefly for audit/troubleshooting).
accessTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 30 * 24 * 3600 });

export const AccessTokenModel = model('AccessToken', accessTokenSchema, 'access_tokens');

/** Stored outcome of an idempotent request, replayed for retries with the same key. */
const idempotencyKeySchema = new Schema(
  {
    /** sha256(scope + ":" + client key) */
    keyHash: { type: String, required: true },
    scope: { type: String, required: true },
    /** sha256 of the request payload; a reused key with a different payload is rejected. */
    requestHash: { type: String, required: true },
    state: { type: String, enum: ['in_progress', 'completed'], default: 'in_progress' },
    responseStatus: { type: Number, default: null },
    responseBody: { type: Schema.Types.Mixed, default: null },
    expiresAt: { type: Date, required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);
idempotencyKeySchema.index({ keyHash: 1 }, { unique: true });
idempotencyKeySchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const IdempotencyKeyModel = model('IdempotencyKey', idempotencyKeySchema, 'idempotency_keys');

/** Fixed-window rate-limit counters, shared by every serverless instance. */
const rateLimitSchema = new Schema({
  key: { type: String, required: true },
  count: { type: Number, required: true, default: 0 },
  expiresAt: { type: Date, required: true },
});
rateLimitSchema.index({ key: 1 }, { unique: true });
rateLimitSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const RateLimitModel = model('RateLimit', rateLimitSchema, 'rate_limits');

/** Every email the system attempts to send, with delivery status for monitoring and retry. */
const emailLogSchema = new Schema(
  {
    recipient: { type: String, required: true, maxlength: 254 },
    emailType: { type: String, enum: EMAIL_TYPES, required: true },
    subject: { type: String, required: true, maxlength: 300 },
    relatedApplicationId: { type: Schema.Types.ObjectId, ref: 'Application', default: null },
    relatedBookingId: { type: Schema.Types.ObjectId, ref: 'InterviewBooking', default: null },
    relatedUserId: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    status: { type: String, enum: EMAIL_STATUSES, default: 'pending' },
    attempts: { type: Number, default: 0 },
    failureReason: { type: String, default: null, maxlength: 500 },
    lastAttemptAt: { type: Date, default: null },
    sentAt: { type: Date, default: null },
    providerMessageId: { type: String, default: null },
  },
  { timestamps: true },
);
emailLogSchema.index({ status: 1, createdAt: -1 });
emailLogSchema.index({ relatedApplicationId: 1 });
emailLogSchema.index({ createdAt: -1 });

export const EmailLogModel = model('EmailLog', emailLogSchema, 'email_logs');

/** Append-only audit trail of staff actions. Summaries never contain secrets or resume data. */
const auditLogSchema = new Schema(
  {
    actorId: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    actorRole: { type: String, enum: [...ROLES, 'candidate', 'system'], required: true },
    action: { type: String, required: true, maxlength: 100 },
    entityType: { type: String, required: true, maxlength: 50 },
    entityId: { type: String, default: null, maxlength: 100 },
    sanitizedChangeSummary: { type: Schema.Types.Mixed, default: null },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);
auditLogSchema.index({ createdAt: -1 });
auditLogSchema.index({ entityType: 1, entityId: 1, createdAt: -1 });
auditLogSchema.index({ actorId: 1, createdAt: -1 });

export const AuditLogModel = model('AuditLog', auditLogSchema, 'audit_logs');

const faqSchema = new Schema(
  {
    question: { type: String, required: true, maxlength: 300 },
    answer: { type: String, required: true, maxlength: 2000 },
  },
  { _id: false },
);

/** Single settings document (key "global"), editable by administrators. */
const systemSettingsSchema = new Schema(
  {
    key: { type: String, required: true, default: 'global' },
    companyName: { type: String, default: 'DATA VIDWAN', maxlength: 100 },
    companyEmail: { type: String, default: null, maxlength: 254 },
    companyPhone: { type: String, default: null, maxlength: 32 },
    /** Fixed office address for offline interviews. Offline booking stays disabled while empty. */
    officeAddress: { type: String, default: null, maxlength: 1000 },
    officeMapUrl: { type: String, default: null, maxlength: 2048 },
    about: {
      heading: { type: String, default: 'About DATA VIDWAN', maxlength: 200 },
      body: { type: String, default: '', maxlength: 5000 },
      isPlaceholder: { type: Boolean, default: true },
    },
    faqs: { type: [faqSchema], default: [] },
    privacyPolicy: { type: String, default: '', maxlength: 50000 },
    termsAndConditions: { type: String, default: '', maxlength: 50000 },
    /** Resumes and personal data of closed applications are purged after this many months. */
    dataRetentionMonths: { type: Number, default: 12, min: 1, max: 120 },
    /** Optional extra paragraph per candidate email type, edited by administrators. */
    emailNotes: { type: Schema.Types.Mixed, default: {} },
    updatedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true },
);
systemSettingsSchema.index({ key: 1 }, { unique: true });

export type SystemSettings = InferSchemaType<typeof systemSettingsSchema>;
export const SystemSettingsModel = model('SystemSettings', systemSettingsSchema, 'system_settings');
