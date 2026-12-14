import type { PublicDomain, PublicField, PublicSettings } from '@dv/shared';
import { AiFieldModel, DomainModel, SystemSettingsModel } from '../models/index.js';

/**
 * Read models for the public website. Responses are built field-by-field so no
 * internal data (eligibility, interviewer ids, timestamps) can leak.
 */

export async function listPublicDomains(): Promise<PublicDomain[]> {
  const docs = await DomainModel.find({ category: 'internship', isActive: true })
    .sort({ sortOrder: 1 })
    .select({ slug: 1, name: 1, description: 1, icon: 1 })
    .lean();
  return docs.map((d) => ({ slug: d.slug, name: d.name, description: d.description ?? '', icon: d.icon ?? 'Briefcase' }));
}

export async function listPublicFields(): Promise<PublicField[]> {
  const docs = await AiFieldModel.find({ isActive: true }).sort({ sortOrder: 1 }).select({ slug: 1, name: 1 }).lean();
  return docs.map((f) => ({ slug: f.slug, name: f.name }));
}

export async function getPublicSettings(): Promise<PublicSettings> {
  const s = await SystemSettingsModel.findOne({ key: 'global' }).lean();
  const officeAddress = s?.officeAddress?.trim() ? s.officeAddress.trim() : null;
  return {
    companyName: s?.companyName ?? 'DATA VIDWAN',
    companyEmail: s?.companyEmail ?? null,
    companyPhone: s?.companyPhone ?? null,
    officeAddress,
    officeMapUrl: officeAddress ? (s?.officeMapUrl ?? null) : null,
    // Offline interviews cannot be booked until a real office address is configured.
    offlineInterviewsEnabled: officeAddress !== null,
    about: {
      heading: s?.about?.heading ?? 'About DATA VIDWAN',
      body: s?.about?.body ?? '',
      isPlaceholder: s?.about?.isPlaceholder ?? true,
    },
    faqs: (s?.faqs ?? []).map((f) => ({ question: f.question, answer: f.answer })),
  };
}

export async function getLegalDocument(kind: 'privacy' | 'terms'): Promise<{ content: string }> {
  const s = await SystemSettingsModel.findOne({ key: 'global' })
    .select({ privacyPolicy: 1, termsAndConditions: 1 })
    .lean();
  return { content: (kind === 'privacy' ? s?.privacyPolicy : s?.termsAndConditions) ?? '' };
}
