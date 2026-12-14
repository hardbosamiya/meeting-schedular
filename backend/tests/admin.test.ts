import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import mongoose, { Types } from 'mongoose';
import nodemailer from 'nodemailer';
import { strFromU8, unzipSync } from 'fflate';
import { addDays, getBookableDates, istDateString, isoWeekday } from '@dv/shared';
import { createApp } from '../src/app.js';
import {
  ApplicationModel,
  AuditLogModel,
  DomainModel,
  EmailLogModel,
  InterviewBookingModel,
  InterviewEvaluationModel,
  InterviewerReservationModel,
  RateLimitModel,
  RotationStateModel,
  SlotInventoryModel,
  SystemSettingsModel,
  UserModel,
} from '../src/models/index.js';
import { setEmailTransportForTests } from '../src/services/emailService.js';
import { issueCandidateToken } from '../src/services/candidateAccessService.js';
import { hashPassword } from '../src/services/passwordService.js';
import { generatePublicId } from '../src/utils/crypto.js';
import { safeCellText, toCsv } from '../src/utils/spreadsheet.js';
import { CSRF_HEADER, getCsrf, setupTestDatabase, teardownTestDatabase } from './helpers.js';

let app: Express;
let csrf: { token: string; cookie: string };
let admin: string;
let ids: Types.ObjectId[] = [];
const PASSWORD = 'Correct-Horse-2026';
const sent: { to: string; subject: string; text: string; html: string }[] = [];
let failNext = false;
const transport = nodemailer.createTransport({ jsonTransport: true });
const original = transport.sendMail.bind(transport);
(transport as unknown as { sendMail: unknown }).sendMail = async (m: { to: string; subject: string; text: string; html: string }) => {
  if (failNext) {
    failNext = false;
    throw Object.assign(new Error('Invalid login'), { code: 'EAUTH', responseCode: 535 });
  }
  sent.push({ to: String(m.to), subject: m.subject, text: m.text, html: m.html });
  return original(m as never);
};

const get = (path: string) => request(app).get(path).set('Cookie', admin);
const send = (method: 'post' | 'patch' | 'put', path: string, cookie = admin) => request(app)[method](path).set('Cookie', cookie).set(CSRF_HEADER, csrf.token);
const windowDates = () => getBookableDates(new Date());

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

let seq = 0;
async function candidate(domainSlugs: string[] = ['ai-ml'], extra: Record<string, unknown> = {}) {
  const n = ++seq;
  const domains = await DomainModel.find({ slug: { $in: domainSlugs } }).lean();
  const application = await ApplicationModel.create({
    applicationId: generatePublicId('DV'),
    applicationType: 'internship_domain',
    fullName: `Admin Test ${String.fromCharCode(64 + (n % 26) + 1)}${n}`.replace(/\d/g, ''),
    email: `admin-test-${n}@example.com`,
    normalizedEmail: `admin-test-${n}@example.com`,
    phone: `+9192222${String(10000 + n).slice(-5)}`,
    normalizedPhone: `+9192222${String(10000 + n).slice(-5)}`,
    selectedDomainIds: domains.map((d) => d._id),
    resumeFileId: await storePdf(),
    resumeFilename: `cv-${n}.pdf`,
    resumeSize: 14,
    ...extra,
  });
  const { token } = await issueCandidateToken(application._id);
  return { application, cookie: `${csrf.cookie}; dv_cand=${token}` };
}

async function book(c: { cookie: string }, date: string, slotId: number, mode: 'online' | 'offline' = 'online') {
  const res = await send('post', '/api/booking/confirm', c.cookie).send({ date, slotId, mode });
  expect(res.status).toBe(201);
  return res.body.booking.bookingId as string;
}

const interviewerIndex = async (bookingId: string) => {
  const b = await InterviewBookingModel.findOne({ bookingId }).lean();
  return ids.findIndex((id) => String(id) === String(b!.interviewerId)) + 1;
};

