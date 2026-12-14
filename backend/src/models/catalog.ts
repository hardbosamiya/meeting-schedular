import { Schema, model, type InferSchemaType } from 'mongoose';
import { DOMAIN_CATEGORIES } from '@dv/shared';

/**
 * Internship domains plus the single "AI in my field" eligibility row.
 * Each document is one row of the admin eligibility matrix, so a row is updated atomically.
 */
const domainSchema = new Schema(
  {
    slug: { type: String, required: true, trim: true },
    name: { type: String, required: true, trim: true, maxlength: 100 },
    description: { type: String, default: '', maxlength: 500 },
    icon: { type: String, default: 'Briefcase', maxlength: 50 },
    category: { type: String, enum: DOMAIN_CATEGORIES, required: true },
    isActive: { type: Boolean, default: true },
    sortOrder: { type: Number, default: 0 },
    /** Interviewers qualified to interview for this domain. */
    eligibleInterviewerIds: [{ type: Schema.Types.ObjectId, ref: 'User' }],
    /**
     * Exact number of active eligible interviewers required before this domain is bookable
     * (initially 5, Full Stack 3, IoT 1). Admin-editable so the team can grow without code changes.
     */
    requiredInterviewerCount: { type: Number, required: true, min: 1 },
  },
  { timestamps: true },
);
domainSchema.index({ slug: 1 }, { unique: true });
domainSchema.index({ category: 1, isActive: 1, sortOrder: 1 });

export type Domain = InferSchemaType<typeof domainSchema>;
export const DomainModel = model('Domain', domainSchema, 'domains');

const aiFieldSchema = new Schema(
  {
    slug: { type: String, required: true, trim: true },
    name: { type: String, required: true, trim: true, maxlength: 100 },
    isActive: { type: Boolean, default: true },
    sortOrder: { type: Number, default: 0 },
  },
  { timestamps: true },
);
aiFieldSchema.index({ slug: 1 }, { unique: true });

export type AiField = InferSchemaType<typeof aiFieldSchema>;
export const AiFieldModel = model('AiField', aiFieldSchema, 'ai_fields');
