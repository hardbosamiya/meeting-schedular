import { Types } from 'mongoose';
import {
  INTERVIEW_SLOTS,
  SLOT_CAPACITY,
  addDays,
  formatIstDateLong,
  isWorkingDay,
  type CalendarDay,
  type ReassignOption,
} from '@dv/shared';
import {
  ApplicationModel,
  AuditLogModel,
  DomainModel,
  InterviewBookingModel,
  InterviewEvaluationModel,
  InterviewerReservationModel,
  SlotInventoryModel,
  UserModel,
  type UserDoc,
} from '../models/index.js';
import { AppError } from '../utils/errors.js';
import { runTransaction } from './transactionService.js';
import { eligibilityForApplication } from './availabilityService.js';
import { issueCandidateToken } from './candidateAccessService.js';
import { sendEmail } from './emailService.js';
import { rescheduleBooking } from './bookingService.js';
import { candidateBookingUrl } from '../templates/candidateEmails.js';
import { renderEmail } from '../templates/layout.js';
import { timeLabel } from '../templates/bookingEmails.js';

/**
 * Administrator booking actions. Every action goes through the same database
 * constraints as candidate bookings, so an administrator can never overbook a slot or
 * double-book an interviewer.
 */

async function findBooking(bookingId: string) {
  const booking = await InterviewBookingModel.findOne({ bookingId });
  if (!booking) throw new AppError(404, 'NOT_FOUND', 'Booking not found.');
  return booking;
}

function assertChangeable(booking: { isActive: boolean; bookingStatus: string; startTime: Date }, now: Date) {
  if (!booking.isActive || booking.bookingStatus !== 'confirmed') throw new AppError(409, 'CONFLICT', 'Only confirmed interviews can be changed.');
  if (booking.startTime <= now) throw new AppError(409, 'CONFLICT', 'This interview has already started.');
}

/** Interviewers an administrator could reassign the booking to, with the reason others are not available. */
export async function reassignOptions(bookingId: string): Promise<ReassignOption[]> {
  const booking = await findBooking(bookingId);
  const app = await ApplicationModel.findById(booking.applicationId).orFail();
  const [eligibility, users, busy] = await Promise.all([
    eligibilityForApplication(app),
    UserModel.find({ role: 'interviewer' }).select({ name: 1, isActive: 1, rotationPosition: 1 }).sort({ rotationPosition: 1 }).lean(),
    InterviewerReservationModel.find({ date: booking.interviewDate, slotId: booking.slotId }).select({ interviewerId: 1 }).lean(),
  ]);
  const eligible = new Set(eligibility.interviewerIds.map(String));
  const busySet = new Set(busy.map((b) => String(b.interviewerId)));
  return users.map((u) => {
    const id = String(u._id);
    const reason =
      id === String(booking.interviewerId) ? 'Currently assigned'
        : !u.isActive ? 'Inactive'
          : !eligible.has(id) ? 'Not eligible for the selected domains'
            : busySet.has(id) ? 'Already has an interview in this slot'
              : null;
    return { interviewerId: id, name: u.name, available: reason === null, reason };
  });
}

export async function reassignBooking(admin: UserDoc, bookingId: string, interviewerId: string, reason: string | undefined, now = new Date()) {
  const booking = await findBooking(bookingId);
  assertChangeable(booking, now);
  const option = (await reassignOptions(bookingId)).find((o) => o.interviewerId === interviewerId);
  if (!option) throw new AppError(404, 'NOT_FOUND', 'Interviewer not found.');
  if (!option.available) throw new AppError(409, 'CONFLICT', `This interviewer cannot take the interview: ${option.reason}.`);
  const target = new Types.ObjectId(interviewerId);

  try {
    await runTransaction(async (session) => {
      // The unique {interviewer, date, slot} index rejects a concurrent double-booking.
      const r = await InterviewerReservationModel.updateOne({ bookingId: booking._id }, { $set: { interviewerId: target } }, { session });
      if (r.matchedCount !== 1) throw new AppError(409, 'CONFLICT', 'The booking changed. Please refresh.');
      const b = await InterviewBookingModel.updateOne(
        { _id: booking._id, isActive: true, interviewerId: booking.interviewerId },
        {
          $set: { interviewerId: target, meetingLink: null, meetingLinkUpdatedAt: null },
          $push: {
            previousBookingHistory: {
              interviewDate: booking.interviewDate, slotId: booking.slotId, interviewerId: booking.interviewerId, interviewMode: booking.interviewMode,
              changedAt: now, changedByRole: 'admin', changedById: admin._id, change: 'reassigned', reason: reason ?? null,
            },
          },
        },
        { session },
      );
      if (b.modifiedCount !== 1) throw new AppError(409, 'CONFLICT', 'The booking changed. Please refresh.');
      await AuditLogModel.create(
        [{ actorId: admin._id, actorRole: 'admin', action: 'booking.reassigned', entityType: 'interview_booking', entityId: booking.bookingId, sanitizedChangeSummary: { from: String(booking.interviewerId), to: interviewerId } }],
        { session },
      );
    });
  } catch (err) {
    if ((err as { code?: number }).code === 11000) throw new AppError(409, 'CONFLICT', 'This interviewer already has an interview in this slot.');
    throw err;
  }
  return { ok: true as const };
}

