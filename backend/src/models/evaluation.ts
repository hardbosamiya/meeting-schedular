import { Schema, model, type InferSchemaType } from 'mongoose';
import { ATTENDANCE_OPTIONS, SELECTION_STATUSES } from '@dv/shared';

/**
 * Internal, confidential interview evaluation. Never returned by candidate APIs,
 * booking pages or emails. One overall evaluation per booking.
 */
const evaluationSchema = new Schema(
  {
    bookingId: { type: Schema.Types.ObjectId, ref: 'InterviewBooking', required: true },
    applicationId: { type: Schema.Types.ObjectId, ref: 'Application', required: true },
    interviewerId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    attendance: { type: String, enum: ATTENDANCE_OPTIONS, required: true },
    marks: { type: Number, default: null, min: 0, max: 100 },
    feedback: { type: String, default: null, maxlength: 5000 },
    selectionStatus: { type: String, enum: SELECTION_STATUSES, default: 'pending' },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    updatedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true },
);
evaluationSchema.index({ bookingId: 1 }, { unique: true });
evaluationSchema.index({ applicationId: 1 });
evaluationSchema.index({ interviewerId: 1, updatedAt: -1 });
evaluationSchema.index({ selectionStatus: 1 });

export type InterviewEvaluation = InferSchemaType<typeof evaluationSchema>;
export const InterviewEvaluationModel = model('InterviewEvaluation', evaluationSchema, 'interview_evaluations');
