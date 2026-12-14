import { Types } from 'mongoose';
import type { EligibilityChangeReport, EligibilityMatrix, UpdateEligibilityInput } from '@dv/shared';
import { ApplicationModel, AuditLogModel, DomainModel, InterviewBookingModel, UserModel, type UserDoc } from '../models/index.js';
import { AppError } from '../utils/errors.js';
import { runTransaction } from './transactionService.js';

/** Domain × interviewer eligibility matrix, stored one row per domain document. */
export async function getEligibilityMatrix(): Promise<EligibilityMatrix> {
  const [users, domains] = await Promise.all([
    UserModel.find({ role: 'interviewer' }).select({ name: 1, isActive: 1, rotationPosition: 1 }).sort({ rotationPosition: 1 }).lean(),
    DomainModel.find({ isActive: true }).sort({ category: -1, sortOrder: 1 }).lean(),
  ]);
  const active = new Set(users.filter((u) => u.isActive).map((u) => String(u._id)));
  return {
    interviewers: users.map((u) => ({ id: String(u._id), name: u.name, isActive: u.isActive, rotationPosition: u.rotationPosition ?? null })),
    domains: domains.map((d) => {
      const ids = d.eligibleInterviewerIds.map(String);
      return {
        slug: d.slug,
        name: d.name,
        category: d.category,
        requiredInterviewerCount: d.requiredInterviewerCount,
        eligibleInterviewerIds: ids,
        bookable: ids.filter((id) => active.has(id)).length === d.requiredInterviewerCount,
      };
    }),
  };
}

/**
 * Validate and (unless dryRun) save eligibility changes.
 * Blocking: removing an interviewer from a domain while they hold confirmed upcoming
 * interviews for candidates who selected that domain. Those interviews must be
 * reassigned or rescheduled first, so no active booking is ever left with an ineligible interviewer.
 * Non-blocking warnings: rows that will not be bookable until their interviewer count matches.
 */
export async function updateEligibility(admin: UserDoc, input: UpdateEligibilityInput, now = new Date()): Promise<EligibilityChangeReport> {
  const domains = await DomainModel.find({ slug: { $in: input.domains.map((d) => d.slug) } }).lean();
  if (domains.length !== input.domains.length) throw new AppError(400, 'BAD_REQUEST', 'Unknown domain in the request.');
  const users = await UserModel.find({ role: 'interviewer' }).select({ name: 1, isActive: 1 }).lean();
  const userById = new Map(users.map((u) => [String(u._id), u]));
  for (const d of input.domains) {
    for (const id of d.eligibleInterviewerIds) if (!userById.has(id)) throw new AppError(400, 'BAD_REQUEST', 'Unknown interviewer in the request.');
  }

  const conflicts: EligibilityChangeReport['conflicts'] = [];
  const warnings: string[] = [];

  for (const change of input.domains) {
    const domain = domains.find((d) => d.slug === change.slug)!;
    const removed = domain.eligibleInterviewerIds.map(String).filter((id) => !change.eligibleInterviewerIds.includes(id));
    for (const interviewerId of removed) {
      const appFilter: Record<string, unknown> =
        domain.category === 'ai_in_my_field' ? { applicationType: 'ai_in_my_field', isActive: true } : { selectedDomainIds: domain._id, isActive: true };
      const appIds = await ApplicationModel.find(appFilter as never).distinct('_id');
      const affected = await InterviewBookingModel.find({
        applicationId: { $in: appIds },
        interviewerId: new Types.ObjectId(interviewerId),
        isActive: true,
        bookingStatus: 'confirmed',
        startTime: { $gt: now },
      })
        .select({ bookingId: 1 })
        .lean();
      if (affected.length) {
        conflicts.push({ slug: domain.slug, domainName: domain.name, interviewerName: userById.get(interviewerId)?.name ?? 'Unknown', bookings: affected.map((b) => b.bookingId) });
      }
    }
    const activeCount = change.eligibleInterviewerIds.filter((id) => userById.get(id)?.isActive).length;
    if (activeCount !== change.requiredInterviewerCount) {
      warnings.push(
        `${domain.name}: ${activeCount} active interviewer${activeCount === 1 ? '' : 's'} selected but ${change.requiredInterviewerCount} required — new bookings for this ${domain.category === 'ai_in_my_field' ? 'track' : 'domain'} stay closed until they match.`,
      );
    }
    const inactive = change.eligibleInterviewerIds.filter((id) => userById.get(id) && !userById.get(id)!.isActive);
    if (inactive.length) warnings.push(`${domain.name}: ${inactive.map((id) => userById.get(id)!.name).join(', ')} ${inactive.length === 1 ? 'is' : 'are'} inactive and will not be assigned.`);
  }

  if (conflicts.length || input.dryRun) return { saved: false, conflicts, warnings };

  await runTransaction(async (session) => {
    for (const change of input.domains) {
      await DomainModel.updateOne(
        { slug: change.slug },
        { $set: { eligibleInterviewerIds: change.eligibleInterviewerIds.map((id) => new Types.ObjectId(id)), requiredInterviewerCount: change.requiredInterviewerCount } },
        { session },
      );
    }
    await AuditLogModel.create(
      [{
        actorId: admin._id,
        actorRole: 'admin',
        action: 'eligibility.updated',
        entityType: 'domain',
        entityId: null,
        sanitizedChangeSummary: input.domains.map((d) => ({ slug: d.slug, required: d.requiredInterviewerCount, interviewers: d.eligibleInterviewerIds.map((id) => userById.get(id)?.name) })),
      }],
      { session },
    );
  });
  return { saved: true, conflicts: [], warnings };
}

/** Set the round-robin order. Must list every interviewer exactly once. The pointer position is kept. */
export async function setRotationOrder(admin: UserDoc, order: string[]) {
  const users = await UserModel.find({ role: 'interviewer' }).select({ _id: 1, name: 1 }).lean();
  if (users.length !== order.length || !users.every((u) => order.includes(String(u._id)))) {
    throw new AppError(400, 'BAD_REQUEST', 'The order must include every interviewer exactly once.');
  }
  await runTransaction(async (session) => {
    // Two passes keep the unique position index satisfied while positions are swapped.
    for (const [i, id] of order.entries()) await UserModel.updateOne({ _id: id }, { $set: { rotationPosition: 10_000 + i } }, { session });
    for (const [i, id] of order.entries()) await UserModel.updateOne({ _id: id }, { $set: { rotationPosition: i } }, { session });
    await AuditLogModel.create(
      [{ actorId: admin._id, actorRole: 'admin', action: 'rotation.reordered', entityType: 'rotation', entityId: 'global', sanitizedChangeSummary: { order: order.map((id) => users.find((u) => String(u._id) === id)?.name) } }],
      { session },
    );
  });
  return getEligibilityMatrix();
}