export async function adminReschedule(admin: UserDoc, bookingId: string, input: { date: string; slotId: number; mode?: 'online' | 'offline'; reason?: string }, now = new Date()) {
  const booking = await findBooking(bookingId);
  const app = await ApplicationModel.findById(booking.applicationId).orFail();
  // Administrators may override the candidate's once-only limit; capacity and eligibility rules still apply.
  return rescheduleBooking(app, input, { role: 'admin', id: admin._id }, now, { reason: input.reason });
}

/**
 * Cancel an interview: release the seat and the interviewer, keep the record, and tell
 * the candidate. The administrator decides whether the candidate may book again.
 */
export async function cancelBooking(admin: UserDoc, bookingId: string, input: { reason: string; allowRebook: boolean }, now = new Date()) {
  const booking = await findBooking(bookingId);
  if (!booking.isActive || booking.bookingStatus !== 'confirmed') throw new AppError(409, 'CONFLICT', 'Only confirmed interviews can be cancelled.');
  const app = await ApplicationModel.findById(booking.applicationId).orFail();

  await runTransaction(async (session) => {
    const b = await InterviewBookingModel.updateOne(
      { _id: booking._id, isActive: true, bookingStatus: 'confirmed' },
      {
        $set: { isActive: false, bookingStatus: 'cancelled', cancelledAt: now, cancellationReason: input.reason },
        $push: {
          previousBookingHistory: {
            interviewDate: booking.interviewDate, slotId: booking.slotId, interviewerId: booking.interviewerId, interviewMode: booking.interviewMode,
            changedAt: now, changedByRole: 'admin', changedById: admin._id, change: 'cancelled', reason: input.reason,
          },
        },
      },
      { session },
    );
    if (b.modifiedCount !== 1) throw new AppError(409, 'CONFLICT', 'The booking changed. Please refresh.');
    await InterviewerReservationModel.deleteOne({ bookingId: booking._id }, { session });
    await SlotInventoryModel.updateOne({ date: booking.interviewDate, slotId: booking.slotId, reservedSeats: { $gt: 0 } }, { $inc: { reservedSeats: -1 } }, { session });
    await ApplicationModel.updateOne(
      { _id: app._id, isActive: true },
      { $set: { status: input.allowRebook ? 'pending_interview_booking' : 'cancelled' } },
      { session },
    );
    await AuditLogModel.create(
      [{ actorId: admin._id, actorRole: 'admin', action: 'booking.cancelled', entityType: 'interview_booking', entityId: booking.bookingId, sanitizedChangeSummary: { allowRebook: input.allowRebook } }],
      { session },
    );
  });

  const delivery = await sendEmail(await buildCancellationEmail(app, booking, input.reason, input.allowRebook));
  return { emailStatus: delivery.status };
}

/** Cancellation email; when rebooking is allowed it carries a fresh booking link. */
export async function buildCancellationEmail(
  app: { _id: Types.ObjectId; fullName: string; email: string },
  booking: { _id: Types.ObjectId; bookingId: string; interviewDate: string; slotId: number; interviewMode: 'online' | 'offline' },
  reason: string,
  allowRebook: boolean,
) {
  const manage = allowRebook ? candidateBookingUrl((await issueCandidateToken(app._id)).token) : null;
  return { ...renderCancellationEmail(app, booking, reason, manage), relatedApplicationId: app._id, relatedBookingId: booking._id };
}

