import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import mongoose, { Types } from 'mongoose';
import nodemailer from 'nodemailer';
import { getBookableDates } from '@dv/shared';
import { createApp } from '../src/app.js';
import {
  AccessTokenModel,
  ApplicationModel,
  AuditLogModel,
  DomainModel,
  InterviewBookingModel,
  InterviewEvaluationModel,
  RateLimitModel,
  SessionModel,
  SystemSettingsModel,
  UserModel,
} from '../src/models/index.js';
import { setEmailTransportForTests } from '../src/services/emailService.js';
import { issueCandidateToken } from '../src/services/candidateAccessService.js';
import { hashPassword } from '../src/services/passwordService.js';
import { generatePublicId } from '../src/utils/crypto.js';
import { CSRF_HEADER, getCsrf, setupTestDatabase, teardownTestDatabase } from './helpers.js';

let app: Express;
let csrf: { token: string; cookie: string };
const PASSWORD = 'Correct-Horse-2026';
const sent: { to: string; subject: string; text: string }[] = [];
const transport = nodemailer.createTransport({ jsonTransport: true });
const original = transport.sendMail.bind(transport);
(transport as unknown as { sendMail: unknown }).sendMail = async (m: { to: string; subject: string; text: string }) => {
  sent.push({ to: String(m.to), subject: m.subject, text: m.text });
  return original(m as never);
};

let interviewerIds: Types.ObjectId[] = [];

async function login(email: string, password = PASSWORD) {
  const res = await request(app).post('/api/auth/login').set('Cookie', csrf.cookie).set(CSRF_HEADER, csrf.token).send({ email, password });
  const staff = /dv_staff=([^;]+)/.exec(String(res.headers['set-cookie']))?.[1];
  return { res, cookie: `${csrf.cookie}; dv_staff=${staff}` };
}
const get = (path: string, cookie: string) => request(app).get(path).set('Cookie', cookie);
const send = (method: 'post' | 'patch', path: string, cookie: string) => request(app)[method](path).set('Cookie', cookie).set(CSRF_HEADER, csrf.token);

/** Book an AI/ML interview for a fresh candidate; the rotation decides the interviewer. */
let seq = 0;
async function bookedInterview(_slotHint: number, mode: 'online' | 'offline' = 'online') {
  const n = ++seq;
  // Spread bookings over distinct date/slot pairs so no slot fills up.
  const windowDates = getBookableDates(new Date());
  const slotId = ((n - 1) % 8) + 1;
  const date = windowDates[Math.floor((n - 1) / 8) % windowDates.length]!;
  const domain = await DomainModel.findOne({ slug: 'ai-ml' }).lean();
  const application = await ApplicationModel.create({
    applicationId: generatePublicId('DV'),
    applicationType: 'internship_domain',
    fullName: `Staff Test ${n}`,
    email: `staff-test-${n}@example.com`,
    normalizedEmail: `staff-test-${n}@example.com`,
    phone: `+9191111${String(10000 + n).slice(-5)}`,
    normalizedPhone: `+9191111${String(10000 + n).slice(-5)}`,
    selectedDomainIds: [domain!._id],
    resumeFileId: await storePdf(),
    resumeFilename: `resume-${n}.pdf`,
    resumeSize: 13,
    additionalInformation: 'Portfolio: https://example.com',
  });
  const { token } = await issueCandidateToken(application._id);
  const candidateCookie = `${csrf.cookie}; dv_cand=${token}`;
  const res = await send('post', '/api/booking/confirm', candidateCookie).send({ date, slotId, mode });
  expect(res.status).toBe(201);
  const booking = await InterviewBookingModel.findOne({ applicationId: application._id }).lean();
  return { application, booking: booking!, candidateCookie };
}

async function storePdf(): Promise<Types.ObjectId> {
  const bucket = new mongoose.mongo.GridFSBucket(mongoose.connection.db!, { bucketName: 'resumes' });
  const id = new Types.ObjectId();
  await new Promise<void>((resolve, reject) => {
    const s = bucket.openUploadStreamWithId(id, 'r.pdf');
    s.once('finish', () => resolve());
    s.once('error', reject);
    s.end(Buffer.from('%PDF-1.4\n%%EOF'));
  });
  return id;
}

