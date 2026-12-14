import { z } from 'zod';
import { FEEDBACK_MAX_LENGTH } from '../constants/limits.js';
import { SELECTION_STATUSES } from '../constants/enums.js';

/**
 * Evaluation rules:
 * - present: marks 0–100 (integer) and feedback are required.
 * - absent: marks must be omitted; selection status may only be "pending" or "rejected".
 */
export const evaluationSchema = z.discriminatedUnion('attendance', [
  z.object({
    attendance: z.literal('present'),
    marks: z
      .number({ error: 'Marks are required' })
      .int('Marks must be a whole number')
      .min(0, 'Marks cannot be below 0')
      .max(100, 'Marks cannot exceed 100'),
    feedback: z.string().trim().min(10, 'Please write at least a short feedback note').max(FEEDBACK_MAX_LENGTH),
    selectionStatus: z.enum(SELECTION_STATUSES),
  }),
  z.object({
    attendance: z.literal('absent'),
    marks: z.undefined({ error: 'Marks cannot be recorded for an absent candidate' }).optional(),
    feedback: z.string().trim().max(FEEDBACK_MAX_LENGTH).optional(),
    selectionStatus: z.enum(['pending', 'rejected'], {
      error: 'An absent candidate can only be Pending or Rejected',
    }),
  }),
]);
export type EvaluationInput = z.infer<typeof evaluationSchema>;
