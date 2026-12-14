import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import { Types } from 'mongoose';
import nodemailer from 'nodemailer';
import { EMAIL_TYPES, getBookableDates } from '@dv/shared';
import { createApp } from '../src/app.js';
import { ApplicationModel, AuditLogModel, DomainModel, EmailLogModel, RateLimitModel, SystemSettingsModel, UserModel } from '../src/models/index.js';
import {
  describeFailure,
  isQuotaError,
  isTransientError,
  sendEmail,
  setEmailRetryDelayForTests,
  setEmailTransportForTests,
} from '../src/services/emailService.js';
import { issueCandidateToken } from '../src/services/candidateAccessService.js';
import { hashPassword } from '../src/services/passwordService.js';
import { runDailyMaintenance } from '../src/services/maintenanceService.js';
import { applicationAcknowledgmentEmail } from '../src/templates/candidateEmails.js';
import { generatePublicId } from '../src/utils/crypto.js';
import { LOGO_CID } from '../src/templates/logoAsset.js';
import { CSRF_HEADER, getCsrf, setupTestDatabase, teardownTestDatabase } from './helpers.js';

/** Scriptable mock SMTP transport: queue errors to throw on the next sends. Never sends real email. */
type Mail = { to: string; subject: string; text: string; html: string; replyTo?: unknown; attachments?: { cid?: string }[]; headers?: Record<string, string> };
const delivered: Mail[] = [];
const errorQueue: unknown[] = [];
const transport = nodemailer.createTransport({ jsonTransport: true });
const original = transport.sendMail.bind(transport);
(transport as unknown as { sendMail: unknown }).sendMail = async (m: Mail) => {
  if (errorQueue.length) throw errorQueue.shift();
  delivered.push(m);
  return original(m as never);
};
(transport as unknown as { verify: unknown }).verify = async () => true;

const smtpError = (props: Record<string, unknown>) => Object.assign(new Error(String(props.message ?? 'smtp')), props);

let app: Express;
let csrf: { token: string; cookie: string };
let admin: string;

const sample = (to = 'candidate@example.com') => ({
  type: 'application_acknowledgment' as const,
  to,
  ...applicationAcknowledgmentEmail({ fullName: 'Test Person', applicationId: 'DV-TEST0001', selectionLabel: 'Internship domains', selections: ['AI/ML'], bookingUrl: 'http://localhost:5173/booking#t=x' }),
});

beforeAll(async () => {
  await setupTestDatabase();
  app = createApp();
  csrf = await getCsrf(app);
  setEmailTransportForTests(transport);
  setEmailRetryDelayForTests(0);
  await UserModel.create({ name: 'Admin', email: 'admin@dv.test', role: 'admin', passwordHash: await hashPassword('Correct-Horse-2026') });
  const login = await request(app).post('/api/auth/login').set('Cookie', csrf.cookie).set(CSRF_HEADER, csrf.token).send({ email: 'admin@dv.test', password: 'Correct-Horse-2026' });
  admin = `${csrf.cookie}; dv_staff=${/dv_staff=([^;]+)/.exec(String(login.headers['set-cookie']))![1]}`;
});
afterAll(async () => {
  setEmailTransportForTests(null);
  await teardownTestDatabase();
});
beforeEach(async () => {
  delivered.length = 0;
  errorQueue.length = 0;
  await EmailLogModel.deleteMany({});
  await RateLimitModel.deleteMany({});
});

describe('failure classification', () => {
  it('recognises Gmail quota, authentication, temporary and network errors', () => {
    const quota = smtpError({ responseCode: 550, response: '550 5.4.5 Daily user sending limit exceeded.' });
    expect(isQuotaError(quota)).toBe(true);
    expect(isTransientError(quota)).toBe(false);
    expect(describeFailure(quota)).toMatch(/daily sending limit/);
    expect(isTransientError(smtpError({ code: 'EAUTH', responseCode: 535 }))).toBe(false);
    expect(describeFailure(smtpError({ code: 'EAUTH', responseCode: 535 }))).toMatch(/App Password/);
    expect(isTransientError(smtpError({ responseCode: 421 }))).toBe(true);
    expect(isTransientError(smtpError({ code: 'ECONNECTION' }))).toBe(true);
    expect(describeFailure(smtpError({ responseCode: 550, response: '550 5.1.1 user unknown' }))).toMatch(/recipient address was rejected/);
  });

  it('never puts credentials into the stored failure reason', () => {
    process.env.SMTP_APP_PASSWORD = 'abcd efgh ijkl mnop';
    const reason = describeFailure(smtpError({ message: 'Invalid login: 535 user someone@gmail.com' }));
    expect(reason).not.toContain('abcd efgh');
    delete process.env.SMTP_APP_PASSWORD;
  });
});

