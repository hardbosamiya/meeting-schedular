import type { Types } from 'mongoose';
import { AI_IN_MY_FIELD_DOMAIN } from '@dv/shared';
import { DomainModel, UserModel } from '../models/index.js';

/**
 * Interviewer eligibility for an application's selection.
 *
 * The assigned interviewer must be eligible for EVERY selected domain, so the
 * eligible set is the intersection of each domain's active eligible interviewers.
 * "AI in my field" applications use the single "ai-in-my-field" eligibility row.
 */

export interface EligibilityResult {
  /** True when every involved domain has exactly its required number of active eligible interviewers. */
  configured: boolean;
  /** Names of domains whose interviewer configuration is not complete yet. */
  unconfiguredDomains: string[];
  /** Active interviewers eligible for all selected domains, ordered by rotation position. */
  interviewerIds: Types.ObjectId[];
  /** Same interviewers with their rotation positions (for the round-robin). */
  interviewers: { _id: Types.ObjectId; rotationPosition: number }[];
}

export async function eligibilityDomainIdsFor(
  applicationType: 'internship_domain' | 'ai_in_my_field',
  selectedDomainIds: Types.ObjectId[],
): Promise<Types.ObjectId[]> {
  if (applicationType === 'internship_domain') return selectedDomainIds;
  const row = await DomainModel.findOne({ slug: AI_IN_MY_FIELD_DOMAIN.slug }).select({ _id: 1 }).lean();
  if (!row) throw new Error('The "AI in my field" eligibility row is missing; run npm run db:setup.');
  return [row._id];
}

export async function resolveEligibility(domainIds: Types.ObjectId[]): Promise<EligibilityResult> {
  const [domains, interviewers] = await Promise.all([
    DomainModel.find({ _id: { $in: domainIds } })
      .select({ name: 1, eligibleInterviewerIds: 1, requiredInterviewerCount: 1 })
      .lean(),
    UserModel.find({ role: 'interviewer', isActive: true })
      .select({ _id: 1, rotationPosition: 1 })
      .sort({ rotationPosition: 1 })
      .lean(),
  ]);

  const active = new Set(interviewers.map((u) => String(u._id)));
  const unconfiguredDomains: string[] = [];
  let intersection: Set<string> | undefined;

  for (const d of domains) {
    const eligible = new Set(d.eligibleInterviewerIds.map(String).filter((id) => active.has(id)));
    if (eligible.size !== d.requiredInterviewerCount) unconfiguredDomains.push(d.name);
    const previous: Set<string> | undefined = intersection;
    intersection = previous ? new Set([...previous].filter((id: string) => eligible.has(id))) : eligible;
  }
  if (domains.length !== domainIds.length) unconfiguredDomains.push('(unknown domain)');

  const ids = intersection ?? new Set<string>();
  return {
    configured: unconfiguredDomains.length === 0,
    unconfiguredDomains,
    interviewerIds: interviewers.filter((u) => ids.has(String(u._id))).map((u) => u._id),
    interviewers: interviewers
      .filter((u) => ids.has(String(u._id)) && typeof u.rotationPosition === 'number')
      .map((u) => ({ _id: u._id, rotationPosition: u.rotationPosition as number })),
  };
}
