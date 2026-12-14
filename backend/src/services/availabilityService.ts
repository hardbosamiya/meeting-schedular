import {
  INTERVIEW_SLOTS,
  SLOT_CAPACITY,
  getBookingWindow,
  type AvailabilityResponse,
  type DayAvailability,
} from '@dv/shared';
import {
  InterviewerReservationModel,
  SlotInventoryModel,
  SystemSettingsModel,
  type ApplicationDoc,
} from '../models/index.js';
import { eligibilityDomainIdsFor, resolveEligibility, type EligibilityResult } from './eligibilityService.js';

/**
 * Candidate-specific availability (see docs/SCHEDULING_ALGORITHM.md):
 *   seats = min(company seats left in the slot, eligible interviewers not already busy in it)
 * Never returns other candidates' names or booking details.
 */

export async function getOfficeSettings(): Promise<{ officeAddress: string | null; officeMapUrl: string | null }> {
  const s = await SystemSettingsModel.findOne({ key: 'global' }).select({ officeAddress: 1, officeMapUrl: 1 }).lean();
  const officeAddress = s?.officeAddress?.trim() ? s.officeAddress.trim() : null;
  return { officeAddress, officeMapUrl: officeAddress ? (s?.officeMapUrl ?? null) : null };
}

export async function eligibilityForApplication(app: Pick<ApplicationDoc, 'applicationType' | 'selectedDomainIds'>): Promise<EligibilityResult> {
  return resolveEligibility(await eligibilityDomainIdsFor(app.applicationType, app.selectedDomainIds));
}

export function closedReasonFor(eligibility: EligibilityResult): string | null {
  if (!eligibility.configured) {
    return 'Interview scheduling for your selection is being set up. Please check again soon using the link in your email.';
  }
  if (eligibility.interviewerIds.length === 0) {
    return 'Your selected combination cannot currently be covered in a single interview. Please contact us to change your selection.';
  }
  return null;
}

export async function getCandidateAvailability(
  app: Pick<ApplicationDoc, 'applicationType' | 'selectedDomainIds'>,
  options: { current?: { interviewDate: string; slotId: number } } = {},
  now = new Date(),
): Promise<AvailabilityResponse> {
  const [eligibility, office] = await Promise.all([eligibilityForApplication(app), getOfficeSettings()]);
  const closedReason = closedReasonFor(eligibility);
  const window = getBookingWindow(now);
  const dates = window.filter((d) => d.bookable).map((d) => d.date);

  const [inventory, reservations] = await Promise.all([
    SlotInventoryModel.find({ date: { $in: dates } }).select({ date: 1, slotId: 1, reservedSeats: 1 }).lean(),
    InterviewerReservationModel.find({ date: { $in: dates } }).select({ date: 1, slotId: 1, interviewerId: 1 }).lean(),
  ]);
  const seatsTaken = new Map(inventory.map((s) => [`${s.date}|${s.slotId}`, s.reservedSeats]));
  const busy = new Map<string, Set<string>>();
  for (const r of reservations) {
    const key = `${r.date}|${r.slotId}`;
    if (!busy.has(key)) busy.set(key, new Set());
    busy.get(key)!.add(String(r.interviewerId));
  }
  const eligible = eligibility.interviewerIds.map(String);

  const days: DayAvailability[] = window.map(({ date, bookable }) => ({
    date,
    bookable,
    slots: bookable
      ? INTERVIEW_SLOTS.map((slot) => {
          const key = `${date}|${slot.id}`;
          const base = { slotId: slot.id, label: slot.label, period: slot.period };
          if (options.current && options.current.interviewDate === date && options.current.slotId === slot.id) {
            return { ...base, seatsAvailable: 0, state: 'current' as const };
          }
          const companyLeft = Math.max(0, SLOT_CAPACITY - (seatsTaken.get(key) ?? 0));
          if (companyLeft === 0) return { ...base, seatsAvailable: 0, state: 'full' as const };
          if (closedReason) return { ...base, seatsAvailable: 0, state: 'unavailable_for_selection' as const };
          const busyHere = busy.get(key) ?? new Set<string>();
          const freeEligible = eligible.filter((id) => !busyHere.has(id)).length;
          const seats = Math.min(companyLeft, freeEligible);
          return seats > 0
            ? { ...base, seatsAvailable: seats, state: 'available' as const }
            : { ...base, seatsAvailable: 0, state: 'unavailable_for_selection' as const };
        })
      : [],
  }));

  return {
    timezone: 'Asia/Kolkata',
    bookingOpen: closedReason === null,
    closedReason,
    offlineInterviewsEnabled: office.officeAddress !== null,
    days,
  };
}

