import type { Request, RequestHandler } from 'express';
import helmet from 'helmet';
import { randomUUID } from 'node:crypto';
import { CSRF_COOKIE, CSRF_HEADER } from '@dv/shared';
import { env, isProduction } from '../config/env.js';
import { AppError } from '../utils/errors.js';
import { generateToken, safeEqual } from '../utils/crypto.js';

/** Attach a request id for correlating logs with error responses. */
export const requestId: RequestHandler = (req, res, next) => {
  const id = randomUUID();
  res.locals.requestId = id;
  res.setHeader('X-Request-Id', id);
  next();
};

/** Security headers. The API only returns JSON and files, so the CSP is maximally strict. */
export const securityHeaders = helmet({
  contentSecurityPolicy: {
    useDefaults: false,
    directives: {
      defaultSrc: ["'none'"],
      frameAncestors: ["'none'"],
      baseUri: ["'none'"],
      formAction: ["'none'"],
    },
  },
  crossOriginResourcePolicy: { policy: 'same-origin' },
  referrerPolicy: { policy: 'no-referrer' },
  strictTransportSecurity: { maxAge: 63072000, includeSubDomains: true },
});

/** API responses carry personal data: never cache them in shared caches. */
export const noStore: RequestHandler = (_req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  next();
};

function hasOperatorKey(value: unknown, depth = 0): boolean {
  if (depth > 10 || value === null || typeof value !== 'object') return false;
  if (Array.isArray(value)) return value.some((v) => hasOperatorKey(v, depth + 1));
  return Object.keys(value).some(
    (k) => k.startsWith('$') || k.includes('.') || k === '__proto__' || k === 'constructor' || k === 'prototype' ||
      hasOperatorKey((value as Record<string, unknown>)[k], depth + 1),
  );
}

/** Refuse JSON bodies containing MongoDB operator keys ("$gt"), dotted paths or prototype-pollution keys. */
export const rejectOperatorKeys: RequestHandler = (req, _res, next) => {
  if (hasOperatorKey(req.body)) {
    next(new AppError(400, 'BAD_REQUEST', 'The request contains invalid field names.'));
    return;
  }
  next();
};

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

function allowedOrigins(): Set<string> {
  const e = env();
  const origins = [new URL(e.FRONTEND_URL).origin];
  if (e.BACKEND_URL) origins.push(new URL(e.BACKEND_URL).origin);
  for (const o of (e.CORS_ALLOWED_ORIGINS ?? '').split(',')) {
    if (o.trim()) origins.push(new URL(o.trim()).origin);
  }
  return new Set(origins);
}

/**
 * True when the page that sent the request was served from the same host as this API
 * (local dev server, production domain or a Vercel preview address). A page on another
 * site always carries its own Origin, and browsers do not let it change Origin or Host.
 */
export function isSameHostOrigin(origin: string, req: Pick<Request, 'get'>): boolean {
  let url: URL;
  try {
    url = new URL(origin);
  } catch {
    return false; // e.g. "null" from sandboxed pages
  }
  if (isProduction() && url.protocol !== 'https:') return false;
  const hosts = [req.get('host')];
  if (process.env.VERCEL) hosts.push(req.get('x-forwarded-host'));
  return hosts.some((h) => h?.toLowerCase() === url.host);
}

function csrfCookieOptions() {
  return {
    httpOnly: false, // the SPA must read it to echo it in the header
    secure: isProduction(),
    sameSite: 'strict' as const,
    path: '/',
    maxAge: 12 * 3600 * 1000,
  };
}

/** Issue (or reuse) the CSRF token cookie and return the token. */
export const issueCsrfToken: RequestHandler = (req, res) => {
  const existing = typeof req.cookies?.[CSRF_COOKIE] === 'string' ? (req.cookies[CSRF_COOKIE] as string) : '';
  const token = existing.length >= 32 ? existing : generateToken(24);
  res.cookie(CSRF_COOKIE, token, csrfCookieOptions());
  res.json({ csrfToken: token });
};

/**
 * CSRF protection for every state-changing request:
 * 1. If an Origin header is present it must be the website's own origin: the host this
 *    request was served from, or an address configured in FRONTEND_URL / CORS_ALLOWED_ORIGINS.
 * 2. Double-submit token: the X-CSRF-Token header must equal the dv_csrf cookie.
 *    A cross-site page can neither read the cookie nor set the custom header.
 */
export const csrfProtection: RequestHandler = (req, _res, next) => {
  if (SAFE_METHODS.has(req.method)) {
    next();
    return;
  }
  const origin = req.get('origin');
  if (origin && !isSameHostOrigin(origin, req) && !allowedOrigins().has(origin)) {
    next(new AppError(403, 'CSRF_FAILED', 'Request origin not allowed.'));
    return;
  }
  const cookieToken = req.cookies?.[CSRF_COOKIE];
  const headerToken = req.get(CSRF_HEADER);
  if (
    typeof cookieToken !== 'string' ||
    typeof headerToken !== 'string' ||
    cookieToken.length < 32 ||
    !safeEqual(cookieToken, headerToken)
  ) {
    next(new AppError(403, 'CSRF_FAILED', 'Your session has expired. Please refresh the page and try again.'));
    return;
  }
  next();
};

/**
 * CORS: in production the frontend proxies /api, so requests are same-origin and no
 * CORS headers are needed. Cross-origin calls are only answered for explicitly allowed origins.
 */
export const cors: RequestHandler = (req, res, next) => {
  const origin = req.get('origin');
  if (origin && allowedOrigins().has(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Vary', 'Origin');
    if (req.method === 'OPTIONS') {
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE');
      res.setHeader('Access-Control-Allow-Headers', `Content-Type,${CSRF_HEADER},Idempotency-Key,X-Upload-Filename`);
      res.setHeader('Access-Control-Max-Age', '600');
      res.status(204).end();
      return;
    }
  }
  next();
};
