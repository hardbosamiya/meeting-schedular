import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import { Types } from 'mongoose';
import nodemailer from 'nodemailer';
import { addDays, getBookableDates, istDateString, isoWeekday } from '@dv/shared';
import { createApp } from '../src/app.js';
import { connectDatabase, disconnectDatabase } from '../src/config/db.js';
import {
  AccessTokenModel,
  ApplicationModel,
  AuditLogModel,
  DomainModel,
  EmailLogModel,
  IdempotencyKeyModel,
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
import { rescheduleBooking } from '../src/services/bookingService.js';
import { pickByRotation } from '../src/services/rotationService.js';
import { generatePublicId } from '../src/utils/crypto.js';
import { CSRF_HEADER, getCsrf, setupTestDatabase, teardownTestDatabase } from './helpers.js';

let app: Express;
let csrf: { token: string; cookie: string };
let interviewers: Types.ObjectId[] = [];
const sent: { subject: string; text: string }[] = [];
const transport = nodemailer.createTransport({ jsonTransport: true });
const original = transport.sendMail.bind(transport);
(transport as unknown as { sendMail: unknown }).sendMail = async (m: { subject: string; text: string }) => {
  sent.push({ subject: m.subject, text: m.text });
  return original(m as never);
};

const dates = () => getBookableDates(new Date());
const OFFICE = 'Shop no. 15, 3rd floor, 4D Square Mall, Motera, Ahmedabad, Gujarat 380005';

/** Five interviewers: 1–3 handle Full Stack, Interviewer 4 is the only IoT interviewer. */
async function configureInterviewers() {
  await UserModel.deleteMany({ role: 'interviewer' });
  const users = await UserModel.insertMany(
    [1, 2, 3, 4, 5].map((n) => ({ name: `Interviewer ${n}`, email: `interviewer${n}@dv.test`, role: 'interviewer', rotationPosition: n - 1 })),
  );
  interviewers = users.map((u) => u._id);
  await DomainModel.updateMany({ requiredInterviewerCount: 5 }, { eligibleInterviewerIds: interviewers });
  await DomainModel.updateOne({ slug: 'full-stack-development' }, { eligibleInterviewerIds: interviewers.slice(0, 3) });
  await DomainModel.updateOne({ slug: 'iot' }, { eligibleInterviewerIds: [interviewers[3]] });
}

let seq = 0;
/** Create an application directly and return a cookie carrying its candidate token. */
async function candidate(domainSlugs: string[] = ['ai-ml'], type: 'internship_domain' | 'ai_in_my_field' = 'internship_domain') {
  const n = ++seq; // captured before any await, so parallel calls get distinct values
  const domains = type === 'internship_domain' ? await DomainModel.find({ slug: { $in: domainSlugs } }).lean() : [];
  const application = await ApplicationModel.create({
    applicationId: generatePublicId('DV'),
    applicationType: type,
    fullName: `Candidate ${n}`,
    email: `candidate${n}@example.com`,
    normalizedEmail: `candidate${n}@example.com`,
    phone: `+9190000${String(10000 + n).slice(-5)}`,
    normalizedPhone: `+9190000${String(10000 + n).slice(-5)}`,
    selectedDomainIds: domains.map((d) => d._id),
    selectedFieldIds: type === 'ai_in_my_field' ? [new Types.ObjectId()] : [],
    resumeFileId: new Types.ObjectId(),
    resumeFilename: 'cv.pdf',
    resumeSize: 100,
  });
  const { token } = await issueCandidateToken(application._id);
  return { application, token, cookie: `${csrf.cookie}; dv_cand=${token}` };
}

function confirm(cookie: string, body: Record<string, unknown>, idempotencyKey?: string) {
  const r = request(app).post('/api/booking/confirm').set('Cookie', cookie).set(CSRF_HEADER, csrf.token);
  if (idempotencyKey) r.set('Idempotency-Key', idempotencyKey);
  return r.send(body);
}

async function interviewerOf(applicationId: Types.ObjectId) {
  const b = await InterviewBookingModel.findOne({ applicationId, isActive: true }).lean();
  return b ? interviewers.findIndex((id) => String(id) === String(b.interviewerId)) + 1 : null;
}

beforeAll(async () => {
  await setupTestDatabase();
  app = createApp();
  csrf = await getCsrf(app);
  setEmailTransportForTests(transport);
  await configureInterviewers();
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
    SlotInventoryModel.deleteMany({}),
    RateLimitModel.deleteMany({}),
    IdempotencyKeyModel.deleteMany({}),
    AccessTokenModel.deleteMany({}),
    EmailLogModel.deleteMany({}),
    RotationStateModel.updateOne({ key: 'global' }, { nextInterviewerPosition: 0, version: 0, lastAssignedInterviewerId: null }),
    SystemSettingsModel.updateOne({ key: 'global' }, { officeAddress: OFFICE }),
  ]);
});

