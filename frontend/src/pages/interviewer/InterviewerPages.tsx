import { useState } from 'react';
import { Link } from 'react-router-dom';
import { CalendarCheck, CalendarClock, CheckCircle2, ClipboardCheck, PauseCircle, Search, ThumbsDown, ThumbsUp, UserX } from 'lucide-react';
import { INTERNSHIP_DOMAINS, type InterviewListQuery, type InterviewView } from '@dv/shared';
import { EmptyState, ErrorBox, PageHeader, Skeleton, inputCls, secondaryBtn } from '../../components/ui';
import { useInterviewList, useInterviewerDashboard, useMe } from '../../services/staffApi';
import { InterviewTable } from './InterviewTable';
import { ChangePasswordForm } from '../staff/AuthPages';

export function InterviewerDashboardPage() {
  const dash = useInterviewerDashboard();
  const me = useMe();
  const stats = dash.data
    ? [
        { label: "Today's interviews", value: dash.data.todaysInterviews, Icon: CalendarCheck, to: '/interviewer/today' },
        { label: 'Upcoming interviews', value: dash.data.upcomingInterviews, Icon: CalendarClock, to: '/interviewer/upcoming' },
        { label: 'Completed interviews', value: dash.data.completedInterviews, Icon: CheckCircle2, to: '/interviewer/completed' },
        { label: 'Pending evaluations', value: dash.data.pendingEvaluations, Icon: ClipboardCheck, to: '/interviewer/evaluations' },
        { label: 'Selected', value: dash.data.selected, Icon: ThumbsUp },
        { label: 'Rejected', value: dash.data.rejected, Icon: ThumbsDown },
        { label: 'On hold', value: dash.data.onHold, Icon: PauseCircle },
        { label: 'Absent', value: dash.data.absent, Icon: UserX },
      ]
    : [];
  return (
    <div>
      <PageHeader title={`Welcome, ${me.data?.name ?? ''}`} subtitle="Your interviews and evaluations at a glance. All times are IST." />
      {dash.isError && <ErrorBox message="The dashboard could not be loaded." />}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {dash.isPending
          ? Array.from({ length: 8 }, (_, i) => <Skeleton key={i} className="h-24" />)
          : stats.map(({ label, value, Icon, to }) => {
              const body = (
                <>
                  <Icon className="size-5 text-brand-blue" aria-hidden />
                  <p className="mt-3 text-2xl font-bold text-brand-navy">{value}</p>
                  <p className="text-sm text-slate-600">{label}</p>
                </>
              );
              return to ? (
                <Link key={label} to={to} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm transition hover:border-brand-blue">
                  {body}
                </Link>
              ) : (
                <div key={label} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">{body}</div>
              );
            })}
      </div>
      <h2 className="mb-3 mt-8 text-lg font-bold text-brand-navy">Today</h2>
      {dash.data && (dash.data.today.length ? <InterviewTable items={dash.data.today} /> : <EmptyState title="No interviews today" />)}
    </div>
  );
}

const VIEW_TITLES: Record<InterviewView, { title: string; subtitle: string }> = {
  today: { title: "Today's Interviews", subtitle: 'Interviews scheduled for today.' },
  upcoming: { title: 'Upcoming Interviews', subtitle: 'Confirmed interviews that have not started yet.' },
  all: { title: 'All Interviews', subtitle: 'Every interview assigned to you, including past and cancelled ones.' },
  completed: { title: 'Completed Interviews', subtitle: 'Interviews you have evaluated.' },
  evaluations: { title: 'Candidate Evaluations', subtitle: 'Interviews that have started and can be evaluated.' },
};

