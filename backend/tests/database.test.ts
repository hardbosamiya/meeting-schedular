import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import mongoose, { Types } from 'mongoose';
import {
  ApplicationModel,
  DomainModel,
  InterviewBookingModel,
  InterviewerReservationModel,
  RotationStateModel,
  SlotInventoryModel,
} from '../src/models/index.js';
import { consumeRateLimit } from '../src/middleware/rateLimit.js';
import { seedReferenceData } from '../src/services/setupService.js';
import { hashPassword, verifyPassword } from '../src/services/passwordService.js';
import { generatePublicId } from '../src/utils/crypto.js';
import { setupTestDatabase, teardownTestDatabase } from './helpers.js';

beforeAll(setupTestDatabase);
afterAll(teardownTestDatabase);

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- loose fixture typing for raw model inserts
function applicationDoc(overrides: Record<string, unknown> = {}): any {
  return {
    applicationId: generatePublicId('DV'),
    applicationType: 'internship_domain',
    fullName: 'Test Candidate',
    email: 'candidate@example.com',
    normalizedEmail: 'candidate@example.com',
    phone: '+919876543210',
    normalizedPhone: '+919876543210',
    selectedDomainIds: [new Types.ObjectId()],
    resumeFileId: new Types.ObjectId(),
    resumeFilename: 'resume.pdf',
    resumeSize: 1000,
    ...overrides,
  };
}

const isDuplicateKey = (r: PromiseSettledResult<unknown>) =>
  r.status === 'rejected' && (r.reason as { code?: number }).code === 11000;

describe('seed data', () => {
  it('seeds 7 domains + the AI-in-my-field row with the required interviewer counts', async () => {
    const domains = await DomainModel.find().lean();
    expect(domains).toHaveLength(8);
    const required = Object.fromEntries(domains.map((d) => [d.slug, d.requiredInterviewerCount]));
    expect(required).toMatchObject({ 'full-stack-development': 3, iot: 1, 'ai-ml': 5, 'ai-in-my-field': 5 });
  });

  it('is idempotent and never overwrites admin edits', async () => {
    await DomainModel.updateOne({ slug: 'bde' }, { description: 'Edited by admin' });
    const again = await seedReferenceData();
    expect(again).toEqual({ domains: 0, fields: 0 });
    expect((await DomainModel.findOne({ slug: 'bde' }).lean())?.description).toBe('Edited by admin');
    expect(await RotationStateModel.countDocuments()).toBe(1);
  });
});

describe('duplicate application prevention (database level)', () => {
  beforeEach(async () => {
    await ApplicationModel.deleteMany({});
  });

  it('rejects a second active application with the same email', async () => {
    await ApplicationModel.create(applicationDoc());
    await expect(
      ApplicationModel.create(applicationDoc({ normalizedPhone: '+919999999999', phone: '+919999999999' })),
    ).rejects.toMatchObject({ code: 11000 });
  });

  it('rejects a second active application with the same phone', async () => {
    await ApplicationModel.create(applicationDoc());
    await expect(
      ApplicationModel.create(applicationDoc({ email: 'other@example.com', normalizedEmail: 'other@example.com' })),
    ).rejects.toMatchObject({ code: 11000 });
  });

  it('allows a new application once the previous one is archived', async () => {
    await ApplicationModel.create(applicationDoc({ isActive: false, status: 'archived' }));
    await expect(ApplicationModel.create(applicationDoc())).resolves.toBeTruthy();
  });

  it('lets exactly one of 10 concurrent duplicate submissions succeed', async () => {
    const results = await Promise.allSettled(Array.from({ length: 10 }, () => ApplicationModel.create(applicationDoc())));
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter(isDuplicateKey)).toHaveLength(9);
  });
});

