import { useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, CalendarX, ChevronLeft, ChevronRight, Download, Eye, Loader2, RefreshCw, Search, UserRoundCog } from 'lucide-react';
import { INTERNSHIP_DOMAINS, INTERVIEW_SLOTS, addDays, getBookableDates, istDateString, isoWeekday, type InterviewView } from '@dv/shared';
import { Badge, EmptyState, ErrorBox, Field, PageHeader, Pagination, Skeleton, inputCls, primaryBtn, secondaryBtn } from '../../components/ui';
import { Dialog } from '../../components/Dialog';
import { useToast } from '../../components/Toast';
import { api, ApiError } from '../../services/api';
import { downloadFile, useAdminBooking, useAdminBookings, useAdminMutation, useCalendar, useReassignOptions } from '../../services/adminApi';
import { fetchResumeObjectUrl, useInterviewerAccounts } from '../../services/staffApi';
import { InterviewTable } from '../interviewer/InterviewTable';
import { formatDayMonth, formatLongDate, formatWeekday } from '../../utils/dates';

function InterviewerSelect({ value, onChange, label = 'Interviewer' }: { value: string; onChange: (v: string) => void; label?: string }) {
  const accounts = useInterviewerAccounts();
  return (
    <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} className={inputCls()}>
      <option value="">All interviewers</option>
      {accounts.data?.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
    </select>
  );
}

export function BookingsPage() {
  const [params, setParams] = useSearchParams();
  const get = (k: string) => params.get(k) ?? '';
  const set = (k: string, v: string) => {
    const next = new URLSearchParams(params);
    if (v) next.set(k, v);
    else next.delete(k);
    if (k !== 'page') next.delete('page');
    setParams(next, { replace: true });
  };
  const query = {
    view: (get('view') || 'all') as InterviewView,
    q: get('q') || undefined,
    date: get('date') || undefined,
    domain: get('domain') || undefined,
    mode: get('mode') || undefined,
    bookingStatus: get('bookingStatus') || undefined,
    evaluationStatus: get('evaluationStatus') || undefined,
    interviewerId: get('interviewerId') || undefined,
    page: Number(get('page') || 1),
    pageSize: 25,
  };
  const list = useAdminBookings(query);
  return (
    <div>
      <PageHeader title="Interview Bookings" subtitle="All interviews across the company." />
      <div className="mb-4 grid gap-3 rounded-2xl border border-slate-200 bg-white p-4 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-8">
        <div className="relative sm:col-span-2">
          <label htmlFor="b-q" className="sr-only">Search</label>
          <Search className="pointer-events-none absolute left-3 top-3 size-4 text-slate-400" aria-hidden />
          <input id="b-q" defaultValue={get('q')} onChange={(e) => set('q', e.target.value)} placeholder="Name, email or ID" className={`${inputCls()} pl-9`} />
        </div>
        <select aria-label="View" value={query.view} onChange={(e) => set('view', e.target.value)} className={inputCls()}>
          <option value="all">All</option><option value="today">Today</option><option value="upcoming">Upcoming</option><option value="completed">Completed</option><option value="evaluations">Started</option>
        </select>
        <input aria-label="Date" type="date" value={get('date')} onChange={(e) => set('date', e.target.value)} className={inputCls()} />
        <select aria-label="Domain" value={get('domain')} onChange={(e) => set('domain', e.target.value)} className={inputCls()}>
          <option value="">All domains</option>{INTERNSHIP_DOMAINS.map((d) => <option key={d.slug} value={d.slug}>{d.name}</option>)}<option value="ai-in-my-field">AI in my field</option>
        </select>
        <select aria-label="Mode" value={get('mode')} onChange={(e) => set('mode', e.target.value)} className={inputCls()}>
          <option value="">Any mode</option><option value="online">Online</option><option value="offline">Offline</option>
        </select>
        <select aria-label="Booking status" value={get('bookingStatus')} onChange={(e) => set('bookingStatus', e.target.value)} className={inputCls()}>
          <option value="">Any status</option><option value="confirmed">Confirmed</option><option value="completed">Completed</option><option value="no_show">Absent</option><option value="cancelled">Cancelled</option>
        </select>
        <InterviewerSelect value={get('interviewerId')} onChange={(v) => set('interviewerId', v)} />
      </div>
      {list.isError && <ErrorBox message="Bookings could not be loaded." />}
      {list.isPending && <Skeleton className="h-64" />}
      {list.data && (list.data.items.length ? <InterviewTable items={list.data.items} basePath="/admin/bookings" /> : <EmptyState title="No interviews found" />)}
      {list.data && <Pagination page={list.data.page} pageSize={list.data.pageSize} total={list.data.total} onPage={(n) => set('page', String(n))} noun="interviews" />}
    </div>
  );
}