export function InterviewListPage({ view }: { view: InterviewView }) {
  const [filters, setFilters] = useState<Partial<InterviewListQuery>>(view === 'evaluations' ? { evaluationStatus: 'pending' } : {});
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const query = { view, page, pageSize: 20, ...filters, q: search.trim() || undefined };
  const list = useInterviewList(query);
  const set = (patch: Partial<InterviewListQuery>) => {
    setFilters((f) => ({ ...f, ...patch }));
    setPage(1);
  };
  const totalPages = list.data ? Math.max(1, Math.ceil(list.data.total / list.data.pageSize)) : 1;

  return (
    <div>
      <PageHeader title={VIEW_TITLES[view].title} subtitle={VIEW_TITLES[view].subtitle} />
      <div className="mb-4 grid gap-3 rounded-2xl border border-slate-200 bg-white p-4 sm:grid-cols-2 lg:grid-cols-6">
        <div className="relative lg:col-span-2">
          <label htmlFor="q" className="sr-only">Search</label>
          <Search className="pointer-events-none absolute left-3 top-3 size-4 text-slate-400" aria-hidden />
          <input
            id="q"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Search name, email or ID"
            className={`${inputCls()} pl-9`}
          />
        </div>
        {view !== 'today' && (
          <div>
            <label htmlFor="f-date" className="sr-only">Date</label>
            <input id="f-date" type="date" value={filters.date ?? ''} onChange={(e) => set({ date: e.target.value || undefined })} className={inputCls()} />
          </div>
        )}
        <div>
          <label htmlFor="f-domain" className="sr-only">Domain</label>
          <select id="f-domain" value={filters.domain ?? ''} onChange={(e) => set({ domain: e.target.value || undefined })} className={inputCls()}>
            <option value="">All domains</option>
            {INTERNSHIP_DOMAINS.map((d) => <option key={d.slug} value={d.slug}>{d.name}</option>)}
            <option value="ai-in-my-field">AI in my field</option>
          </select>
        </div>
        <div>
          <label htmlFor="f-mode" className="sr-only">Mode</label>
          <select id="f-mode" value={filters.mode ?? ''} onChange={(e) => set({ mode: (e.target.value || undefined) as InterviewListQuery['mode'] })} className={inputCls()}>
            <option value="">Any mode</option>
            <option value="online">Online</option>
            <option value="offline">Offline</option>
          </select>
        </div>
        <div>
          <label htmlFor="f-eval" className="sr-only">Evaluation</label>
          <select
            id="f-eval"
            value={filters.evaluationStatus ?? ''}
            onChange={(e) => set({ evaluationStatus: (e.target.value || undefined) as InterviewListQuery['evaluationStatus'] })}
            className={inputCls()}
          >
            <option value="">Any evaluation</option>
            <option value="pending">Evaluation pending</option>
            <option value="evaluated">Evaluated</option>
          </select>
        </div>
        {view === 'all' && (
          <div>
            <label htmlFor="f-status" className="sr-only">Booking status</label>
            <select
              id="f-status"
              value={filters.bookingStatus ?? ''}
              onChange={(e) => set({ bookingStatus: (e.target.value || undefined) as InterviewListQuery['bookingStatus'] })}
              className={inputCls()}
            >
              <option value="">Any status</option>
              <option value="confirmed">Confirmed</option>
              <option value="completed">Completed</option>
              <option value="no_show">Absent</option>
              <option value="cancelled">Cancelled</option>
            </select>
          </div>
        )}
      </div>

      {list.isError && <ErrorBox message="Interviews could not be loaded." />}
      {list.isPending && <Skeleton className="h-64" />}
      {list.data && (list.data.items.length === 0 ? <EmptyState title="No interviews found" text="Try changing the filters." /> : <InterviewTable items={list.data.items} />)}
      {list.data && list.data.total > list.data.pageSize && (
        <nav className="mt-4 flex items-center justify-between text-sm" aria-label="Pagination">
          <span className="text-slate-600">
            Page {page} of {totalPages} · {list.data.total} interviews
          </span>
          <div className="flex gap-2">
            <button type="button" className={secondaryBtn} disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Previous</button>
            <button type="button" className={secondaryBtn} disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)}>Next</button>
          </div>
        </nav>
      )}
    </div>
  );
}

export function StaffProfilePage() {
  const me = useMe();
  if (!me.data) return null;
  return (
    <div className="max-w-2xl">
      <PageHeader title="Profile" />
      <dl className="mb-8 divide-y divide-slate-200 rounded-2xl border border-slate-200 bg-white text-sm">
        {[
          ['Name', me.data.name],
          ['Email', me.data.email],
          ['Role', me.data.role === 'admin' ? 'Administrator' : 'Interviewer'],
          ['Last sign-in', me.data.lastLoginAt ? new Date(me.data.lastLoginAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }) + ' IST' : '—'],
        ].map(([k, v]) => (
          <div key={k} className="flex justify-between gap-4 px-4 py-3">
            <dt className="text-slate-500">{k}</dt>
            <dd className="font-medium text-slate-800">{v}</dd>
          </div>
        ))}
      </dl>
      <h2 className="mb-4 text-lg font-bold text-brand-navy">Change password</h2>
      <div className="rounded-2xl border border-slate-200 bg-white p-5">
        <ChangePasswordForm />
      </div>
    </div>
  );
}
