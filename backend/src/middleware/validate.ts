import type { RequestHandler } from 'express';
import type { z } from 'zod';

/**
 * Validate and parse request input with a Zod schema.
 * Parsed values are stored on res.locals (Express 5's req.query is read-only), so
 * controllers only ever see typed, normalised data — never raw user input.
 */
export function validateBody<S extends z.ZodType>(schema: S): RequestHandler {
  return (req, res, next) => {
    res.locals.body = schema.parse(req.body ?? {});
    next();
  };
}

export function validateQuery<S extends z.ZodType>(schema: S): RequestHandler {
  return (req, res, next) => {
    res.locals.query = schema.parse(req.query ?? {});
    next();
  };
}

export function validateParams<S extends z.ZodType>(schema: S): RequestHandler {
  return (req, res, next) => {
    res.locals.params = schema.parse(req.params ?? {});
    next();
  };
}
