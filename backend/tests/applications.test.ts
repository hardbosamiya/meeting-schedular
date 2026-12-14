import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import mongoose from 'mongoose';
import nodemailer from 'nodemailer';
import { createApp } from '../src/app.js';
import {
  AccessTokenModel,
  ApplicationModel,
  DomainModel,
  EmailLogModel,
  RateLimitModel,
  ResumeUploadModel,
  UserModel,
} from '../src/models/index.js';
import { setEmailTransportForTests } from '../src/services/emailService.js';
import { cleanupStaleUploads } from '../src/services/resumeStorageService.js';
import { CSRF_HEADER, getCsrf, setupTestDatabase, teardownTestDatabase } from './helpers.js';

let app: Express;
let csrf: { token: string; cookie: string };

/** Mock SMTP transport: captures messages, never sends real email. */
type Sent = { to: string; subject: string; text: string };
let sent: Sent[] = [];
let failNextSend = false;
const mockTransport = nodemailer.createTransport({ jsonTransport: true });
const realSendMail = mockTransport.sendMail.bind(mockTransport);
(mockTransport as unknown as { sendMail: unknown }).sendMail = async (mail: { to: string; subject: string; text: string }) => {
  if (failNextSend) {
    failNextSend = false;
    throw Object.assign(new Error('Invalid login'), { code: 'EAUTH', responseCode: 535 });
  }
  sent.push({ to: String(mail.to), subject: mail.subject, text: mail.text });
  return realSendMail(mail as never);
};

const pdf = (size = 2048) => {
  const buf = Buffer.alloc(size, 0x20);
  Buffer.from('%PDF-1.7\n').copy(buf);
  Buffer.from('\n%%EOF').copy(buf, size - 6);
  return buf;
};

function post(path: string) {
  return request(app).post(path).set('Cookie', csrf.cookie).set(CSRF_HEADER, csrf.token);
}

async function upload(data = pdf(), filename = 'My Resume.pdf', type = 'application/pdf') {
  return post('/api/uploads/resume').set('Content-Type', type).set('X-Upload-Filename', encodeURIComponent(filename)).send(data);
}

let counter = 0;
async function apply(overrides: Record<string, unknown> = {}) {
  counter += 1;
  const up = await upload();
  expect(up.status).toBe(201);
  return post('/api/applications').send({
    applicationType: 'internship_domain',
    domainSlugs: ['ai-ml', 'data-science'],
    fullName: 'Asha Kumar',
    email: `asha${counter}@example.com`,
    phone: `98765${String(10000 + counter).slice(-5)}`,
    resumeUploadId: up.body.uploadId,
    resumeUploadToken: up.body.uploadToken,
    ...overrides,
  });
}

beforeAll(async () => {
  await setupTestDatabase();
  app = createApp();
  csrf = await getCsrf(app);
  setEmailTransportForTests(mockTransport);
});
afterAll(async () => {
  setEmailTransportForTests(null);
  await teardownTestDatabase();
});
beforeEach(async () => {
  sent = [];
  await RateLimitModel.deleteMany({});
});
afterEach(() => {
  failNextSend = false;
});

