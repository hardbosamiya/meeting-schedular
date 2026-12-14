import { expect, request, type Page } from '@playwright/test';

export const DEMO_PASSWORD = 'Demo-Password-2026';
export const WEB = 'http://localhost:5174';

/** A small but structurally valid one-page PDF. */
export function samplePdf(): Buffer {
  const objs = [
    '1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n',
    '2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n',
    '3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 144]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>endobj\n',
    '4 0 obj<</Length 44>>stream\nBT /F1 18 Tf 20 70 Td (Sample resume) Tj ET\nendstream\nendobj\n',
    '5 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj\n',
  ];
  let body = '%PDF-1.4\n';
  const offsets: number[] = [];
  for (const o of objs) {
    offsets.push(Buffer.byteLength(body));
    body += o;
  }
  const xref = Buffer.byteLength(body);
  body += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  body += `trailer<</Size ${objs.length + 1}/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(body, 'latin1');
}

let counter = 0;
/** Unique, valid candidate details for each test run. */
export function uniqueCandidate(firstName = 'Test') {
  counter += 1;
  const n = `${Date.now() % 100000}${counter}`.slice(-6);
  const letters = n.replace(/\d/g, (d) => 'abcdefghij'[Number(d)]!);
  return {
    fullName: `${firstName} ${letters.charAt(0).toUpperCase()}${letters.slice(1)}`,
    email: `e2e.${n}@example.com`,
    phone: `97${n.padStart(8, '0')}`,
  };
}

/** Create an application and booking through the real API (fresh cookie jar, like a separate browser). */
export async function apiBooking(opts: { domains?: string[]; mode?: 'online' | 'offline'; slotId?: number; dayIndex?: number } = {}) {
  const ctx = await request.newContext({ baseURL: WEB });
  const { csrfToken } = await (await ctx.get('/api/csrf')).json();
  const headers = { 'x-csrf-token': csrfToken };
  const up = await (await ctx.post('/api/uploads/resume', { headers: { ...headers, 'Content-Type': 'application/pdf', 'X-Upload-Filename': 'resume.pdf' }, data: samplePdf() })).json();
  const c = uniqueCandidate('Api');
  const app = await ctx.post('/api/applications', {
    headers,
    data: { applicationType: 'internship_domain', domainSlugs: opts.domains ?? ['ai-ml'], ...c, resumeUploadId: up.uploadId, resumeUploadToken: up.uploadToken },
  });
  expect(app.status()).toBe(201);
  const avail = await (await ctx.get('/api/booking/availability')).json();
  const days = avail.days.filter((d: { bookable: boolean }) => d.bookable);
  const day = days[(opts.dayIndex ?? 0) % days.length];
  const slot = day.slots.find((s: { state: string; slotId: number }) => s.state === 'available' && (!opts.slotId || s.slotId === opts.slotId));
  const booking = await ctx.post('/api/booking/confirm', { headers, data: { date: day.date, slotId: slot.slotId, mode: opts.mode ?? 'online' } });
  expect(booking.status()).toBe(201);
  const body = await booking.json();
  await ctx.dispose();
  return { candidate: c, bookingId: body.booking.bookingId as string, applicationId: body.application.applicationId as string };
}

export async function staffLogin(page: Page, email: string) {
  await page.goto('/staff/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(DEMO_PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
}
