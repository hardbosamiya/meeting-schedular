import { z } from 'zod';
import {
  CUSTOM_FIELD_MAX_LENGTH,
  EMAIL_MAX_LENGTH,
  NAME_MAX_LENGTH,
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
} from '../constants/limits.js';
import { SLOT_IDS } from '../constants/scheduling.js';
import { isValidDateString } from '../utils/ist.js';
import { PERSON_NAME_PATTERN, normalizeEmail, normalizePhone, normalizeWhitespace } from '../utils/normalize.js';

export const slugSchema = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Invalid identifier');

export const fullNameSchema = z
  .string({ error: 'Full name is required' })
  .transform(normalizeWhitespace)
  .pipe(
    z
      .string()
      .min(2, 'Please enter your full name')
      .max(NAME_MAX_LENGTH, `Name must be at most ${NAME_MAX_LENGTH} characters`)
      .regex(PERSON_NAME_PATTERN, 'Name can contain letters, spaces, apostrophes, hyphens and periods only'),
  );

export const emailSchema = z
  .string({ error: 'Email address is required' })
  .trim()
  .min(1, 'Email address is required')
  .max(EMAIL_MAX_LENGTH, 'Email address is too long')
  .pipe(z.email('Please enter a valid email address'))
  .transform(normalizeEmail);

/** Accepts Indian numbers with or without +91, or any valid international number with a + prefix. Outputs E.164. */
export const phoneSchema = z
  .string({ error: 'Phone number is required' })
  .trim()
  .min(1, 'Phone number is required')
  .transform((value, ctx) => {
    const normalized = normalizePhone(value);
    if (!normalized) {
      ctx.addIssue({ code: 'custom', message: 'Please enter a valid phone number' });
      return z.NEVER;
    }
    return normalized;
  });

export const customFieldSchema = z
  .string()
  .transform(normalizeWhitespace)
  .pipe(z.string().min(2, 'Please specify your field').max(CUSTOM_FIELD_MAX_LENGTH));

export const dateStringSchema = z
  .string()
  .refine(isValidDateString, 'Invalid date (expected YYYY-MM-DD)');

export const slotIdSchema = z
  .number()
  .int()
  .refine((v) => SLOT_IDS.includes(v), 'Invalid interview slot');

export const objectIdSchema = z.string().regex(/^[a-f0-9]{24}$/i, 'Invalid identifier');

export const passwordSchema = z
  .string()
  .min(PASSWORD_MIN_LENGTH, `Password must be at least ${PASSWORD_MIN_LENGTH} characters`)
  .max(PASSWORD_MAX_LENGTH, `Password must be at most ${PASSWORD_MAX_LENGTH} characters`)
  .refine((v) => /[a-z]/.test(v) && /[A-Z]/.test(v) && /\d/.test(v), 'Password must include upper-case, lower-case and a number');

/** HTTPS-only meeting URL with no embedded credentials. */
export const meetingUrlSchema = z
  .string()
  .trim()
  .max(2048)
  .refine((value) => {
    try {
      const u = new URL(value);
      return u.protocol === 'https:' && !u.username && !u.password && u.hostname.includes('.');
    } catch {
      return false;
    }
  }, 'Please enter a valid https:// meeting link');

/** A non-empty list with no duplicate entries. */
export function uniqueList<T extends z.ZodType<string>>(item: T, requiredMessage: string) {
  return z
    .array(item)
    .min(1, requiredMessage)
    .max(50)
    .refine((list) => new Set(list).size === list.length, 'Duplicate selections are not allowed');
}