describe('resume upload', () => {
  it('stores a valid PDF in GridFS and returns a single-use upload token', async () => {
    const res = await upload();
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ filename: 'My Resume.pdf', size: 2048 });
    expect(res.body.uploadToken).toHaveLength(43);
    const stored = await ResumeUploadModel.findById(res.body.uploadId).lean();
    expect(stored?.uploadTokenHash).not.toBe(res.body.uploadToken); // only the hash is stored
    const file = await mongoose.connection.db!.collection('resumes.files').findOne({ _id: stored!.fileId });
    expect(file?.length).toBe(2048);
  });

  it('accepts a file of exactly 4 MB', async () => {
    expect((await upload(pdf(4 * 1024 * 1024))).status).toBe(201);
  });

  it('rejects files larger than 4 MB', async () => {
    const res = await upload(pdf(4 * 1024 * 1024 + 1));
    expect(res.status).toBe(413);
    expect(res.body.error.code).toBe('PAYLOAD_TOO_LARGE');
  });

  it('rejects a non-PDF MIME type, a non-.pdf name and a fake PDF', async () => {
    expect((await upload(pdf(), 'resume.pdf', 'image/png')).status).toBe(415);
    expect((await upload(pdf(), 'resume.docx')).status).toBe(415);
    const fake = Buffer.from('MZ this is an executable pretending to be a pdf');
    const res = await upload(fake, 'resume.pdf');
    expect(res.status).toBe(415);
    expect(res.body.error.message).toMatch(/not a valid PDF/);
  });

  it('strips paths and unsafe characters from the filename', async () => {
    const res = await upload(pdf(), '..\\..\\C:/secret/<b>cv</b>.pdf');
    expect(res.body.filename).toBe('b.pdf');
    expect(res.body.filename).not.toMatch(/[\\/<>]/);
    expect(res.body.filename.endsWith('.pdf')).toBe(true);
  });

  it('cleans up uploads that were never attached to an application', async () => {
    const res = await upload();
    const u = await ResumeUploadModel.findById(res.body.uploadId).lean();
    const removed = await cleanupStaleUploads(Date.now() + 2 * 3600 * 1000);
    expect(removed).toBeGreaterThanOrEqual(1);
    expect(await ResumeUploadModel.findById(res.body.uploadId)).toBeNull();
    expect(await mongoose.connection.db!.collection('resumes.files').findOne({ _id: u!.fileId })).toBeNull();
  });
});

