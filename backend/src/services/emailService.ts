import nodemailer, { type Transporter } from 'nodemailer';
import type { Types } from 'mongoose';
import type { EmailType } from '@dv/shared';
import { env, smtpConfigured } from '../config/env.js';
import { EmailLogModel, SystemSettingsModel } from '../models/index.js';
import { EMAIL_NOTE_HTML_MARKER, EMAIL_NOTE_TEXT_MARKER, escapeHtml, renderEmail } from '../templates/layout.js';
import { LOGO_CID, LOGO_JPEG_BASE64 } from '../templates/logoAsset.js';
import { logger } from '../utils/logger.js';

/**
 * Email delivery through Gmail SMTP (Nodemailer).
 *
 * Every email is recorded in `email_logs` BEFORE sending, then marked sent/failed.
 * Sending happens inside the request that triggers it (no background jobs on
 * serverless); a failure never rolls back the business action that caused it.
 * Automated tests replace the transport with a mock — no real email is ever sent by tests.
 */

let transportOverride: Transporter | null = null;
let cachedTransport: Transporter | null = null;

/** Test hook: route all email through a mock transport (or null to restore). */
export function setEmailTransportForTests(transport: Transporter | null): void {
  transportOverride = transport;
}

function transport(): Transporter | null {
  if (transportOverride) return transportOverride;
  if (!smtpConfigured()) return null;
  if (!cachedTransport) {
    const e = env();
    cachedTransport = nodemailer.createTransport({
      host: e.SMTP_HOST,
      port: e.SMTP_PORT,
      secure: e.SMTP_PORT === 465, // implicit TLS on 465; STARTTLS (required) otherwise
      requireTLS: e.SMTP_PORT !== 465,
      auth: { user: e.SMTP_USER!, pass: e.SMTP_APP_PASSWORD! },
      tls: { minVersion: 'TLSv1.2' },
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 15_000,
    });
  }
  return cachedTransport;
}

export interface OutgoingEmail {
  type: EmailType;
  to: string;
  subject: string;
  html: string;
  text: string;
  relatedApplicationId?: Types.ObjectId | null;
  relatedBookingId?: Types.ObjectId | null;
  relatedUserId?: Types.ObjectId | null;
}

export interface EmailResult {
  status: 'sent' | 'failed';
  logId: string;
  /** True when Gmail refused the message because the daily sending quota is used up. */
  quotaExceeded?: boolean;
}

type SmtpError = { code?: string; responseCode?: number; message?: string; response?: string };

/** Gmail's daily sending quota (about 500/day for a personal account, ~2,000 for Workspace). */
export function isQuotaError(err: unknown): boolean {
  const e = err as SmtpError;
  const text = `${e.response ?? ''} ${e.message ?? ''}`;
  return /5\.4\.5|daily user sending limit|sending limit exceeded|quota/i.test(text);
}

/** Network problems and SMTP 4xx replies are temporary; authentication and 5xx (except quota) are not. */
export function isTransientError(err: unknown): boolean {
  const e = err as SmtpError;
  if (isQuotaError(err)) return false;
  if (e.responseCode && e.responseCode >= 400 && e.responseCode < 500) return true;
  return ['ETIMEDOUT', 'ECONNECTION', 'ESOCKET', 'ECONNRESET', 'EDNS'].includes(e.code ?? '');
}

/** Short, credential-free failure description for the admin email log. */
export function describeFailure(err: unknown): string {
  const e = err as SmtpError;
  if (isQuotaError(err)) return 'Gmail daily sending limit reached. Failed emails are retried automatically the next day, or use Retry later.';
  if (e.responseCode === 535 || e.code === 'EAUTH') return 'SMTP authentication failed (check SMTP_USER / SMTP_APP_PASSWORD; an App Password is required).';
  if (e.responseCode && e.responseCode >= 400 && e.responseCode < 500) return `Temporary SMTP failure (${e.responseCode}); it will be retried.`;
  if (e.responseCode === 550 || e.responseCode === 553) return `The recipient address was rejected (${e.responseCode}). Check the email address.`;
  if (e.responseCode) return `SMTP rejected the message (${e.responseCode}).`;
  if (e.code && ['ETIMEDOUT', 'ECONNECTION', 'ESOCKET', 'ECONNRESET', 'EDNS'].includes(e.code)) return `Could not reach the SMTP server (${e.code}); it will be retried.`;
  return (e.message ?? 'Unknown email error').replace(/\s+/g, ' ').slice(0, 300);
}

/** Pause between the in-request attempts (kept short: the user is waiting for the response). */
let retryDelayMs = 800;
export function setEmailRetryDelayForTests(ms: number): void {
  retryDelayMs = ms;
}

/** Record the email, try to send it once, and record the outcome. Never throws. */
export async function sendEmail(email: OutgoingEmail): Promise<EmailResult> {
  const log = await EmailLogModel.create({
    recipient: email.to,
    emailType: email.type,
    subject: email.subject,
    relatedApplicationId: email.relatedApplicationId ?? null,
    relatedBookingId: email.relatedBookingId ?? null,
    relatedUserId: email.relatedUserId ?? null,
    status: 'pending',
  });
  return deliver(String(log._id), email);
}

/** Insert (or remove) the administrator's optional note for this email type. */
async function applyNote(email: OutgoingEmail): Promise<OutgoingEmail> {
  const settings = await SystemSettingsModel.findOne({ key: 'global' }).select({ emailNotes: 1 }).lean();
  const note = ((settings?.emailNotes ?? {}) as Record<string, string>)[email.type]?.trim();
  return {
    ...email,
    html: email.html.replace(
      EMAIL_NOTE_HTML_MARKER,
      note ? `<p style="margin:0 0 16px;padding:12px 14px;border-left:3px solid #47be8a;background:#f8fafc;font-size:14px;line-height:1.6;color:#334155;">${escapeHtml(note)}</p>` : '',
    ),
    text: email.text.replace(`${EMAIL_NOTE_TEXT_MARKER}\n`, note ? `${note}\n\n` : '').replace(EMAIL_NOTE_TEXT_MARKER, note ?? ''),
  };
}

