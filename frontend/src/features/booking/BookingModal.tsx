import { useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, PartyPopper } from 'lucide-react';
import type { ApplicationCreatedResponse, BookingConfirmedResponse, CandidateDetailsResponse } from '@dv/shared';
import { Dialog } from '../../components/Dialog';
import { Logo } from '../../components/Logo';
import { BookingPanel } from './BookingPanel';
import { BookingSummary, selectionLabels } from './BookingSummary';

interface BookingModalProps {
  application: ApplicationCreatedResponse | null;
  onClose: () => void;
}

/** Second popup, opened automatically after a successful application. */
export function BookingModal({ application, onClose }: BookingModalProps) {
  const [booked, setBooked] = useState<BookingConfirmedResponse | null>(null);
  const open = application !== null;

  const close = () => {
    onClose();
    setTimeout(() => setBooked(null), 250);
  };

  if (!application && !booked) return <Dialog open={false} onClose={close} title="Book your interview">{null}</Dialog>;

  const details: CandidateDetailsResponse | null = application
    ? {
        application: { ...application.application, status: 'pending_interview_booking' },
        booking: null,
        canBook: true,
      }
    : null;

  return (
    <Dialog open={open} onClose={close} title={booked ? 'Interview booked' : 'Book your interview'} hideTitle>
      {booked ? (
        <div className="text-center" role="status">
          <Logo className="mx-auto h-10 w-auto" />
          <PartyPopper className="mx-auto mt-5 size-11 text-brand-green" aria-hidden />
          <h3 className="mt-3 text-2xl font-bold text-brand-navy">Your interview is booked</h3>
          <p className="mt-2 text-slate-600">Thank you, {booked.application.fullName}. Here are your interview details.</p>
          <div className="mx-auto mt-6 max-w-lg">
            <BookingSummary application={booked.application} booking={booked.booking} />
          </div>
          <p className="mx-auto mt-4 max-w-lg text-sm text-slate-600">
            {booked.confirmationEmail === 'sent'
              ? 'A confirmation email with a secure Manage Booking link has been sent to you.'
              : 'Your booking is confirmed. We could not send the confirmation email just now; please note your Booking ID.'}
          </p>
          <div className="mt-6 flex flex-col justify-center gap-3 sm:flex-row">
            <Link
              to="/booking"
              onClick={close}
              className="rounded-xl border border-slate-300 px-5 py-3 font-semibold text-brand-navy hover:border-brand-blue"
            >
              Manage booking
            </Link>
            <button type="button" onClick={close} data-autofocus className="rounded-xl bg-brand-navy px-6 py-3 font-semibold text-white hover:bg-brand-navy-dark">
              Done
            </button>
          </div>
        </div>
      ) : (
        details && (
          <div>
            <div className="flex flex-col items-center text-center">
              <Logo className="h-9 w-auto" />
              <p className="mt-4 inline-flex items-center gap-2 rounded-full bg-emerald-50 px-3 py-1 text-sm font-medium text-emerald-800 ring-1 ring-emerald-200">
                <CheckCircle2 className="size-4" aria-hidden /> Application submitted successfully
              </p>
              <h3 className="mt-3 text-xl font-bold text-brand-navy sm:text-2xl">Book your interview, {details.application.fullName}</h3>
              <p className="mt-1 text-sm text-slate-600">
                Application <span className="font-mono font-semibold">{details.application.applicationId}</span> ·{' '}
                {selectionLabels(details.application).join(', ')}
              </p>
            </div>
            <div className="mt-6">
              <BookingPanel details={details} kind="confirm" onBooked={setBooked} />
            </div>
            <p className="mt-4 text-center text-xs text-slate-500">
              Not ready yet? Your application is saved — you can book later with the link we emailed you.
            </p>
          </div>
        )
      )}
    </Dialog>
  );
}
