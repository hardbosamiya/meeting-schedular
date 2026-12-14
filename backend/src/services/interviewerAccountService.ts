import type { Types } from 'mongoose';
import type { InterviewerAccount } from '@dv/shared';
import { AuditLogModel, DomainModel, InterviewBookingModel, UserModel, type UserDoc } from '../models/index.js';
import { AppError } from '../utils/errors.js';
import { sendPasswordLink } from './authService.js';

/**
 * Administrator management of interviewer accounts. Interviewers never self-register.
 * New accounts receive a single-use set-password link by email (no plaintext passwords).
 */

async function toAccount(u: UserDoc | (Record<string, unknown> & { _id: Types.ObjectId }), now = new Date()): Promise<InterviewerAccount> {
  const user = u as unknown as UserDoc & { passwordHash?: string | null; createdAt: Date };
  const [upcoming, completed, domains] = await Promise.all([
    InterviewBookingModel.countDocuments({ interviewerId: user._id, isActive: true, bookingStatus: 'confirmed', startTime: { $gt: now } }),
    InterviewBookingModel.countDocuments({ interviewerId: user._id, bookingStatus: { $in: ['completed', 'no_show'] } }),
    DomainModel.find({ eligibleInterviewerIds: user._id }).select({ name: 1, sortOrder: 1 }).sort({ sortOrder: 1 }).lean(),
  ]);
  return {
    id: String(user._id),
    name: user.name,
    email: user.email,
    isActive: user.isActive,
    rotationPosition: user.rotationPosition ?? null,
    accountSetUp: Boolean(user.passwordHash),
    lastLoginAt: user.lastLoginAt ? new Date(user.lastLoginAt).toISOString() : null,
    createdAt: new Date(user.createdAt).toISOString(),
    upcomingInterviews: upcoming,
    completedInterviews: completed,
    eligibleDomains: domains.map((d) => d.name),
  };
}

export async function listInterviewers(): Promise<InterviewerAccount[]> {
  const users = await UserModel.find({ role: 'interviewer' }).select('+passwordHash').sort({ rotationPosition: 1 });
  return Promise.all(users.map((u) => toAccount(u)));
}

export async function createInterviewer(admin: UserDoc, input: { name: string; email: string }) {
  if (await UserModel.exists({ email: input.email })) {
    throw new AppError(409, 'CONFLICT', 'A staff account with this email already exists.');
  }
  const last = await UserModel.findOne({ role: 'interviewer', rotationPosition: { $ne: null } }).sort({ rotationPosition: -1 }).lean();
  const rotationPosition = typeof last?.rotationPosition === 'number' ? last.rotationPosition + 1 : 0;
  let user: UserDoc;
  try {
    user = await UserModel.create({ name: input.name, email: input.email, role: 'interviewer', isActive: true, rotationPosition, passwordHash: null });
  } catch (err) {
    if ((err as { code?: number }).code === 11000) throw new AppError(409, 'CONFLICT', 'A staff account with this email already exists.');
    throw err;
  }
  await AuditLogModel.create({
    actorId: admin._id,
    actorRole: 'admin',
    action: 'interviewer.created',
    entityType: 'user',
    entityId: String(user._id),
    sanitizedChangeSummary: { name: user.name, email: user.email, rotationPosition },
  });
  const email = await sendPasswordLink(user, 'staff_account_setup');
  return { interviewer: await toAccount(await UserModel.findById(user._id).select('+passwordHash').orFail()), setupEmail: email.status };
}

export async function updateInterviewer(admin: UserDoc, id: string, input: { name?: string; isActive?: boolean }, now = new Date()) {
  const user = await UserModel.findOne({ _id: id, role: 'interviewer' }).select('+passwordHash');
  if (!user) throw new AppError(404, 'NOT_FOUND', 'Interviewer not found.');
  const changes: Record<string, unknown> = {};

  if (input.isActive === false && user.isActive) {
    // Never silently leave future interviews without an interviewer.
    const future = await InterviewBookingModel.countDocuments({ interviewerId: user._id, isActive: true, bookingStatus: 'confirmed', startTime: { $gt: now } });
    if (future > 0) {
      throw new AppError(
        409,
        'CONFLICT',
        `This interviewer has ${future} upcoming interview${future === 1 ? '' : 's'}. Reassign or cancel them before deactivating the account.`,
      );
    }
  }
  if (input.name !== undefined && input.name !== user.name) {
    changes.name = { from: user.name, to: input.name };
    user.name = input.name;
  }
  if (input.isActive !== undefined && input.isActive !== user.isActive) {
    changes.isActive = { from: user.isActive, to: input.isActive };
    user.isActive = input.isActive;
  }
  await user.save();
  if (Object.keys(changes).length) {
    await AuditLogModel.create({
      actorId: admin._id,
      actorRole: 'admin',
      action: 'interviewer.updated',
      entityType: 'user',
      entityId: String(user._id),
      sanitizedChangeSummary: changes,
    });
  }
  return toAccount(user, now);
}

export async function sendInterviewerPasswordLink(admin: UserDoc, id: string) {
  const user = await UserModel.findOne({ _id: id, role: 'interviewer' }).select('+passwordHash');
  if (!user) throw new AppError(404, 'NOT_FOUND', 'Interviewer not found.');
  if (!user.isActive) throw new AppError(409, 'CONFLICT', 'Activate the account before sending a password link.');
  const result = await sendPasswordLink(user, user.passwordHash ? 'staff_password_reset' : 'staff_account_setup');
  await AuditLogModel.create({ actorId: admin._id, actorRole: 'admin', action: 'interviewer.password_link_sent', entityType: 'user', entityId: String(user._id) });
  return { emailStatus: result.status };
}
