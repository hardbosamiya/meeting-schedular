import { Schema, model, type InferSchemaType, type HydratedDocument } from 'mongoose';
import { ROLES } from '@dv/shared';

/**
 * Staff accounts (administrators and interviewers). Candidates never have accounts.
 * Interviewer domain eligibility is stored on the Domain documents (one atomic
 * document per matrix row) rather than duplicated here; see DATABASE_SCHEMA.md.
 */
const userSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 100 },
    email: { type: String, required: true, trim: true, lowercase: true, maxlength: 254 },
    /** Argon2id hash. Null until the account-setup link is used. Never selected by default. */
    passwordHash: { type: String, default: null, select: false },
    role: { type: String, enum: ROLES, required: true },
    isActive: { type: Boolean, default: true },
    /** Order in the interviewer rotation (0-based). Admins have null. */
    rotationPosition: { type: Number, default: null, min: 0 },
    mustChangePassword: { type: Boolean, default: false },
    passwordChangedAt: { type: Date, default: null },
    lastLoginAt: { type: Date, default: null },
    failedLoginCount: { type: Number, default: 0 },
    lockedUntil: { type: Date, default: null },
  },
  { timestamps: true },
);

userSchema.index({ email: 1 }, { unique: true });
userSchema.index(
  { rotationPosition: 1 },
  { unique: true, partialFilterExpression: { role: 'interviewer', rotationPosition: { $type: 'number' } } },
);
userSchema.index({ role: 1, isActive: 1 });

export type User = InferSchemaType<typeof userSchema>;
export type UserDoc = HydratedDocument<User>;
export const UserModel = model('User', userSchema, 'users');

/** Opaque server-side staff sessions. The cookie holds a random token; only its hash is stored. */
const sessionSchema = new Schema(
  {
    tokenHash: { type: String, required: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    role: { type: String, enum: ROLES, required: true },
    expiresAt: { type: Date, required: true },
    lastSeenAt: { type: Date, default: () => new Date() },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);
sessionSchema.index({ tokenHash: 1 }, { unique: true });
sessionSchema.index({ userId: 1 });
sessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const SessionModel = model('Session', sessionSchema, 'sessions');
