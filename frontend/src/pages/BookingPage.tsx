import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useLocation } from 'react-router-dom';
import { AlertCircle, CalendarClock, CheckCircle2, Loader2, Mail } from 'lucide-react';
import { emailSchema, type BookingConfirmedResponse } from '@dv/shared';
import { api, ApiError } from '../services/api';
import { bookingKeys, exchangeBookingToken, useCandidateDetails } from '../services/bookingApi';
import { BookingPanel } from '../features/booking/BookingPanel';
import { BookingSummary, selectionLabels } from '../features/booking/BookingSummary';

/**
 * Candidate "Manage Booking" page, opened from the secure email link (/booking#t=...).
 * The token is read from the URL fragment, exchanged for an HttpOnly cookie, and
 * immediately removed from the address bar and history.
 */
export function BookingPage() {
  const qc = useQueryClient();
  const location = useLocation();
  const [exchange, setExchange] = useState<'pending' | 'done' | 'invalid'>(() => (window.location.hash.includes('t=') ? 'pending' : 'done'));
  const handled = useRef<string | null>(null);

  // Runs on first load and whenever a new link is opened in this tab (only the fragment changes).
  useEffect(() => {
    const token = new URLSearchParams(location.hash.slice(1)).get('t');
    if (!token || handled.current === token) return;
    handled.current = token;
    setExchange('pending');
    window.history.replaceState(null, '', window.location.pathname); // drop the token from the URL
    exchangeBookingToken(token)
      .then((result) => {
        qc.setQueryData(bookingKeys.details, result);
        setExchange('done');
      })
      .catch(() => {
        qc.removeQueries({ queryKey: bookingKeys.details });
        setExchange('invalid');
      });
  }, [location.hash, qc]);

  const details = useCandidateDetails(exchange === 'done');
  const [rescheduling, setRescheduling] = useState(false);
  const [justChanged, setJustChanged] = useState<BookingConfirmedResponse | null>(null);

  useEffect(() => {
    document.title = 'Manage your interview — DATA VIDWAN';
  }, []);

  const unauthenticated = exchange === 'invalid' || (details.error instanceof ApiError && details.error.status === 401);
  const showDetails = exchange === 'done' && !unauthenticated;

  return (
    <section className="mx-auto max-w-3xl px-4 py-10 sm:px-6 sm:py-14">
      <h1 className="text-2xl font-bold text-brand-navy sm:text-3xl">Your interview</h1>

      {(exchange === 'pending' || (exchange === 'done' && details.isPending)) && (
        <p className="mt-8 flex items-center gap-2 text-slate-600">
          <Loader2 className="size-5 animate-spin" aria-hidden /> Opening your application…
        </p>
      )}

      {unauthenticated && <RequestNewLink />}

      {details.isError && !unauthenticated && (
        <p className="mt-8 rounded-xl bg-red-50 p-4 text-red-700" role="alert">
          Your application could not be loaded. Please refresh the page.
        </p>
      )}

      {details.data && showDetails && (
        <div className="mt-6 space-y-6">
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <p className="text-sm text-slate-500">Candidate</p>
            <p className="text-lg font-semibold text-brand-navy">{details.data.application.fullName}</p>
            <p className="mt-1 text-sm text-slate-600">
              Application <span className="font-mono font-semibold">{details.data.application.applicationId}</span> ·{' '}
              {selectionLabels(details.data.application).join(', ')}
            </p>
          </div>

          {justChanged && (
            <p className="flex items-center gap-2 rounded-xl bg-emerald-50 px-4 py-3 text-sm text-emerald-800" role="status">
              <CheckCircle2 className="size-4" aria-hidden />
              {justChanged.confirmationEmail === 'sent' ? 'Done. We have emailed you the updated details.' : 'Done. Your booking is updated.'}
            </p>
          )}

          {details.data.booking && !rescheduling && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-lg font-bold text-brand-navy">Booking details</h2>
                <span className="rounded-full bg-emerald-50 px-3 py-1 text-sm font-medium capitalize text-emerald-800 ring-1 ring-emerald-200">
                  {details.data.booking.status}
                </span>
              </div>
              <BookingSummary application={details.data.application} booking={details.data.booking} />
              {details.data.booking.canReschedule ? (
                <div className="flex flex-wrap items-center gap-3 rounded-xl bg-slate-50 p-4">
                  <CalendarClock className="size-5 text-brand-blue" aria-hidden />
                  <p className="flex-1 text-sm text-slate-700">Need a different time? You can reschedule once before your interview.</p>
                  <button
                    type="button"
                    onClick={() => {
                      setJustChanged(null);
                      setRescheduling(true);
                    }}
                    className="rounded-xl bg-brand-navy px-5 py-2.5 font-semibold text-white hover:bg-brand-navy-dark"
                  >
                    Reschedule
                  </button>
                </div>
              ) : (
                details.data.booking.rescheduleBlockedReason && (
                  <p className="text-sm text-slate-500">{details.data.booking.rescheduleBlockedReason}</p>
                )
              )}
            </div>
          )}

          {details.data.booking && rescheduling && (
            <div>
              <h2 className="text-lg font-bold text-brand-navy">Choose a new time</h2>
              <p className="mb-5 mt-1 text-sm text-slate-600">
                Your current booking stays in place until the new time is confirmed. You can reschedule only once.
              </p>
              <BookingPanel
                details={details.data}
                kind="reschedule"
                onCancel={() => setRescheduling(false)}
                onBooked={(r) => {
                  setJustChanged(r);
                  setRescheduling(false);
                }}
              />
            </div>
          )}

          {!details.data.booking && details.data.canBook && (
            <div>
              <h2 className="text-lg font-bold text-brand-navy">Book your interview</h2>
              <p className="mb-5 mt-1 text-sm text-slate-600">Choose an interview mode, date and time.</p>
              <BookingPanel details={details.data} kind="confirm" onBooked={(r) => setJustChanged(r)} />
            </div>
          )}

          {!details.data.booking && !details.data.canBook && (
            <p className="rounded-xl bg-slate-50 p-4 text-slate-700">
              There is no interview to book for this application at the moment. If you think this is a mistake, please contact us.
            </p>
          )}
        </div>
      )}
    </section>
  );
}

