import { z } from 'zod';
import {
  APPLICATION_STATUSES,
  APPLICATION_TYPES,
  EMAIL_STATUSES,
  EMAIL_TYPES,
  INTERVIEW_MODES,
  SELECTION_STATUSES,
  type ApplicationStatus,
  type ApplicationType,
  type BookingStatus,
  type EmailStatus,
  type EmailType,
  type InterviewMode,
  type SelectionStatus,
} from '../constants/enums.js';
import {
  dateStringSchema,
  emailSchema,
  fullNameSchema,
  objectIdSchema,
  phoneSchema,
  slotIdSchema,
  slugSchema,
  uniqueList,
} from './common.js';
import { ADDITIONAL_INFO_MAX_LENGTH, CUSTOM_FIELD_MAX_LENGTH } from '../constants/limits.js';

const page = {
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
};

// ---------- Dashboard ----------

export interface CountItem {
  key: string;
  label: string;
  count: number;
}

export interface AdminDashboard {
  totals: {
    applications: number;
    awaitingBooking: number;
    bookedInterviews: number;
    todaysInterviews: number;
    upcomingInterviews: number;
    completedInterviews: number;
    selected: number;
    rejected: number;
    onHold: number;
    absent: number;
    online: number;
    offline: number;
  };
  /** Seats reserved vs. capacity over the current 7-day booking window. */
  slotUtilization: { reserved: number; capacity: number; days: { date: string; reserved: number; capacity: number }[] };
  interviewerWorkload: { interviewerId: string; name: string; isActive: boolean; upcoming: number; completed: number; total: number }[];
  rotation: { nextPosition: number; nextInterviewerName: string | null; lastAssignedName: string | null; version: number };
  analytics: {
    /** Multi-selection: one application with several domains counts once per domain. */
    applicationsByDomain: CountItem[];
    applicationsByField: CountItem[];
    dailyApplications: { date: string; count: number }[];
    dailyBookings: { date: string; count: number }[];
    completion: { pastInterviews: number; completed: number; absent: number; awaitingEvaluation: number };
    selection: CountItem[];
    morningVsAfternoon: CountItem[];
    onlineVsOffline: CountItem[];
  };
}

// ---------- Applications ----------

export const adminApplicationListSchema = z.object({
  q: z.string().trim().max(100).optional(),
  type: z.enum(APPLICATION_TYPES).optional(),
  domain: slugSchema.optional(),
  field: slugSchema.optional(),
  status: z.enum(APPLICATION_STATUSES).optional(),
  from: dateStringSchema.optional(),
  to: dateStringSchema.optional(),
  archived: z.enum(['active', 'archived', 'all']).default('active'),
  ...page,
});
export type AdminApplicationListQuery = z.infer<typeof adminApplicationListSchema>;

export interface AdminApplicationRow {
  id: string;
  applicationId: string;
  fullName: string;
  email: string;
  phone: string;
  applicationType: ApplicationType;
  selections: string[];
  createdAt: string;
  status: ApplicationStatus;
  isActive: boolean;
  booking: { bookingId: string; interviewDate: string; timeLabel: string; interviewMode: InterviewMode; status: BookingStatus } | null;
  interviewerName: string | null;
  selectionStatus: SelectionStatus | null;
}

export interface AdminApplicationDetail extends AdminApplicationRow {
  selectionSlugs: string[];
  customField: string | null;
  additionalInformation: string | null;
  resumeFilename: string;
  resumeSize: number;
  archivedAt: string | null;
  bookingHistory: { bookingId: string; interviewDate: string; timeLabel: string; status: BookingStatus; interviewerName: string | null; cancellationReason: string | null }[];
  evaluation: { attendance: 'present' | 'absent'; marks: number | null; feedback: string | null; selectionStatus: SelectionStatus; evaluatorName: string | null; updatedAt: string } | null;
  emails: { id: string; emailType: EmailType; status: EmailStatus; attempts: number; createdAt: string }[];
}