beforeAll(async () => {
  await setupTestDatabase();
  app = createApp();
  csrf = await getCsrf(app);
  setEmailTransportForTests(transport);
  const passwordHash = await hashPassword(PASSWORD);
  await UserModel.create({ name: 'Admin', email: 'admin@dv.test', role: 'admin', passwordHash });
  const users = await UserModel.insertMany([1, 2, 3, 4, 5].map((n) => ({ name: `Interviewer ${n}`, email: `iv${n}@dv.test`, role: 'interviewer', rotationPosition: n - 1, passwordHash })));
  ids = users.map((u) => u._id);
  await DomainModel.updateMany({ requiredInterviewerCount: 5 }, { eligibleInterviewerIds: ids });
  await DomainModel.updateOne({ slug: 'full-stack-development' }, { eligibleInterviewerIds: ids.slice(0, 3) });
  await DomainModel.updateOne({ slug: 'iot' }, { eligibleInterviewerIds: [ids[3]] });
  await SystemSettingsModel.updateOne({ key: 'global' }, { officeAddress: 'Test office' });
  const login = await request(app).post('/api/auth/login').set('Cookie', csrf.cookie).set(CSRF_HEADER, csrf.token).send({ email: 'admin@dv.test', password: PASSWORD });
  admin = `${csrf.cookie}; dv_staff=${/dv_staff=([^;]+)/.exec(String(login.headers['set-cookie']))![1]}`;
});
afterAll(async () => {
  setEmailTransportForTests(null);
  await teardownTestDatabase();
});
beforeEach(async () => {
  sent.length = 0;
  await Promise.all([
    ApplicationModel.deleteMany({}),
    InterviewBookingModel.deleteMany({}),
    InterviewerReservationModel.deleteMany({}),
    InterviewEvaluationModel.deleteMany({}),
    SlotInventoryModel.deleteMany({}),
    EmailLogModel.deleteMany({}),
    RateLimitModel.deleteMany({}),
    RotationStateModel.updateOne({ key: 'global' }, { nextInterviewerPosition: 0, version: 0 }),
  ]);
});

describe('dashboard', () => {
  it('reports real totals, workload, utilisation and multi-domain analytics', async () => {
    const a = await candidate(['ai-ml', 'full-stack-development']);
    const b = await candidate(['ai-ml']);
    await candidate(['bde']);
    await book(a, windowDates()[0]!, 1);
    await book(b, windowDates()[0]!, 5, 'offline');
    const res = await get('/api/admin/dashboard');
    expect(res.status).toBe(200);
    expect(res.body.totals).toMatchObject({ applications: 3, awaitingBooking: 1, bookedInterviews: 2, online: 1, offline: 1 });
    expect(res.body.slotUtilization.reserved).toBe(2);
    expect(res.body.slotUtilization.capacity).toBe(windowDates().length * 16);
    const byDomain = Object.fromEntries(res.body.analytics.applicationsByDomain.map((d: { key: string; count: number }) => [d.key, d.count]));
    expect(byDomain).toMatchObject({ 'ai-ml': 2, 'full-stack-development': 1, bde: 1 }); // multi-selection counts per domain
    expect(res.body.analytics.morningVsAfternoon).toEqual([{ key: 'morning', label: 'Morning', count: 1 }, { key: 'afternoon', label: 'Afternoon', count: 1 }]);
    expect(res.body.interviewerWorkload).toHaveLength(5);
    expect(res.body.rotation.version).toBe(2);
    expect(res.body.analytics.dailyApplications.at(-1)).toEqual({ date: istDateString(), count: 3 });
  });
});