describe('slot capacity invariants', () => {
  beforeEach(async () => {
    await SlotInventoryModel.deleteMany({});
  });

  it('conditional increments never exceed two seats under 20 concurrent attempts', async () => {
    const reserve = async () => {
      try {
        const doc = await SlotInventoryModel.findOneAndUpdate(
          { date: '2026-12-15', slotId: 1, reservedSeats: { $lt: 2 } },
          { $inc: { reservedSeats: 1 }, $setOnInsert: { maximumCapacity: 2 } },
          { upsert: true, returnDocument: 'after' },
        );
        return doc !== null;
      } catch (err) {
        // Upsert of an already-full slot collides with the unique {date, slotId} index → no seat.
        if ((err as { code?: number }).code === 11000) return false;
        throw err;
      }
    };
    const outcomes = await Promise.all(Array.from({ length: 20 }, reserve));
    expect(outcomes.filter(Boolean)).toHaveLength(2);
    const slot = await SlotInventoryModel.findOne({ date: '2026-12-15', slotId: 1 }).lean();
    expect(slot?.reservedSeats).toBe(2);
  });

  it('the collection validator rejects any seat count outside 0..2', async () => {
    await SlotInventoryModel.create({ date: '2026-12-16', slotId: 2, reservedSeats: 2 });
    const coll = mongoose.connection.collection('slot_inventory');
    await expect(coll.updateOne({ date: '2026-12-16', slotId: 2 }, { $inc: { reservedSeats: 1 } })).rejects.toMatchObject({ code: 121 });
    await expect(coll.updateOne({ date: '2026-12-16', slotId: 2 }, { $set: { reservedSeats: -1 } })).rejects.toMatchObject({ code: 121 });
  });

  it('prevents an interviewer from holding two reservations in the same slot', async () => {
    const interviewerId = new Types.ObjectId();
    await InterviewerReservationModel.create({ interviewerId, date: '2026-12-15', slotId: 3, bookingId: new Types.ObjectId() });
    await expect(
      InterviewerReservationModel.create({ interviewerId, date: '2026-12-15', slotId: 3, bookingId: new Types.ObjectId() }),
    ).rejects.toMatchObject({ code: 11000 });
    // Same interviewer, different slot is fine.
    await expect(
      InterviewerReservationModel.create({ interviewerId, date: '2026-12-15', slotId: 4, bookingId: new Types.ObjectId() }),
    ).resolves.toBeTruthy();
  });

  it('allows only one active booking per application', async () => {
    const applicationId = new Types.ObjectId();
    const booking = (overrides: Record<string, unknown> = {}): any => ({
      bookingId: generatePublicId('BK'),
      applicationId,
      interviewerId: new Types.ObjectId(),
      interviewDate: '2026-12-15',
      slotId: 1,
      startTime: new Date('2026-12-15T05:00:00Z'),
      endTime: new Date('2026-12-15T05:30:00Z'),
      interviewMode: 'online',
      ...overrides,
    });
    await InterviewBookingModel.create(booking());
    await expect(InterviewBookingModel.create(booking({ slotId: 2 }))).rejects.toMatchObject({ code: 11000 });
    await expect(InterviewBookingModel.create(booking({ isActive: false, bookingStatus: 'cancelled' }))).resolves.toBeTruthy();
  });
});

describe('transactions', () => {
  it('rolls back every write when a transaction aborts (requires a replica set)', async () => {
    const session = await mongoose.startSession();
    await expect(
      session.withTransaction(async () => {
        await SlotInventoryModel.create([{ date: '2026-12-17', slotId: 5, reservedSeats: 1 }], { session });
        throw new Error('simulated failure');
      }),
    ).rejects.toThrow('simulated failure');
    await session.endSession();
    expect(await SlotInventoryModel.countDocuments({ date: '2026-12-17' })).toBe(0);
  });
});

describe('persistent rate limiting', () => {
  it('allows `limit` requests per window and then blocks', async () => {
    const now = Date.UTC(2026, 11, 14, 10, 0, 0);
    const results = [];
    for (let i = 0; i < 5; i += 1) results.push(await consumeRateLimit('test', '203.0.113.7', 3, 60, now));
    expect(results.map((r) => r.allowed)).toEqual([true, true, true, false, false]);
    // A new window starts fresh.
    expect((await consumeRateLimit('test', '203.0.113.7', 3, 60, now + 61_000)).allowed).toBe(true);
  });

  it('counts concurrent requests exactly', async () => {
    const now = Date.UTC(2026, 11, 14, 11, 0, 0);
    const results = await Promise.all(Array.from({ length: 10 }, () => consumeRateLimit('burst', '198.51.100.2', 4, 60, now)));
    expect(results.filter((r) => r.allowed)).toHaveLength(4);
  });
});

describe('password hashing', () => {
  it('hashes with Argon2id and verifies correctly', async () => {
    const h = await hashPassword('Correct-Horse-9');
    expect(h.startsWith('$argon2id$')).toBe(true);
    expect(await verifyPassword(h, 'Correct-Horse-9')).toBe(true);
    expect(await verifyPassword(h, 'wrong')).toBe(false);
    expect(await verifyPassword(null, 'anything')).toBe(false);
  });
});
