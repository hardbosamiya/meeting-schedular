import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Download, Loader2, RotateCw } from 'lucide-react';
import { EMAIL_TYPES, INTERNSHIP_DOMAINS, AI_FIELDS, REPORT_TYPES, SELECTION_STATUSES, type SelectionStatus } from '@dv/shared';
import { Badge, DataTable, EmptyState, ErrorBox, Field, PageHeader, Pagination, Skeleton, inputCls, istDateTime, primaryBtn, secondaryBtn } from '../../components/ui';
import { useToast } from '../../components/Toast';
import { api, ApiError } from '../../services/api';
import { downloadFile, updateSelection, useAuditLogs, useEmailLogs, useEvaluations } from '../../services/adminApi';
import { useInterviewerAccounts } from '../../services/staffApi';
import { useQuery, useQueryClient } from '@tanstack/react-query';

const label = (s: string) => s.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());

function useParamState() {
  const [params, setParams] = useSearchParams();
  const get = (k: string) => params.get(k) ?? '';
  const set = (k: string, v: string) => {
    const next = new URLSearchParams(params);
    if (v) next.set(k, v);
    else next.delete(k);
    if (k !== 'page') next.delete('page');
    setParams(next, { replace: true });
  };
  return { get, set };
}

export function EvaluationsPage({ fixedStatus }: { fixedStatus?: SelectionStatus }) {
  const { get, set } = useParamState();
  const interviewers = useInterviewerAccounts();
  const toast = useToast();
  const qc = useQueryClient();
  const query = {
    selectionStatus: fixedStatus ?? (get('selectionStatus') || undefined),
    attendance: get('attendance') || undefined,
    interviewerId: get('interviewerId') || undefined,
    domain: get('domain') || undefined,
    q: get('q') || undefined,
    page: Number(get('page') || 1),
    pageSize: 25,
  };
  const list = useEvaluations(query);
  const change = async (bookingId: string, status: SelectionStatus) => {
    try {
      await updateSelection(bookingId, status);
      toast('Selection decision updated. Candidates are not notified.');
      void qc.invalidateQueries({ queryKey: ['admin'] });
    } catch (err) {
      toast(err instanceof ApiError ? err.message : 'Update failed.', 'error');
    }
  };
  return (
    <div>
      <PageHeader title={fixedStatus === 'selected' ? 'Selected Candidates' : 'Evaluations'} subtitle="Internal and confidential. Decisions are never emailed or shown to candidates." />
      <div className="mb-4 grid gap-3 rounded-2xl border border-slate-200 bg-white p-4 sm:grid-cols-2 lg:grid-cols-5">
        <input aria-label="Search" defaultValue={get('q')} onChange={(e) => set('q', e.target.value)} placeholder="Name, email or ID" className={inputCls()} />
        {!fixedStatus && (
          <select aria-label="Selection status" value={get('selectionStatus')} onChange={(e) => set('selectionStatus', e.target.value)} className={inputCls()}>
            <option value="">Any decision</option>{SELECTION_STATUSES.map((s) => <option key={s} value={s}>{label(s)}</option>)}
          </select>
        )}
        <select aria-label="Attendance" value={get('attendance')} onChange={(e) => set('attendance', e.target.value)} className={inputCls()}>
          <option value="">Any attendance</option><option value="present">Present</option><option value="absent">Absent</option>
        </select>
        <select aria-label="Interviewer" value={get('interviewerId')} onChange={(e) => set('interviewerId', e.target.value)} className={inputCls()}>
          <option value="">All interviewers</option>{interviewers.data?.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
        </select>
        <select aria-label="Domain" value={get('domain')} onChange={(e) => set('domain', e.target.value)} className={inputCls()}>
          <option value="">All domains</option>{INTERNSHIP_DOMAINS.map((d) => <option key={d.slug} value={d.slug}>{d.name}</option>)}<option value="ai-in-my-field">AI in my field</option>
        </select>
      </div>
      {list.isPending && <Skeleton className="h-64" />}
      {list.isError && <ErrorBox message="Evaluations could not be loaded." />}
      {list.data && list.data.items.length === 0 && <EmptyState title="No evaluations found" />}
      {list.data && list.data.items.length > 0 && (
        <DataTable head={['Candidate', 'Domains / fields', 'Interview', 'Interviewer', 'Attendance', 'Marks', 'Feedback', 'Decision']}>
          {list.data.items.map((e) => (
            <tr key={e.bookingId} className="align-top">
              <td className="px-4 py-3"><Link to={`/admin/bookings/${e.bookingId}`} className="font-semibold text-brand-blue">{e.candidateName}</Link><p className="text-xs text-slate-500">{e.applicationId} · {e.email}</p></td>
              <td className="max-w-48 px-4 py-3">{e.selections.join(', ')}</td>
              <td className="whitespace-nowrap px-4 py-3">{e.interviewDate}</td>
              <td className="px-4 py-3">{e.interviewerName}</td>
              <td className="px-4 py-3">{label(e.attendance)}</td>
              <td className="px-4 py-3 tabular-nums">{e.marks ?? '—'}</td>
              <td className="max-w-72 px-4 py-3 text-slate-600"><p className="line-clamp-3" title={e.feedback ?? ''}>{e.feedback ?? '—'}</p></td>
              <td className="px-4 py-3">
                <select aria-label={`Decision for ${e.candidateName}`} value={e.selectionStatus} onChange={(ev) => change(e.bookingId, ev.target.value as SelectionStatus)} className="rounded-lg border border-slate-300 px-2 py-1">
                  {SELECTION_STATUSES.map((s) => <option key={s} value={s} disabled={e.attendance === 'absent' && (s === 'selected' || s === 'on_hold')}>{label(s)}</option>)}
                </select>
              </td>
            </tr>
          ))}
        </DataTable>
      )}
      {list.data && <Pagination page={list.data.page} pageSize={list.data.pageSize} total={list.data.total} onPage={(n) => set('page', String(n))} noun="evaluations" />}
    </div>
  );
}

interface EmailStatus {
  configured: boolean;
  host: string;
  port: number;
  security: string;
  fromName: string;
  fromAddress: string | null;
  smtpUser: string | null;
  appPasswordSet: boolean;
}

/** Delivery configuration (no secrets), connection check, controlled test send and on-demand maintenance. */
function EmailDeliveryPanel() {
  const toast = useToast();
  const qc = useQueryClient();
  const status = useQuery({ queryKey: ['admin', 'email-status'], queryFn: () => api.get<EmailStatus>('/admin/email/status') });
  const [busy, setBusy] = useState<string | null>(null);
  const run = async (key: string, fn: () => Promise<void>) => {
    setBusy(key);
    try {
      await fn();
    } catch (err) {
      toast(err instanceof ApiError ? err.message : 'The action failed.', 'error');
    } finally {
      setBusy(null);
      void qc.invalidateQueries({ queryKey: ['admin', 'email-logs'] });
    }
  };
  const s = status.data;
  return (
    <section className="mb-6 rounded-2xl border border-slate-200 bg-white p-5">
      <h2 className="font-bold text-brand-navy">Email delivery</h2>
      {s && (
        <dl className="mt-3 grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2 lg:grid-cols-4">
          <div><dt className="text-slate-500">Status</dt><dd className={s.configured ? 'font-semibold text-emerald-700' : 'font-semibold text-red-700'}>{s.configured ? 'Configured' : 'Not configured'}</dd></div>
          <div><dt className="text-slate-500">Server</dt><dd>{s.host}:{s.port} · {s.security}</dd></div>
          <div><dt className="text-slate-500">Sender</dt><dd>{s.fromName} &lt;{s.fromAddress ?? '—'}&gt;</dd></div>
          <div><dt className="text-slate-500">Gmail account</dt><dd>{s.smtpUser ?? '—'} · App Password {s.appPasswordSet ? 'set' : 'missing'}</dd></div>
        </dl>
      )}
      <div className="mt-4 flex flex-wrap gap-2">
        <button type="button" className={secondaryBtn} disabled={busy !== null} onClick={() => run('verify', async () => {
          const r = await api.post<{ ok: boolean; reason: string | null }>('/admin/email/verify');
          toast(r.ok ? 'Gmail accepted the login. No email was sent.' : `Connection failed: ${r.reason}`, r.ok ? 'success' : 'error');
        })}>{busy === 'verify' && <Loader2 className="size-4 animate-spin" aria-hidden />} Check connection</button>
        <button type="button" className={secondaryBtn} disabled={busy !== null} onClick={() => run('test', async () => {
          const r = await api.post<{ status: string; to: string }>('/admin/email/test', {});
          toast(r.status === 'sent' ? `Test email sent to ${r.to}. Check that inbox (and spam).` : 'The test email failed — see the log below.', r.status === 'sent' ? 'success' : 'error');
        })}>{busy === 'test' && <Loader2 className="size-4 animate-spin" aria-hidden />} Send test email to me</button>
        <button type="button" className={secondaryBtn} disabled={busy !== null} onClick={() => run('maint', async () => {
          const r = await api.post<{ emailsRetried: number; emailsSent: number; stoppedForQuota: boolean }>('/admin/maintenance/daily');
          toast(`Retried ${r.emailsRetried} failed email(s), ${r.emailsSent} sent${r.stoppedForQuota ? '; stopped because the Gmail daily limit is reached' : ''}.`);
        })}>{busy === 'maint' && <Loader2 className="size-4 animate-spin" aria-hidden />} Retry all failed now</button>
      </div>
      <p className="mt-3 text-xs text-slate-500">Failed emails are also retried automatically every day at 9:00 AM IST.</p>
    </section>
  );
}

export function EmailLogsPage() {
  const { get, set } = useParamState();
  const toast = useToast();
  const qc = useQueryClient();
  const [retrying, setRetrying] = useState<string | null>(null);
  const list = useEmailLogs({ status: get('status') || undefined, type: get('type') || undefined, q: get('q') || undefined, page: Number(get('page') || 1), pageSize: 25 });
  const retry = async (id: string) => {
    setRetrying(id);
    try {
      const r = await api.post<{ status: string }>(`/admin/email-logs/${id}/retry`);
      toast(r.status === 'sent' ? 'Email sent.' : 'The email failed again. Check the failure reason.', r.status === 'sent' ? 'success' : 'error');
      void qc.invalidateQueries({ queryKey: ['admin', 'email-logs'] });
    } catch (err) {
      toast(err instanceof ApiError ? err.message : 'Retry failed.', 'error');
    } finally {
      setRetrying(null);
    }
  };
  return (
    <div>
      <PageHeader title="Email Logs" subtitle="Every email the system tried to send. Retrying rebuilds the email with current details and a fresh secure link." />
      <EmailDeliveryPanel />
      <div className="mb-4 grid gap-3 rounded-2xl border border-slate-200 bg-white p-4 sm:grid-cols-3">
        <input aria-label="Recipient" defaultValue={get('q')} onChange={(e) => set('q', e.target.value)} placeholder="Recipient email" className={inputCls()} />
        <select aria-label="Status" value={get('status')} onChange={(e) => set('status', e.target.value)} className={inputCls()}>
          <option value="">Any status</option><option value="sent">Sent</option><option value="failed">Failed</option><option value="pending">Pending</option>
        </select>
        <select aria-label="Email type" value={get('type')} onChange={(e) => set('type', e.target.value)} className={inputCls()}>
          <option value="">All types</option>{EMAIL_TYPES.map((t) => <option key={t} value={t}>{label(t)}</option>)}
        </select>
      </div>
      {list.isPending && <Skeleton className="h-64" />}
      {list.isError && <ErrorBox message="Email logs could not be loaded." />}
      {list.data && list.data.items.length === 0 && <EmptyState title="No emails found" />}
      {list.data && list.data.items.length > 0 && (
        <DataTable head={['Created', 'Type', 'Recipient', 'Subject', 'Status', 'Attempts', 'Failure reason', '']}>
          {list.data.items.map((e) => (
            <tr key={e.id}>
              <td className="whitespace-nowrap px-4 py-3">{istDateTime(e.createdAt)}</td>
              <td className="px-4 py-3">{label(e.emailType)}</td>
              <td className="px-4 py-3">{e.recipient}</td>
              <td className="max-w-64 px-4 py-3 text-slate-600">{e.subject}</td>
              <td className="px-4 py-3"><Badge value={e.status === 'sent' ? 'completed' : e.status === 'failed' ? 'rejected' : 'pending'} label={label(e.status)} /></td>
              <td className="px-4 py-3 tabular-nums">{e.attempts}</td>
              <td className="max-w-64 px-4 py-3 text-xs text-red-700">{e.failureReason ?? ''}</td>
              <td className="px-4 py-3">{e.retryable && <button type="button" className={secondaryBtn} disabled={retrying === e.id} onClick={() => retry(e.id)}>{retrying === e.id ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <RotateCw className="size-4" aria-hidden />} Retry</button>}</td>
            </tr>
          ))}
        </DataTable>
      )}
      {list.data && <Pagination page={list.data.page} pageSize={list.data.pageSize} total={list.data.total} onPage={(n) => set('page', String(n))} noun="emails" />}
    </div>
  );
}

const REPORT_LABELS: Record<(typeof REPORT_TYPES)[number], string> = {
  applications: 'All applications (with booking & decision)',
  bookings: 'Interview bookings',
  evaluations: 'Evaluation report',
  selected: 'Selected candidates',
  rejected: 'Rejected candidates',
};

export function ReportsPage() {
  const interviewers = useInterviewerAccounts();
  const toast = useToast();
  const [f, setF] = useState({ type: 'applications' as (typeof REPORT_TYPES)[number], format: 'xlsx', from: '', to: '', domain: '', field: '', interviewerId: '' });
  const [busy, setBusy] = useState(false);
  const download = async () => {
    setBusy(true);
    try {
      const params = new URLSearchParams(Object.entries(f).filter(([, v]) => v) as [string, string][]);
      await downloadFile(`/admin/reports/export?${params.toString()}`, `data-vidwan-${f.type}.${f.format}`);
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="max-w-3xl">
      <PageHeader title="Reports and Exports" subtitle="Download recruitment data as Excel (.xlsx) or CSV. Exports never contain passwords, tokens or other secrets." />
      <div className="grid gap-4 rounded-2xl border border-slate-200 bg-white p-5 sm:grid-cols-2">
        <Field id="r-type" label="Report" required>
          <select id="r-type" className={inputCls()} value={f.type} onChange={(e) => setF({ ...f, type: e.target.value as typeof f.type })}>{REPORT_TYPES.map((t) => <option key={t} value={t}>{REPORT_LABELS[t]}</option>)}</select>
        </Field>
        <Field id="r-format" label="Format" required>
          <select id="r-format" className={inputCls()} value={f.format} onChange={(e) => setF({ ...f, format: e.target.value })}><option value="xlsx">Excel (.xlsx)</option><option value="csv">CSV</option></select>
        </Field>
        <Field id="r-from" label={f.type === 'applications' ? 'Applied from' : 'Interview date from'}><input id="r-from" type="date" className={inputCls()} value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} /></Field>
        <Field id="r-to" label={f.type === 'applications' ? 'Applied to' : 'Interview date to'}><input id="r-to" type="date" className={inputCls()} value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} /></Field>
        <Field id="r-domain" label="Domain">
          <select id="r-domain" className={inputCls()} value={f.domain} onChange={(e) => setF({ ...f, domain: e.target.value, field: '' })}><option value="">All</option>{INTERNSHIP_DOMAINS.map((d) => <option key={d.slug} value={d.slug}>{d.name}</option>)}</select>
        </Field>
        <Field id="r-field" label="AI field">
          <select id="r-field" className={inputCls()} value={f.field} onChange={(e) => setF({ ...f, field: e.target.value, domain: '' })}><option value="">All</option>{AI_FIELDS.map((x) => <option key={x.slug} value={x.slug}>{x.name}</option>)}</select>
        </Field>
        {f.type !== 'applications' && (
          <Field id="r-iv" label="Interviewer">
            <select id="r-iv" className={inputCls()} value={f.interviewerId} onChange={(e) => setF({ ...f, interviewerId: e.target.value })}><option value="">All</option>{interviewers.data?.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}</select>
          </Field>
        )}
        <div className="flex items-end sm:col-span-2">
          <button type="button" className={primaryBtn} onClick={download} disabled={busy}>{busy ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Download className="size-4" aria-hidden />} Download report</button>
        </div>
      </div>
    </div>
  );
}