describe('applications', () => {
  it('lists with search and domain filter, and shows full detail including the resume', async () => {
    const a = await candidate(['iot', 'ai-ml']);
    await candidate(['bde']);
    const bookingId = await book(a, windowDates()[0]!, 2);
    const list = await get('/api/admin/applications?domain=iot');
    expect(list.body.total).toBe(1);
    expect(list.body.items[0]).toMatchObject({ applicationId: a.application.applicationId, interviewerName: 'Interviewer 4', booking: { bookingId } });
    expect((await get(`/api/admin/applications?q=${a.application.applicationId}`)).body.total).toBe(1);
    const detail = await get(`/api/admin/applications/${a.application.applicationId}`);
    expect(detail.body).toMatchObject({ selectionSlugs: ['ai-ml', 'iot'], resumeFilename: expect.stringMatching(/\.pdf$/) });
    const pdf = await get(`/api/admin/applications/${a.application.applicationId}/resume?download=1`);
    expect(pdf.status).toBe(200);
    expect(pdf.headers['content-type']).toBe('application/pdf');
  });

  it('edits contact details but refuses a duplicate of another active application', async () => {
    const a = await candidate();
    const b = await candidate();
    const ok = await send('patch', `/api/admin/applications/${a.application.applicationId}`).send({ fullName: 'Corrected Name', phone: '9876500000' });
    expect(ok.body).toMatchObject({ fullName: 'Corrected Name', phone: '+919876500000' });
    const dup = await send('patch', `/api/admin/applications/${a.application.applicationId}`).send({ email: b.application.email });
    expect(dup.status).toBe(409);
    expect(dup.body.error.code).toBe('DUPLICATE_APPLICATION');
  });

  it('changing domains revalidates the interviewer and requires a valid reassignment', async () => {
    const a = await candidate(['ai-ml']);
    await RotationStateModel.updateOne({ key: 'global' }, { nextInterviewerPosition: 4 }); // Interviewer 5 (not Full Stack)
    const bookingId = await book(a, windowDates()[0]!, 3);
    expect(await interviewerIndex(bookingId)).toBe(5);
    const path = `/api/admin/applications/${a.application.applicationId}`;
    const refused = await send('patch', path).send({ domainSlugs: ['ai-ml', 'full-stack-development'] });
    expect(refused.status).toBe(409);
    expect((await send('patch', path).send({ domainSlugs: ['ai-ml', 'full-stack-development'], reassignInterviewerId: String(ids[3]) })).status).toBe(400);
    const ok = await send('patch', path).send({ domainSlugs: ['ai-ml', 'full-stack-development'], reassignInterviewerId: String(ids[1]) });
    expect(ok.status).toBe(200);
    expect(await interviewerIndex(bookingId)).toBe(2);
    expect((await InterviewerReservationModel.findOne({}).lean())?.interviewerId.toString()).toBe(String(ids[1]));
  });

  it('archive needs the upcoming interview cancelled first; recover is blocked by a newer duplicate', async () => {
    const a = await candidate();
    const bookingId = await book(a, windowDates()[0]!, 4);
    const id = a.application.applicationId;
    expect((await send('post', `/api/admin/applications/${id}/archive`).send()).status).toBe(409);
    await send('post', `/api/admin/bookings/${bookingId}/cancel`).send({ reason: 'Requested by candidate', allowRebook: false });
    const archived = await send('post', `/api/admin/applications/${id}/archive`).send();
    expect(archived.body).toMatchObject({ isActive: false, status: 'archived' });
    expect((await request(app).get('/api/booking/details').set('Cookie', a.cookie)).status).toBe(401); // links revoked
    // a new active application with the same email blocks recovery
    await ApplicationModel.create({ ...a.application.toObject(), _id: new Types.ObjectId(), applicationId: generatePublicId('DV'), isActive: true, status: 'pending_interview_booking' });
    expect((await send('post', `/api/admin/applications/${id}/recover`).send()).status).toBe(409);
  });
});

