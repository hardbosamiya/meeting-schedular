import { Types } from 'mongoose';
import {
  MAX_CANDIDATE_RESCHEDULES,
  SLOT_CAPACITY,
  getSlot,
  isBookableDate,
  slotEndInstant,
  slotStartInstant,
  type CandidateBooking,
  type CandidateDetailsResponse,
  type ConfirmBookingInput,
  type InterviewMode,
  type RescheduleBookingInput,
} from '@dv/shared';
import {
  ApplicationModel,
  AuditLogModel,
  InterviewBookingModel,
  InterviewerReservationModel,
  SlotInventoryModel,
  type ApplicationDoc,
  type InterviewBooking,
} from '../models/index.js';
import { AppError } from '../utils/errors.js';
import { generatePublicId } from '../utils/crypto.js';
import { logger } from '../utils/logger.js';
import { closedReasonFor, eligibilityForApplication, getOfficeSettings } from './availabilityService.js';
import { advanceRotation, pickByRotation, readRotationState, rotationRingSize } from './rotationService.js';
import { runTransaction } from './transactionService.js';
import { loadSelections, selectionNames } from './applicationService.js';
import { issueCandidateToken } from './candidateAccessService.js';
import { sendEmail } from './emailService.js';
import { candidateBookingUrl } from '../templates/candidateEmails.js';
import { bookingConfirmationEmail, rescheduleConfirmationEmail, type BookingEmailData } from '../templates/bookingEmails.js';

/**
 * Concurrency-safe interview booking and rescheduling (docs/SCHEDULING_ALGORITHM.md).
 *
 * Guarantees, enforced inside one MongoDB transaction:
 *  - at most 2 active bookings per company-wide date + slot (conditional seat counter);
 *  - at most 1 booking per interviewer per slot (unique reservation index);
 *  - at most 1 active booking per application (partial unique index);
 *  - the rotation pointer only moves when a new booking commits.
 */

export interface Actor {
  role: 'candidate' | 'admin';
  id?: Types.ObjectId | null;
}

type BookingRecord = InterviewBooking & { _id: Types.ObjectId };

const WINDOW_MESSAGE = 'Please choose a weekday from tomorrow up to 7 days ahead.';

/** Make sure the seat counter document exists, so the in-transaction update never needs an upsert. */
async function ensureSlotInventory(date: string, slotId: number): Promise<void> {
  try {
    await SlotInventoryModel.updateOne(
      { date, slotId },
      { $setOnInsert: { date, slotId, reservedSeats: 0, maximumCapacity: SLOT_CAPACITY } },
      { upsert: true },
    );
  } catch (err) {
    if ((err as { code?: number }).code !== 11000) throw err; // created concurrently: fine
  }
}

function isDuplicateKey(err: unknown, field: string): boolean {
  const e = err as { code?: number; keyPattern?: Record<string, unknown> };
  return e?.code === 11000 && Boolean(e.keyPattern && field in e.keyPattern);
}

function assertModeAllowed(mode: InterviewMode, officeAddress: string | null): void {
  if (mode === 'offline' && !officeAddress) {
    throw new AppError(400, 'BOOKING_NOT_ALLOWED', 'Offline interviews are not available yet. Please choose an online interview.');
  }
}

function rescheduleState(booking: Pick<InterviewBooking, 'isActive' | 'bookingStatus' | 'startTime' | 'rescheduleCount'>, now: Date) {
  if (!booking.isActive || booking.bookingStatus !== 'confirmed') return { ok: false, reason: 'This interview can no longer be rescheduled.' };
  if (booking.startTime.getTime() <= now.getTime()) return { ok: false, reason: 'Your interview has already started.' };
  if (booking.rescheduleCount >= MAX_CANDIDATE_RESCHEDULES) return { ok: false, reason: 'You have already rescheduled this interview once.' };
  return { ok: true, reason: null };
}

export function toCandidateBooking(
  booking: InterviewBooking,
  office: { officeAddress: string | null; officeMapUrl: string | null },
  now = new Date(),
): CandidateBooking {
  const state = rescheduleState(booking, now);
  const offline = booking.interviewMode === 'offline';
  return {
    bookingId: booking.bookingId,
    interviewDate: booking.interviewDate,
    slotId: booking.slotId,
    timeLabel: getSlot(booking.slotId)?.label ?? '',
    startTime: booking.startTime.toISOString(),
    endTime: booking.endTime.toISOString(),
    interviewMode: booking.interviewMode,
    meetingLink: offline ? null : (booking.meetingLink ?? null),
    officeAddress: offline ? (booking.officeAddressSnapshot ?? office.officeAddress) : null,
    officeMapUrl: offline ? office.officeMapUrl : null,
    status: booking.bookingStatus,
    canReschedule: state.ok,
    rescheduleBlockedReason: state.reason,
  };
}