function RequestNewLink() {
  const [email, setEmail] = useState('');
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle');
  const [fieldError, setFieldError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = emailSchema.safeParse(email);
    if (!parsed.success) {
      setFieldError(parsed.error.issues[0]?.message ?? 'Please enter a valid email address');
      return;
    }
    setFieldError(null);
    setState('sending');
    try {
      await api.post('/applications/recover', { email: parsed.data });
      setState('sent');
    } catch {
      setState('error');
    }
  };

  return (
    <div className="mt-8 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
      <Mail className="size-8 text-brand-blue" aria-hidden />
      <h2 className="mt-3 text-lg font-bold text-brand-navy">This link has expired or is not valid</h2>
      <p className="mt-1 text-slate-600">Enter the email address you applied with and we will send you a new secure link.</p>
      {state === 'sent' ? (
        <p className="mt-5 rounded-xl bg-emerald-50 px-4 py-3 text-sm text-emerald-800" role="status">
          If an active application matches this email, we have sent a new secure link to it.
        </p>
      ) : (
        <form onSubmit={submit} noValidate className="mt-5 flex flex-col gap-3 sm:flex-row">
          <div className="flex-1">
            <label htmlFor="recover-email" className="sr-only">
              Email address
            </label>
            <input
              id="recover-email"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              aria-invalid={!!fieldError || undefined}
              aria-describedby={fieldError ? 'recover-email-error' : undefined}
              className="w-full rounded-xl border border-slate-300 px-3.5 py-3 focus:border-brand-blue focus:outline-none focus:ring-2 focus:ring-brand-blue/20"
            />
            {fieldError && (
              <p id="recover-email-error" className="mt-1.5 flex items-center gap-1 text-sm text-red-600" role="alert">
                <AlertCircle className="size-4" aria-hidden /> {fieldError}
              </p>
            )}
          </div>
          <button
            type="submit"
            disabled={state === 'sending'}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-brand-navy px-5 py-3 font-semibold text-white hover:bg-brand-navy-dark disabled:opacity-60"
          >
            {state === 'sending' && <Loader2 className="size-4 animate-spin" aria-hidden />} Send new link
          </button>
        </form>
      )}
      {state === 'error' && (
        <p className="mt-3 text-sm text-red-600" role="alert">
          We could not send the link right now. Please try again in a few minutes.
        </p>
      )}
    </div>
  );
}
