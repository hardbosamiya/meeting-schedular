import type { ErrorRequestHandler, RequestHandler } from 'express';
import { ZodError } from 'zod';
import type { ApiErrorBody } from '@dv/shared';
import { AppError } from '../utils/errors.js';
import { logger } from '../utils/logger.js';

export const notFoundHandler: RequestHandler = (_req, res) => {
  const body: ApiErrorBody = { error: { code: 'NOT_FOUND', message: 'Not found.', requestId: res.locals.requestId } };
  res.status(404).json(body);
};

/**
 * Converts every error into the standard { error: { code, message } } envelope.
 * Unexpected errors are logged server-side and returned as a generic 500 — stack
 * traces, database messages and credentials are never sent to the client.
 */
export const errorHandler: ErrorRequestHandler = (err, req, res, _next) => {
  const requestId = res.locals.requestId as string | undefined;
  let status = 500;
  let body: ApiErrorBody = {
    error: { code: 'INTERNAL_ERROR', message: 'Something went wrong. Please try again.', requestId },
  };

  if (err instanceof AppError) {
    status = err.status;
    body = { error: { code: err.code, message: err.message, fields: err.fields, requestId } };
  } else if (err instanceof ZodError) {
    status = 400;
    const fields: Record<string, string> = {};
    for (const issue of err.issues) {
      const path = issue.path.join('.') || '_';
      fields[path] ??= issue.message;
    }
    body = { error: { code: 'VALIDATION_ERROR', message: 'Please correct the highlighted fields.', fields, requestId } };
  } else if (err?.type === 'entity.too.large') {
    status = 413;
    body = { error: { code: 'PAYLOAD_TOO_LARGE', message: 'The request is too large.', requestId } };
  } else if (err?.type === 'entity.parse.failed') {
    status = 400;
    body = { error: { code: 'BAD_REQUEST', message: 'The request body is not valid JSON.', requestId } };
  } else if ((err as { code?: number })?.code === 11000) {
    // Unique-index violation not translated by a service: report a generic conflict.
    status = 409;
    body = { error: { code: 'CONFLICT', message: 'This record conflicts with an existing one.', requestId } };
  }

  if (status >= 500) {
    logger.error('unhandled_error', {
      requestId,
      method: req.method,
      path: req.path,
      name: err instanceof Error ? err.name : typeof err,
      message: err instanceof Error ? err.message : undefined,
    });
  }
  res.status(status).json(body);
};