/** Everything the candidate may see. Deliberately excludes evaluations, interviewer identity and other candidates. */
export async function buildCandidateDetails(app: ApplicationDoc, now = new Date()): Promise<CandidateDetailsResponse> {
  const [selections, booking, office] = await Promise.all([
    loadSelections(app),
    InterviewBookingModel.findOne({ applicationId: app._id, isActive: true }).lean(),
    getOfficeSettings(),
  ]);
  return {
    application: {
      applicationId: app.applicationId,
      fullName: app.fullName,
      applicationType: app.applicationType,
      selections,
      customField: app.customField ?? null,
      status: app.status,
    },
    booking: booking ? toCandidateBooking(booking, office, now) : null,
    canBook: !booking && app.status === 'pending_interview_booking',
  };
}

export async function emailData(app: ApplicationDoc, booking: InterviewBooking, office: { officeAddress: string | null; officeMapUrl: string | null }): Promise<BookingEmailData> {
  const selections = await loadSelections(app);
  const token = await issueCandidateToken(app._id);
  return {
    fullName: app.fullName,
    bookingId: booking.bookingId,
    applicationId: app.applicationId,
    selectionLabel: app.applicationType === 'internship_domain' ? 'Internship domains' : 'Fields',
    selections: selectionNames(selections, app.customField),
    interviewDate: booking.interviewDate,
    slotId: booking.slotId,
    mode: booking.interviewMode,
    officeAddress: booking.interviewMode === 'offline' ? (booking.officeAddressSnapshot ?? office.officeAddress) : null,
    officeMapUrl: booking.interviewMode === 'offline' ? office.officeMapUrl : null,
    meetingLink: booking.meetingLink ?? null,
    manageUrl: candidateBookingUrl(token.token),
  };
}

/** Book the application's single interview. */
export async function confirmBooking(
  app: ApplicationDoc,
  input: ConfirmBookingInput,
  now = new Date(),
): Promise<{ details: CandidateDetailsResponse; emailStatus: 'sent' | 'failed' }> {
  if (!isBookableDate(input.date, now)) throw new AppError(400, 'BOOKING_NOT_ALLOWED', WINDOW_MESSAGE);
  if (app.status !== 'pending_interview_booking') {
    throw new AppError(409, 'BOOKING_NOT_ALLOWED', 'This application cannot book an interview at the moment.');
  }
  if (await InterviewBookingModel.exists({ applicationId: app._id, isActive: true })) {
    throw new AppError(409, 'CONFLICT', 'Your interview is already booked.');
  }
  const office = await getOfficeSettings();
  assertModeAllowed(input.mode, office.officeAddress);

  const eligibility = await eligibilityForApplication(app);
  const closed = closedReasonFor(eligibility);
  if (closed) throw new AppError(409, 'BOOKING_NOT_ALLOWED', closed);

  await ensureSlotInventory(input.date, input.slotId);
  const ringSize = await rotationRingSize();
  const startTime = slotStartInstant(input.date, input.slotId);
  const endTime = slotEndInstant(input.date, input.slotId);

  let booking: BookingRecord | null = null;
  for (let attempt = 0; attempt < 4 && !booking; attempt += 1) {
    try {
      booking = await runTransaction(async (session) => {
        const seat = await SlotInventoryModel.findOneAndUpdate(
          { date: input.date, slotId: input.slotId, reservedSeats: { $lt: SLOT_CAPACITY } },
          { $inc: { reservedSeats: 1 } },
          { session, returnDocument: 'after' },
        );
        if (!seat) throw new AppError(409, 'SLOT_FULL', 'Sorry, this slot has just been fully booked. Please choose another time.');

        const busy = new Set(
          (await InterviewerReservationModel.find({ date: input.date, slotId: input.slotId }).session(session).select({ interviewerId: 1 }).lean()).map(
            (r) => String(r.interviewerId),
          ),
        );
        const free = eligibility.interviewers.filter((i) => !busy.has(String(i._id)));
        const state = await readRotationState(session);
        const chosen = pickByRotation(free, state.nextInterviewerPosition, ringSize);
        if (!chosen) {
          throw new AppError(409, 'SLOT_FULL', 'This slot is no longer available for your selection. Please choose another time.');
        }

        const bookingObjectId = new Types.ObjectId();
        await InterviewerReservationModel.create(
          [{ interviewerId: chosen._id, date: input.date, slotId: input.slotId, bookingId: bookingObjectId }],
          { session },
        );
        const [created] = await InterviewBookingModel.create(
          [
            {
              _id: bookingObjectId,
              bookingId: generatePublicId('BK'),
              applicationId: app._id,
              interviewerId: chosen._id,
              interviewDate: input.date,
              slotId: input.slotId,
              startTime,
              endTime,
              interviewMode: input.mode,
              officeAddressSnapshot: input.mode === 'offline' ? office.officeAddress : null,
              bookingStatus: 'confirmed',
              isActive: true,
            },
          ],
          { session },
        );
        await advanceRotation(chosen, ringSize, state.version, session);
        const appUpdate = await ApplicationModel.updateOne(
          { _id: app._id, isActive: true, status: 'pending_interview_booking' },
          { $set: { status: 'interview_booked' } },
          { session },
        );
        if (appUpdate.modifiedCount !== 1) throw new AppError(409, 'BOOKING_NOT_ALLOWED', 'This application cannot book an interview at the moment.');
        return created!.toObject() as BookingRecord;
      });
    } catch (err) {
      if (isDuplicateKey(err, 'applicationId')) throw new AppError(409, 'CONFLICT', 'Your interview is already booked.');
      // A reservation committed between our snapshot and insert: just retry with fresh data.
      if (isDuplicateKey(err, 'interviewerId') || isDuplicateKey(err, 'bookingId')) continue;
      throw err;
    }
  }
  if (!booking) throw new AppError(409, 'SLOT_FULL', 'This slot is very busy right now. Please choose another time.');

  app.status = 'interview_booked';
  const mail = bookingConfirmationEmail(await emailData(app, booking, office));
  const delivery = await sendEmail({ type: 'booking_confirmation', to: app.email, ...mail, relatedApplicationId: app._id, relatedBookingId: booking._id });
  logger.info('booking_confirmed', { bookingId: booking.bookingId, date: booking.interviewDate, slotId: booking.slotId });
  return { details: await buildCandidateDetails(app, now), emailStatus: delivery.status };
}