describe('delivery', () => {
  it('sends a branded HTML + plain-text email with the logo embedded and auto-reply suppression', async () => {
    await SystemSettingsModel.updateOne({ key: 'global' }, { companyEmail: 'careers@example.com' });
    const r = await sendEmail(sample());
    expect(r.status).toBe('sent');
    const m = delivered[0]!;
    expect(m.html).toContain(`cid:${LOGO_CID}`);
    expect(m.attachments?.[0]?.cid).toBe(LOGO_CID);
    expect(m.text).toContain('DV-TEST0001');
    expect(m.text).not.toContain('<');
    expect(m.replyTo).toMatchObject({ address: 'careers@example.com' });
    expect(m.headers?.['Auto-Submitted']).toBe('auto-generated');
    await SystemSettingsModel.updateOne({ key: 'global' }, { companyEmail: null });
  });

  it('retries a temporary failure once inside the request', async () => {
    errorQueue.push(smtpError({ responseCode: 421, message: '421 try again later' }));
    const r = await sendEmail(sample());
    expect(r.status).toBe('sent');
    expect(await EmailLogModel.findById(r.logId).lean()).toMatchObject({ status: 'sent', attempts: 2, failureReason: null });
  });

  it('does not retry authentication or quota failures in the request, and records why', async () => {
    errorQueue.push(smtpError({ code: 'EAUTH', responseCode: 535 }));
    const auth = await sendEmail(sample());
    expect(await EmailLogModel.findById(auth.logId).lean()).toMatchObject({ status: 'failed', attempts: 1 });
    errorQueue.push(smtpError({ responseCode: 550, response: '550 5.4.5 Daily user sending limit exceeded' }));
    const quota = await sendEmail(sample());
    expect((await EmailLogModel.findById(quota.logId).lean())?.failureReason).toMatch(/daily sending limit/);
  });

  it('gives up after two attempts for a persistent temporary failure', async () => {
    errorQueue.push(smtpError({ code: 'ETIMEDOUT' }), smtpError({ code: 'ETIMEDOUT' }));
    const r = await sendEmail(sample());
    expect(await EmailLogModel.findById(r.logId).lean()).toMatchObject({ status: 'failed', attempts: 2 });
  });
});

describe('daily maintenance', () => {
  async function failedAcknowledgment() {
    const domain = await DomainModel.findOne({ slug: 'ai-ml' }).lean();
    const n = Math.floor(Math.random() * 1e6);
    const app = await ApplicationModel.create({
      applicationId: generatePublicId('DV'), applicationType: 'internship_domain', fullName: 'Retry Person',
      email: `retry${n}@example.com`, normalizedEmail: `retry${n}@example.com`, phone: `+9193${String(n).padStart(8, '0')}`, normalizedPhone: `+9193${String(n).padStart(8, '0')}`,
      selectedDomainIds: [domain!._id], resumeFileId: new Types.ObjectId(), resumeFilename: 'cv.pdf', resumeSize: 10,
    });
    errorQueue.push(smtpError({ code: 'EAUTH', responseCode: 535 }));
    const r = await sendEmail({ ...sample(app.email), relatedApplicationId: app._id });
    return { app, logId: r.logId };
  }

  it('resends failed emails with current data, marks interrupted ones, and is safe to re-run', async () => {
    const { logId, app } = await failedAcknowledgment();
    const stuck = await EmailLogModel.create({ recipient: app.email, emailType: 'application_acknowledgment', subject: 'x', relatedApplicationId: app._id, status: 'pending' });
    await EmailLogModel.collection.updateOne({ _id: stuck._id }, { $set: { createdAt: new Date(Date.now() - 3600_000) } });

    const summary = await runDailyMaintenance();
    expect(summary).toMatchObject({ interruptedEmails: 1, emailsSent: 2, emailsStillFailing: 0, stoppedForQuota: false });
    expect(await EmailLogModel.findById(logId).lean()).toMatchObject({ status: 'sent' });
    expect(delivered.at(-1)!.text).toContain('/booking#t=');
    const again = await runDailyMaintenance();
    expect(again.emailsRetried).toBe(0);
    expect(await AuditLogModel.exists({ action: 'maintenance.daily' })).toBeTruthy();
  });

  it('stops early when Gmail reports the daily quota is used up', async () => {
    await failedAcknowledgment();
    await failedAcknowledgment();
    errorQueue.push(smtpError({ responseCode: 550, response: '550 5.4.5 Daily user sending limit exceeded' }));
    const summary = await runDailyMaintenance();
    expect(summary.stoppedForQuota).toBe(true);
    expect(summary.emailsRetried).toBe(1);
  });

  it('an administrator can run maintenance on demand', async () => {
    const res = await request(app).post('/api/admin/maintenance/daily').set('Cookie', admin).set(CSRF_HEADER, csrf.token).send();
    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty('emailsRetried');
  });
});

