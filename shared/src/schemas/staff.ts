import { z } from 'zod';
import {
  BOOKING_STATUSES,
  INTERVIEW_MODES,
  type ApplicationType,
  type Attendance,
  type BookingStatus,
  type InterviewMode,
  type Role,
  type SelectionStatus,
} from '../constants/enums.js';
import { dateStringSchema, emailSchema, fullNameSchema, meetingUrlSchema, passwordSchema, slugSchema } from './common.js';

// ---------- Authentication ----------

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, 'Password is required').max(200),
});

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, 'Current password is required').max(200),
    newPassword: passwordSchema,
  })
  .refine((v) => v.currentPassword !== v.newPassword, { path: ['newPassword'], message: 'Choose a password different from the current one' });

export const forgotPasswordSchema = z.object({ email: emailSchema });

export const resetPasswordSchema = z.object({
  token: z.string().min(20).max(200),
  newPassword: passwordSchema,
});

export interface StaffUser {
  id: string;
  name: string;
  email: string;
  role: Role;
  mustChangePassword: boolean;
  lastLoginAt: string | null;
}

// ---------- Admin: interviewer accounts ----------

export const createInterviewerSchema = z.object({
  name: fullNameSchema,
  email: emailSchema,
});

export const updateInterviewerSchema = z
  .object({
    name: fullNameSchema.optional(),
    isActive: z.boolean().optional(),
  })
  .refine((v) => v.name !== undefined || v.isActive !== undefined, 'Nothing to update');

export interface InterviewerAccount {
  id: string;
  name: string;
  email: string;
  isActive: boolean;
  rotationPosition: number | null;
  accountSetUp: boolean;
  lastLoginAt: string | null;
  createdAt: string;
  upcomingInterviews: number;
  completedInterviews: number;
  eligibleDomains: string[];
}

// ---------- Interviewer panel ----------

export const INTERVIEW_VIEWS = ['today', 'upcoming', 'all', 'completed', 'evaluations'] as const;
export type InterviewView = (typeof INTERVIEW_VIEWS)[number];

export const interviewListQuerySchema = z.object({
  view: z.enum(INTERVIEW_VIEWS).default('all'),
  date: dateStringSchema.optional(),
  domain: slugSchema.optional(),
  mode: z.enum(INTERVIEW_MODES).optional(),
  bookingStatus: z.enum(BOOKING_STATUSES).optional(),
  evaluationStatus: z.enum(['pending', 'evaluated']).optional(),
  q: z.string().trim().max(100).optional(),
  /** Administrators only: restrict to one interviewer. */
  interviewerId: z.string().regex(/^[a-f0-9]{24}$/i).optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
});
export type InterviewListQuery = z.infer<typeof interviewListQuerySchema>;

export interface InterviewListItem {
  bookingId: string;
  candidateName: string;
  applicationId: string;
  applicationType: ApplicationType;
  selections: string[];
  interviewDate: string;
  slotId: number;
  timeLabel: string;
  startTime: string;
  interviewMode: InterviewMode;
  bookingStatus: BookingStatus;
  isActive: boolean;
  meetingLinkStatus: 'not_required' | 'pending' | 'added';
  evaluationStatus: 'pending' | 'evaluated';
  /** Included for administrators only. */
  interviewerName?: string;
  interviewerId?: string;
}

export interface InterviewEvaluationView {
  attendance: Attendance;
  marks: number | null;
  feedback: string | null;
  selectionStatus: SelectionStatus;
  evaluatorName: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface InterviewDetail extends InterviewListItem {
  candidate: {
    fullName: string;
    email: string;
    phone: string;
    applicationType: ApplicationType;
    selections: string[];
    additionalInformation: string | null;
    resumeFilename: string;
    resumeSize: number;
    appliedAt: string;
  };
  endTime: string;
  meetingLink: string | null;
  officeAddress: string | null;
  history: {
    interviewDate: string;
    timeLabel: string;
    interviewMode: InterviewMode;
    change: string;
    changedByRole: string;
    changedAt: string;
  }[];
  evaluation: InterviewEvaluationView | null;
  /** True once the interview start time has passed (evaluations are allowed). */
  canEvaluate: boolean;
}

export interface InterviewerDashboard {
  todaysInterviews: number;
  upcomingInterviews: number;
  completedInterviews: number;
  pendingEvaluations: number;
  selected: number;
  rejected: number;
  onHold: number;
  absent: number;
  today: InterviewListItem[];
}

export const meetingLinkSchema = z.object({ meetingLink: meetingUrlSchema });


