import { Link } from 'react-router-dom';
import { useAdminDashboard } from '../../services/adminApi';
import { BarList, DailyColumns, Meter } from '../../components/charts';
import { ErrorBox, PageHeader, Skeleton } from '../../components/ui';
import { formatLongDate } from '../../utils/dates';

function Panel({ title, children, className = '' }: { title: string; children: React.ReactNode; className?: string }) {
  return (
    <section className={`rounded-2xl border border-slate-200 bg-white p-5 shadow-sm ${className}`}>
      <h2 className="mb-4 text-sm font-semibold uppercase tracking-wide text-slate-500">{title}</h2>
      {children}
    </section>
  );
}

export function AdminDashboardPage() {
  const q = useAdminDashboard();
  if (q.isPending) return <div className="grid gap-4 md:grid-cols-4">{Array.from({ length: 8 }, (_, i) => <Skeleton key={i} />)}</div>;
  if (q.isError || !q.data) return <ErrorBox message="The dashboard could not be loaded." />;
  const d = q.data;
  const t = d.totals;
  const stats: [string, number, string?][] = [
    ['Total applications', t.applications, '/admin/applications'],
    ['Awaiting interview booking', t.awaitingBooking, '/admin/applications?status=pending_interview_booking'],
    ['Booked interviews', t.bookedInterviews, '/admin/bookings'],
    ["Today's interviews", t.todaysInterviews, '/admin/calendar'],
    ['Upcoming interviews', t.upcomingInterviews, '/admin/bookings?view=upcoming'],
    ['Completed interviews', t.completedInterviews, '/admin/bookings?view=completed'],
    ['Selected', t.selected, '/admin/selected'],
    ['Rejected', t.rejected, '/admin/evaluations?selectionStatus=rejected'],
    ['On hold', t.onHold, '/admin/evaluations?selectionStatus=on_hold'],
    ['Absent', t.absent, '/admin/evaluations?attendance=absent'],
    ['Online interviews', t.online],
    ['Offline interviews', t.offline],
  ];
  return (
    <div className="space-y-6">
      <PageHeader title="Dashboard" subtitle="Live recruitment figures. Times and dates are IST." />
      <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-6">
        {stats.map(([label, value, to]) => {
          const body = (
            <>
              <p className="text-2xl font-bold tabular-nums text-brand-navy">{value}</p>
              <p className="mt-1 text-sm text-slate-600">{label}</p>
            </>
          );
          return to ? (
            <Link key={label} to={to} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm transition hover:border-brand-blue">{body}</Link>
          ) : (
            <div key={label} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">{body}</div>
          );
        })}
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <Panel title="Slot utilisation · next 7 days">
          <Meter value={d.slotUtilization.reserved} max={d.slotUtilization.capacity} label="Seats reserved in the booking window" />
          <ul className="mt-4 space-y-1 text-sm">
            {d.slotUtilization.days.map((day) => (
              <li key={day.date} className="flex justify-between text-slate-600">
                <span>{formatLongDate(day.date).split(',').slice(0, 2).join(',')}</span>
                <span className="tabular-nums">{day.reserved} / {day.capacity}</span>
              </li>
            ))}
          </ul>
        </Panel>
        <Panel title="Interviewer workload" className="lg:col-span-2">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs uppercase text-slate-500">
                <tr><th className="py-1">Interviewer</th><th className="py-1 text-right">Upcoming</th><th className="py-1 text-right">Completed</th><th className="py-1 text-right">Total assigned</th></tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {d.interviewerWorkload.map((w) => (
                  <tr key={w.interviewerId}>
                    <td className="py-2">{w.name}{!w.isActive && <span className="ml-2 text-xs text-slate-400">(inactive)</span>}</td>
                    <td className="py-2 text-right tabular-nums">{w.upcoming}</td>
                    <td className="py-2 text-right tabular-nums">{w.completed}</td>
                    <td className="py-2 text-right tabular-nums">{w.total}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-3 text-xs text-slate-500">
            Rotation: next new booking starts at <strong>{d.rotation.nextInterviewerName ?? '—'}</strong>
            {d.rotation.lastAssignedName && <> · last assigned {d.rotation.lastAssignedName}</>} · {d.rotation.version} assignments so far.
          </p>
        </Panel>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title="Applications per day · last 30 days"><DailyColumns data={d.analytics.dailyApplications} label="Applications per day" /></Panel>
        <Panel title="Interview bookings per day · last 30 days"><DailyColumns data={d.analytics.dailyBookings} label="Bookings per day" /></Panel>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title="Applications by internship domain">
          <BarList items={d.analytics.applicationsByDomain} note="Candidates may select several domains, so these counts add up to more than the number of applications." />
        </Panel>
        <Panel title="Applications by AI field">
          <BarList items={d.analytics.applicationsByField} note="Multi-selection: one application can count in several fields." />
        </Panel>
      </div>

      <div className="grid gap-6 md:grid-cols-2 xl:grid-cols-4">
        <Panel title="Interview completion">
          <dl className="space-y-2 text-sm">
            {[
              ['Interviews already held or due', d.analytics.completion.pastInterviews],
              ['Completed (present)', d.analytics.completion.completed],
              ['Absent', d.analytics.completion.absent],
              ['Awaiting evaluation', d.analytics.completion.awaitingEvaluation],
            ].map(([k, v]) => (
              <div key={k as string} className="flex justify-between"><dt className="text-slate-600">{k}</dt><dd className="font-semibold tabular-nums">{v}</dd></div>
            ))}
          </dl>
          <p className="mt-3 text-sm text-slate-600">
            Completion rate:{' '}
            <strong>{d.analytics.completion.pastInterviews ? Math.round(((d.analytics.completion.completed + d.analytics.completion.absent) / d.analytics.completion.pastInterviews) * 100) : 0}%</strong>
          </p>
        </Panel>
        <Panel title="Selection decisions"><BarList items={d.analytics.selection} /></Panel>
        <Panel title="Morning vs afternoon"><BarList items={d.analytics.morningVsAfternoon} /></Panel>
        <Panel title="Online vs offline"><BarList items={d.analytics.onlineVsOffline} /></Panel>
      </div>
    </div>
  );
}