const cookieOf = async (n: number) => (await login(`interviewer${n}@dv.test`)).cookie;

beforeAll(async () => {
  await setupTestDatabase();
  app = createApp();
  csrf = await getCsrf(app);
  setEmailTransportForTests(transport);
  const passwordHash = await hashPassword(PASSWORD);
  await UserModel.create({ name: 'Admin', email: 'admin@dv.test', role: 'admin', passwordHash });
  const users = await UserModel.insertMany(
    [1, 2, 3, 4, 5].map((n) => ({ name: `Interviewer ${n}`, email: `interviewer${n}@dv.test`, role: 'interviewer', rotationPosition: n - 1, passwordHash })),
  );
  interviewerIds = users.map((u) => u._id);
  await DomainModel.updateMany({ requiredInterviewerCount: 5 }, { eligibleInterviewerIds: interviewerIds });
  await DomainModel.updateOne({ slug: 'full-stack-development' }, { eligibleInterviewerIds: interviewerIds.slice(0, 3) });
  await DomainModel.updateOne({ slug: 'iot' }, { eligibleInterviewerIds: [interviewerIds[3]] });
  await SystemSettingsModel.updateOne({ key: 'global' }, { officeAddress: 'Test office address' });
});
afterAll(async () => {
  setEmailTransportForTests(null);
  await teardownTestDatabase();
});
beforeEach(async () => {
  sent.length = 0;
  await RateLimitModel.deleteMany({});
});

