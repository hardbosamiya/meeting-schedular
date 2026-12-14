import { Types } from 'mongoose';
import { getSlot, istDateString, type ReportQuery } from '@dv/shared';
import { AuditLogModel, InterviewBookingModel, UserModel, type UserDoc } from '../models/index.js';
import { listApplications } from './adminApplicationService.js';
import { listEvaluations } from './adminMiscService.js';
import { toCsv, toXlsx, type Cell } from '../utils/spreadsheet.js';
import { ApplicationModel, DomainModel, AiFieldModel } from '../models/index.js';

/**
 * Administrator exports (XLSX or CSV). Only recruitment data is exported — never
 * password hashes, tokens, SMTP settings or other secrets. Cells are protected
 * against formula injection in both formats.
 */

const ist = (iso: string | Date | null | undefined) =>
  iso ? new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' }) : '';
const label = (s: string | null | undefined) => (s ? s.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase()) : '');
const inRange = (date: string, q: ReportQuery) => (!q.from || date >= q.from) && (!q.to || date <= q.to);
const EXPORT_LIMIT = 20_000;

async function applicationsReport(q: ReportQuery) {
  const res = await listApplications({ archived: 'all', from: q.from, to: q.to, domain: q.domain, field: q.field, page: 1, pageSize: EXPORT_LIMIT });
  const appDocs = await ApplicationModel.find({ _id: { $in: res.items.map((i) => i.id) } }).select({ additionalInformation: 1, customField: 1 }).lean();
  const extra = new Map(appDocs.map((a) => [String(a._id), a]));
  const headers = ['Application ID', 'Candidate', 'Email', 'Phone', 'Application type', 'Domains / fields', 'Additional information', 'Applied (IST)', 'Application status', 'Active', 'Booking ID', 'Interview date', 'Interview time (IST)', 'Mode', 'Interviewer', 'Booking status', 'Selection status'];
  const rows: Cell[][] = res.items.map((a) => [
    a.applicationId, a.fullName, a.email, a.phone,
    a.applicationType === 'internship_domain' ? 'Internship domain' : 'AI in my field',
    a.selections.join(', '), extra.get(a.id)?.additionalInformation ?? '', ist(a.createdAt), label(a.status), a.isActive ? 'Yes' : 'No',
    a.booking?.bookingId ?? '', a.booking?.interviewDate ?? '', a.booking?.timeLabel ?? '', label(a.booking?.interviewMode),
    a.interviewerName ?? '', label(a.booking?.status), label(a.selectionStatus),
  ]);
  return { headers, rows };
}

async function bookingsReport(q: ReportQuery) {
  const filter: Record<string, unknown> = {};
  if (q.from || q.to) filter.interviewDate = { ...(q.from ? { $gte: q.from } : {}), ...(q.to ? { $lte: q.to } : {}) };
  if (q.interviewerId) filter.interviewerId = new Types.ObjectId(q.interviewerId);
  const bookings = await InterviewBookingModel.find(filter).sort({ startTime: 1 }).limit(EXPORT_LIMIT).lean();
  const [apps, users, domains, fields] = await Promise.all([
    ApplicationModel.find({ _id: { $in: bookings.map((b) => b.applicationId) } }).lean(),
    UserModel.find({ role: 'interviewer' }).select({ name: 1 }).lean(),
    DomainModel.find().select({ name: 1, slug: 1 }).lean(),
    AiFieldModel.find().select({ name: 1, slug: 1 }).lean(),
  ]);
  const appById = new Map(apps.map((a) => [String(a._id), a]));
  const domainFilter = q.domain ? domains.find((d) => d.slug === q.domain) : null;
  const fieldFilter = q.field ? fields.find((f) => f.slug === q.field) : null;
  const headers = ['Booking ID', 'Application ID', 'Candidate', 'Email', 'Phone', 'Domains / fields', 'Interview date', 'Interview time (IST)', 'Mode', 'Interviewer', 'Booking status', 'Meeting link', 'Candidate reschedules', 'Admin reschedules', 'Booked (IST)', 'Cancellation reason'];
  const rows: Cell[][] = [];
  for (const b of bookings) {
    const a = appById.get(String(b.applicationId));
    if (!a) continue;
    if (domainFilter && !a.selectedDomainIds.some((d) => String(d) === String(domainFilter._id))) continue;
    if (fieldFilter && !a.selectedFieldIds.some((f) => String(f) === String(fieldFilter._id))) continue;
    const sel = a.applicationType === 'internship_domain'
      ? a.selectedDomainIds.map((d) => domains.find((x) => String(x._id) === String(d))?.name ?? '?')
      : a.selectedFieldIds.map((f) => fields.find((x) => String(x._id) === String(f))?.name ?? '?');
    rows.push([
      b.bookingId, a.applicationId, a.fullName, a.email, a.phone, sel.join(', '), b.interviewDate, getSlot(b.slotId)?.label ?? '',
      label(b.interviewMode), users.find((u) => String(u._id) === String(b.interviewerId))?.name ?? '', label(b.bookingStatus),
      b.meetingLink ?? '', b.rescheduleCount, b.adminRescheduleCount, ist(b.createdAt), b.cancellationReason ?? '',
    ]);
  }
  return { headers, rows };
}

async function evaluationsReport(q: ReportQuery, selectionStatus?: 'selected' | 'rejected') {
  const res = await listEvaluations({ selectionStatus, interviewerId: q.interviewerId, domain: q.domain ?? q.field, page: 1, pageSize: EXPORT_LIMIT });
  const headers = ['Booking ID', 'Application ID', 'Candidate', 'Email', 'Domains / fields', 'Interview date', 'Interviewer', 'Attendance', 'Marks (out of 100)', 'Selection status', 'Feedback', 'Last updated (IST)'];
  const rows: Cell[][] = res.items
    .filter((e) => inRange(e.interviewDate, q))
    .map((e) => [e.bookingId, e.applicationId, e.candidateName, e.email, e.selections.join(', '), e.interviewDate, e.interviewerName, label(e.attendance), e.marks, label(e.selectionStatus), e.feedback ?? '', ist(e.updatedAt)]);
  return { headers, rows };
}

export async function buildReport(admin: UserDoc, q: ReportQuery) {
  const { headers, rows } =
    q.type === 'applications' ? await applicationsReport(q)
      : q.type === 'bookings' ? await bookingsReport(q)
        : q.type === 'evaluations' ? await evaluationsReport(q)
          : await evaluationsReport(q, q.type);
  const filename = `data-vidwan-${q.type}-${istDateString()}.${q.format}`;
  const body = q.format === 'csv' ? toCsv(headers, rows) : toXlsx(label(q.type), headers, rows);
  await AuditLogModel.create({
    actorId: admin._id,
    actorRole: 'admin',
    action: 'report.exported',
    entityType: 'report',
    entityId: q.type,
    sanitizedChangeSummary: { format: q.format, rows: rows.length, filters: { from: q.from, to: q.to, domain: q.domain, field: q.field, interviewer: Boolean(q.interviewerId) } },
  });
  return {
    filename,
    contentType: q.format === 'csv' ? 'text/csv; charset=utf-8' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    body,
    rows: rows.length,
  };
}