function ReassignDialog({ bookingId, open, onClose }: { bookingId: string; open: boolean; onClose: () => void }) {
  const options = useReassignOptions(bookingId, open);
  const toast = useToast();
  const [target, setTarget] = useState('');
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const m = useAdminMutation((b: { interviewerId: string; reason?: string }) => api.patch(`/admin/bookings/${bookingId}/reassign`, b));
  const submit = async () => {
    setError(null);
    try {
      await m.mutateAsync({ interviewerId: target, reason: reason || undefined });
      toast('Interview reassigned. The new interviewer should add a meeting link for online interviews.');
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Reassignment failed.');
    }
  };
  return (
    <Dialog open={open} onClose={onClose} title="Reassign interviewer" size="md">
      {options.isPending ? <Skeleton className="h-32" /> : (
        <fieldset className="space-y-2">
          <legend className="mb-2 text-sm text-slate-600">Only active interviewers who are eligible for all the candidate's domains and free in this slot can be chosen.</legend>
          {options.data?.map((o) => (
            <label key={o.interviewerId} className={`flex items-center gap-3 rounded-xl border p-3 text-sm ${o.available ? 'cursor-pointer border-slate-300 hover:border-brand-blue' : 'border-slate-200 bg-slate-50 text-slate-400'}`}>
              <input type="radio" name="reassign" value={o.interviewerId} disabled={!o.available} checked={target === o.interviewerId} onChange={() => setTarget(o.interviewerId)} className="accent-brand-navy" />
              <span className="flex-1 font-medium">{o.name}</span>
              {o.reason && <span className="text-xs">{o.reason}</span>}
            </label>
          ))}
        </fieldset>
      )}
      <div className="mt-4"><Field id="r-reason" label="Reason (optional)"><input id="r-reason" className={inputCls()} value={reason} onChange={(e) => setReason(e.target.value)} /></Field></div>
      {error && <div className="mt-3"><ErrorBox message={error} /></div>}
      <div className="mt-6 flex justify-end gap-2">
        <button type="button" className={secondaryBtn} onClick={onClose}>Cancel</button>
        <button type="button" className={primaryBtn} disabled={!target || m.isPending} onClick={submit}>{m.isPending && <Loader2 className="size-4 animate-spin" aria-hidden />} Reassign</button>
      </div>
    </Dialog>
  );
}

