import { describe, expect, it } from 'vitest';
import {
  INTERVIEW_SLOTS,
  addDays,
  createApplicationSchema,
  evaluationSchema,
  getBookableDates,
  isBookableDate,
  isoWeekday,
  istDateString,
  meetingUrlSchema,
  normalizeEmail,
  normalizePhone,
  slotStartInstant,
  slotEndInstant,
} from './index.js';

/** Build an instant from an IST wall-clock time. */
const ist = (isoLocal: string) => new Date(`${isoLocal}+05:30`);

describe('interview slots', () => {
  it('has exactly eight 30-minute slots with no lunch-break slot', () => {
    expect(INTERVIEW_SLOTS).toHaveLength(8);
    for (const s of INTERVIEW_SLOTS) {
      const start = slotStartInstant('2026-12-15', s.id).getTime();
      const end = slotEndInstant('2026-12-15', s.id).getTime();
      expect(end - start).toBe(30 * 60 * 1000);
      expect(s.start >= '12:30' && s.start < '14:00').toBe(false);
    }
    expect(INTERVIEW_SLOTS.map((s) => s.start)).toEqual([
      '10:30', '11:00', '11:30', '12:00', '14:00', '14:30', '15:00', '15:30',
    ]);
  });

  it('converts IST slot times to the correct UTC instant', () => {
    expect(slotStartInstant('2026-12-15', 1).toISOString()).toBe('2026-12-15T05:00:00.000Z');
    expect(slotEndInstant('2026-12-15', 8).toISOString()).toBe('2026-12-15T10:30:00.000Z');
  });
});

describe('IST calendar', () => {
  it('uses the IST date, not the UTC date, near midnight', () => {
    // 23:00 UTC on 14 Dec is 04:30 IST on 15 Dec.
    expect(istDateString(new Date('2026-12-14T23:00:00Z'))).toBe('2026-12-15');
    expect(istDateString(new Date('2026-12-14T18:29:00Z'))).toBe('2026-12-14');
  });

  it('computes weekdays and adds days across month and year boundaries', () => {
    expect(isoWeekday('2026-12-14')).toBe(1); // Monday
    expect(isoWeekday('2026-12-19')).toBe(6); // Saturday
    expect(isoWeekday('2026-12-20')).toBe(7); // Sunday
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
  });

  it('Monday: books Tuesday through the following Monday, skipping the weekend', () => {
    expect(getBookableDates(ist('2026-12-14T09:00:00'))).toEqual([
      '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-21',
    ]);
  });

  it('never allows same-day, past, weekend or out-of-window dates', () => {
    const now = ist('2026-12-14T09:00:00');
    expect(isBookableDate('2026-12-14', now)).toBe(false); // today
    expect(isBookableDate('2026-12-13', now)).toBe(false); // past
    expect(isBookableDate('2026-12-19', now)).toBe(false); // Saturday
    expect(isBookableDate('2026-12-20', now)).toBe(false); // Sunday
    expect(isBookableDate('2026-12-22', now)).toBe(false); // today + 8
    expect(isBookableDate('2026-12-21', now)).toBe(true);  // today + 7
    expect(isBookableDate('2026-02-30', now)).toBe(false); // not a real date
  });

  it('Friday evening IST: window starts Monday', () => {
    expect(getBookableDates(ist('2026-12-18T23:59:00'))).toEqual([
      '2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25',
    ]);
  });
});

describe('normalisation', () => {
  it('normalises emails without merging aliases', () => {
    expect(normalizeEmail('  Asha.K+intern@Gmail.COM ')).toBe('asha.k+intern@gmail.com');
    expect(normalizeEmail('asha.k@gmail.com')).not.toBe(normalizeEmail('ashak@gmail.com'));
  });

  it('normalises Indian phone numbers to E.164', () => {
    expect(normalizePhone('98765 43210')).toBe('+919876543210');
    expect(normalizePhone('+91 98765-43210')).toBe('+919876543210');
    expect(normalizePhone('09876543210')).toBe('+919876543210');
    expect(normalizePhone('12345')).toBeNull();
    expect(normalizePhone('abc')).toBeNull();
  });
});

