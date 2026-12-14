import { Building2, CalendarDays, Clock, Copy, ExternalLink, Hash, Link2, MapPin, Monitor } from 'lucide-react';
import { OTHER_FIELD_SLUG, type CandidateApplicationSummary, type CandidateBooking } from '@dv/shared';
import { formatLongDate } from '../../utils/dates';

export function selectionLabels(app: CandidateApplicationSummary): string[] {
  return app.selections.map((s) => (s.slug === OTHER_FIELD_SLUG && app.customField ? `${s.name} (${app.customField})` : s.name));
}

function Row({ icon, label, children }: { icon: React.ReactNode; label: string; children: React.ReactNode }) {
  return (
    <div className="flex gap-3 px-4 py-3">
      <span className="mt-0.5 text-brand-blue">{icon}</span>
      <div className="min-w-0 flex-1">
        <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</dt>
        <dd className="mt-0.5 break-words font-medium text-slate-800">{children}</dd>
      </div>
    </div>
  );
}

/** Read-only booking details for the candidate. */
export function BookingSummary({ application, booking }: { application: CandidateApplicationSummary; booking: CandidateBooking }) {
  return (
    <dl className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white text-left text-sm">
      <Row icon={<Hash className="size-4" aria-hidden />} label="Application ID / Booking ID">
        <span className="font-mono">{application.applicationId}</span> · <span className="font-mono">{booking.bookingId}</span>
      </Row>
      <Row icon={<Link2 className="size-4" aria-hidden />} label={application.applicationType === 'internship_domain' ? 'Internship domains' : 'Fields'}>
        {selectionLabels(application).join(', ')}
      </Row>
      <Row icon={<CalendarDays className="size-4" aria-hidden />} label="Interview date">
        {formatLongDate(booking.interviewDate)}
      </Row>
      <Row icon={<Clock className="size-4" aria-hidden />} label="Interview time">
        {booking.timeLabel} IST
      </Row>
      <Row
        icon={booking.interviewMode === 'online' ? <Monitor className="size-4" aria-hidden /> : <Building2 className="size-4" aria-hidden />}
        label="Mode"
      >
        {booking.interviewMode === 'online' ? 'Online' : 'Offline (in person)'}
      </Row>
      {booking.interviewMode === 'offline' ? (
        <Row icon={<MapPin className="size-4" aria-hidden />} label="Office address">
          {booking.officeAddress}
          {booking.officeMapUrl && (
            <a href={booking.officeMapUrl} target="_blank" rel="noopener noreferrer" className="mt-1 flex items-center gap-1 text-brand-blue hover:underline">
              View on Google Maps <ExternalLink className="size-3.5" aria-hidden />
            </a>
          )}
        </Row>
      ) : (
        <Row icon={<Link2 className="size-4" aria-hidden />} label="Meeting link">
          {booking.meetingLink ? (
            <span className="flex flex-wrap items-center gap-2">
              <a href={booking.meetingLink} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-brand-blue hover:underline">
                Join interview <ExternalLink className="size-3.5" aria-hidden />
              </a>
              <button
                type="button"
                onClick={() => void navigator.clipboard?.writeText(booking.meetingLink!)}
                className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs text-slate-500 hover:bg-slate-100"
              >
                <Copy className="size-3" aria-hidden /> Copy
              </button>
            </span>
          ) : (
            <span className="inline-flex rounded-full bg-amber-50 px-2.5 py-0.5 text-amber-800 ring-1 ring-amber-200">Meeting link pending</span>
          )}
        </Row>
      )}
    </dl>
  );
}
