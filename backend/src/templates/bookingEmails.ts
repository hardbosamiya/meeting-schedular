import { formatIstDateLong, getSlot, type InterviewMode } from '@dv/shared';
import { renderEmail, type DetailRow } from './layout.js';

export interface BookingEmailData {
  fullName: string;
  bookingId: string;
  applicationId: string;
  selectionLabel: string;
  selections: string[];
  interviewDate: string;
  slotId: number;
  mode: InterviewMode;
  officeAddress: string | null;
  officeMapUrl: string | null;
  meetingLink: string | null;
  manageUrl: string;
}

export function timeLabel(slotId: number): string {
  return `${getSlot(slotId)?.label ?? ''} (IST)`;
}

function locationRows(d: Pick<BookingEmailData, 'mode' | 'officeAddress' | 'officeMapUrl' | 'meetingLink'>): DetailRow[] {
  if (d.mode === 'offline') {
    const rows: DetailRow[] = [{ label: 'Office address', value: d.officeAddress ?? 'To be confirmed' }];
    if (d.officeMapUrl) rows.push({ label: 'Map', value: 'Open in Google Maps', href: d.officeMapUrl });
    return rows;
  }
  return [
    d.meetingLink
      ? { label: 'Meeting link', value: d.meetingLink, href: d.meetingLink }
      : { label: 'Meeting link', value: 'Pending — your interviewer will share it by email before the interview.' },
  ];
}

export function bookingConfirmationEmail(d: BookingEmailData) {
  const content = renderEmail({
    preheader: `Interview booked for ${formatIstDateLong(d.interviewDate)}, ${timeLabel(d.slotId)}.`,
    heading: 'Your interview is booked',
    paragraphs: [
      `Dear ${d.fullName},`,
      'Your DATA VIDWAN internship interview has been booked. The details are below.',
      d.mode === 'offline'
        ? 'Please arrive at the office a few minutes before your interview time and bring a copy of your resume.'
        : 'This is an online interview. If the meeting link is not shown yet, you will receive it by email once your interviewer adds it.',
    ],
    details: [
      { label: 'Booking ID', value: d.bookingId },
      { label: 'Application ID', value: d.applicationId },
      { label: d.selectionLabel, value: d.selections.join(', ') },
      { label: 'Date', value: formatIstDateLong(d.interviewDate) },
      { label: 'Time', value: timeLabel(d.slotId) },
      { label: 'Mode', value: d.mode === 'online' ? 'Online' : 'Offline (in person)' },
      ...locationRows(d),
    ],
    action: { label: 'Manage your booking', url: d.manageUrl },
    footnote: 'You can reschedule once, before your interview starts, using the link above.',
  });
  return { subject: `Interview booked — ${formatIstDateLong(d.interviewDate)}, ${getSlot(d.slotId)?.label ?? ''}`, ...content };
}

export function rescheduleConfirmationEmail(d: BookingEmailData & { previousDate: string; previousSlotId: number }) {
  const content = renderEmail({
    preheader: `Your interview has moved to ${formatIstDateLong(d.interviewDate)}, ${timeLabel(d.slotId)}.`,
    heading: 'Your interview has been rescheduled',
    paragraphs: [`Dear ${d.fullName},`, 'Your interview has been rescheduled. Please note the updated details below.'],
    details: [
      { label: 'Booking ID', value: d.bookingId },
      { label: 'Previous', value: `${formatIstDateLong(d.previousDate)}, ${timeLabel(d.previousSlotId)}` },
      { label: 'New date', value: formatIstDateLong(d.interviewDate) },
      { label: 'New time', value: timeLabel(d.slotId) },
      { label: 'Mode', value: d.mode === 'online' ? 'Online' : 'Offline (in person)' },
      ...locationRows(d),
    ],
    action: { label: 'View your booking', url: d.manageUrl },
  });
  return { subject: `Interview rescheduled — ${formatIstDateLong(d.interviewDate)}, ${getSlot(d.slotId)?.label ?? ''}`, ...content };
}

export function meetingLinkEmail(d: {
  fullName: string;
  interviewDate: string;
  slotId: number;
  meetingLink: string;
  updated: boolean;
  manageUrl: string;
}) {
  const content = renderEmail({
    preheader: `Meeting link for your interview on ${formatIstDateLong(d.interviewDate)}.`,
    heading: d.updated ? 'Your interview meeting link has changed' : 'Your interview meeting link',
    paragraphs: [
      `Dear ${d.fullName},`,
      d.updated
        ? 'Your interviewer has updated the meeting link for your online interview. Please use the new link below.'
        : 'Your interviewer has added the meeting link for your online interview.',
    ],
    details: [
      { label: 'Date', value: formatIstDateLong(d.interviewDate) },
      { label: 'Time', value: timeLabel(d.slotId) },
      { label: 'Meeting link', value: d.meetingLink, href: d.meetingLink },
    ],
    action: { label: 'Join Interview', url: d.meetingLink },
    footnote: `You can always see the latest details on your booking page: ${d.manageUrl}`,
  });
  return { subject: `${d.updated ? 'Updated meeting link' : 'Meeting link'} — interview on ${formatIstDateLong(d.interviewDate)}`, ...content };
}