function RescheduleDialog({ bookingId, currentMode, open, onClose }: { bookingId: string; currentMode: 'online' | 'offline'; open: boolean; onClose: () => void }) {
  const dates = useMemo(() => getBookableDates(new Date()), []);
  const toast = useToast();
  const [date, setDate] = useState(dates[0] ?? '');
  const [slotId, setSlotId] = useState(1);
  const [mode, setMode] = useState(currentMode);
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const m = useAdminMutation((b: Record<string, unknown>) => api.post<{ emailStatus: string }>(`/admin/bookings/${bookingId}/reschedule`, b));
  const submit = async () => {
    setError(null);
    try {
      const r = await m.mutateAsync({ date, slotId, mode, reason: reason || undefined });
      toast(r.emailStatus === 'sent' ? 'Interview rescheduled and the candidate was emailed.' : 'Interview rescheduled, but the email failed (see Email Logs).', r.emailStatus === 'sent' ? 'success' : 'error');
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Rescheduling failed.');
    }
  };
  return (
    <Dialog open={open} onClose={onClose} title="Reschedule interview" size="md">
      <p className="mb-4 text-sm text-slate-600">Administrators can reschedule even after the candidate used their one reschedule. Capacity (2 per slot) and interviewer eligibility still apply; the change is audited.</p>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="rs-date" label="Date" required>
          <select id="rs-date" className={inputCls()} value={date} onChange={(e) => setDate(e.target.value)}>{dates.map((d) => <option key={d} value={d}>{formatLongDate(d)}</option>)}</select>
        </Field>
        <Field id="rs-slot" label="Time (IST)" required>
          <select id="rs-slot" className={inputCls()} value={slotId} onChange={(e) => setSlotId(Number(e.target.value))}>{INTERVIEW_SLOTS.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</select>
        </Field>
        <Field id="rs-mode" label="Mode">
          <select id="rs-mode" className={inputCls()} value={mode} onChange={(e) => setMode(e.target.value as 'online' | 'offline')}><option value="online">Online</option><option value="offline">Offline</option></select>
        </Field>
        <Field id="rs-reason" label="Reason (optional)"><input id="rs-reason" className={inputCls()} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
      </div>
      {error && <div className="mt-3"><ErrorBox message={error} /></div>}
      <div className="mt-6 flex justify-end gap-2">
        <button type="button" className={secondaryBtn} onClick={onClose}>Cancel</button>
        <button type="button" className={primaryBtn} disabled={m.isPending} onClick={submit}>{m.isPending && <Loader2 className="size-4 animate-spin" aria-hidden />} Reschedule</button>
      </div>
    </Dialog>
  );
}

function CancelDialog({ bookingId, open, onClose }: { bookingId: string; open: boolean; onClose: () => void }) {
  const toast = useToast();
  const [reason, setReason] = useState('');
  const [allowRebook, setAllowRebook] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const m = useAdminMutation((b: { reason: string; allowRebook: boolean }) => api.post<{ emailStatus: string }>(`/admin/bookings/${bookingId}/cancel`, b));
  const submit = async () => {
    setError(null);
    try {
      const r = await m.mutateAsync({ reason, allowRebook });
      toast(r.emailStatus === 'sent' ? 'Interview cancelled and the candidate was emailed.' : 'Interview cancelled, but the email failed (see Email Logs).', r.emailStatus === 'sent' ? 'success' : 'error');
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Cancellation failed.');
    }
  };
  return (
    <Dialog open={open} onClose={onClose} title="Cancel interview?" size="md">
      <p className="mb-4 text-sm text-slate-600">The slot and interviewer are released immediately and the candidate receives a cancellation email.</p>
      <Field id="c-reason" label="Reason shown to the candidate" required><textarea id="c-reason" rows={3} className={inputCls()} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
      <fieldset className="mt-4 space-y-2 text-sm">
        <legend className="mb-1 font-semibold text-slate-700">After cancelling</legend>
        <label className="flex items-center gap-2"><input type="radio" checked={allowRebook} onChange={() => setAllowRebook(true)} className="accent-brand-navy" /> Let the candidate book a new interview (email includes a booking link)</label>
        <label className="flex items-center gap-2"><input type="radio" checked={!allowRebook} onChange={() => setAllowRebook(false)} className="accent-brand-navy" /> Close the application for booking</label>
      </fieldset>
      {error && <div className="mt-3"><ErrorBox message={error} /></div>}
      <div className="mt-6 flex justify-end gap-2">
        <button type="button" className={secondaryBtn} onClick={onClose}>Keep interview</button>
        <button type="button" className={`${primaryBtn} bg-red-600 hover:bg-red-700`} disabled={reason.trim().length < 3 || m.isPending} onClick={submit}>{m.isPending && <Loader2 className="size-4 animate-spin" aria-hidden />} Cancel interview</button>
      </div>
    </Dialog>
  );
}

export function AdminBookingDetailPage() {
  const { id = '' } = useParams();
  const q = useAdminBooking(id);
  const toast = useToast();
  const [dialog, setDialog] = useState<'reassign' | 'reschedule' | 'cancel' | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  if (q.isPending) return <Skeleton className="h-96" />;
  if (q.isError || !q.data) return <ErrorBox message="Booking not found." />;
  const d = q.data;
  const changeable = d.isActive && d.bookingStatus === 'confirmed' && new Date(d.startTime) > new Date();
  return (
    <div className="space-y-5">
      <Link to="/admin/bookings" className="inline-flex items-center gap-1 text-sm font-medium text-brand-blue"><ArrowLeft className="size-4" aria-hidden /> All bookings</Link>
      <PageHeader
        title={`${d.candidate.fullName} · ${d.bookingId}`}
        subtitle={`${formatLongDate(d.interviewDate)} · ${d.timeLabel} IST · ${d.interviewMode === 'online' ? 'Online' : 'Offline'} · ${d.interviewerName ?? ''}`}
        actions={
          <div className="flex flex-wrap gap-2">
            <Badge value={d.bookingStatus} />
            {changeable && (
              <>
                <button type="button" className={secondaryBtn} onClick={() => setDialog('reassign')}><UserRoundCog className="size-4" aria-hidden /> Reassign</button>
                <button type="button" className={secondaryBtn} onClick={() => setDialog('reschedule')}><RefreshCw className="size-4" aria-hidden /> Reschedule</button>
                <button type="button" className={secondaryBtn} onClick={() => setDialog('cancel')}><CalendarX className="size-4" aria-hidden /> Cancel</button>
              </>
            )}
          </div>
        }
      />
      <div className="grid gap-5 lg:grid-cols-2">
        <section className="rounded-2xl border border-slate-200 bg-white p-5 text-sm">
          <h2 className="mb-3 font-bold text-brand-navy">Candidate</h2>
          <dl className="grid grid-cols-[9rem_1fr] gap-y-2">
            <dt className="text-slate-500">Application</dt><dd><Link className="text-brand-blue" to={`/admin/applications/${d.applicationId}`}>{d.applicationId}</Link></dd>
            <dt className="text-slate-500">Email / phone</dt><dd>{d.candidate.email} · {d.candidate.phone}</dd>
            <dt className="text-slate-500">Selections</dt><dd>{d.selections.join(', ')}</dd>
            <dt className="text-slate-500">Meeting link</dt><dd className="break-all">{d.interviewMode === 'offline' ? `Office: ${d.officeAddress ?? '—'}` : d.meetingLink ?? 'Pending'}</dd>
          </dl>
          <div className="mt-4 flex gap-2 border-t border-slate-100 pt-4">
            <button type="button" className={secondaryBtn} onClick={async () => setPreview(await fetchResumeObjectUrl(`/admin/bookings/${d.bookingId}/resume`))}><Eye className="size-4" aria-hidden /> Resume</button>
            <button type="button" className={secondaryBtn} onClick={() => downloadFile(`/admin/bookings/${d.bookingId}/resume?download=1`, d.candidate.resumeFilename).catch((e: Error) => toast(e.message, 'error'))}><Download className="size-4" aria-hidden /> Download</button>
          </div>
        </section>
        <section className="rounded-2xl border border-slate-200 bg-white p-5 text-sm">
          <h2 className="mb-3 font-bold text-brand-navy">Evaluation (internal)</h2>
          {d.evaluation ? (
            <>
              <p>{d.evaluation.attendance === 'present' ? `Marks ${d.evaluation.marks}/100` : 'Absent'} · <Badge value={d.evaluation.selectionStatus} /> · by {d.evaluation.evaluatorName}</p>
              {d.evaluation.feedback && <p className="mt-2 whitespace-pre-wrap text-slate-600">{d.evaluation.feedback}</p>}
            </>
          ) : <p className="text-slate-500">Not evaluated yet.</p>}
          <h3 className="mb-2 mt-5 font-semibold text-slate-700">History</h3>
          {d.history.length === 0 ? <p className="text-slate-500">No changes.</p> : (
            <ul className="space-y-1 text-slate-600">{d.history.map((h, i) => <li key={i}>{h.change} by {h.changedByRole} — was {h.interviewDate} {h.timeLabel} ({h.interviewMode})</li>)}</ul>
          )}
        </section>
      </div>
      {preview && <iframe title="Resume preview" src={preview} className="h-[70vh] w-full rounded-xl border border-slate-200" />}
      {dialog === 'reassign' && <ReassignDialog bookingId={d.bookingId} open onClose={() => setDialog(null)} />}
      {dialog === 'reschedule' && <RescheduleDialog bookingId={d.bookingId} currentMode={d.interviewMode} open onClose={() => setDialog(null)} />}
      {dialog === 'cancel' && <CancelDialog bookingId={d.bookingId} open onClose={() => setDialog(null)} />}
    </div>
  );
}

export function CalendarPage() {
  const [view, setView] = useState<'week' | 'day'>('week');
  const [start, setStart] = useState(() => {
    const today = istDateString();
    return addDays(today, -(isoWeekday(today) - 1)); // Monday of this week
  });
  const [interviewerId, setInterviewerId] = useState('');
  const [domain, setDomain] = useState('');
  const [mode, setMode] = useState('');
  const days = view === 'week' ? 7 : 1;
  const cal = useCalendar({ start, days, interviewerId: interviewerId || undefined, domain: domain || undefined, mode: mode || undefined });

  return (
    <div>
      <PageHeader title="Interview Calendar" subtitle="Eight fixed slots per working day, two seats each. Times are IST." />
      <div className="mb-4 flex flex-wrap items-center gap-3 rounded-2xl border border-slate-200 bg-white p-4">
        <div className="flex rounded-xl bg-slate-100 p-1" role="tablist" aria-label="Calendar view">
          {(['day', 'week'] as const).map((v) => (
            <button key={v} type="button" role="tab" aria-selected={view === v} onClick={() => setView(v)} className={`rounded-lg px-3 py-1.5 text-sm font-semibold capitalize ${view === v ? 'bg-white text-brand-navy shadow-sm' : 'text-slate-600'}`}>{v}</button>
          ))}
        </div>
        <button type="button" className={secondaryBtn} aria-label="Previous" onClick={() => setStart(addDays(start, -days))}><ChevronLeft className="size-4" aria-hidden /></button>
        <input aria-label="Start date" type="date" value={start} onChange={(e) => e.target.value && setStart(e.target.value)} className={`${inputCls()} w-auto`} />
        <button type="button" className={secondaryBtn} aria-label="Next" onClick={() => setStart(addDays(start, days))}><ChevronRight className="size-4" aria-hidden /></button>
        <button type="button" className={secondaryBtn} onClick={() => setStart(view === 'week' ? addDays(istDateString(), -(isoWeekday(istDateString()) - 1)) : istDateString())}>Today</button>
        <div className="ml-auto grid w-full gap-2 sm:w-auto sm:grid-cols-3">
          <InterviewerSelect value={interviewerId} onChange={setInterviewerId} />
          <select aria-label="Domain" value={domain} onChange={(e) => setDomain(e.target.value)} className={inputCls()}>
            <option value="">All domains</option>{INTERNSHIP_DOMAINS.map((d) => <option key={d.slug} value={d.slug}>{d.name}</option>)}<option value="ai-in-my-field">AI in my field</option>
          </select>
          <select aria-label="Mode" value={mode} onChange={(e) => setMode(e.target.value)} className={inputCls()}>
            <option value="">Any mode</option><option value="online">Online</option><option value="offline">Offline</option>
          </select>
        </div>
      </div>
      {cal.isError && <ErrorBox message="The calendar could not be loaded." />}
      {cal.isPending && <Skeleton className="h-96" />}
      {cal.data && (
        <div className={`grid gap-3 ${view === 'week' ? 'md:grid-cols-2 xl:grid-cols-7' : ''}`}>
          {cal.data.map((day) => {
            const { day: dd, month } = formatDayMonth(day.date);
            return (
              <section key={day.date} className={`rounded-2xl border p-3 ${day.working ? 'border-slate-200 bg-white' : 'border-dashed border-slate-200 bg-slate-50'}`}>
                <h2 className="mb-2 text-sm font-bold text-brand-navy">{formatWeekday(day.date)} {dd} {month}</h2>
                {!day.working && <p className="py-6 text-center text-sm text-slate-400">Closed · no interviews</p>}
                <ul className="space-y-2">
                  {day.slots.map((s) => (
                    <li key={s.slotId} className="rounded-xl border border-slate-100 p-2">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-slate-700">{s.label}</span>
                        <span className={`tabular-nums ${s.reservedSeats >= s.capacity ? 'font-semibold text-red-600' : 'text-slate-500'}`}>{s.reservedSeats}/{s.capacity}</span>
                      </div>
                      {s.bookings.map((b) => (
                        <Link key={b.bookingId} to={`/admin/bookings/${b.bookingId}`} className="mt-1 block rounded-lg bg-brand-mist px-2 py-1 text-xs hover:ring-1 hover:ring-brand-blue">
                          <span className="font-semibold text-brand-navy">{b.candidateName}</span>
                          <span className="block text-slate-600">{b.interviewerName} · <span className="capitalize">{b.interviewMode}</span> · {b.status.replace('_', ' ')}{b.evaluated ? ' · evaluated' : ''}</span>
                        </Link>
                      ))}
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
