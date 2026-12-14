import { AuditLogModel, EmailLogModel } from '../models/index.js';
import { logger } from '../utils/logger.js';
import { RETRYABLE_TYPES, retryEmail } from './adminMiscService.js';
import { cleanupStaleUploads } from './resumeStorageService.js';

export interface MaintenanceSummary {
  interruptedEmails: number;
  emailsRetried: number;
  emailsSent: number;
  emailsStillFailing: number;
  stoppedForQuota: boolean;
  staleUploadsRemoved: number;
}

const MAX_AUTO_ATTEMPTS = 6;
const RETRY_WINDOW_DAYS = 7;
const BATCH = 40;

/**
 * Daily housekeeping, run by the Vercel scheduled function (and on demand by an administrator):
 *  1. emails left "pending" by an interrupted request are marked failed so they can be retried;
 *  2. failed emails from the last 7 days are rebuilt and resent (bounded per run; stops early if
 *     Gmail's daily quota is reached);
 *  3. resumes uploaded but never attached to an application are deleted.
 * Safe to run more than once: each step only touches records that still need it.
 */
export async function runDailyMaintenance(now = new Date()): Promise<MaintenanceSummary> {
  const interrupted = await EmailLogModel.updateMany(
    { status: 'pending', createdAt: { $lt: new Date(now.getTime() - 15 * 60_000) } },
    { $set: { status: 'failed', failureReason: 'Sending was interrupted; it will be retried.' } },
  );

  const candidates = await EmailLogModel.find({
    status: 'failed',
    emailType: { $in: [...RETRYABLE_TYPES] as never[] },
    attempts: { $lt: MAX_AUTO_ATTEMPTS },
    createdAt: { $gte: new Date(now.getTime() - RETRY_WINDOW_DAYS * 86_400_000) },
  })
    .sort({ createdAt: 1 })
    .limit(BATCH)
    .select({ _id: 1 })
    .lean();

  let sent = 0;
  let failing = 0;
  let stoppedForQuota = false;
  for (const c of candidates) {
    try {
      const r = await retryEmail(null, String(c._id));
      if (r.status === 'sent') sent += 1;
      else {
        failing += 1;
        if (r.quotaExceeded) {
          stoppedForQuota = true; // no point continuing today
          break;
        }
      }
    } catch {
      // The related record changed (e.g. booking cancelled): stop retrying this email.
      await EmailLogModel.updateOne({ _id: c._id }, { $set: { attempts: MAX_AUTO_ATTEMPTS } });
      failing += 1;
    }
  }

  const staleUploadsRemoved = await cleanupStaleUploads(now.getTime(), 200);
  const summary: MaintenanceSummary = {
    interruptedEmails: interrupted.modifiedCount,
    emailsRetried: sent + failing,
    emailsSent: sent,
    emailsStillFailing: failing,
    stoppedForQuota,
    staleUploadsRemoved,
  };
  await AuditLogModel.create({ actorId: null, actorRole: 'system', action: 'maintenance.daily', entityType: 'system', entityId: null, sanitizedChangeSummary: summary });
  logger.info('daily_maintenance', { ...summary });
  return summary;
}