export function AuditLogsPage() {
  const { get, set } = useParamState();
  const list = useAuditLogs({ action: get('action') || undefined, entityType: get('entityType') || undefined, page: Number(get('page') || 1), pageSize: 50 });
  return (
    <div>
      <PageHeader title="Audit Logs" subtitle="Staff actions, newest first. Confidential content (passwords, marks, feedback text) is never recorded here." />
      <div className="mb-4 grid gap-3 rounded-2xl border border-slate-200 bg-white p-4 sm:grid-cols-2">
        <input aria-label="Action starts with" defaultValue={get('action')} onChange={(e) => set('action', e.target.value)} placeholder="Action (e.g. booking, auth, evaluation)" className={inputCls()} />
        <select aria-label="Entity" value={get('entityType')} onChange={(e) => set('entityType', e.target.value)} className={inputCls()}>
          <option value="">All entities</option>{['application', 'interview_booking', 'user', 'domain', 'rotation', 'settings', 'email_log', 'report'].map((t) => <option key={t} value={t}>{label(t)}</option>)}
        </select>
      </div>
      {list.isPending && <Skeleton className="h-64" />}
      {list.isError && <ErrorBox message="Audit logs could not be loaded." />}
      {list.data && (
        <DataTable head={['When (IST)', 'Who', 'Action', 'Record', 'Details']}>
          {list.data.items.map((a) => (
            <tr key={a.id} className="align-top">
              <td className="whitespace-nowrap px-4 py-3">{istDateTime(a.createdAt)}</td>
              <td className="px-4 py-3">{a.actorName ?? label(a.actorRole)}</td>
              <td className="px-4 py-3 font-mono text-xs">{a.action}</td>
              <td className="px-4 py-3 text-xs">{label(a.entityType)} {a.entityId && <span className="font-mono">{a.entityId}</span>}</td>
              <td className="max-w-md px-4 py-3"><code className="block whitespace-pre-wrap break-all text-xs text-slate-600">{a.summary ? JSON.stringify(a.summary) : ''}</code></td>
            </tr>
          ))}
        </DataTable>
      )}
      {list.data && <Pagination page={list.data.page} pageSize={list.data.pageSize} total={list.data.total} onPage={(n) => set('page', String(n))} noun="entries" />}
    </div>
  );
}