describe('candidate access', () => {
  it('requires a valid candidate link', async () => {
    expect((await request(app).get('/api/booking/details')).status).toBe(401);
    const res = await request(app).get('/api/booking/details').set('Cookie', 'dv_cand=not-a-real-token-1234567890');
    expect(res.status).toBe(401);
  });

  it('exchanges an emailed token for the HttpOnly cookie', async () => {
    const c = await candidate();
    const res = await request(app).post('/api/booking/session').set('Cookie', csrf.cookie).set(CSRF_HEADER, csrf.token).send({ token: c.token });
    expect(res.status).toBe(200);
    expect(res.body.application.applicationId).toBe(c.application.applicationId);
    expect(String(res.headers['set-cookie'])).toMatch(/dv_cand=.*HttpOnly/i);
  });

  it('rejects expired and revoked tokens', async () => {
    const c = await candidate();
    await AccessTokenModel.updateMany({ applicationId: c.application._id }, { expiresAt: new Date(Date.now() - 1000) });
    expect((await request(app).get('/api/booking/details').set('Cookie', c.cookie)).status).toBe(401);
    await AccessTokenModel.updateMany({ applicationId: c.application._id }, { expiresAt: new Date(Date.now() + 3600_000), revokedAt: new Date() });
    expect((await request(app).get('/api/booking/details').set('Cookie', c.cookie)).status).toBe(401);
  });
});

describe('availability', () => {
  it('shows the 7-day window: weekends unavailable, eight slots on each working day, two seats each', async () => {
    const c = await candidate();
    const res = await request(app).get('/api/booking/availability').set('Cookie', c.cookie).expect(200);
    expect(res.body.days).toHaveLength(7);
    const today = istDateString();
    expect(res.body.days[0].date).toBe(addDays(today, 1)); // never today
    for (const day of res.body.days) {
      if (isoWeekday(day.date) >= 6) {
        expect(day.bookable).toBe(false);
        expect(day.slots).toHaveLength(0);
      } else {
        expect(day.slots.map((s: { label: string }) => s.label)).toHaveLength(8);
        expect(day.slots.every((s: { seatsAvailable: number }) => s.seatsAvailable === 2)).toBe(true);
      }
    }
    expect(res.body.bookingOpen).toBe(true);
    expect(res.body.offlineInterviewsEnabled).toBe(true);
  });

  it('stays closed while a domain is not fully configured', async () => {
    await DomainModel.updateOne({ slug: 'iot' }, { eligibleInterviewerIds: [] });
    const c = await candidate(['iot']);
    const res = await request(app).get('/api/booking/availability').set('Cookie', c.cookie).expect(200);
    expect(res.body.bookingOpen).toBe(false);
    expect(res.body.closedReason).toBeTruthy();
    expect((await confirm(c.cookie, { date: dates()[0], slotId: 1, mode: 'online' })).body.error.code).toBe('BOOKING_NOT_ALLOWED');
    await DomainModel.updateOne({ slug: 'iot' }, { eligibleInterviewerIds: [interviewers[3]] });
  });
});