export const adminUpdateApplicationSchema = z
  .object({
    fullName: fullNameSchema.optional(),
    email: emailSchema.optional(),
    phone: phoneSchema.optional(),
    additionalInformation: z.string().trim().max(ADDITIONAL_INFO_MAX_LENGTH).nullable().optional(),
    domainSlugs: uniqueList(slugSchema, 'Select at least one domain').optional(),
    fieldSlugs: uniqueList(slugSchema, 'Select at least one field').optional(),
    customField: z.string().trim().max(CUSTOM_FIELD_MAX_LENGTH).nullable().optional(),
    /** When changed domains make the current interviewer ineligible, reassign in the same step. */
    reassignInterviewerId: objectIdSchema.optional(),
  })
  .refine((v) => Object.values(v).some((x) => x !== undefined), 'Nothing to update');
export type AdminUpdateApplicationInput = z.infer<typeof adminUpdateApplicationSchema>;

// ---------- Bookings ----------

export const reassignSchema = z.object({ interviewerId: objectIdSchema, reason: z.string().trim().max(500).optional() });
export const adminRescheduleSchema = z.object({
  date: dateStringSchema,
  slotId: slotIdSchema,
  mode: z.enum(INTERVIEW_MODES).optional(),
  reason: z.string().trim().max(500).optional(),
});
export const cancelBookingSchema = z.object({
  reason: z.string().trim().min(3, 'Please give a short reason').max(500),
  allowRebook: z.boolean(),
});

export interface ReassignOption {
  interviewerId: string;
  name: string;
  available: boolean;
  reason: string | null;
}

export const calendarQuerySchema = z.object({
  start: dateStringSchema,
  days: z.coerce.number().int().min(1).max(7).default(7),
  interviewerId: objectIdSchema.optional(),
  domain: slugSchema.optional(),
  mode: z.enum(INTERVIEW_MODES).optional(),
});

export interface CalendarDay {
  date: string;
  working: boolean;
  slots: {
    slotId: number;
    label: string;
    reservedSeats: number;
    capacity: number;
    bookings: {
      bookingId: string;
      candidateName: string;
      interviewerName: string;
      interviewMode: InterviewMode;
      status: BookingStatus;
      selections: string[];
      evaluated: boolean;
    }[];
  }[];
}

// ---------- Eligibility & rotation ----------

export interface EligibilityMatrix {
  interviewers: { id: string; name: string; isActive: boolean; rotationPosition: number | null }[];
  domains: { slug: string; name: string; category: 'internship' | 'ai_in_my_field'; requiredInterviewerCount: number; eligibleInterviewerIds: string[]; bookable: boolean }[];
}

export const updateEligibilitySchema = z.object({
  domains: z
    .array(
      z.object({
        slug: slugSchema,
        requiredInterviewerCount: z.number().int().min(1).max(50),
        eligibleInterviewerIds: z.array(objectIdSchema).max(50).refine((l) => new Set(l).size === l.length, 'Duplicate interviewer'),
      }),
    )
    .min(1),
  /** Validate and report warnings without saving. */
  dryRun: z.boolean().default(false),
});
export type UpdateEligibilityInput = z.infer<typeof updateEligibilitySchema>;

export interface EligibilityChangeReport {
  saved: boolean;
  /** Changes that would leave confirmed future interviews with an ineligible interviewer (blocking). */
  conflicts: { slug: string; domainName: string; interviewerName: string; bookings: string[] }[];
  /** Non-blocking notes, e.g. a domain that will not be bookable until its count matches. */
  warnings: string[];
}

export const rotationOrderSchema = z.object({
  order: z.array(objectIdSchema).min(1).max(100).refine((l) => new Set(l).size === l.length, 'Duplicate interviewer'),
});

// ---------- Evaluations ----------

export const adminEvaluationListSchema = z.object({
  selectionStatus: z.enum(SELECTION_STATUSES).optional(),
  attendance: z.enum(['present', 'absent']).optional(),
  interviewerId: objectIdSchema.optional(),
  domain: slugSchema.optional(),
  q: z.string().trim().max(100).optional(),
  ...page,
});

export interface AdminEvaluationRow {
  bookingId: string;
  applicationId: string;
  candidateName: string;
  email: string;
  selections: string[];
  interviewDate: string;
  interviewerName: string;
  attendance: 'present' | 'absent';
  marks: number | null;
  feedback: string | null;
  selectionStatus: SelectionStatus;
  updatedAt: string;
}