describe('admin email tools', () => {
  it('shows configuration without secrets', async () => {
    const res = await request(app).get('/api/admin/email/status').set('Cookie', admin);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ host: 'smtp.gmail.com', port: 465, security: 'TLS (implicit)' });
    expect(JSON.stringify(res.body)).not.toMatch(/SMTP_APP_PASSWORD|pass"/i);
  });

  it('sends a controlled test email to the admin and logs it', async () => {
    const res = await request(app).post('/api/admin/email/test').set('Cookie', admin).set(CSRF_HEADER, csrf.token).send({});
    expect(res.body).toMatchObject({ status: 'sent', to: 'admin@dv.test' });
    expect(delivered.at(-1)!.subject).toBe('DATA VIDWAN — test email');
    expect(await EmailLogModel.exists({ emailType: 'smtp_test' })).toBeTruthy();
    expect((await request(app).post('/api/admin/email/verify').set('Cookie', admin).set(CSRF_HEADER, csrf.token).send()).body).toEqual({ ok: true, reason: null });
  });

  it('interviewers and candidates cannot use the email tools', async () => {
    expect((await request(app).post('/api/admin/email/test').set('Cookie', csrf.cookie).set(CSRF_HEADER, csrf.token).send({})).status).toBe(401);
  });
});

describe('email policy', () => {
  it('has no reminder, result, selection or rejection email types', () => {
    expect(EMAIL_TYPES.some((t) => /remind|result|select|reject|offer/i.test(t))).toBe(false);
  });

  it('a full candidate journey sends only acknowledgment-type emails, never results', async () => {
    const domain = await DomainModel.findOne({ slug: 'bde' }).lean();
    await UserModel.insertMany([0, 1, 2, 3, 4].map((i) => ({ name: `IV ${i}`, email: `iv-email-${i}@dv.test`, role: 'interviewer', rotationPosition: i })));
    const ivs = await UserModel.find({ role: 'interviewer' }).lean();
    await DomainModel.updateOne({ slug: 'bde' }, { eligibleInterviewerIds: ivs.map((u) => u._id) });
    const a = await ApplicationModel.create({
      applicationId: generatePublicId('DV'), applicationType: 'internship_domain', fullName: 'Journey Person', email: 'journey@example.com', normalizedEmail: 'journey@example.com',
      phone: '+919444400000', normalizedPhone: '+919444400000', selectedDomainIds: [domain!._id], resumeFileId: new Types.ObjectId(), resumeFilename: 'cv.pdf', resumeSize: 10,
    });
    const { token } = await issueCandidateToken(a._id);
    const res = await request(app).post('/api/booking/confirm').set('Cookie', `${csrf.cookie}; dv_cand=${token}`).set(CSRF_HEADER, csrf.token).send({ date: getBookableDates(new Date())[0], slotId: 1, mode: 'online' });
    expect(res.status).toBe(201);
    const types = (await EmailLogModel.find({ relatedApplicationId: a._id }).lean()).map((l) => l.emailType);
    expect(types).toEqual(['booking_confirmation']);
  });
});
