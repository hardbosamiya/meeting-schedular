import { Schema, model, type InferSchemaType, type HydratedDocument } from 'mongoose';
import { BOOKING_STATUSES, INTERVIEW_MODES, ROLES, SLOT_CAPACITY } from '@dv/shared';

const historyEntrySchema = new Schema(
  {
    interviewDate: { type: String, required: true },
    slotId: { type: Number, required: true },
    interviewerId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    interviewMode: { type: String, enum: INTERVIEW_MODES, required: true },
    changedAt: { type: Date, required: true },
    changedByRole: { type: String, enum: [...ROLES, 'candidate'], required: true },
    changedById: { type: Schema.Types.ObjectId, default: null },
    change: { type: String, enum: ['rescheduled', 'reassigned', 'cancelled'], required: true },
    reason: { type: String, default: null, maxlength: 500 },
  },
  { _id: false },
);

const interviewBookingSchema = new Schema(
  {
    bookingId: { type: String, required: true },
    applicationId: { type: Schema.Types.ObjectId, ref: 'Application', required: true },
    interviewerId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    /** IST calendar date, YYYY-MM-DD. */
    interviewDate: { type: String, required: true },
    slotId: { type: Number, required: true, min: 1, max: 8 },
    /** Absolute instants (UTC) derived from interviewDate + slot in Asia/Kolkata. */
    startTime: { type: Date, required: true },
    endTime: { type: Date, required: true },
    interviewMode: { type: String, enum: INTERVIEW_MODES, required: true },
    meetingLink: { type: String, default: null, maxlength: 2048 },
    meetingLinkUpdatedAt: { type: Date, default: null },
    officeAddressSnapshot: { type: String, default: null, maxlength: 1000 },
    bookingStatus: { type: String, enum: BOOKING_STATUSES, default: 'confirmed' },
    /** Exactly one active booking per application (enforced by a partial unique index). */
    isActive: { type: Boolean, default: true },
    /** Candidate-initiated reschedules (limit 1). Admin overrides are counted separately. */
    rescheduleCount: { type: Number, default: 0, min: 0 },
    adminRescheduleCount: { type: Number, default: 0, min: 0 },
    previousBookingHistory: { type: [historyEntrySchema], default: [] },
    cancelledAt: { type: Date, default: null },
    cancellationReason: { type: String, default: null, maxlength: 500 },
  },
  { timestamps: true },
);
interviewBookingSchema.index({ bookingId: 1 }, { unique: true });
interviewBookingSchema.index(
  { applicationId: 1 },
  { unique: true, partialFilterExpression: { isActive: true }, name: 'uniq_active_booking_per_application' },
);
interviewBookingSchema.index({ interviewerId: 1, startTime: 1 });
interviewBookingSchema.index({ interviewDate: 1, slotId: 1 });
interviewBookingSchema.index({ bookingStatus: 1, startTime: 1 });

export type InterviewBooking = InferSchemaType<typeof interviewBookingSchema>;
export type InterviewBookingDoc = HydratedDocument<InterviewBooking>;
export const InterviewBookingModel = model('InterviewBooking', interviewBookingSchema, 'interview_bookings');

/**
 * Company-wide seat counter per date + slot. Only ever changed by conditional atomic
 * updates inside a transaction (e.g. $inc only when reservedSeats < maximumCapacity).
 * A collection-level $jsonSchema validator (installed by db:setup) also rejects any
 * value outside 0..2 at the database level.
 */
const slotInventorySchema = new Schema(
  {
    date: { type: String, required: true },
    slotId: { type: Number, required: true, min: 1, max: 8 },
    reservedSeats: { type: Number, required: true, default: 0, min: 0, max: SLOT_CAPACITY },
    maximumCapacity: { type: Number, required: true, default: SLOT_CAPACITY, min: 1, max: SLOT_CAPACITY },
  },
  { timestamps: { createdAt: false, updatedAt: true } },
);
slotInventorySchema.index({ date: 1, slotId: 1 }, { unique: true });

export const SlotInventoryModel = model('SlotInventory', slotInventorySchema, 'slot_inventory');

/** One row per interviewer per occupied slot. The unique index makes interviewer double-booking impossible. */
const interviewerReservationSchema = new Schema(
  {
    interviewerId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    date: { type: String, required: true },
    slotId: { type: Number, required: true, min: 1, max: 8 },
    bookingId: { type: Schema.Types.ObjectId, ref: 'InterviewBooking', required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);
interviewerReservationSchema.index({ interviewerId: 1, date: 1, slotId: 1 }, { unique: true });
interviewerReservationSchema.index({ date: 1, slotId: 1 });
interviewerReservationSchema.index({ bookingId: 1 }, { unique: true });

export const InterviewerReservationModel = model(
  'InterviewerReservation',
  interviewerReservationSchema,
  'interviewer_reservations',
);

/** Single persistent round-robin pointer (key "global"). Updated in the booking transaction. */
const rotationStateSchema = new Schema(
  {
    key: { type: String, required: true, default: 'global' },
    nextInterviewerPosition: { type: Number, required: true, default: 0, min: 0 },
    version: { type: Number, required: true, default: 0 },
    lastAssignedInterviewerId: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: { createdAt: false, updatedAt: true } },
);
rotationStateSchema.index({ key: 1 }, { unique: true });

export const RotationStateModel = model('RotationState', rotationStateSchema, 'rotation_state');
