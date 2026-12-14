import { z } from 'zod';
import { INTERVIEW_MODES, type ApplicationType, type BookingStatus, type InterviewMode } from '../constants/enums.js';
import { dateStringSchema, slotIdSchema } from './common.js';

export const availabilityQuerySchema = z.object({
  /** Optional single date; omitted means the whole booking window. */
  date: dateStringSchema.optional(),
});

export const confirmBookingSchema = z.object({
  date: dateStringSchema,
  slotId: slotIdSchema,
  mode: z.enum(INTERVIEW_MODES),
});
export type ConfirmBookingInput = z.infer<typeof confirmBookingSchema>;

export const rescheduleBookingSchema = z.object({
  date: dateStringSchema,
  slotId: slotIdSchema,
  /** Mode may be changed on reschedule; omitted keeps the current mode. */
  mode: z.enum(INTERVIEW_MODES).optional(),
});
export type RescheduleBookingInput = z.infer<typeof rescheduleBookingSchema>;

export const candidateSessionSchema = z.object({
  token: z.string().min(20).max(200),
});

/** Seat availability states shown to the candidate. */
export const SEAT_STATES = ['available', 'full', 'unavailable_for_selection', 'current'] as const;
export type SeatState = (typeof SEAT_STATES)[number];

export interface SlotAvailability {
  slotId: number;
  label: string;
  period: 'morning' | 'afternoon';
  /** Seats this particular candidate could take (0–2). */
  seatsAvailable: number;
  state: SeatState;
}

export interface DayAvailability {
  date: string;
  /** False for Saturdays and Sundays. */
  bookable: boolean;
  slots: SlotAvailability[];
}

export interface AvailabilityResponse {
  timezone: 'Asia/Kolkata';
  /** False when interviews cannot be booked for this selection yet (e.g. interviewers not configured). */
  bookingOpen: boolean;
  closedReason: string | null;
  offlineInterviewsEnabled: boolean;
  days: DayAvailability[];
}

/** Candidate-facing booking. Never contains marks, feedback, selection status or interviewer details. */
export interface CandidateBooking {
  bookingId: string;
  interviewDate: string;
  slotId: number;
  timeLabel: string;
  startTime: string;
  endTime: string;
  interviewMode: InterviewMode;
  meetingLink: string | null;
  officeAddress: string | null;
  officeMapUrl: string | null;
  status: BookingStatus;
  canReschedule: boolean;
  /** Why rescheduling is not possible, when canReschedule is false. */
  rescheduleBlockedReason: string | null;
}

export interface CandidateApplicationSummary {
  applicationId: string;
  fullName: string;
  applicationType: ApplicationType;
  selections: { slug: string; name: string }[];
  customField: string | null;
  status: 'pending_interview_booking' | 'interview_booked' | 'interview_completed' | 'cancelled' | 'closed' | 'archived';
}

export interface CandidateDetailsResponse {
  application: CandidateApplicationSummary;
  booking: CandidateBooking | null;
  /** True when the candidate may book now (no active booking). */
  canBook: boolean;
}

export interface BookingConfirmedResponse extends CandidateDetailsResponse {
  booking: CandidateBooking;
  confirmationEmail: 'sent' | 'failed';
}