/**
 * Move an active booking to a new slot in one transaction: secure the new seat and
 * interviewer first, then release the old ones. Any failure leaves the original booking
 * untouched and does not consume the candidate's reschedule allowance.
 *
 * Candidates may reschedule once; administrators may override that limit (audited).
 */
export async function rescheduleBooking(
  app: ApplicationDoc,
  input: RescheduleBookingInput,
  actor: Actor,
  now = new Date(),
  options: { reason?: string } = {},
): Promise<{ details: CandidateDetailsResponse; emailStatus: 'sent' | 'failed' }> {
  const current = await InterviewBookingModel.findOne({ applicationId: app._id, isActive: true }).lean();
  if (!current) throw new AppError(409, 'RESCHEDULE_NOT_ALLOWED', 'There is no active interview to reschedule.');

  const state = rescheduleState(current, now);
  const overridingLimit = actor.role === 'admin' && current.rescheduleCount >= MAX_CANDIDATE_RESCHEDULES;
  if (!state.ok && !(overridingLimit && current.bookingStatus === 'confirmed' && current.startTime > now)) {
    throw new AppError(409, 'RESCHEDULE_NOT_ALLOWED', state.reason ?? 'This interview cannot be rescheduled.');
  }
  if (!isBookableDate(input.date, now)) throw new AppError(400, 'RESCHEDULE_NOT_ALLOWED', WINDOW_MESSAGE);
  if (input.date === current.interviewDate && input.slotId === current.slotId) {
    throw new AppError(400, 'RESCHEDULE_NOT_ALLOWED', 'Please choose a different date or time.');
  }
  const mode = input.mode ?? current.interviewMode;
  const office = await getOfficeSettings();
  assertModeAllowed(mode, office.officeAddress);

  const eligibility = await eligibilityForApplication(app);
  const closed = closedReasonFor(eligibility);
  if (closed) throw new AppError(409, 'RESCHEDULE_NOT_ALLOWED', closed);

  await ensureSlotInventory(input.date, input.slotId);
  const ringSize = await rotationRingSize();
  const startTime = slotStartInstant(input.date, input.slotId);
  const endTime = slotEndInstant(input.date, input.slotId);

  let updated: InterviewBooking | null = null;
  for (let attempt = 0; attempt < 4 && !updated; attempt += 1) {
    try {
      updated = await runTransaction(async (session) => {
        // 1. Secure the new seat.
        const seat = await SlotInventoryModel.findOneAndUpdate(
          { date: input.date, slotId: input.slotId, reservedSeats: { $lt: SLOT_CAPACITY } },
          { $inc: { reservedSeats: 1 } },
          { session, returnDocument: 'after' },
        );
        if (!seat) throw new AppError(409, 'SLOT_FULL', 'Sorry, this slot is fully booked. Please choose another time.');

        // 2. Secure an interviewer: keep the current one if still eligible and free.
        const busy = new Set(
          (await InterviewerReservationModel.find({ date: input.date, slotId: input.slotId }).session(session).select({ interviewerId: 1 }).lean()).map(
            (r) => String(r.interviewerId),
          ),
        );
        const free = eligibility.interviewers.filter((i) => !busy.has(String(i._id)));
        const keep = free.find((i) => String(i._id) === String(current.interviewerId));
        let assigned = keep ?? null;
        if (!assigned) {
          const rotation = await readRotationState(session);
          assigned = pickByRotation(free, rotation.nextInterviewerPosition, ringSize);
          if (!assigned) throw new AppError(409, 'SLOT_FULL', 'This slot is not available for your selection. Please choose another time.');
          await advanceRotation(assigned, ringSize, rotation.version, session);
        }

        // 3. Release the old reservation and seat, then reserve the new interviewer.
        await InterviewerReservationModel.deleteOne({ bookingId: current._id }, { session });
        await InterviewerReservationModel.create(
          [{ interviewerId: assigned._id, date: input.date, slotId: input.slotId, bookingId: current._id }],
          { session },
        );
        await SlotInventoryModel.updateOne(
          { date: current.interviewDate, slotId: current.slotId, reservedSeats: { $gt: 0 } },
          { $inc: { reservedSeats: -1 } },
          { session },
        );

        // 4. Update the booking in place (guarded against a concurrent change).
        const interviewerChanged = String(assigned._id) !== String(current.interviewerId);
        const res = await InterviewBookingModel.findOneAndUpdate(
          {
            _id: current._id,
            isActive: true,
            interviewDate: current.interviewDate,
            slotId: current.slotId,
            rescheduleCount: current.rescheduleCount,
            adminRescheduleCount: current.adminRescheduleCount,
          },
          {
            $set: {
              interviewDate: input.date,
              slotId: input.slotId,
              startTime,
              endTime,
              interviewMode: mode,
              interviewerId: assigned._id,
              officeAddressSnapshot: mode === 'offline' ? office.officeAddress : null,
              ...(interviewerChanged || mode === 'offline' ? { meetingLink: null, meetingLinkUpdatedAt: null } : {}),
            },
            $push: {
              previousBookingHistory: {
                interviewDate: current.interviewDate,
                slotId: current.slotId,
                interviewerId: current.interviewerId,
                interviewMode: current.interviewMode,
                changedAt: now,
                changedByRole: actor.role,
                changedById: actor.id ?? null,
                change: 'rescheduled',
                reason: options.reason ?? null,
              },
            },
            $inc: actor.role === 'candidate' ? { rescheduleCount: 1 } : { adminRescheduleCount: 1 },
          },
          { session, returnDocument: 'after' },
        ).lean();
        if (!res) throw new AppError(409, 'CONFLICT', 'Your booking was changed by another request. Please refresh and try again.');

        if (actor.role === 'admin') {
          await AuditLogModel.create(
            [
              {
                actorId: actor.id ?? null,
                actorRole: 'admin',
                action: overridingLimit ? 'booking.reschedule_override' : 'booking.reschedule',
                entityType: 'interview_booking',
                entityId: current.bookingId,
                sanitizedChangeSummary: {
                  from: { date: current.interviewDate, slotId: current.slotId },
                  to: { date: input.date, slotId: input.slotId },
                  interviewerChanged,
                },
              },
            ],
            { session },
          );
        }
        return res as InterviewBooking;
      });
    } catch (err) {
      // A reservation committed between our snapshot and insert: retry with fresh data.
      if (isDuplicateKey(err, 'interviewerId') || isDuplicateKey(err, 'bookingId')) continue;
      throw err;
    }
  }
  if (!updated) throw new AppError(409, 'SLOT_FULL', 'This slot is very busy right now. Please choose another time.');

  const mail = rescheduleConfirmationEmail({
    ...(await emailData(app, updated, office)),
    previousDate: current.interviewDate,
    previousSlotId: current.slotId,
  });
  const delivery = await sendEmail({ type: 'reschedule_confirmation', to: app.email, ...mail, relatedApplicationId: app._id, relatedBookingId: current._id });
  logger.info('booking_rescheduled', { bookingId: current.bookingId, by: actor.role });
  return { details: await buildCandidateDetails(app, now), emailStatus: delivery.status };
}