describe('booking rules', () => {
  it('books a valid slot, assigns an interviewer and sends a confirmation email', async () => {
    const c = await candidate(['ai-ml', 'data-science']);
    const res = await confirm(c.cookie, { date: dates()[0], slotId: 1, mode: 'online' });
    expect(res.status).toBe(201);
    expect(res.body.booking).toMatchObject({ interviewDate: dates()[0], slotId: 1, interviewMode: 'online', meetingLink: null, canReschedule: true });
    expect(res.body.booking.bookingId).toMatch(/^BK-/);
    expect(res.body.confirmationEmail).toBe('sent');
    expect(JSON.stringify(res.body)).not.toMatch(/interviewer/i);
    expect((await ApplicationModel.findById(c.application._id))?.status).toBe('interview_booked');
    expect(sent.at(-1)?.subject).toMatch(/Interview booked/);
    expect(sent.at(-1)?.text).toMatch(/Pending/);
  });

  it('rejects same-day, weekend, past and out-of-window dates', async () => {
    const c = await candidate();
    const today = istDateString();
    const window = Array.from({ length: 7 }, (_, i) => addDays(today, i + 1));
    const weekend = window.find((d) => isoWeekday(d) >= 6)!;
    for (const date of [today, addDays(today, -1), addDays(today, 8), weekend]) {
      const res = await confirm(c.cookie, { date, slotId: 1, mode: 'online' });
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('BOOKING_NOT_ALLOWED');
    }
    expect((await confirm(c.cookie, { date: dates()[0], slotId: 9, mode: 'online' })).status).toBe(400);
  });

  it('refuses offline interviews until an office address is configured', async () => {
    await SystemSettingsModel.updateOne({ key: 'global' }, { officeAddress: null });
    const c = await candidate();
    expect((await confirm(c.cookie, { date: dates()[0], slotId: 2, mode: 'offline' })).status).toBe(400);
    await SystemSettingsModel.updateOne({ key: 'global' }, { officeAddress: OFFICE });
    const ok = await confirm(c.cookie, { date: dates()[0], slotId: 2, mode: 'offline' });
    expect(ok.status).toBe(201);
    expect(ok.body.booking.officeAddress).toBe(OFFICE);
  });

  it('allows only one active booking per application', async () => {
    const c = await candidate();
    expect((await confirm(c.cookie, { date: dates()[0], slotId: 1, mode: 'online' })).status).toBe(201);
    const again = await confirm(c.cookie, { date: dates()[0], slotId: 2, mode: 'online' });
    expect(again.status).toBe(409);
    expect(await InterviewBookingModel.countDocuments({ applicationId: c.application._id })).toBe(1);
  });

  it('replays the first result for a repeated Idempotency-Key', async () => {
    const c = await candidate();
    const first = await confirm(c.cookie, { date: dates()[0], slotId: 3, mode: 'online' }, 'key-abc-12345');
    const second = await confirm(c.cookie, { date: dates()[0], slotId: 3, mode: 'online' }, 'key-abc-12345');
    expect(first.status).toBe(201);
    expect(second.status).toBe(201);
    expect(second.headers['idempotent-replayed']).toBe('true');
    expect(second.body.booking.bookingId).toBe(first.body.booking.bookingId);
    expect(sent.filter((m) => /Interview booked/.test(m.subject))).toHaveLength(1);
  });
});

