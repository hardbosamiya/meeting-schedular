import { afterEach, describe, expect, it } from 'vitest';
import type { Request } from 'express';
import { clientIp } from '../src/middleware/rateLimit.js';
import { scrubText } from '../src/utils/logger.js';
import { sanitizeFilename, hasPdfSignature } from '../src/services/resumeStorageService.js';

const fakeReq = (headers: Record<string, string>, ip = '10.0.0.1') =>
  ({ ip, socket: { remoteAddress: ip }, get: (h: string) => headers[h.toLowerCase()] }) as unknown as Request;

describe('client IP for rate limiting', () => {
  afterEach(() => {
    delete process.env.VERCEL;
  });
  it('uses the platform header on Vercel and ignores it elsewhere (cannot be spoofed locally)', () => {
    const req = fakeReq({ 'x-vercel-forwarded-for': '203.0.113.9' });
    expect(clientIp(req)).toBe('10.0.0.1');
    process.env.VERCEL = '1';
    expect(clientIp(req)).toBe('203.0.113.9');
    expect(clientIp(fakeReq({}))).toBe('10.0.0.1');
  });
});

describe('log scrubbing', () => {
  it('removes emails, phone numbers and token-like strings from logged messages', () => {
    const msg = 'E11000 duplicate key { normalizedEmail: "asha@example.com" } phone +91 98765 43210 token abcdefghijklmnopqrstuvwxyz0123456789ABCD';
    const out = scrubText(msg);
    expect(out).not.toMatch(/asha@example\.com|98765|abcdefghijklmnop/);
    expect(out).toContain('[email]');
    const requestId = 'f9ea34e9-5312-4111-8222-123456789012';
    expect(scrubText(`failed ${requestId}`)).toContain(requestId); // needed to trace errors
  });
});

describe('upload hardening', () => {
  it('strips paths and control characters and insists on .pdf', () => {
    expect(sanitizeFilename('../../etc/passwd.pdf')).toBe('passwd.pdf');
    expect(sanitizeFilename(encodeURIComponent('cv\r\nInjected: x.pdf'))).toBe('cvInjected x.pdf');
    expect(() => sanitizeFilename('evil.pdf.exe')).toThrow();
  });
  it('checks the PDF signature, not just the name', () => {
    expect(hasPdfSignature(Buffer.from('%PDF-1.7'))).toBe(true);
    expect(hasPdfSignature(Buffer.from('<html>%PDF-'))).toBe(false);
  });
});