describe('staff authentication', () => {
  it('rejects invalid credentials with the same message for unknown accounts', async () => {
    const wrong = await login('admin@dv.test', 'Wrong-Password-1');
    const unknown = await login('nobody@dv.test', 'Wrong-Password-1');
    expect(wrong.res.status).toBe(401);
    expect(unknown.res.status).toBe(401);
    expect(wrong.res.body.error.message).toBe(unknown.res.body.error.message);
  });

  it('signs in an administrator with an HttpOnly session cookie whose hash only is stored', async () => {
    const { res, cookie } = await login('Admin@DV.test');
    expect(res.status).toBe(200);
    expect(res.body.user).toMatchObject({ role: 'admin', email: 'admin@dv.test' });
    expect(res.body.user).not.toHaveProperty('passwordHash');
    expect(String(res.headers['set-cookie'])).toMatch(/dv_staff=.*HttpOnly.*SameSite=Strict/i);
    const raw = /dv_staff=([^;]+)/.exec(cookie)![1]!;
    expect(await SessionModel.exists({ tokenHash: raw })).toBeNull();
    expect((await get('/api/auth/me', cookie)).body.user.role).toBe('admin');
  });

  it('signs in an interviewer, and logout ends the session', async () => {
    const { cookie } = await login('interviewer1@dv.test');
    expect((await get('/api/interviewer/dashboard', cookie)).status).toBe(200);
    expect((await send('post', '/api/auth/logout', cookie).send()).status).toBe(204);
    expect((await get('/api/interviewer/dashboard', cookie)).status).toBe(401);
  });

  it('rate-limits repeated sign-in attempts for one email', async () => {
    const statuses = [];
    for (let i = 0; i < 9; i += 1) statuses.push((await login('interviewer2@dv.test', 'nope-nope-nope')).res.status);
    expect(statuses.slice(0, 8).every((s) => s === 401)).toBe(true);
    expect(statuses[8]).toBe(429);
  });

  it('deactivated accounts cannot sign in and lose their sessions immediately', async () => {
    const { cookie } = await login('interviewer5@dv.test');
    await UserModel.updateOne({ email: 'interviewer5@dv.test' }, { isActive: false });
    expect((await get('/api/auth/me', cookie)).status).toBe(401);
    expect((await login('interviewer5@dv.test')).res.status).toBe(401);
    await UserModel.updateOne({ email: 'interviewer5@dv.test' }, { isActive: true });
  });

  it('forces a password change before anything else, and change-password signs out other sessions', async () => {
    await UserModel.updateOne({ email: 'admin@dv.test' }, { mustChangePassword: true });
    const a = await login('admin@dv.test');
    const b = await login('admin@dv.test');
    expect((await get('/api/admin/interviewers', a.cookie)).status).toBe(403);
    const weak = await send('post', '/api/auth/change-password', a.cookie).send({ currentPassword: PASSWORD, newPassword: 'short' });
    expect(weak.status).toBe(400);
    const bad = await send('post', '/api/auth/change-password', a.cookie).send({ currentPassword: 'wrong', newPassword: 'Another-Strong-2026' });
    expect(bad.body.error.fields.currentPassword).toBeTruthy();
    const ok = await send('post', '/api/auth/change-password', a.cookie).send({ currentPassword: PASSWORD, newPassword: 'Another-Strong-2026' });
    expect(ok.status).toBe(200);
    expect(ok.body.user.mustChangePassword).toBe(false);
    expect((await get('/api/admin/interviewers', a.cookie)).status).toBe(200);
    expect((await get('/api/auth/me', b.cookie)).status).toBe(401); // other session revoked
    // restore
    await UserModel.updateOne({ email: 'admin@dv.test' }, { passwordHash: await hashPassword(PASSWORD) });
  });

  it('forgot/reset password: generic answer, single-use link, all sessions revoked', async () => {
    const before = await login('interviewer3@dv.test');
    const unknown = await send('post', '/api/auth/forgot-password', csrf.cookie).send({ email: 'ghost@dv.test' });
    const known = await send('post', '/api/auth/forgot-password', csrf.cookie).send({ email: 'interviewer3@dv.test' });
    expect(unknown.body).toEqual(known.body);
    expect(sent).toHaveLength(1);
    const token = decodeURIComponent(/reset-password#t=([^\s]+)/.exec(sent[0]!.text)![1]!);
    const reset = await send('post', '/api/auth/reset-password', csrf.cookie).send({ token, newPassword: 'Brand-New-Pass-77' });
    expect(reset.status).toBe(200);
    expect((await send('post', '/api/auth/reset-password', csrf.cookie).send({ token, newPassword: 'Brand-New-Pass-78' })).status).toBe(400);
    expect((await get('/api/auth/me', before.cookie)).status).toBe(401);
    expect((await login('interviewer3@dv.test', 'Brand-New-Pass-77')).res.status).toBe(200);
    await UserModel.updateOne({ email: 'interviewer3@dv.test' }, { passwordHash: await hashPassword(PASSWORD) });
  });
});

describe('role-based access control', () => {
  it('blocks anonymous users and interviewers from admin APIs, and admins from interviewer APIs', async () => {
    expect((await request(app).get('/api/admin/interviewers')).status).toBe(401);
    expect((await request(app).get('/api/interviewer/dashboard')).status).toBe(401);
    expect((await get('/api/admin/interviewers', await cookieOf(1))).status).toBe(403);
    const admin = (await login('admin@dv.test')).cookie;
    expect((await get('/api/interviewer/dashboard', admin)).status).toBe(403);
  });

  it('candidates cannot use staff APIs with their booking cookie', async () => {
    const { candidateCookie, booking } = await bookedInterview(1);
    expect((await get(`/api/interviewer/interviews/${booking.bookingId}`, candidateCookie)).status).toBe(401);
    expect((await get(`/api/interviewer/resumes/${booking.bookingId}`, candidateCookie)).status).toBe(401);
  });
});

describe('administrator: interviewer accounts', () => {
  it('creates an interviewer with a set-password email (no plaintext password), next rotation position', async () => {
    const admin = (await login('admin@dv.test')).cookie;
    const res = await send('post', '/api/admin/interviewers', admin).send({ name: 'Neha Patel', email: 'neha@dv.test' });
    expect(res.status).toBe(201);
    expect(res.body.interviewer).toMatchObject({ email: 'neha@dv.test', rotationPosition: 5, accountSetUp: false, isActive: true });
    expect(res.body.setupEmail).toBe('sent');
    expect(sent.at(-1)!.to).toBe('neha@dv.test');
    expect(sent.at(-1)!.text).toMatch(/reset-password#t=/);
    expect(sent.at(-1)!.text).not.toMatch(/temporary password|your password is/i);
    expect((await login('neha@dv.test', 'anything-at-all')).res.status).toBe(401); // no password yet
    expect((await send('post', '/api/admin/interviewers', admin).send({ name: 'Dup', email: 'NEHA@dv.test' })).status).toBe(409);

    const token = decodeURIComponent(/reset-password#t=([^\s]+)/.exec(sent.at(-1)!.text)![1]!);
    expect((await send('post', '/api/auth/reset-password', csrf.cookie).send({ token, newPassword: 'Neha-Secure-2026' })).status).toBe(200);
    expect((await login('neha@dv.test', 'Neha-Secure-2026')).res.status).toBe(200);
    expect(await AuditLogModel.exists({ action: 'interviewer.created' })).toBeTruthy();

    // Keep the five-interviewer setup intact for later tests.
    await UserModel.deleteOne({ email: 'neha@dv.test' });
  });

  it('refuses to deactivate an interviewer who still has upcoming interviews', async () => {
    const { booking } = await bookedInterview(2);
    const admin = (await login('admin@dv.test')).cookie;
    const res = await send('patch', `/api/admin/interviewers/${String(booking.interviewerId)}`, admin).send({ isActive: false });
    expect(res.status).toBe(409);
    expect(res.body.error.message).toMatch(/upcoming interview/);
    expect((await UserModel.findById(booking.interviewerId).lean())?.isActive).toBe(true);
    const list = await get('/api/admin/interviewers', admin);
    expect(list.body.items).toHaveLength(5);
    expect(list.body.items[0]).not.toHaveProperty('passwordHash');
  });
});

describe('interviewer panel: object-level authorisation and resumes', () => {
  it('an interviewer sees only their own interviews; others get 404', async () => {
    const { booking } = await bookedInterview(3);
    const ownerIndex = interviewerIds.findIndex((id) => String(id) === String(booking.interviewerId)) + 1;
    const otherIndex = (ownerIndex % 5) + 1;
    const owner = await cookieOf(ownerIndex);
    const other = await cookieOf(otherIndex);

    const detail = await get(`/api/interviewer/interviews/${booking.bookingId}`, owner);
    expect(detail.status).toBe(200);
    expect(detail.body.candidate).toMatchObject({ email: expect.stringContaining('@example.com'), additionalInformation: 'Portfolio: https://example.com' });
    expect(detail.body.selections).toEqual(['AI/ML']);

    expect((await get(`/api/interviewer/interviews/${booking.bookingId}`, other)).status).toBe(404);
    expect((await get(`/api/interviewer/resumes/${booking.bookingId}`, other)).status).toBe(404);
    const list = await get('/api/interviewer/interviews?view=all', other);
    expect(list.body.items.find((i: { bookingId: string }) => i.bookingId === booking.bookingId)).toBeUndefined();
  });

  it('streams the resume as a protected PDF download', async () => {
    const { booking } = await bookedInterview(4);
    const owner = await cookieOf(interviewerIds.findIndex((id) => String(id) === String(booking.interviewerId)) + 1);
    const res = await get(`/api/interviewer/resumes/${booking.bookingId}?download=1`, owner).buffer(true).parse((r, cb) => {
      const chunks: Buffer[] = [];
      r.on('data', (c: Buffer) => chunks.push(c));
      r.on('end', () => cb(null, Buffer.concat(chunks)));
    });
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe('application/pdf');
    expect(res.headers['content-disposition']).toMatch(/^attachment; filename="resume-\d+\.pdf"/);
    expect(res.headers['content-security-policy']).toContain('sandbox');
    expect(res.headers['cache-control']).toBe('private, no-store');
    expect((res.body as Buffer).subarray(0, 5).toString()).toBe('%PDF-');
  });

  it('filters, searches and paginates the interview list', async () => {
    await InterviewBookingModel.deleteMany({});
    await ApplicationModel.deleteMany({});
    const created = [];
    for (let i = 1; i <= 6; i += 1) created.push(await bookedInterview(i, i % 2 ? 'online' : 'offline'));
    const owner = created[0]!.booking.interviewerId;
    const cookie = await cookieOf(interviewerIds.findIndex((id) => String(id) === String(owner)) + 1);
    const mine = await InterviewBookingModel.countDocuments({ interviewerId: owner });
    const all = await get('/api/interviewer/interviews?view=upcoming&pageSize=1', cookie);
    expect(all.body.total).toBe(mine);
    expect(all.body.items).toHaveLength(1);
    const search = await get(`/api/interviewer/interviews?q=${encodeURIComponent(created[0]!.application.fullName)}`, cookie);
    expect(search.body.items.map((i: { candidateName: string }) => i.candidateName)).toEqual([created[0]!.application.fullName]);
    const offline = await get('/api/interviewer/interviews?mode=offline', cookie);
    expect(offline.body.items.every((i: { interviewMode: string }) => i.interviewMode === 'offline')).toBe(true);
    const iot = await get('/api/interviewer/interviews?domain=iot', cookie);
    expect(iot.body.total).toBe(0);
    expect((await get('/api/interviewer/interviews?pageSize=500', cookie)).status).toBe(400);
  });
});

describe('meeting links', () => {
  it('accepts only https links, emails the candidate, and notifies again on change', async () => {
    const { booking, candidateCookie } = await bookedInterview(5, 'online');
    const owner = await cookieOf(interviewerIds.findIndex((id) => String(id) === String(booking.interviewerId)) + 1);
    const path = `/api/interviewer/interviews/${booking.bookingId}/meeting-link`;
    expect((await send('patch', path, owner).send({ meetingLink: 'http://meet.example.com/x' })).status).toBe(400);
    expect((await send('patch', path, owner).send({ meetingLink: 'javascript:alert(1)' })).status).toBe(400);
    sent.length = 0;

    const first = await send('patch', path, owner).send({ meetingLink: 'https://meet.google.com/abc-defg-hij' });
    expect(first.body).toMatchObject({ emailStatus: 'sent' });
    expect(sent[0]!.subject).toMatch(/^Meeting link/);
    expect(sent[0]!.text).toContain('https://meet.google.com/abc-defg-hij');
    const details = await get('/api/booking/details', candidateCookie);
    expect(details.body.booking.meetingLink).toBe('https://meet.google.com/abc-defg-hij');

    const same = await send('patch', path, owner).send({ meetingLink: 'https://meet.google.com/abc-defg-hij' });
    expect(same.body.emailStatus).toBe('unchanged');
    const changed = await send('patch', path, owner).send({ meetingLink: 'https://zoom.us/j/123456789' });
    expect(changed.body.emailStatus).toBe('sent');
    expect(sent.at(-1)!.subject).toMatch(/^Updated meeting link/);

    const other = await cookieOf(((interviewerIds.findIndex((id) => String(id) === String(booking.interviewerId)) + 1) % 5) + 1);
    expect((await send('patch', path, other).send({ meetingLink: 'https://evil.example.com/x' })).status).toBe(404);
  });

  it('offline interviews do not take a meeting link', async () => {
    const { booking } = await bookedInterview(6, 'offline');
    const owner = await cookieOf(interviewerIds.findIndex((id) => String(id) === String(booking.interviewerId)) + 1);
    const res = await send('patch', `/api/interviewer/interviews/${booking.bookingId}/meeting-link`, owner).send({ meetingLink: 'https://meet.google.com/x' });
    expect(res.status).toBe(400);
  });
});

describe('evaluations', () => {
  async function pastInterview() {
    const b = await bookedInterview(7);
    // Move the interview into the past so it can be evaluated.
    await InterviewBookingModel.updateOne({ _id: b.booking._id }, { startTime: new Date(Date.now() - 3600_000), endTime: new Date(Date.now() - 1800_000) });
    const owner = await cookieOf(interviewerIds.findIndex((id) => String(id) === String(b.booking.interviewerId)) + 1);
    return { ...b, owner, path: `/api/interviewer/interviews/${b.booking.bookingId}/evaluation` };
  }

  it('cannot be recorded before the interview starts', async () => {
    const { booking } = await bookedInterview(8);
    const owner = await cookieOf(interviewerIds.findIndex((id) => String(id) === String(booking.interviewerId)) + 1);
    const res = await send('post', `/api/interviewer/interviews/${booking.bookingId}/evaluation`, owner).send({
      attendance: 'present', marks: 50, feedback: 'Good fundamentals overall.', selectionStatus: 'pending',
    });
    expect(res.status).toBe(409);
  });

  it('accepts 0 and 100, rejects -1, 101 and missing feedback; updates are tracked', async () => {
    const { owner, path, booking, application } = await pastInterview();
    const base = { attendance: 'present', feedback: 'Clear thinking and solid fundamentals.', selectionStatus: 'selected' };
    expect((await send('post', path, owner).send({ ...base, marks: -1 })).status).toBe(400);
    expect((await send('post', path, owner).send({ ...base, marks: 101 })).status).toBe(400);
    expect((await send('post', path, owner).send({ ...base, marks: 60, feedback: '' })).status).toBe(400);
    const zero = await send('post', path, owner).send({ ...base, marks: 0, selectionStatus: 'rejected' });
    expect(zero.status).toBe(200);
    expect(zero.body.evaluation).toMatchObject({ marks: 0, selectionStatus: 'rejected', attendance: 'present' });
    const hundred = await send('patch', path, owner).send({ ...base, marks: 100 });
    expect(hundred.body.evaluation).toMatchObject({ marks: 100, selectionStatus: 'selected' });
    expect(hundred.body.bookingStatus).toBe('completed');
    expect(await InterviewEvaluationModel.countDocuments({ bookingId: booking._id })).toBe(1);
    expect((await ApplicationModel.findById(application._id).lean())?.status).toBe('interview_completed');
    const auditEntries = await AuditLogModel.find({ entityId: booking.bookingId, action: /evaluation/ }).lean();
    expect(auditEntries).toHaveLength(2);
    expect(JSON.stringify(auditEntries)).not.toMatch(/Clear thinking|"marks"/); // confidential content not copied
  });

  it('absent candidates: no marks allowed, cannot be selected, booking marked no-show', async () => {
    const { owner, path } = await pastInterview();
    expect((await send('post', path, owner).send({ attendance: 'absent', marks: 10, selectionStatus: 'pending' })).status).toBe(400);
    expect((await send('post', path, owner).send({ attendance: 'absent', selectionStatus: 'selected' })).status).toBe(400);
    const ok = await send('post', path, owner).send({ attendance: 'absent', selectionStatus: 'rejected' });
    expect(ok.status).toBe(200);
    expect(ok.body).toMatchObject({ bookingStatus: 'no_show', evaluation: { attendance: 'absent', marks: null } });
  });

  it('another interviewer cannot evaluate, and candidates never see the evaluation', async () => {
    const { owner, path, booking, candidateCookie } = await pastInterview();
    await send('post', path, owner).send({ attendance: 'present', marks: 77, feedback: 'TOP-SECRET-FEEDBACK text', selectionStatus: 'on_hold' });
    const otherIdx = ((interviewerIds.findIndex((id) => String(id) === String(booking.interviewerId)) + 1) % 5) + 1;
    expect((await send('post', path, await cookieOf(otherIdx)).send({ attendance: 'absent', selectionStatus: 'rejected' })).status).toBe(404);
    const candidateView = JSON.stringify((await get('/api/booking/details', candidateCookie)).body);
    expect(candidateView).not.toMatch(/TOP-SECRET|77|on_hold|marks|feedback/);
    expect(sent.some((m) => /TOP-SECRET|77/.test(m.text))).toBe(false); // no result emails
  });

  it('dashboard counts come from real data', async () => {
    const { owner } = await pastInterview();
    const dash = await get('/api/interviewer/dashboard', owner);
    expect(dash.status).toBe(200);
    expect(dash.body.pendingEvaluations).toBeGreaterThanOrEqual(1);
    for (const k of ['todaysInterviews', 'upcomingInterviews', 'completedInterviews', 'selected', 'rejected', 'onHold', 'absent']) {
      expect(typeof dash.body[k]).toBe('number');
    }
  });
});

describe('tokens', () => {
  it('stores staff reset tokens only as hashes', async () => {
    await send('post', '/api/auth/forgot-password', csrf.cookie).send({ email: 'interviewer4@dv.test' });
    const token = decodeURIComponent(/reset-password#t=([^\s]+)/.exec(sent.at(-1)!.text)![1]!);
    expect(await AccessTokenModel.exists({ tokenHash: token })).toBeNull();
  });
});
