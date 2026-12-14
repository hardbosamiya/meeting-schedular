/** Authoritative scheduling timezone. India has observed a fixed UTC+05:30 offset with no DST since 1945. */
export const APP_TIMEZONE = 'Asia/Kolkata';
export const IST_UTC_OFFSET = '+05:30';

/** Maximum candidates per date + slot across the entire company (not per interviewer, domain or mode). */
export const SLOT_CAPACITY = 2;

/** Candidates may book from tomorrow up to and including today + BOOKING_WINDOW_DAYS (IST). */
export const BOOKING_WINDOW_DAYS = 7;

/** ISO weekday numbers (1 = Monday ... 7 = Sunday) on which interviews run. */
export const WORKING_WEEKDAYS: readonly number[] = [1, 2, 3, 4, 5];

export const INTERVIEW_DURATION_MINUTES = 30;

export type SlotPeriod = 'morning' | 'afternoon';

export interface InterviewSlot {
  id: number;
  /** 24-hour HH:mm, IST */
  start: string;
  /** 24-hour HH:mm, IST */
  end: string;
  /** Human label, e.g. "10:30 AM – 11:00 AM" */
  label: string;
  period: SlotPeriod;
}

/** The eight fixed daily slots. Lunch break 12:30–14:00 has no slots. Do not add more. */
export const INTERVIEW_SLOTS: readonly InterviewSlot[] = [
  { id: 1, start: '10:30', end: '11:00', label: '10:30 AM – 11:00 AM', period: 'morning' },
  { id: 2, start: '11:00', end: '11:30', label: '11:00 AM – 11:30 AM', period: 'morning' },
  { id: 3, start: '11:30', end: '12:00', label: '11:30 AM – 12:00 PM', period: 'morning' },
  { id: 4, start: '12:00', end: '12:30', label: '12:00 PM – 12:30 PM', period: 'morning' },
  { id: 5, start: '14:00', end: '14:30', label: '2:00 PM – 2:30 PM', period: 'afternoon' },
  { id: 6, start: '14:30', end: '15:00', label: '2:30 PM – 3:00 PM', period: 'afternoon' },
  { id: 7, start: '15:00', end: '15:30', label: '3:00 PM – 3:30 PM', period: 'afternoon' },
  { id: 8, start: '15:30', end: '16:00', label: '3:30 PM – 4:00 PM', period: 'afternoon' },
] as const;

export const SLOT_IDS: readonly number[] = INTERVIEW_SLOTS.map((s) => s.id);

export function getSlot(slotId: number): InterviewSlot | undefined {
  return INTERVIEW_SLOTS.find((s) => s.id === slotId);
}

/** Candidate-initiated reschedules allowed per application. */
export const MAX_CANDIDATE_RESCHEDULES = 1;
