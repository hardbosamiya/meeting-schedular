import { z } from 'zod';
import {
  ADDITIONAL_INFO_MAX_LENGTH,
  OTHER_FIELD_SLUG,
  RESUME_MAX_BYTES,
  customFieldSchema,
  emailSchema,
  fullNameSchema,
  normalizePhone,
} from '@dv/shared';

/** Phone as typed in the form: local Indian numbers get +91; numbers typed with + are kept. */
export function phoneWithCountryCode(raw: string): string {
  const v = raw.trim();
  return v.startsWith('+') ? v : `+91${v.replace(/^0+/, '')}`;
}

/**
 * Client-side form schema, built from the same shared rules the server uses.
 * The resume is a File here; it becomes an upload id/token before submission.
 */
export const applicationFormSchema = z
  .object({
    applicationType: z.enum(['internship_domain', 'ai_in_my_field']),
    domainSlugs: z.array(z.string()),
    fieldSlugs: z.array(z.string()),
    customField: z.string(),
    fullName: fullNameSchema,
    email: emailSchema,
    phone: z
      .string()
      .trim()
      .min(1, 'Phone number is required')
      .refine((v) => normalizePhone(phoneWithCountryCode(v)) !== null, 'Please enter a valid phone number'),
    additionalInformation: z.string().max(ADDITIONAL_INFO_MAX_LENGTH, `Please keep this under ${ADDITIONAL_INFO_MAX_LENGTH} characters`),
    resume: z
      .instanceof(File, { message: 'Please upload your resume (PDF)' })
      .refine((f) => f.name.toLowerCase().endsWith('.pdf') && (f.type === '' || f.type === 'application/pdf'), 'Only PDF files are accepted')
      .refine((f) => f.size <= RESUME_MAX_BYTES, 'The resume must be 4 MB or smaller')
      .refine((f) => f.size > 0, 'The selected file is empty')
      .nullable()
      .refine((f) => f !== null, 'Please upload your resume (PDF)'),
  })
  .superRefine((v, ctx) => {
    if (v.applicationType === 'internship_domain' && v.domainSlugs.length === 0) {
      ctx.addIssue({ code: 'custom', path: ['domainSlugs'], message: 'Please select at least one internship domain' });
    }
    if (v.applicationType === 'ai_in_my_field') {
      if (v.fieldSlugs.length === 0) {
        ctx.addIssue({ code: 'custom', path: ['fieldSlugs'], message: 'Please select at least one field' });
      }
      if (v.fieldSlugs.includes(OTHER_FIELD_SLUG) && !customFieldSchema.safeParse(v.customField).success) {
        ctx.addIssue({ code: 'custom', path: ['customField'], message: 'Please specify your field' });
      }
    }
  });

export type ApplicationFormInput = z.input<typeof applicationFormSchema>;
export type ApplicationFormValues = z.output<typeof applicationFormSchema>;

export const emptyApplicationForm: ApplicationFormInput = {
  applicationType: 'internship_domain',
  domainSlugs: [],
  fieldSlugs: [],
  customField: '',
  fullName: '',
  email: '',
  phone: '',
  additionalInformation: '',
  resume: null,
};