/** Pure rendering of the cancellation email (no database access). */
export function renderCancellationEmail(
  app: { fullName: string; email: string },
  booking: { bookingId: string; interviewDate: string; slotId: number; interviewMode: 'online' | 'offline' },
  reason: string,
  manage: string | null,
) {
  const allowRebook = manage !== null;
  const content = renderEmail({
    preheader: 'Your DATA VIDWAN interview has been cancelled.',
    heading: 'Your interview has been cancelled',
    paragraphs: [
      `Dear ${app.fullName},`,
      'We are sorry to let you know that your DATA VIDWAN internship interview has been cancelled.',
      `Reason: ${reason}`,
      allowRebook
        ? 'Your application remains open. Please use the button below to choose a new interview date and time.'
        : 'If you have any questions, please reply to this email or contact us using the details on our website.',
    ],
    details: [
      { label: 'Booking ID', value: booking.bookingId },
      { label: 'Cancelled interview', value: `${formatIstDateLong(booking.interviewDate)}, ${timeLabel(booking.slotId)}` },
      { label: 'Mode', value: booking.interviewMode === 'online' ? 'Online' : 'Offline (in person)' },
    ],
    action: manage ? { label: 'Book a new interview', url: manage } : undefined,
  });
  return {
    type: 'cancellation' as const,
    to: app.email,
    subject: `Interview cancelled — ${formatIstDateLong(booking.interviewDate)}`,
    ...content,
  };
}

/** Day/week calendar: the eight fixed slots per working day with seats, candidates and interviewers. */
export async function getCalendar(q: { start: string; days: number; interviewerId?: string; domain?: string; mode?: 'online' | 'offline' }): Promise<CalendarDay[]> {
  const dates = Array.from({ length: q.days }, (_, i) => addDays(q.start, i));
  const filter: Record<string, unknown> = { interviewDate: { $in: dates }, bookingStatus: { $ne: 'cancelled' } };
  if (q.interviewerId) filter.interviewerId = new Types.ObjectId(q.interviewerId);
  if (q.mode) filter.interviewMode = q.mode;

  const [bookings, inventory, users, domains] = await Promise.all([
    InterviewBookingModel.find(filter).lean(),
    SlotInventoryModel.find({ date: { $in: dates } }).lean(),
    UserModel.find({ role: 'interviewer' }).select({ name: 1 }).lean(),
    DomainModel.find().select({ name: 1, slug: 1 }).lean(),
  ]);
  const apps = await ApplicationModel.find({ _id: { $in: bookings.map((b) => b.applicationId) } })
    .select({ fullName: 1, applicationType: 1, selectedDomainIds: 1 })
    .lean();
  const evaluated = new Set((await InterviewEvaluationModel.find({ bookingId: { $in: bookings.map((b) => b._id) } }).select({ bookingId: 1 }).lean()).map((e) => String(e.bookingId)));
  const appById = new Map(apps.map((a) => [String(a._id), a]));
  const userName = new Map(users.map((u) => [String(u._id), u.name]));
  const domainById = new Map(domains.map((d) => [String(d._id), d]));
  const domainFilter = q.domain ? domains.find((d) => d.slug === q.domain) : null;

  return dates.map((date) => ({
    date,
    working: isWorkingDay(date),
    slots: isWorkingDay(date)
      ? INTERVIEW_SLOTS.map((slot) => ({
          slotId: slot.id,
          label: slot.label,
          reservedSeats: inventory.find((s) => s.date === date && s.slotId === slot.id)?.reservedSeats ?? 0,
          capacity: SLOT_CAPACITY,
          bookings: bookings
            .filter((b) => b.interviewDate === date && b.slotId === slot.id)
            .filter((b) => {
              if (!q.domain) return true;
              const a = appById.get(String(b.applicationId));
              if (q.domain === 'ai-in-my-field') return a?.applicationType === 'ai_in_my_field';
              return Boolean(domainFilter && a?.selectedDomainIds.some((d) => String(d) === String(domainFilter._id)));
            })
            .map((b) => {
              const a = appById.get(String(b.applicationId));
              return {
                bookingId: b.bookingId,
                candidateName: a?.fullName ?? 'Unknown',
                interviewerName: userName.get(String(b.interviewerId)) ?? 'Unknown',
                interviewMode: b.interviewMode,
                status: b.bookingStatus,
                selections: a?.applicationType === 'ai_in_my_field' ? ['AI in my field'] : (a?.selectedDomainIds ?? []).map((d) => domainById.get(String(d))?.name ?? '?'),
                evaluated: evaluated.has(String(b._id)),
              };
            }),
        }))
      : [],
  }));
}