describe('company-wide slot capacity', () => {
  it('two candidates fill a slot; the third is rejected whatever their domain or mode', async () => {
    const [a, b, c] = [await candidate(['ai-ml']), await candidate(['full-stack-development']), await candidate(['bde'])];
    const d = dates()[0];
    expect((await confirm(a.cookie, { date: d, slotId: 1, mode: 'online' })).status).toBe(201);
    expect((await confirm(b.cookie, { date: d, slotId: 1, mode: 'offline' })).status).toBe(201);
    const third = await confirm(c.cookie, { date: d, slotId: 1, mode: 'online' });
    expect(third.status).toBe(409);
    expect(third.body.error.code).toBe('SLOT_FULL');
    expect(await interviewerOf(a.application._id)).not.toBe(await interviewerOf(b.application._id));
    const avail = await request(app).get('/api/booking/availability').set('Cookie', c.cookie);
    const slot = avail.body.days.find((x: { date: string }) => x.date === d).slots[0];
    expect(slot).toMatchObject({ state: 'full', seatsAvailable: 0 });
  });

  it('CRITICAL IoT test: second IoT rejected, AI/ML accepted, third rejected', async () => {
    const d = dates()[0];
    const iot1 = await candidate(['iot']);
    const iot2 = await candidate(['iot']);
    const aiml = await candidate(['ai-ml']);
    const third = await candidate(['data-science']);

    expect((await confirm(iot1.cookie, { date: d, slotId: 1, mode: 'online' })).status).toBe(201);
    expect(await interviewerOf(iot1.application._id)).toBe(4);

    const avail = await request(app).get('/api/booking/availability').set('Cookie', iot2.cookie);
    expect(avail.body.days.find((x: { date: string }) => x.date === d).slots[0].state).toBe('unavailable_for_selection');
    const second = await confirm(iot2.cookie, { date: d, slotId: 1, mode: 'online' });
    expect(second.status).toBe(409);

    const aimlAvail = await request(app).get('/api/booking/availability').set('Cookie', aiml.cookie);
    expect(aimlAvail.body.days.find((x: { date: string }) => x.date === d).slots[0]).toMatchObject({ state: 'available', seatsAvailable: 1 });
    expect((await confirm(aiml.cookie, { date: d, slotId: 1, mode: 'offline' })).status).toBe(201);
    expect(await interviewerOf(aiml.application._id)).not.toBe(4);

    expect((await confirm(third.cookie, { date: d, slotId: 1, mode: 'online' })).body.error.code).toBe('SLOT_FULL');
    expect((await SlotInventoryModel.findOne({ date: d, slotId: 1 }).lean())?.reservedSeats).toBe(2);
  });
});