describe('application submission', () => {
  it('creates one application with multiple domains, a hashed access token, a cookie and an acknowledgment email', async () => {
    const res = await apply({ email: 'Multi.Domain@Example.com', phone: '+91 91234 56789' });
    expect(res.status).toBe(201);
    expect(res.body.application.applicationId).toMatch(/^DV-[0-9A-Z]{8}$/);
    expect(res.body.application.selections.map((s: { name: string }) => s.name)).toEqual(['AI/ML', 'Data Science']);
    expect(res.body.acknowledgmentEmail).toBe('sent');
    expect(res.body.application).not.toHaveProperty('email');

    const cookie = String(res.headers['set-cookie']);
    expect(cookie).toMatch(/dv_cand=/);
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Strict/i);

    const doc = await ApplicationModel.findOne({ applicationId: res.body.application.applicationId }).lean();
    expect(doc).toMatchObject({ normalizedEmail: 'multi.domain@example.com', normalizedPhone: '+919123456789', status: 'pending_interview_booking' });
    expect(doc!.selectedDomainIds).toHaveLength(2);
    expect(await ApplicationModel.countDocuments({ normalizedEmail: 'multi.domain@example.com' })).toBe(1);

    const rawToken = /dv_cand=([^;]+)/.exec(cookie)![1]!;
    expect(await AccessTokenModel.findOne({ tokenHash: rawToken })).toBeNull();
    expect(await AccessTokenModel.countDocuments({ applicationId: doc!._id, purpose: 'candidate_booking' })).toBe(1);

    expect(sent).toHaveLength(1);
    expect(sent[0]!.to).toBe('multi.domain@example.com');
    expect(sent[0]!.text).toContain(res.body.application.applicationId);
    expect(sent[0]!.text).toContain('/booking#t=');
    const log = await EmailLogModel.findOne({ relatedApplicationId: doc!._id }).lean();
    expect(log).toMatchObject({ status: 'sent', attempts: 1, emailType: 'application_acknowledgment' });
  });

  it('accepts an AI-in-my-field application with "Other" and a custom field', async () => {
    const res = await apply({
      applicationType: 'ai_in_my_field',
      domainSlugs: undefined,
      fieldSlugs: ['civil', 'other'],
      customField: 'Agriculture',
    });
    expect(res.status).toBe(201);
    expect(res.body.application.customField).toBe('Agriculture');
    expect(sent[0]!.text).toContain('Other (Agriculture)');
  });

  it('rejects unknown, inactive or cross-type selections', async () => {
    let res = await apply({ domainSlugs: ['ai-ml', 'quantum-astrology'] });
    expect(res.status).toBe(400);
    expect(res.body.error.fields.domainSlugs).toBeTruthy();

    res = await apply({ domainSlugs: ['ai-in-my-field'] }); // eligibility row is not a public domain
    expect(res.status).toBe(400);

    await DomainModel.updateOne({ slug: 'bde' }, { isActive: false });
    res = await apply({ domainSlugs: ['bde'] });
    expect(res.status).toBe(400);
    await DomainModel.updateOne({ slug: 'bde' }, { isActive: true });
  });

  it('rejects missing fields with field-level messages', async () => {
    const res = await post('/api/applications').send({ applicationType: 'internship_domain', domainSlugs: [] });
    expect(res.status).toBe(400);
    expect(Object.keys(res.body.error.fields)).toEqual(expect.arrayContaining(['domainSlugs', 'fullName', 'email', 'phone']));
  });

  it('rejects a forged upload token', async () => {
    const up = await upload();
    const res = await post('/api/applications').send({
      applicationType: 'internship_domain',
      domainSlugs: ['bde'],
      fullName: 'Forger',
      email: 'forger@example.com',
      phone: '9800000001',
      resumeUploadId: up.body.uploadId,
      resumeUploadToken: 'x'.repeat(43),
    });
    expect(res.status).toBe(400);
  });

  it('is idempotent: re-sending the same submission returns the same application', async () => {
    const up = await upload();
    const body = {
      applicationType: 'internship_domain',
      domainSlugs: ['bde'],
      fullName: 'Retry Person',
      email: 'retry@example.com',
      phone: '9800000002',
      resumeUploadId: up.body.uploadId,
      resumeUploadToken: up.body.uploadToken,
    };
    const first = await post('/api/applications').send(body);
    const second = await post('/api/applications').send(body);
    expect(first.status).toBe(201);
    expect(second.status).toBe(200);
    expect(second.body.application.applicationId).toBe(first.body.application.applicationId);
    expect(await ApplicationModel.countDocuments({ normalizedEmail: 'retry@example.com' })).toBe(1);
    expect(sent).toHaveLength(1); // no second acknowledgment email
  });

  it('keeps the application when the acknowledgment email fails, and records the failure', async () => {
    failNextSend = true;
    const res = await apply({ email: 'smtp-down@example.com' });
    expect(res.status).toBe(201);
    expect(res.body.acknowledgmentEmail).toBe('failed');
    const doc = await ApplicationModel.findOne({ normalizedEmail: 'smtp-down@example.com' }).lean();
    expect(doc).toBeTruthy();
    const log = await EmailLogModel.findOne({ relatedApplicationId: doc!._id }).lean();
    expect(log?.status).toBe('failed');
    expect(log?.failureReason).toMatch(/authentication failed/);
  });
});

