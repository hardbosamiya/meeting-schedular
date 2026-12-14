/** Enumerations shared by frontend, backend and the database. Values are stored verbatim in MongoDB. */

export const ROLES = ['admin', 'interviewer'] as const;
export type Role = (typeof ROLES)[number];

export const APPLICATION_TYPES = ['internship_domain', 'ai_in_my_field'] as const;
export type ApplicationType = (typeof APPLICATION_TYPES)[number];

export const APPLICATION_STATUSES = [
  'pending_interview_booking',
  'interview_booked',
  'interview_completed',
  'cancelled',
  'closed',
  'archived',
] as const;
export type ApplicationStatus = (typeof APPLICATION_STATUSES)[number];

export const INTERVIEW_MODES = ['online', 'offline'] as const;
export type InterviewMode = (typeof INTERVIEW_MODES)[number];

export const BOOKING_STATUSES = ['confirmed', 'completed', 'cancelled', 'no_show'] as const;
export type BookingStatus = (typeof BOOKING_STATUSES)[number];

export const ATTENDANCE_OPTIONS = ['present', 'absent'] as const;
export type Attendance = (typeof ATTENDANCE_OPTIONS)[number];

export const SELECTION_STATUSES = ['pending', 'selected', 'rejected', 'on_hold'] as const;
export type SelectionStatus = (typeof SELECTION_STATUSES)[number];

export const EMAIL_TYPES = [
  'application_acknowledgment',
  'booking_confirmation',
  'meeting_link',
  'reschedule_confirmation',
  'cancellation',
  'booking_recovery',
  'staff_account_setup',
  'staff_password_reset',
  'smtp_test',
] as const;
export type EmailType = (typeof EMAIL_TYPES)[number];

export const EMAIL_STATUSES = ['pending', 'sent', 'failed'] as const;
export type EmailStatus = (typeof EMAIL_STATUSES)[number];

export const TOKEN_PURPOSES = ['candidate_booking', 'staff_account_setup', 'staff_password_reset'] as const;
export type TokenPurpose = (typeof TOKEN_PURPOSES)[number];

export const DOMAIN_CATEGORIES = ['internship', 'ai_in_my_field'] as const;
export type DomainCategory = (typeof DOMAIN_CATEGORIES)[number];

/** Stable machine-readable API error codes. Documented in docs/API_DOCUMENTATION.md. */
export const ERROR_CODES = [
  'VALIDATION_ERROR',
  'BAD_REQUEST',
  'UNAUTHENTICATED',
  'FORBIDDEN',
  'CSRF_FAILED',
  'NOT_FOUND',
  'CONFLICT',
  'DUPLICATE_APPLICATION',
  'SLOT_FULL',
  'NO_COMMON_INTERVIEWER',
  'BOOKING_NOT_ALLOWED',
  'RESCHEDULE_NOT_ALLOWED',
  'PAYLOAD_TOO_LARGE',
  'UNSUPPORTED_MEDIA_TYPE',
  'RATE_LIMITED',
  'SERVICE_UNAVAILABLE',
  'INTERNAL_ERROR',
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];
