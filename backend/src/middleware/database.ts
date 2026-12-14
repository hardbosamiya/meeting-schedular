import type { RequestHandler } from 'express';
import { connectDatabase } from '../config/db.js';
import { AppError } from '../utils/errors.js';

/** Ensure the (cached) MongoDB connection is ready before route handlers run. */
export const ensureDatabase: RequestHandler = async (_req, _res, next) => {
  try {
    await connectDatabase();
  } catch {
    next(new AppError(503, 'SERVICE_UNAVAILABLE', 'The service is temporarily unavailable. Please try again shortly.'));
    return;
  }
  next();
};