/** Attempt delivery for an existing log entry (also used by the administrator's retry action). */
export async function deliver(logId: string, rawEmail: OutgoingEmail): Promise<EmailResult> {
  const e = env();
  const email = await applyNote(rawEmail);
  const t = transport();
  const attemptAt = new Date();

  if (!t) {
    if (e.NODE_ENV === 'development') {
      // Local development without SMTP: print the email so links can be followed. Never in production.
      console.log(`\n----- DEV EMAIL (SMTP not configured) -----\nTo: ${email.to}\nSubject: ${email.subject}\n\n${email.text}\n-------------------------------------------\n`);
      await EmailLogModel.updateOne(
        { _id: logId },
        { $set: { status: 'sent', sentAt: attemptAt, lastAttemptAt: attemptAt, providerMessageId: 'dev-console', failureReason: null }, $inc: { attempts: 1 } },
      );
      return { status: 'sent', logId };
    }
    await EmailLogModel.updateOne(
      { _id: logId },
      { $set: { status: 'failed', lastAttemptAt: attemptAt, failureReason: 'SMTP is not configured.' }, $inc: { attempts: 1 } },
    );
    logger.warn('email_not_sent_smtp_unconfigured', { type: email.type });
    return { status: 'failed', logId };
  }

  const settings = await SystemSettingsModel.findOne({ key: 'global' }).select({ companyEmail: 1, companyName: 1 }).lean();
  const message = {
    from: { name: e.EMAIL_FROM_NAME, address: e.EMAIL_FROM_ADDRESS ?? e.SMTP_USER ?? 'no-reply@localhost' },
    // Candidate replies go to the company inbox when one is configured.
    ...(settings?.companyEmail ? { replyTo: { name: settings.companyName ?? e.COMPANY_NAME, address: settings.companyEmail } } : {}),
    to: email.to,
    subject: email.subject,
    html: email.html,
    text: email.text,
    headers: { 'X-Auto-Response-Suppress': 'OOF, AutoReply', 'Auto-Submitted': 'auto-generated' },
    attachments: email.html.includes(`cid:${LOGO_CID}`)
      ? [{ filename: 'data-vidwan-logo.jpg', content: Buffer.from(LOGO_JPEG_BASE64, 'base64'), cid: LOGO_CID, contentType: 'image/jpeg', contentDisposition: 'inline' as const }]
      : [],
  };

  // Up to two attempts inside the request for temporary failures; anything left is retried
  // by the daily maintenance job or by an administrator.
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    try {
      const info = await t.sendMail(message);
      await EmailLogModel.updateOne(
        { _id: logId },
        { $set: { status: 'sent', sentAt: new Date(), lastAttemptAt: new Date(), failureReason: null, providerMessageId: String(info.messageId ?? '') }, $inc: { attempts: 1 } },
      );
      return { status: 'sent', logId };
    } catch (err) {
      const reason = describeFailure(err);
      await EmailLogModel.updateOne(
        { _id: logId },
        { $set: { status: 'failed', lastAttemptAt: new Date(), failureReason: reason }, $inc: { attempts: 1 } },
      );
      logger.warn('email_send_failed', { type: email.type, reason, attempt });
      if (isQuotaError(err)) return { status: 'failed', logId, quotaExceeded: true };
      if (attempt === 2 || !isTransientError(err)) return { status: 'failed', logId };
      await new Promise((r) => setTimeout(r, retryDelayMs));
    }
  }
  return { status: 'failed', logId };
}

/** Non-secret view of the email configuration for the admin panel. */
export function emailConfigStatus() {
  const e = env();
  const user = e.SMTP_USER ?? null;
  return {
    configured: smtpConfigured(),
    host: e.SMTP_HOST,
    port: e.SMTP_PORT,
    security: e.SMTP_PORT === 465 ? 'TLS (implicit)' : 'STARTTLS (required)',
    fromName: e.EMAIL_FROM_NAME,
    fromAddress: e.EMAIL_FROM_ADDRESS ?? null,
    // Show only enough of the account to recognise it.
    smtpUser: user ? user.replace(/^(.{2}).*(@.*)$/, '$1•••$2') : null,
    appPasswordSet: Boolean(e.SMTP_APP_PASSWORD),
  };
}

/** Controlled smoke-test email. Logged like any other email so it appears in Email Logs. */
export function buildTestEmail(to: string, requestedBy: string): OutgoingEmail {
  const sentAt = new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' });
  const content = renderEmail({
    preheader: 'Test email from the DATA VIDWAN recruitment system.',
    heading: 'Email delivery is working',
    paragraphs: [
      'This is a test email from the DATA VIDWAN recruitment system.',
      `It was requested by ${requestedBy} on ${sentAt} IST. If you received it, the Gmail SMTP settings of this deployment are working.`,
    ],
  });
  return { type: 'smtp_test', to, subject: 'DATA VIDWAN — test email', ...content };
}

/** Check that the SMTP server accepts the configured credentials (no email is sent). */
export async function verifySmtp(): Promise<{ ok: boolean; reason: string | null }> {
  const t = transport();
  if (!t) return { ok: false, reason: 'SMTP is not configured (SMTP_USER, SMTP_APP_PASSWORD and EMAIL_FROM_ADDRESS are required).' };
  try {
    await t.verify();
    return { ok: true, reason: null };
  } catch (err) {
    return { ok: false, reason: describeFailure(err) };
  }
}