describe('duplicate application prevention', () => {
  it('rejects the same email (even for a different domain) without revealing details', async () => {
    expect((await apply({ email: 'dup@example.com', domainSlugs: ['ai-ml', 'full-stack-development'] })).status).toBe(201);
    const res = await apply({ email: 'DUP@example.com', domainSlugs: ['data-science'] });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('DUPLICATE_APPLICATION');
    expect(JSON.stringify(res.body)).not.toMatch(/Asha|DV-/);
  });

  it('rejects the same phone number written differently', async () => {
    expect((await apply({ email: 'p1@example.com', phone: '9811111111' })).status).toBe(201);
    const res = await apply({ email: 'p2@example.com', phone: '+91 98111 11111' });
    expect(res.status).toBe(409);
  });

  it('treats different email aliases as different people', async () => {
    expect((await apply({ email: 'alias.person@example.com' })).status).toBe(201);
    expect((await apply({ email: 'aliasperson@example.com' })).status).toBe(201);
  });

  it('lets only one of several concurrent submissions with the same email succeed', async () => {
    const uploads = await Promise.all([upload(), upload(), upload(), upload()]);
    const results = await Promise.all(
      uploads.map((up, i) =>
        post('/api/applications').send({
          applicationType: 'internship_domain',
          domainSlugs: ['bde'],
          fullName: 'Race Person',
          email: 'race@example.com',
          phone: `98222222${10 + i}`,
          resumeUploadId: up.body.uploadId,
          resumeUploadToken: up.body.uploadToken,
        }),
      ),
    );
    const statuses = results.map((r) => r.status).sort();
    expect(statuses.filter((s) => s === 201)).toHaveLength(1);
    expect(statuses.filter((s) => s === 409)).toHaveLength(3);
    expect(await ApplicationModel.countDocuments({ normalizedEmail: 'race@example.com' })).toBe(1);
  });
});

describe('interviewer eligibility at application time', () => {
  it('rejects a combination with no common interviewer once eligibility is configured', async () => {
    const users = await UserModel.insertMany(
      [1, 2, 3, 4, 5].map((n) => ({ name: `Interviewer ${n}`, email: `i${n}@dv.test`, role: 'interviewer', rotationPosition: n - 1 })),
    );
    const ids = users.map((u) => u._id);
    await DomainModel.updateMany({ requiredInterviewerCount: 5 }, { eligibleInterviewerIds: ids });
    await DomainModel.updateOne({ slug: 'full-stack-development' }, { eligibleInterviewerIds: ids.slice(0, 3) });
    await DomainModel.updateOne({ slug: 'iot' }, { eligibleInterviewerIds: [ids[3]] }); // Interviewer 4: not Full Stack

    const res = await apply({ domainSlugs: ['full-stack-development', 'iot'] });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('NO_COMMON_INTERVIEWER');

    // IoT + AI/ML is fine (Interviewer 4 covers both).
    expect((await apply({ domainSlugs: ['iot', 'ai-ml'] })).status).toBe(201);

    // If the IoT interviewer also handles Full Stack, the combination becomes valid.
    await DomainModel.updateOne({ slug: 'iot' }, { eligibleInterviewerIds: [ids[0]] });
    expect((await apply({ domainSlugs: ['full-stack-development', 'iot'] })).status).toBe(201);

    await UserModel.deleteMany({ role: 'interviewer' });
    await DomainModel.updateMany({}, { eligibleInterviewerIds: [] });
  });
});

describe('application recovery', () => {
  it('sends a fresh link to the registered email, matched by email or phone', async () => {
    await apply({ email: 'recover.me@example.com', phone: '9833333333' });
    sent = [];
    let res = await post('/api/applications/recover').send({ phone: '+919833333333' });
    expect(res.status).toBe(200);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.to).toBe('recover.me@example.com');
    expect(sent[0]!.text).toContain('/booking#t=');

    res = await post('/api/applications/recover').send({ email: 'Recover.Me@example.com' });
    expect(res.status).toBe(200);
    expect(sent).toHaveLength(2);
  });

  it('gives the same answer for unknown details and sends nothing', async () => {
    const known = await post('/api/applications/recover').send({ email: 'recover.me@example.com' });
    sent = [];
    const unknown = await post('/api/applications/recover').send({ email: 'nobody@example.com' });
    expect(unknown.status).toBe(200);
    expect(unknown.body).toEqual(known.body);
    expect(sent).toHaveLength(0);
  });

  it('rate-limits repeated recovery requests for the same identity', async () => {
    const statuses = [];
    for (let i = 0; i < 4; i += 1) statuses.push((await post('/api/applications/recover').send({ email: 'someone@example.com' })).status);
    expect(statuses).toEqual([200, 200, 200, 429]);
  });
});