const baseApplication = {
  fullName: '  Ananya   D’Souza ',
  email: 'Ananya@Example.com',
  phone: '9876543210',
  resumeUploadId: 'a'.repeat(24),
  resumeUploadToken: 'b'.repeat(43),
};

describe('application schema', () => {
  it('accepts multiple internship domains and normalises candidate fields', () => {
    const r = createApplicationSchema.parse({
      ...baseApplication,
      applicationType: 'internship_domain',
      domainSlugs: ['ai-ml', 'full-stack-development'],
    });
    expect(r.fullName).toBe('Ananya D’Souza');
    expect(r.email).toBe('ananya@example.com');
    expect(r.phone).toBe('+919876543210');
  });

  it('rejects an empty or duplicated domain selection', () => {
    expect(createApplicationSchema.safeParse({ ...baseApplication, applicationType: 'internship_domain', domainSlugs: [] }).success).toBe(false);
    expect(createApplicationSchema.safeParse({ ...baseApplication, applicationType: 'internship_domain', domainSlugs: ['ai-ml', 'ai-ml'] }).success).toBe(false);
  });

  it('requires a custom field name when Other is selected', () => {
    const missing = createApplicationSchema.safeParse({ ...baseApplication, applicationType: 'ai_in_my_field', fieldSlugs: ['civil', 'other'] });
    expect(missing.success).toBe(false);
    const ok = createApplicationSchema.parse({ ...baseApplication, applicationType: 'ai_in_my_field', fieldSlugs: ['civil', 'other'], customField: ' Agriculture ' });
    expect(ok).toMatchObject({ customField: 'Agriculture' });
  });

  it('drops a custom field when Other is not selected', () => {
    const r = createApplicationSchema.parse({ ...baseApplication, applicationType: 'ai_in_my_field', fieldSlugs: ['civil'], customField: 'x' });
    expect(r).toMatchObject({ customField: undefined });
  });

  it('rejects invalid names, emails and phones', () => {
    for (const patch of [{ fullName: '1234' }, { email: 'not-an-email' }, { phone: '555' }]) {
      expect(createApplicationSchema.safeParse({ ...baseApplication, applicationType: 'internship_domain', domainSlugs: ['bde'], ...patch }).success).toBe(false);
    }
  });
});

describe('evaluation schema', () => {
  const present = { attendance: 'present', feedback: 'Solid fundamentals and clear communication.', selectionStatus: 'selected' } as const;
  it('accepts 0 and 100, rejects -1, 101 and decimals', () => {
    expect(evaluationSchema.safeParse({ ...present, marks: 0 }).success).toBe(true);
    expect(evaluationSchema.safeParse({ ...present, marks: 100 }).success).toBe(true);
    expect(evaluationSchema.safeParse({ ...present, marks: -1 }).success).toBe(false);
    expect(evaluationSchema.safeParse({ ...present, marks: 101 }).success).toBe(false);
    expect(evaluationSchema.safeParse({ ...present, marks: 50.5 }).success).toBe(false);
  });
  it('requires feedback for an attended interview', () => {
    expect(evaluationSchema.safeParse({ ...present, marks: 70, feedback: '' }).success).toBe(false);
  });
  it('handles absent candidates: no marks, cannot be selected', () => {
    expect(evaluationSchema.safeParse({ attendance: 'absent', selectionStatus: 'rejected' }).success).toBe(true);
    expect(evaluationSchema.safeParse({ attendance: 'absent', selectionStatus: 'selected' }).success).toBe(false);
    expect(evaluationSchema.safeParse({ attendance: 'absent', marks: 40, selectionStatus: 'pending' }).success).toBe(false);
  });
});

describe('meeting URL', () => {
  it('allows only https links without credentials', () => {
    expect(meetingUrlSchema.safeParse('https://meet.google.com/abc-defg-hij').success).toBe(true);
    expect(meetingUrlSchema.safeParse('http://meet.google.com/abc').success).toBe(false);
    expect(meetingUrlSchema.safeParse('javascript:alert(1)').success).toBe(false);
    expect(meetingUrlSchema.safeParse('https://user:pw@evil.example.com').success).toBe(false);
  });
});
