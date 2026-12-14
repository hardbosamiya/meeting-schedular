import {
  APP_TIMEZONE,
  BOOKING_WINDOW_DAYS,
  IST_UTC_OFFSET,
  WORKING_WEEKDAYS,
  getSlot,
} from '../constants/scheduling.js';

/**
 * Date helpers for the Asia/Kolkata scheduling calendar.
 *
 * Calendar dates are represented as "YYYY-MM-DD" strings in IST. They are never
 * converted through the host machine's local timezone, so results are identical on
 * a developer laptop, in a browser in another country, and on Vercel (UTC).
 */

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

const istDateFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: APP_TIMEZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** Today's calendar date in IST for the given instant. */
export function istDateString(now: Date = new Date()): string {
  // en-CA formats as YYYY-MM-DD.
  return istDateFormatter.format(now);
}

/** True when the value is a real calendar date in YYYY-MM-DD form. */
export function isValidDateString(value: string): boolean {
  const m = DATE_RE.exec(value);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}

function toUtcMidnight(date: string): Date {
  if (!isValidDateString(date)) throw new RangeError(`Invalid date string: ${date}`);
  const [y, mo, d] = date.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(y, mo - 1, d));
}

/** Add calendar days to a YYYY-MM-DD string. */
export function addDays(date: string, days: number): string {
  const dt = toUtcMidnight(date);
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

/** ISO weekday of a calendar date: 1 = Monday ... 7 = Sunday. */
export function isoWeekday(date: string): number {
  const day = toUtcMidnight(date).getUTCDay(); // 0 = Sunday
  return day === 0 ? 7 : day;
}

export function isWorkingDay(date: string): boolean {
  return WORKING_WEEKDAYS.includes(isoWeekday(date));
}

/**
 * The bookable calendar dates for an instant: tomorrow through today + 7 (IST),
 * working days only. Same-day booking is never allowed.
 */
export function getBookableDates(now: Date = new Date()): string[] {
  const today = istDateString(now);
  const dates: string[] = [];
  for (let i = 1; i <= BOOKING_WINDOW_DAYS; i += 1) {
    const d = addDays(today, i);
    if (isWorkingDay(d)) dates.push(d);
  }
  return dates;
}

/** Every calendar day in the window (including weekends), for rendering a date strip. */
export function getBookingWindow(now: Date = new Date()): { date: string; bookable: boolean }[] {
  const today = istDateString(now);
  const out: { date: string; bookable: boolean }[] = [];
  for (let i = 1; i <= BOOKING_WINDOW_DAYS; i += 1) {
    const d = addDays(today, i);
    out.push({ date: d, bookable: isWorkingDay(d) });
  }
  return out;
}

export function isBookableDate(date: string, now: Date = new Date()): boolean {
  if (!isValidDateString(date)) return false;
  return getBookableDates(now).includes(date);
}

/** Absolute UTC instant at which a slot starts on an IST calendar date. */
export function slotStartInstant(date: string, slotId: number): Date {
  const slot = getSlot(slotId);
  if (!slot) throw new RangeError(`Unknown slot id: ${slotId}`);
  if (!isValidDateString(date)) throw new RangeError(`Invalid date string: ${date}`);
  return new Date(`${date}T${slot.start}:00${IST_UTC_OFFSET}`);
}

/** Absolute UTC instant at which a slot ends on an IST calendar date. */
export function slotEndInstant(date: string, slotId: number): Date {
  const slot = getSlot(slotId);
  if (!slot) throw new RangeError(`Unknown slot id: ${slotId}`);
  if (!isValidDateString(date)) throw new RangeError(`Invalid date string: ${date}`);
  return new Date(`${date}T${slot.end}:00${IST_UTC_OFFSET}`);
}

/** e.g. "Tuesday, 15 December 2026" */
export function formatIstDateLong(date: string): string {
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'UTC',
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(toUtcMidnight(date));
}