describe('eligibility and rotation', () => {
  it('rotates continuously 1→5→1 across slots and days for unrestricted domains', async () => {
    const order: (number | null)[] = [];
    const ds = dates();
    for (let i = 0; i < 7; i += 1) {
      const c = await candidate(['ai-ml']);
      expect((await confirm(c.cookie, { date: ds[i % ds.length]!, slotId: (i % 8) + 1, mode: 'online' })).status).toBe(201);
      order.push(await interviewerOf(c.application._id));
    }
    expect(order).toEqual([1, 2, 3, 4, 5, 1, 2]);
  });

  it('assigns an AI/ML + Full Stack candidate to one of the three Full Stack interviewers', async () => {
    await RotationStateModel.updateOne({ key: 'global' }, { nextInterviewerPosition: 3 }); // pointer at Interviewer 4
    const c = await candidate(['ai-ml', 'full-stack-development']);
    expect((await confirm(c.cookie, { date: dates()[0], slotId: 4, mode: 'online' })).status).toBe(201);
    expect(await interviewerOf(c.application._id)).toBe(1); // 4 and 5 skipped, wraps to 1
    expect((await RotationStateModel.findOne({ key: 'global' }).lean())?.nextInterviewerPosition).toBe(1);
  });

  it('AI/ML + IoT goes to the IoT interviewer; AI-in-my-field can go to anyone', async () => {
    const c = await candidate(['ai-ml', 'iot']);
    expect((await confirm(c.cookie, { date: dates()[0], slotId: 5, mode: 'online' })).status).toBe(201);
    expect(await interviewerOf(c.application._id)).toBe(4);
    const f = await candidate([], 'ai_in_my_field');
    expect((await confirm(f.cookie, { date: dates()[0], slotId: 5, mode: 'online' })).status).toBe(201);
    expect(await interviewerOf(f.application._id)).toBe(5); // pointer moved past 4
  });

  it('skips an interviewer who is already booked in the chosen slot', async () => {
    const d = dates()[1]!;
    const first = await candidate(['ai-ml']);
    await RotationStateModel.updateOne({ key: 'global' }, { nextInterviewerPosition: 1 });
    expect((await confirm(first.cookie, { date: d, slotId: 6, mode: 'online' })).status).toBe(201); // Interviewer 2
    await RotationStateModel.updateOne({ key: 'global' }, { nextInterviewerPosition: 1 }); // pointer back at 2
    const second = await candidate(['ai-ml']);
    expect((await confirm(second.cookie, { date: d, slotId: 6, mode: 'online' })).status).toBe(201);
    expect(await interviewerOf(second.application._id)).toBe(3);
  });

  it('skips inactive interviewers', async () => {
    await UserModel.updateOne({ _id: interviewers[0] }, { isActive: false });
    await DomainModel.updateMany({ requiredInterviewerCount: 5 }, { requiredInterviewerCount: 4 }); // keep config valid
    try {
      const c = await candidate(['ai-ml']);
      expect((await confirm(c.cookie, { date: dates()[0], slotId: 7, mode: 'online' })).status).toBe(201);
      expect(await interviewerOf(c.application._id)).toBe(2);
    } finally {
      await UserModel.updateOne({ _id: interviewers[0] }, { isActive: true });
      await DomainModel.updateMany({ requiredInterviewerCount: 4 }, { requiredInterviewerCount: 5 });
    }
  });

  it('keeps the rotation across a server restart (pointer is in MongoDB)', async () => {
    const a = await candidate(['ai-ml']);
    await confirm(a.cookie, { date: dates()[0], slotId: 1, mode: 'online' });
    await disconnectDatabase();
    await connectDatabase();
    app = createApp(); // a fresh "deployment"
    const b = await candidate(['ai-ml']);
    await confirm(b.cookie, { date: dates()[0], slotId: 2, mode: 'online' });
    expect([await interviewerOf(a.application._id), await interviewerOf(b.application._id)]).toEqual([1, 2]);
  });

  it('pickByRotation wraps around and ignores missing positions', () => {
    const c = (p: number) => ({ _id: new Types.ObjectId(), rotationPosition: p });
    expect(pickByRotation([c(0), c(2), c(4)], 3, 5)?.rotationPosition).toBe(4);
    expect(pickByRotation([c(0), c(2)], 3, 5)?.rotationPosition).toBe(0);
    expect(pickByRotation([], 0, 5)).toBeNull();
  });
});

describe('concurrency', () => {
  it('10 simultaneous requests for one slot: exactly 2 succeed with different interviewers', async () => {
    const d = dates()[0];
    const cands = await Promise.all(Array.from({ length: 10 }, () => candidate(['ai-ml'])));
    const results = await Promise.all(cands.map((c) => confirm(c.cookie, { date: d, slotId: 8, mode: 'online' })));
    const ok = results.filter((r) => r.status === 201);
    expect(ok).toHaveLength(2);
    expect(results.filter((r) => r.status === 409 && r.body.error.code === 'SLOT_FULL')).toHaveLength(8);
    expect(await InterviewBookingModel.countDocuments({ interviewDate: d, slotId: 8, isActive: true })).toBe(2);
    const reservations = await InterviewerReservationModel.find({ date: d, slotId: 8 }).lean();
    expect(new Set(reservations.map((r) => String(r.interviewerId))).size).toBe(2);
    expect((await SlotInventoryModel.findOne({ date: d, slotId: 8 }).lean())?.reservedSeats).toBe(2);
    expect((await RotationStateModel.findOne({ key: 'global' }).lean())?.version).toBe(2);
  });

  it('5 simultaneous bookings in different slots get 5 different interviewers (no lost rotation updates)', async () => {
    const d = dates()[1]!;
    const cands = await Promise.all(Array.from({ length: 5 }, () => candidate(['ai-ml'])));
    const results = await Promise.all(cands.map((c, i) => confirm(c.cookie, { date: d, slotId: i + 1, mode: 'online' })));
    expect(results.every((r) => r.status === 201)).toBe(true);
    const assigned = await Promise.all(cands.map((c) => interviewerOf(c.application._id)));
    expect(new Set(assigned).size).toBe(5);
    const state = await RotationStateModel.findOne({ key: 'global' }).lean();
    expect(state?.version).toBe(5);
    expect(state?.nextInterviewerPosition).toBe(0);
  });

  it('the same candidate double-clicking produces one booking', async () => {
    const c = await candidate(['ai-ml']);
    const results = await Promise.all([1, 2, 3].map((s) => confirm(c.cookie, { date: dates()[0], slotId: s, mode: 'online' })));
    expect(results.filter((r) => r.status === 201)).toHaveLength(1);
    expect(await InterviewBookingModel.countDocuments({ applicationId: c.application._id, isActive: true })).toBe(1);
    expect(await InterviewerReservationModel.countDocuments({})).toBe(1);
    const seats = await SlotInventoryModel.find({}).lean();
    expect(seats.reduce((n, s) => n + s.reservedSeats, 0)).toBe(1); // no orphaned seats
  });
});