describe('bookings: reassign, cancel, reschedule, calendar', () => {
  it('reassign offers only eligible free interviewers and enforces it', async () => {
    const d = windowDates()[0]!;
    const fs = await candidate(['full-stack-development']);
    const other = await candidate(['ai-ml']);
    const bookingId = await book(fs, d, 6); // Interviewer 1
    await book(other, d, 6); // Interviewer 2
    const opts = (await get(`/api/admin/bookings/${bookingId}/reassign-options`)).body.items;
    const byName = Object.fromEntries(opts.map((o: { name: string; available: boolean; reason: string | null }) => [o.name, o.reason ?? 'available']));
    expect(byName).toMatchObject({
      'Interviewer 1': 'Currently assigned',
      'Interviewer 2': 'Already has an interview in this slot',
      'Interviewer 3': 'available',
      'Interviewer 4': 'Not eligible for the selected domains',
    });
    expect((await send('patch', `/api/admin/bookings/${bookingId}/reassign`).send({ interviewerId: String(ids[1]) })).status).toBe(409);
    expect((await send('patch', `/api/admin/bookings/${bookingId}/reassign`).send({ interviewerId: String(ids[3]) })).status).toBe(409);
    expect((await send('patch', `/api/admin/bookings/${bookingId}/reassign`).send({ interviewerId: String(ids[2]) })).status).toBe(200);
    expect(await interviewerIndex(bookingId)).toBe(3);
    expect(await AuditLogModel.exists({ action: 'booking.reassigned', entityId: bookingId })).toBeTruthy();
  });

  it('cancel releases the seat and interviewer; with rebooking allowed the candidate can book again', async () => {
    const d = windowDates()[0]!;
    const a = await candidate();
    const bookingId = await book(a, d, 7);
    const res = await send('post', `/api/admin/bookings/${bookingId}/cancel`).send({ reason: 'Interviewer unavailable', allowRebook: true });
    expect(res.body.emailStatus).toBe('sent');
    expect(sent.at(-1)!.subject).toMatch(/cancelled/);
    expect(sent.at(-1)!.text).toMatch(/Book a new interview: .*\/booking#t=/);
    expect((await SlotInventoryModel.findOne({ date: d, slotId: 7 }).lean())?.reservedSeats).toBe(0);
    expect(await InterviewerReservationModel.countDocuments({})).toBe(0);
    expect((await ApplicationModel.findById(a.application._id).lean())?.status).toBe('pending_interview_booking');
    expect((await send('post', '/api/booking/confirm', a.cookie).send({ date: d, slotId: 8, mode: 'online' })).status).toBe(201);
  });

  it('cancel without rebooking closes booking for the candidate', async () => {
    const a = await candidate();
    const bookingId = await book(a, windowDates()[0]!, 8);
    await send('post', `/api/admin/bookings/${bookingId}/cancel`).send({ reason: 'Position filled', allowRebook: false });
    expect(sent.at(-1)!.text).not.toMatch(/booking#t=/);
    expect((await send('post', '/api/booking/confirm', a.cookie).send({ date: windowDates()[0], slotId: 1, mode: 'online' })).status).toBe(409);
  });

  it('admin reschedule respects capacity', async () => {
    const [d1, d2] = windowDates();
    const a = await candidate();
    const bookingId = await book(a, d1!, 1);
    await book(await candidate(['bde']), d2!, 2);
    await book(await candidate(['bde']), d2!, 2);
    expect((await send('post', `/api/admin/bookings/${bookingId}/reschedule`).send({ date: d2, slotId: 2 })).status).toBe(409);
    const ok = await send('post', `/api/admin/bookings/${bookingId}/reschedule`).send({ date: d2, slotId: 3, reason: 'Phone request' });
    expect(ok.body.booking).toMatchObject({ interviewDate: d2, slotId: 3 });
  });

  it('calendar shows 8 slots per working day, capacity and names; weekends closed', async () => {
    const start = istDateString();
    const d = windowDates()[0]!;
    await book(await candidate(), d, 1);
    await book(await candidate(['iot']), d, 1, 'offline');
    const res = await get(`/api/admin/calendar?start=${start}&days=7`);
    expect(res.body.days).toHaveLength(7);
    for (const day of res.body.days) {
      expect(day.slots).toHaveLength(isoWeekday(day.date) >= 6 ? 0 : 8);
    }
    const slot = res.body.days.find((x: { date: string }) => x.date === d).slots[0];
    expect(slot.reservedSeats).toBe(2);
    expect(slot.bookings.map((b: { interviewerName: string; interviewMode: string }) => `${b.interviewerName}/${b.interviewMode}`).sort()).toEqual(['Interviewer 1/online', 'Interviewer 4/offline']);
    expect((await get(`/api/admin/calendar?start=${start}&days=7&domain=iot`)).body.days.find((x: { date: string }) => x.date === d).slots[0].bookings).toHaveLength(1);
    expect((await get(`/api/admin/calendar?start=${addDays(start, 1)}&days=8`)).status).toBe(400);
  });
});

describe('eligibility matrix and rotation order', () => {
  it('reports bookable rows, warns on wrong counts, blocks removing an interviewer with upcoming interviews', async () => {
    const matrix = (await get('/api/admin/eligibility')).body;
    expect(matrix.domains.find((d: { slug: string }) => d.slug === 'iot')).toMatchObject({ requiredInterviewerCount: 1, bookable: true });
    const iotBooking = await book(await candidate(['iot']), windowDates()[0]!, 3);

    const dry = await send('put', '/api/admin/eligibility').send({ dryRun: true, domains: [{ slug: 'full-stack-development', requiredInterviewerCount: 3, eligibleInterviewerIds: [String(ids[0]), String(ids[1])] }] });
    expect(dry.body.saved).toBe(false);
    expect(dry.body.warnings.join()).toMatch(/Full Stack Development: 2 active interviewers selected but 3 required/);

    const blocked = await send('put', '/api/admin/eligibility').send({ domains: [{ slug: 'iot', requiredInterviewerCount: 1, eligibleInterviewerIds: [String(ids[4])] }] });
    expect(blocked.body).toMatchObject({ saved: false, conflicts: [{ slug: 'iot', interviewerName: 'Interviewer 4', bookings: [iotBooking] }] });
    expect((await DomainModel.findOne({ slug: 'iot' }).lean())?.eligibleInterviewerIds.map(String)).toEqual([String(ids[3])]);

    const saved = await send('put', '/api/admin/eligibility').send({ domains: [{ slug: 'full-stack-development', requiredInterviewerCount: 3, eligibleInterviewerIds: [String(ids[0]), String(ids[1]), String(ids[4])] }] });
    expect(saved.body.saved).toBe(true);
    expect((await DomainModel.findOne({ slug: 'full-stack-development' }).lean())?.eligibleInterviewerIds.map(String)).toContain(String(ids[4]));
    await DomainModel.updateOne({ slug: 'full-stack-development' }, { eligibleInterviewerIds: ids.slice(0, 3) });
  });

  it('reorders the rotation and new bookings follow the new order', async () => {
    const order = [ids[4], ids[3], ids[2], ids[1], ids[0]].map(String);
    expect((await send('put', '/api/admin/rotation').send({ order: order.slice(1) })).status).toBe(400);
    expect((await send('put', '/api/admin/rotation').send({ order })).status).toBe(200);
    const bookingId = await book(await candidate(), windowDates()[0]!, 4);
    expect(await interviewerIndex(bookingId)).toBe(5); // position 0 is now Interviewer 5
    await send('put', '/api/admin/rotation').send({ order: ids.map(String) });
  });
});

describe('evaluations, email logs, settings, audit', () => {
  it('lists evaluations and lets the admin change the selection decision (never for absent → selected)', async () => {
    const a = await candidate();
    const bookingId = await book(a, windowDates()[0]!, 5);
    const b = await InterviewBookingModel.findOne({ bookingId }).lean();
    await InterviewEvaluationModel.create({ bookingId: b!._id, applicationId: a.application._id, interviewerId: b!.interviewerId, attendance: 'present', marks: 82, feedback: 'Good', selectionStatus: 'on_hold', createdBy: b!.interviewerId, updatedBy: b!.interviewerId });
    const list = await get('/api/admin/evaluations?selectionStatus=on_hold');
    expect(list.body.items[0]).toMatchObject({ bookingId, marks: 82, interviewerName: expect.stringMatching(/Interviewer/) });
    expect((await send('patch', `/api/admin/evaluations/${bookingId}`).send({ selectionStatus: 'selected' })).status).toBe(200);
    expect((await get('/api/admin/evaluations?selectionStatus=selected')).body.total).toBe(1);
    await InterviewEvaluationModel.updateOne({ bookingId: b!._id }, { attendance: 'absent', marks: null });
    expect((await send('patch', `/api/admin/evaluations/${bookingId}`).send({ selectionStatus: 'on_hold' })).status).toBe(400);
  });

  it('retries a failed email on the same log entry', async () => {
    failNext = true;
    const a = await candidate();
    await book(a, windowDates()[0]!, 6);
    const failed = await EmailLogModel.findOne({ emailType: 'booking_confirmation' }).lean();
    expect(failed?.status).toBe('failed');
    const logs = await get('/api/admin/email-logs?status=failed');
    expect(logs.body.items[0]).toMatchObject({ retryable: true, failureReason: expect.stringMatching(/authentication failed/) });
    const retry = await send('post', `/api/admin/email-logs/${String(failed!._id)}/retry`).send();
    expect(retry.body.status).toBe('sent');
    const after = await EmailLogModel.findById(failed!._id).lean();
    expect(after).toMatchObject({ status: 'sent', attempts: 2 });
    expect(sent.at(-1)!.subject).toMatch(/Interview booked/);
    expect((await send('post', `/api/admin/email-logs/${String(failed!._id)}/retry`).send()).status).toBe(409);
  });

  it('settings: clearing the office address disables offline booking; email notes are added to emails', async () => {
    const res = await send('patch', '/api/admin/settings').send({ officeAddress: '', emailNotes: { booking_confirmation: 'Please carry a photo ID.' } });
    expect(res.body).toMatchObject({ officeAddress: null, emailNotes: { booking_confirmation: 'Please carry a photo ID.' } });
    expect((await request(app).get('/api/public/settings')).body.offlineInterviewsEnabled).toBe(false);
    const a = await candidate();
    await book(a, windowDates()[0]!, 7);
    expect(sent.at(-1)!.text).toContain('Please carry a photo ID.');
    expect(sent.at(-1)!.html).toContain('Please carry a photo ID.');
    expect(sent.at(-1)!.text).not.toContain('{{DV_NOTE}}');
    await send('patch', '/api/admin/settings').send({ officeAddress: 'Test office', emailNotes: {} });
  });

  it('records administrator actions in the audit log', async () => {
    const res = await get('/api/admin/audit-logs?action=settings');
    expect(res.body.items[0]).toMatchObject({ action: 'settings.updated', actorName: 'Admin' });
  });
});

describe('reports and exports', () => {
  it('exports a valid XLSX workbook with candidate data and no secrets', async () => {
    const a = await candidate(['ai-ml'], { additionalInformation: '=HYPERLINK("http://evil.example","click")' });
    await book(a, windowDates()[0]!, 1);
    const res = await get('/api/admin/reports/export?type=applications&format=xlsx').buffer(true).parse((r, cb) => {
      const chunks: Buffer[] = [];
      r.on('data', (c: Buffer) => chunks.push(c));
      r.on('end', () => cb(null, Buffer.concat(chunks)));
    });
    expect(res.status).toBe(200);
    expect(res.headers['content-disposition']).toMatch(/data-vidwan-applications-.*\.xlsx/);
    const files = unzipSync(new Uint8Array(res.body as Buffer));
    const sheet = strFromU8(files['xl/worksheets/sheet1.xml']!);
    expect(sheet).toContain(a.application.applicationId);
    expect(sheet).toContain("'=HYPERLINK"); // formula neutralised
    expect(sheet).not.toMatch(/argon2|passwordHash|tokenHash/);
  });

  it('exports CSV with formula injection prevented', async () => {
    const a = await candidate(['bde'], { additionalInformation: '+cmd|calc' });
    await book(a, windowDates()[0]!, 2);
    const res = await get('/api/admin/reports/export?type=bookings&format=csv');
    expect(res.headers['content-type']).toMatch(/text\/csv/);
    expect(res.text).toContain(a.application.applicationId);
    const apps = await get('/api/admin/reports/export?type=applications&format=csv');
    expect(apps.text).toContain("'+cmd|calc");
    expect(safeCellText('=1+1')).toBe("'=1+1");
    expect(safeCellText('-5')).toBe("'-5");
    expect(toCsv(['a'], [['x,"y"']]).toString()).toContain('"x,""y"""');
  });

  it('interviewers cannot export', async () => {
    const login = await request(app).post('/api/auth/login').set('Cookie', csrf.cookie).set(CSRF_HEADER, csrf.token).send({ email: 'iv1@dv.test', password: PASSWORD });
    const iv = `${csrf.cookie}; dv_staff=${/dv_staff=([^;]+)/.exec(String(login.headers['set-cookie']))![1]}`;
    expect((await request(app).get('/api/admin/reports/export?type=applications').set('Cookie', iv)).status).toBe(403);
  });
});

describe('data retention', () => {
  it('dry-run counts, then anonymises old finished applications and deletes their resumes', async () => {
    const old = await candidate();
    const recent = await candidate();
    await ApplicationModel.updateOne({ _id: old.application._id }, { status: 'archived', isActive: false }, { timestamps: false });
    await ApplicationModel.collection.updateOne({ _id: old.application._id }, { $set: { updatedAt: new Date(Date.now() - 400 * 86400_000) } });
    await ApplicationModel.updateOne({ _id: recent.application._id }, { status: 'cancelled' });

    const dry = await send('post', '/api/admin/maintenance/retention').send({ dryRun: true });
    expect(dry.body).toMatchObject({ dryRun: true, applications: 1, resumesDeleted: 0 });
    expect((await ApplicationModel.findById(old.application._id).lean())?.fullName).not.toBe('Deleted candidate');

    const run = await send('post', '/api/admin/maintenance/retention').send({ dryRun: false });
    expect(run.body).toMatchObject({ applications: 1, resumesDeleted: 1 });
    const anon = await ApplicationModel.findById(old.application._id).lean();
    expect(anon).toMatchObject({ fullName: 'Deleted candidate', additionalInformation: null });
    expect(anon?.anonymizedAt).toBeTruthy();
    expect(await mongoose.connection.db!.collection('resumes.files').findOne({ _id: old.application.resumeFileId })).toBeNull();
    expect((await ApplicationModel.findById(recent.application._id).lean())?.fullName).not.toBe('Deleted candidate');
  });
});
