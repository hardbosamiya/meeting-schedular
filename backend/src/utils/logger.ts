/**
 * Minimal structured logger.
 *
 * Rules: never log passwords, raw tokens, resume contents, cookies or full request
 * bodies. Keys that look sensitive are redacted automatically as a safety net.
 */

const SENSITIVE_KEY = /pass(word)?|token|secret|cookie|authorization|resume|session|otp|key/i;

type Meta = Record<string, unknown>;

const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const PHONE = /(?<![0-9a-z-])\+?\d[\d\s-]{8,}\d(?![0-9a-z-])/gi;
// UUIDs (request ids) are kept: they are needed to match a user's error to its log line.
const LONG_TOKEN = /\b(?![0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\b)[A-Za-z0-9_-]{32,}\b/g;

/** Remove personal data and token-like strings from free text (e.g. database error messages). */
export function scrubText(text: string): string {
  return text.replace(EMAIL, '[email]').replace(LONG_TOKEN, '[token]').replace(PHONE, '[number]');
}

function redact(value: unknown, depth = 0): unknown {
  if (typeof value === 'string') return scrubText(value);
  if (depth > 4 || value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map((v) => redact(v, depth + 1));
  const out: Meta = {};
  for (const [k, v] of Object.entries(value as Meta)) {
    out[k] = SENSITIVE_KEY.test(k) ? '[redacted]' : redact(v, depth + 1);
  }
  return out;
}

function write(level: 'info' | 'warn' | 'error', event: string, meta?: Meta): void {
  if (process.env.NODE_ENV === 'test' && level !== 'error') return;
  const line = JSON.stringify({ level, event, time: new Date().toISOString(), ...(meta ? (redact(meta) as Meta) : {}) });
  if (level === 'error') console.error(line);
  else if (level === 'warn') console.warn(line);
  else console.log(line);
}

export const logger = {
  info: (event: string, meta?: Meta) => write('info', event, meta),
  warn: (event: string, meta?: Meta) => write('warn', event, meta),
  error: (event: string, meta?: Meta) => write('error', event, meta),
};
