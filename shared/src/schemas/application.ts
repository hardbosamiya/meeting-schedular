import { z } from 'zod';
import { ADDITIONAL_INFO_MAX_LENGTH } from '../constants/limits.js';
import { OTHER_FIELD_SLUG } from '../constants/catalog.js';
import {
  customFieldSchema,
  emailSchema,
  fullNameSchema,
  phoneSchema,
  slugSchema,
  uniqueList,
} from './common.js';

const candidateFields = {
  fullName: fullNameSchema,
  email: emailSchema,
  phone: phoneSchema,
  additionalInformation: z
    .string()
    .trim()
    .max(ADDITIONAL_INFO_MAX_LENGTH, `Please keep this under ${ADDITIONAL_INFO_MAX_LENGTH} characters`)
    .optional()
    .transform((v) => (v ? v : undefined)),
  /** Returned by the resume upload endpoint. */
  resumeUploadId: z.string().regex(/^[a-f0-9]{24}$/i, 'Please upload your resume'),
  /** Single-use secret proving the caller performed the upload. */
  resumeUploadToken: z.string().min(32).max(128),
};

export const internshipApplicationSchema = z.object({
  applicationType: z.literal('internship_domain'),
  domainSlugs: uniqueList(slugSchema, 'Please select at least one internship domain'),
  ...candidateFields,
});

export const aiFieldApplicationSchema = z.object({
  applicationType: z.literal('ai_in_my_field'),
  fieldSlugs: uniqueList(slugSchema, 'Please select at least one field'),
  customField: z.string().optional(),
  ...candidateFields,
});

/**
 * Both application types. A discriminated union reports errors against the real
 * field paths (domainSlugs, email, ...) so the form can show them inline.
 * "Other" requires a custom field name; without "Other" any custom field is dropped.
 */
export const createApplicationSchema = z
  .discriminatedUnion('applicationType', [internshipApplicationSchema, aiFieldApplicationSchema])
  .transform((value, ctx) => {
    if (value.applicationType !== 'ai_in_my_field') return value;
    if (!value.fieldSlugs.includes(OTHER_FIELD_SLUG)) return { ...value, customField: undefined };
    const parsed = customFieldSchema.safeParse(value.customField ?? '');
    if (!parsed.success) {
      ctx.addIssue({ code: 'custom', path: ['customField'], message: 'Please specify your field' });
      return z.NEVER;
    }
    return { ...value, customField: parsed.data };
  });

export type CreateApplicationInput = z.infer<typeof createApplicationSchema>;

/**
 * Request a fresh secure link. The candidate may identify the application by the
 * email or phone they used; the link is always sent to the email registered on it.
 */
export const recoverApplicationSchema = z
  .object({
    email: emailSchema.optional(),
    phone: phoneSchema.optional(),
  })
  .refine((v) => Boolean(v.email || v.phone), { message: 'Please enter your email address', path: ['email'] });
export type RecoverApplicationInput = z.infer<typeof recoverApplicationSchema>;

/** Public response after a successful application. Contains no internal data. */
export interface ApplicationCreatedResponse {
  application: {
    applicationId: string;
    fullName: string;
    applicationType: 'internship_domain' | 'ai_in_my_field';
    selections: { slug: string; name: string }[];
    customField: string | null;
  };
  acknowledgmentEmail: 'sent' | 'failed';
}

export interface ResumeUploadResponse {
  uploadId: string;
  uploadToken: string;
  filename: string;
  size: number;
}
