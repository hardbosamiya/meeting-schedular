import { env } from '../config/env.js';
import { renderEmail } from './layout.js';

/** Candidate booking link. The token is in the URL fragment so it is never sent to servers or in Referer headers. */
export function candidateBookingUrl(token: string): string {
  return `${env().FRONTEND_URL.replace(/\/$/, '')}/booking#t=${encodeURIComponent(token)}`;
}

export function applicationAcknowledgmentEmail(input: {
  fullName: string;
  applicationId: string;
  selectionLabel: string;
  selections: string[];
  bookingUrl: string;
}) {
  const content = renderEmail({
    preheader: `Application ${input.applicationId} received — book your interview.`,
    heading: 'We have received your application',
    paragraphs: [
      `Dear ${input.fullName},`,
      'Thank you for applying for an internship with DATA VIDWAN. Your application has been received.',
      'If you have not booked your interview yet, use the button below to choose an interview mode, date and time. Interviews run Monday to Friday and can be booked from tomorrow up to seven days ahead.',
    ],
    details: [
      { label: 'Application ID', value: input.applicationId },
      { label: input.selectionLabel, value: input.selections.join(', ') },
    ],
    action: { label: 'Book or manage your interview', url: input.bookingUrl },
    footnote: 'This link is personal to you. Please do not share it. If it expires, you can request a new one from the website.',
  });
  return { subject: `Application received — ${input.applicationId}`, ...content };
}

export function bookingRecoveryEmail(input: { fullName: string; applicationId: string; bookingUrl: string }) {
  const content = renderEmail({
    preheader: 'Your secure link to view or book your interview.',
    heading: 'Your secure application link',
    paragraphs: [
      `Dear ${input.fullName},`,
      'We received a request to access your DATA VIDWAN internship application. Use the button below to view your application and book or manage your interview.',
    ],
    details: [{ label: 'Application ID', value: input.applicationId }],
    action: { label: 'Open my application', url: input.bookingUrl },
    footnote: 'If you did not request this, you can ignore this email — your application is unchanged.',
  });
  return { subject: 'Your DATA VIDWAN application link', ...content };
}