export const adminSelectionUpdateSchema = z.object({ selectionStatus: z.enum(SELECTION_STATUSES) });

// ---------- Email logs ----------

export const emailLogListSchema = z.object({
  status: z.enum(EMAIL_STATUSES).optional(),
  type: z.enum(EMAIL_TYPES).optional(),
  q: z.string().trim().max(100).optional(),
  ...page,
});

export interface EmailLogRow {
  id: string;
  recipient: string;
  emailType: EmailType;
  subject: string;
  status: EmailStatus;
  attempts: number;
  failureReason: string | null;
  sentAt: string | null;
  createdAt: string;
  retryable: boolean;
}

// ---------- Settings ----------

const faq = z.object({ question: z.string().trim().min(3).max(300), answer: z.string().trim().min(3).max(2000) });
const optionalText = (max: number) => z.string().trim().max(max).nullable().optional();

export const CANDIDATE_EMAIL_NOTE_TYPES = [
  'application_acknowledgment',
  'booking_confirmation',
  'meeting_link',
  'reschedule_confirmation',
  'cancellation',
  'booking_recovery',
] as const;

export const updateSettingsSchema = z.object({
  companyName: z.string().trim().min(2).max(100).optional(),
  companyEmail: z.union([emailSchema, z.literal('')]).nullable().optional(),
  companyPhone: optionalText(32),
  officeAddress: optionalText(1000),
  officeMapUrl: z
    .union([z.literal(''), z.url().refine((u) => u.startsWith('https://'), 'Map link must start with https://')])
    .nullable()
    .optional(),
  about: z.object({ heading: z.string().trim().min(2).max(200), body: z.string().trim().max(5000), isPlaceholder: z.boolean() }).optional(),
  faqs: z.array(faq).max(30).optional(),
  privacyPolicy: z.string().max(50_000).optional(),
  termsAndConditions: z.string().max(50_000).optional(),
  dataRetentionMonths: z.number().int().min(1).max(120).optional(),
  /** Optional extra paragraph added to each candidate email type. */
  emailNotes: z.partialRecord(z.enum(CANDIDATE_EMAIL_NOTE_TYPES), z.string().trim().max(1000)).optional(),
});
export type UpdateSettingsInput = z.infer<typeof updateSettingsSchema>;

export interface AdminSettings {
  companyName: string;
  companyEmail: string | null;
  companyPhone: string | null;
  officeAddress: string | null;
  officeMapUrl: string | null;
  about: { heading: string; body: string; isPlaceholder: boolean };
  faqs: { question: string; answer: string }[];
  privacyPolicy: string;
  termsAndConditions: string;
  dataRetentionMonths: number;
  emailNotes: Partial<Record<(typeof CANDIDATE_EMAIL_NOTE_TYPES)[number], string>>;
  updatedAt: string | null;
}

// ---------- Audit ----------

export const auditListSchema = z.object({
  action: z.string().trim().max(100).optional(),
  entityType: z.string().trim().max(50).optional(),
  ...page,
});

export interface AuditRow {
  id: string;
  createdAt: string;
  actorRole: string;
  actorName: string | null;
  action: string;
  entityType: string;
  entityId: string | null;
  summary: unknown;
}

// ---------- Reports ----------

export const REPORT_TYPES = ['applications', 'bookings', 'evaluations', 'selected', 'rejected'] as const;
export type ReportType = (typeof REPORT_TYPES)[number];

export const reportQuerySchema = z.object({
  type: z.enum(REPORT_TYPES),
  format: z.enum(['xlsx', 'csv']).default('xlsx'),
  from: dateStringSchema.optional(),
  to: dateStringSchema.optional(),
  domain: slugSchema.optional(),
  field: slugSchema.optional(),
  interviewerId: objectIdSchema.optional(),
});
export type ReportQuery = z.infer<typeof reportQuerySchema>;

// ---------- Retention ----------

export const retentionSchema = z.object({ dryRun: z.boolean().default(true) });
export interface RetentionReport {
  dryRun: boolean;
  cutoff: string;
  applications: number;
  resumesDeleted: number;
}
