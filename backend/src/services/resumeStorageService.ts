import { createHash } from 'node:crypto';
import mongoose, { Types } from 'mongoose';
import { PDF_MAGIC_BYTES, RESUME_MAX_BYTES } from '@dv/shared';
import { ResumeUploadModel } from '../models/index.js';
import { AppError } from '../utils/errors.js';
import { generateToken, sha256 } from '../utils/crypto.js';
import { logger } from '../utils/logger.js';

/**
 * Resume storage in MongoDB GridFS (bucket "resumes").
 *
 * Files are private: there is no public URL. They can only be streamed through
 * authenticated, authorised staff endpoints (Phase 5).
 */

const BUCKET_NAME = 'resumes';
/** Unclaimed uploads are deleted after this long. */
export const UPLOAD_CLAIM_WINDOW_MS = 60 * 60 * 1000;

// Use the driver bundled with Mongoose so versions always match.
const { GridFSBucket } = mongoose.mongo;

function bucket(): InstanceType<typeof GridFSBucket> {
  const db = mongoose.connection.db;
  if (!db) throw new Error('Database not connected');
  return new GridFSBucket(db, { bucketName: BUCKET_NAME });
}

/** Reduce a client-supplied filename to a safe display name ending in .pdf. */
export function sanitizeFilename(raw: string | undefined): string {
  let name = raw ?? '';
  try {
    name = decodeURIComponent(name);
  } catch {
    /* keep raw */
  }
  name = name.split(/[\\/]/).pop() ?? '';
  // eslint-disable-next-line no-control-regex
  name = name.replace(/[\u0000-\u001f\u007f<>:"|?*]/g, '').replace(/\s+/g, ' ').trim();
  if (!name.toLowerCase().endsWith('.pdf')) {
    throw new AppError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Only PDF files (.pdf) are accepted.');
  }
  if (name.length > 120) name = `${name.slice(0, 116).trim()}.pdf`;
  return name.length > 4 ? name : 'resume.pdf';
}

/** True when the buffer begins with the PDF signature "%PDF-". */
export function hasPdfSignature(data: Buffer): boolean {
  return data.length >= PDF_MAGIC_BYTES.length && PDF_MAGIC_BYTES.every((b, i) => data[i] === b);
}

export interface StoredUpload {
  uploadId: string;
  uploadToken: string;
  filename: string;
  size: number;
}

/**
 * Validate and store an uploaded resume. Returns an upload id plus a single-use
 * secret the client must present when submitting the application.
 */
export async function storeResume(data: Buffer, rawFilename: string | undefined, contentType: string | undefined): Promise<StoredUpload> {
  if ((contentType ?? '').split(';')[0]?.trim().toLowerCase() !== 'application/pdf') {
    throw new AppError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Only PDF files are accepted.');
  }
  const filename = sanitizeFilename(rawFilename);
  if (data.length === 0) throw new AppError(400, 'BAD_REQUEST', 'The uploaded file is empty.');
  if (data.length > RESUME_MAX_BYTES) throw new AppError(413, 'PAYLOAD_TOO_LARGE', 'The resume must be 4 MB or smaller.');
  if (!hasPdfSignature(data)) {
    throw new AppError(415, 'UNSUPPORTED_MEDIA_TYPE', 'This file is not a valid PDF document.');
  }

  const fileId = new Types.ObjectId();
  await new Promise<void>((resolve, reject) => {
    const stream = bucket().openUploadStreamWithId(fileId, filename, {
      metadata: { contentType: 'application/pdf', sha256: createHash('sha256').update(data).digest('hex') },
    });
    stream.once('error', reject);
    stream.once('finish', () => resolve());
    stream.end(data);
  });

  const uploadToken = generateToken(32);
  try {
    const upload = await ResumeUploadModel.create({
      fileId,
      filename,
      size: data.length,
      uploadTokenHash: sha256(uploadToken),
      status: 'pending',
    });
    return { uploadId: String(upload._id), uploadToken, filename, size: data.length };
  } catch (err) {
    await deleteResumeFile(fileId);
    throw err;
  }
}

export async function deleteResumeFile(fileId: Types.ObjectId): Promise<void> {
  try {
    await bucket().delete(fileId);
  } catch (err) {
    // Already gone is fine; anything else is logged but never surfaces to the candidate.
    if (!/FileNotFound|File not found/i.test(String((err as Error).message))) {
      logger.warn('resume_delete_failed', { fileId: String(fileId) });
    }
  }
}

/** Byte length of a stored resume, or null if the file does not exist. */
export async function resumeFileLength(fileId: Types.ObjectId): Promise<number | null> {
  const [file] = await bucket().find({ _id: fileId }).limit(1).toArray();
  return file ? file.length : null;
}

export function openResumeDownloadStream(fileId: Types.ObjectId) {
  return bucket().openDownloadStream(fileId);
}

/**
 * Remove resumes that were uploaded but never attached to an application
 * (abandoned forms, duplicate applications, failed submissions). Bounded per call so
 * it can run opportunistically inside requests on a serverless platform.
 */
export async function cleanupStaleUploads(now = Date.now(), limit = 20): Promise<number> {
  const stale = await ResumeUploadModel.find({
    status: 'pending',
    createdAt: { $lt: new Date(now - UPLOAD_CLAIM_WINDOW_MS) },
  })
    .limit(limit)
    .lean();
  for (const u of stale) {
    // Delete the record first with a status guard, so a concurrent claim cannot lose its file.
    const removed = await ResumeUploadModel.deleteOne({ _id: u._id, status: 'pending' });
    if (removed.deletedCount === 1) await deleteResumeFile(u.fileId);
  }
  return stale.length;
}
