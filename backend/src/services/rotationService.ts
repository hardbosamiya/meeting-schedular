import type { ClientSession, Types } from 'mongoose';
import { RotationStateModel, UserModel } from '../models/index.js';
import { RetryableConflictError } from './transactionService.js';

/**
 * Persistent, company-wide round-robin interviewer rotation (see docs/INTERVIEWER_ROTATION.md).
 *
 * The pointer lives in MongoDB (rotation_state, key "global") and is only read and
 * advanced inside booking transactions, so it survives restarts and deployments and
 * never moves when a booking fails.
 */

export interface RotationCandidate {
  _id: Types.ObjectId;
  rotationPosition: number;
}

/**
 * Choose the first candidate at or after the pointer, wrapping around the ring.
 * Pure function: `candidates` must already exclude ineligible, inactive and busy interviewers.
 */
export function pickByRotation(candidates: RotationCandidate[], pointer: number, ringSize: number): RotationCandidate | null {
  if (candidates.length === 0 || ringSize <= 0) return null;
  const distance = (pos: number) => (((pos - pointer) % ringSize) + ringSize) % ringSize;
  return [...candidates].sort((a, b) => distance(a.rotationPosition) - distance(b.rotationPosition))[0] ?? null;
}

/** Ring size = highest interviewer position + 1 (positions of inactive interviewers keep their place). */
export async function rotationRingSize(session?: ClientSession): Promise<number> {
  const top = await UserModel.findOne({ role: 'interviewer', rotationPosition: { $ne: null } })
    .sort({ rotationPosition: -1 })
    .select({ rotationPosition: 1 })
    .session(session ?? null)
    .lean();
  return typeof top?.rotationPosition === 'number' ? top.rotationPosition + 1 : 0;
}

export async function readRotationState(session?: ClientSession) {
  const state = await RotationStateModel.findOne({ key: 'global' }).session(session ?? null).lean();
  if (!state) throw new Error('Rotation state missing; run npm run db:setup.');
  return state;
}

/**
 * Advance the pointer to the interviewer after `assigned`. Must run in the same
 * transaction as the booking. Concurrent bookings that both read the old pointer
 * write the same document, so MongoDB aborts one with a write conflict and the
 * transaction is retried with the fresh pointer.
 */
export async function advanceRotation(
  assigned: RotationCandidate,
  ringSize: number,
  expectedVersion: number,
  session: ClientSession,
): Promise<void> {
  const result = await RotationStateModel.updateOne(
    { key: 'global', version: expectedVersion },
    {
      $set: { nextInterviewerPosition: (assigned.rotationPosition + 1) % ringSize, lastAssignedInterviewerId: assigned._id },
      $inc: { version: 1 },
    },
    { session },
  );
  if (result.modifiedCount !== 1) {
    // Another booking advanced the pointer first; surface as a retryable conflict.
    throw new RetryableConflictError('Rotation pointer changed concurrently');
  }
}