describe('rescheduling', () => {
  function reschedule(cookie: string, body: Record<string, unknown>) {
    return request(app).post('/api/booking/reschedule').set('Cookie', cookie).set(CSRF_HEADER, csrf.token).send(body);
  }

  it('moves the booking once, releases the old slot, keeps the interviewer and does not move the pointer', async () => {
    const c = await candidate(['ai-ml']);
    const [d1, d2] = dates();
    await confirm(c.cookie, { date: d1, slotId: 1, mode: 'online' });
    const before = await RotationStateModel.findOne({ key: 'global' }).lean();
    const interviewerBefore = await interviewerOf(c.application._id);

    const res = await reschedule(c.cookie, { date: d2, slotId: 5 });
    expect(res.status).toBe(200);
    expect(res.body.booking).toMatchObject({ interviewDate: d2, slotId: 5, canReschedule: false });
    expect(await interviewerOf(c.application._id)).toBe(interviewerBefore);
    expect((await RotationStateModel.findOne({ key: 'global' }).lean())?.version).toBe(before?.version);
    expect((await SlotInventoryModel.findOne({ date: d1, slotId: 1 }).lean())?.reservedSeats).toBe(0);
    expect((await SlotInventoryModel.findOne({ date: d2, slotId: 5 }).lean())?.reservedSeats).toBe(1);
    expect(await InterviewerReservationModel.countDocuments({})).toBe(1);
    const booking = await InterviewBookingModel.findOne({ applicationId: c.application._id }).lean();
    expect(booking?.rescheduleCount).toBe(1);
    expect(booking?.previousBookingHistory).toHaveLength(1);
    expect(sent.at(-1)?.subject).toMatch(/rescheduled/);
    expect(sent.at(-1)?.text).toContain('Previous');

    const second = await reschedule(c.cookie, { date: d1, slotId: 2 });
    expect(second.status).toBe(409);
    expect(second.body.error.code).toBe('RESCHEDULE_NOT_ALLOWED');
  });

  it('a failed reschedule (full slot) keeps the original booking and the allowance', async () => {
    const [d1, d2] = dates();
    const c = await candidate(['ai-ml']);
    await confirm(c.cookie, { date: d1, slotId: 1, mode: 'online' });
    const x = await candidate(['bde']);
    const y = await candidate(['bde']);
    await confirm(x.cookie, { date: d2, slotId: 3, mode: 'online' });
    await confirm(y.cookie, { date: d2, slotId: 3, mode: 'online' });

    const res = await reschedule(c.cookie, { date: d2, slotId: 3 });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('SLOT_FULL');
    const booking = await InterviewBookingModel.findOne({ applicationId: c.application._id }).lean();
    expect(booking).toMatchObject({ interviewDate: d1, slotId: 1, rescheduleCount: 0, isActive: true });
    expect((await SlotInventoryModel.findOne({ date: d1, slotId: 1 }).lean())?.reservedSeats).toBe(1);
    expect((await SlotInventoryModel.findOne({ date: d2, slotId: 3 }).lean())?.reservedSeats).toBe(2);
    expect((await reschedule(c.cookie, { date: d2, slotId: 4 })).status).toBe(200); // allowance still there
  });

  it('rejects invalid dates and the same slot', async () => {
    const c = await candidate(['ai-ml']);
    const [d1] = dates();
    await confirm(c.cookie, { date: d1, slotId: 1, mode: 'online' });
    expect((await reschedule(c.cookie, { date: istDateString(), slotId: 2 })).status).toBe(400);
    expect((await reschedule(c.cookie, { date: d1, slotId: 1 })).status).toBe(400);
  });

  it('cannot reschedule after the interview has started', async () => {
    const c = await candidate(['ai-ml']);
    await confirm(c.cookie, { date: dates()[0], slotId: 1, mode: 'online' });
    const booking = await InterviewBookingModel.findOne({ applicationId: c.application._id }).lean();
    const later = new Date(booking!.startTime.getTime() + 60_000);
    await expect(rescheduleBooking(c.application, { date: dates()[1]!, slotId: 2 }, { role: 'candidate' }, later)).rejects.toMatchObject({
      code: 'RESCHEDULE_NOT_ALLOWED',
    });
  });

  it('an administrator can override the once-only limit, and it is audited', async () => {
    const c = await candidate(['ai-ml']);
    const [d1, d2] = dates();
    await confirm(c.cookie, { date: d1, slotId: 1, mode: 'online' });
    await reschedule(c.cookie, { date: d1, slotId: 2 });
    const adminId = new Types.ObjectId();
    const app2 = (await ApplicationModel.findById(c.application._id))!;
    const result = await rescheduleBooking(app2, { date: d2!, slotId: 6 }, { role: 'admin', id: adminId }, new Date(), { reason: 'Candidate request by phone' });
    expect(result.details.booking).toMatchObject({ interviewDate: d2, slotId: 6 });
    const booking = await InterviewBookingModel.findOne({ applicationId: c.application._id }).lean();
    expect(booking).toMatchObject({ rescheduleCount: 1, adminRescheduleCount: 1 });
    expect(await AuditLogModel.countDocuments({ action: 'booking.reschedule_override', actorId: adminId })).toBe(1);
  });

  it('moves to a different eligible interviewer when the current one is busy in the new slot', async () => {
    const [d1, d2] = dates();
    const c = await candidate(['ai-ml']);
    await confirm(c.cookie, { date: d1, slotId: 1, mode: 'online' }); // Interviewer 1
    await RotationStateModel.updateOne({ key: 'global' }, { nextInterviewerPosition: 0 });
    const other = await candidate(['ai-ml']);
    await confirm(other.cookie, { date: d2, slotId: 2, mode: 'online' }); // Interviewer 1 again, other day
    const res = await reschedule(c.cookie, { date: d2, slotId: 2 });
    expect(res.status).toBe(200);
    expect(await interviewerOf(c.application._id)).toBe(2);
  });
});

describe('confidentiality', () => {
  it('never exposes evaluations, marks or selection decisions to candidates', async () => {
    const c = await candidate(['ai-ml']);
    await confirm(c.cookie, { date: dates()[0], slotId: 1, mode: 'online' });
    const booking = await InterviewBookingModel.findOne({ applicationId: c.application._id }).lean();
    await InterviewEvaluationModel.create({
      bookingId: booking!._id,
      applicationId: c.application._id,
      interviewerId: booking!.interviewerId,
      attendance: 'present',
      marks: 87,
      feedback: 'CONFIDENTIAL-FEEDBACK-TEXT',
      selectionStatus: 'selected',
      createdBy: booking!.interviewerId,
      updatedBy: booking!.interviewerId,
    });
    for (const path of ['/api/booking/details', '/api/booking/availability']) {
      const body = JSON.stringify((await request(app).get(path).set('Cookie', c.cookie)).body);
      expect(body).not.toMatch(/CONFIDENTIAL|marks|feedback|selectionStatus|"selected"|interviewerId/);
    }
  });
});
