import { useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ArchiveRestore, Archive, ArrowLeft, Download, Eye, Loader2, Pencil, Search } from 'lucide-react';
import { AI_FIELDS, APPLICATION_STATUSES, INTERNSHIP_DOMAINS, OTHER_FIELD_SLUG, type AdminApplicationDetail, type ReassignOption } from '@dv/shared';
import { Badge, DataTable, EmptyState, ErrorBox, Field, PageHeader, Pagination, Skeleton, inputCls, istDateTime, primaryBtn, secondaryBtn } from '../../components/ui';
import { Dialog } from '../../components/Dialog';
import { MultiSelect } from '../../components/MultiSelect';
import { useToast } from '../../components/Toast';
import { api, ApiError } from '../../services/api';
import { downloadFile, useAdminApplication, useAdminApplications, useAdminMutation } from '../../services/adminApi';
import { fetchResumeObjectUrl } from '../../services/staffApi';
import { formatLongDate } from '../../utils/dates';
import { formatBytes } from '../../features/apply/ResumeField';

const statusLabel = (s: string) => s.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());

export function ApplicationsPage() {
  const [params, setParams] = useSearchParams();
  const get = (k: string) => params.get(k) ?? '';
  const query = {
    q: get('q') || undefined,
    type: get('type') || undefined,
    domain: get('domain') || undefined,
    field: get('field') || undefined,
    status: get('status') || undefined,
    from: get('from') || undefined,
    to: get('to') || undefined,
    archived: get('archived') || 'active',
    page: Number(get('page') || 1),
    pageSize: 25,
  };
  const list = useAdminApplications(query);
  const set = (k: string, v: string) => {
    const next = new URLSearchParams(params);
    if (v) next.set(k, v);
    else next.delete(k);
    if (k !== 'page') next.delete('page');
    setParams(next, { replace: true });
  };

  return (
    <div>
      <PageHeader title="Applications" subtitle="Search, filter and manage every application." />
      <div className="mb-4 grid gap-3 rounded-2xl border border-slate-200 bg-white p-4 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-8">
        <div className="relative sm:col-span-2">
          <label htmlFor="a-q" className="sr-only">Search</label>
          <Search className="pointer-events-none absolute left-3 top-3 size-4 text-slate-400" aria-hidden />
          <input id="a-q" defaultValue={get('q')} onChange={(e) => set('q', e.target.value)} placeholder="Name, email, phone or ID" className={`${inputCls()} pl-9`} />
        </div>
        <select aria-label="Application type" value={get('type')} onChange={(e) => set('type', e.target.value)} className={inputCls()}>
          <option value="">All types</option><option value="internship_domain">Internship domain</option><option value="ai_in_my_field">AI in my field</option>
        </select>
        <select aria-label="Domain" value={get('domain')} onChange={(e) => set('domain', e.target.value)} className={inputCls()}>
          <option value="">All domains</option>{INTERNSHIP_DOMAINS.map((d) => <option key={d.slug} value={d.slug}>{d.name}</option>)}
        </select>
        <select aria-label="AI field" value={get('field')} onChange={(e) => set('field', e.target.value)} className={inputCls()}>
          <option value="">All fields</option>{AI_FIELDS.map((f) => <option key={f.slug} value={f.slug}>{f.name}</option>)}
        </select>
        <select aria-label="Status" value={get('status')} onChange={(e) => set('status', e.target.value)} className={inputCls()}>
          <option value="">Any status</option>{APPLICATION_STATUSES.map((s) => <option key={s} value={s}>{statusLabel(s)}</option>)}
        </select>
        <input aria-label="Applied from" type="date" value={get('from')} onChange={(e) => set('from', e.target.value)} className={inputCls()} />
        <input aria-label="Applied to" type="date" value={get('to')} onChange={(e) => set('to', e.target.value)} className={inputCls()} />
        <select aria-label="Archived" value={get('archived') || 'active'} onChange={(e) => set('archived', e.target.value)} className={inputCls()}>
          <option value="active">Active</option><option value="archived">Archived</option><option value="all">All</option>
        </select>
      </div>
      {list.isError && <ErrorBox message="Applications could not be loaded." />}
      {list.isPending && <Skeleton className="h-64" />}
      {list.data && list.data.items.length === 0 && <EmptyState title="No applications found" text="Try changing the filters." />}
      {list.data && list.data.items.length > 0 && (
        <DataTable head={['Application', 'Candidate', 'Phone', 'Type', 'Domains / fields', 'Applied', 'Status', 'Interview', 'Interviewer', '']}>
          {list.data.items.map((a) => (
            <tr key={a.id} className="hover:bg-slate-50">
              <td className="whitespace-nowrap px-4 py-3 font-mono text-xs">{a.applicationId}</td>
              <td className="px-4 py-3"><p className="font-semibold text-slate-800">{a.fullName}</p><p className="text-xs text-slate-500">{a.email}</p></td>
              <td className="whitespace-nowrap px-4 py-3">{a.phone}</td>
              <td className="px-4 py-3">{a.applicationType === 'internship_domain' ? 'Domain' : 'AI field'}</td>
              <td className="max-w-56 px-4 py-3">{a.selections.join(', ')}</td>
              <td className="whitespace-nowrap px-4 py-3">{istDateTime(a.createdAt)}</td>
              <td className="px-4 py-3"><Badge value={a.isActive ? a.status : 'inactive'} label={statusLabel(a.status)} /></td>
              <td className="whitespace-nowrap px-4 py-3">{a.booking ? <>{formatLongDate(a.booking.interviewDate).split(',').slice(0, 2).join(',')}<br /><span className="text-xs text-slate-500">{a.booking.timeLabel} · {statusLabel(a.booking.status)}</span></> : '—'}</td>
              <td className="px-4 py-3">{a.interviewerName ?? '—'}</td>
              <td className="px-4 py-3 text-right"><Link className="font-semibold text-brand-blue" to={`/admin/applications/${a.applicationId}`}>View</Link></td>
            </tr>
          ))}
        </DataTable>
      )}
      {list.data && <Pagination page={list.data.page} pageSize={list.data.pageSize} total={list.data.total} onPage={(n) => set('page', String(n))} noun="applications" />}
    </div>
  );
}

function EditApplicationDialog({ app, open, onClose }: { app: AdminApplicationDetail; open: boolean; onClose: () => void }) {
  const toast = useToast();
  const [form, setForm] = useState({
    fullName: app.fullName,
    email: app.email,
    phone: app.phone,
    additionalInformation: app.additionalInformation ?? '',
    selections: app.selectionSlugs,
    customField: app.customField ?? '',
  });
  const [error, setError] = useState<string | null>(null);
  const [needsReassign, setNeedsReassign] = useState(false);
  const [options, setOptions] = useState<ReassignOption[] | null>(null);
  const [reassignTo, setReassignTo] = useState('');
  const isDomain = app.applicationType === 'internship_domain';
  const mutation = useAdminMutation((body: Record<string, unknown>) => api.patch(`/admin/applications/${app.applicationId}`, body));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const body: Record<string, unknown> = {
      fullName: form.fullName,
      email: form.email,
      phone: form.phone,
      additionalInformation: form.additionalInformation.trim() || null,
      ...(isDomain ? { domainSlugs: form.selections } : { fieldSlugs: form.selections, customField: form.selections.includes(OTHER_FIELD_SLUG) ? form.customField : null }),
      ...(reassignTo ? { reassignInterviewerId: reassignTo } : {}),
    };
    try {
      await mutation.mutateAsync(body);
      toast('Application updated.');
      onClose();
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'The application could not be saved.';
      setError(err instanceof ApiError && err.fields ? Object.values(err.fields).join(' ') || msg : msg);
      if (err instanceof ApiError && err.status === 409 && /not eligible/.test(err.message) && app.booking) {
        setNeedsReassign(true);
        const res = await api.get<{ items: ReassignOption[] }>(`/admin/bookings/${app.booking.bookingId}/reassign-options`).catch(() => ({ items: [] }));
        setOptions(res.items);
      }
    }
  };

  const optionsForSelect = isDomain ? INTERNSHIP_DOMAINS.map((d) => ({ value: d.slug, label: d.name })) : AI_FIELDS.map((f) => ({ value: f.slug, label: f.name }));
  return (
    <Dialog open={open} onClose={onClose} title="Edit application">
      <form onSubmit={submit} noValidate className="grid gap-4 md:grid-cols-2">
        <Field id="e-name" label="Full name" required><input id="e-name" className={inputCls()} value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} /></Field>
        <Field id="e-email" label="Email" required><input id="e-email" type="email" className={inputCls()} value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></Field>
        <Field id="e-phone" label="Phone (E.164 or Indian number)" required><input id="e-phone" className={inputCls()} value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></Field>
        <div className="md:col-span-2">
          <p className="mb-1.5 text-sm font-semibold text-slate-700">{isDomain ? 'Internship domains' : 'Fields'}</p>
          <MultiSelect id="e-sel" label={isDomain ? 'Internship domains' : 'Fields'} placeholder="Select" options={optionsForSelect} value={form.selections} onChange={(v) => setForm({ ...form, selections: v })} />
          {isDomain && app.booking && <p className="mt-1 text-xs text-slate-500">Changing domains re-checks that the assigned interviewer is eligible for every selected domain.</p>}
        </div>
        {!isDomain && form.selections.includes(OTHER_FIELD_SLUG) && (
          <Field id="e-custom" label="Specified field" required><input id="e-custom" className={inputCls()} value={form.customField} onChange={(e) => setForm({ ...form, customField: e.target.value })} /></Field>
        )}
        <div className="md:col-span-2">
          <Field id="e-info" label="Additional information"><textarea id="e-info" rows={3} className={inputCls()} value={form.additionalInformation} onChange={(e) => setForm({ ...form, additionalInformation: e.target.value })} /></Field>
        </div>
        {needsReassign && options && (
          <div className="md:col-span-2">
            <Field id="e-reassign" label="Reassign the upcoming interview to" required hint="Only interviewers eligible for the new domains can take it.">
              <select id="e-reassign" className={inputCls()} value={reassignTo} onChange={(e) => setReassignTo(e.target.value)}>
                <option value="">Choose an interviewer</option>
                {options.filter((o) => o.reason !== 'Currently assigned').map((o) => (
                  <option key={o.interviewerId} value={o.interviewerId} disabled={o.reason === 'Inactive' || o.reason === 'Already has an interview in this slot'}>
                    {o.name}{o.reason && o.reason !== 'Not eligible for the selected domains' ? ` — ${o.reason}` : ''}
                  </option>
                ))}
              </select>
            </Field>
          </div>
        )}
        {error && <div className="md:col-span-2"><ErrorBox message={error} /></div>}
        <div className="flex justify-end gap-2 md:col-span-2">
          <button type="button" className={secondaryBtn} onClick={onClose}>Cancel</button>
          <button type="submit" className={primaryBtn} disabled={mutation.isPending}>{mutation.isPending && <Loader2 className="size-4 animate-spin" aria-hidden />} Save changes</button>
        </div>
      </form>
    </Dialog>
  );
}

export function ApplicationDetailPage() {
  const { id = '' } = useParams();
  const q = useAdminApplication(id);
  const toast = useToast();
  const navigate = useNavigate();
  const [editing, setEditing] = useState(false);
  const [confirmArchive, setConfirmArchive] = useState(false);
  const [preview, setPreview] = useState<string | null>(null);
  const archive = useAdminMutation((action: 'archive' | 'recover') => api.post(`/admin/applications/${id}/${action}`));

  if (q.isPending) return <Skeleton className="h-96" />;
  if (q.isError || !q.data) return <ErrorBox message="Application not found." />;
  const a = q.data;

  const doArchive = async (action: 'archive' | 'recover') => {
    try {
      await archive.mutateAsync(action);
      toast(action === 'archive' ? 'Application archived. Candidate links were revoked.' : 'Application recovered.');
      setConfirmArchive(false);
    } catch (err) {
      toast(err instanceof ApiError ? err.message : 'The action failed.', 'error');
    }
  };

  return (
    <div className="space-y-5">
      <button type="button" onClick={() => navigate(-1)} className="inline-flex items-center gap-1 text-sm font-medium text-brand-blue"><ArrowLeft className="size-4" aria-hidden /> Back</button>
      <PageHeader
        title={a.fullName}
        subtitle={`${a.applicationId} · applied ${istDateTime(a.createdAt)}`}
        actions={
          <div className="flex flex-wrap gap-2">
            <Badge value={a.isActive ? a.status : 'inactive'} label={statusLabel(a.status)} />
            {a.isActive && <button type="button" className={secondaryBtn} onClick={() => setEditing(true)}><Pencil className="size-4" aria-hidden /> Edit</button>}
            {a.isActive ? (
              <button type="button" className={secondaryBtn} onClick={() => setConfirmArchive(true)}><Archive className="size-4" aria-hidden /> Archive</button>
            ) : (
              <button type="button" className={secondaryBtn} onClick={() => doArchive('recover')}><ArchiveRestore className="size-4" aria-hidden /> Recover</button>
            )}
          </div>
        }
      />
      <div className="grid gap-5 lg:grid-cols-2">
        <section className="rounded-2xl border border-slate-200 bg-white p-5 text-sm">
          <h2 className="mb-3 font-bold text-brand-navy">Candidate</h2>
          <dl className="grid grid-cols-[9rem_1fr] gap-y-2">
            <dt className="text-slate-500">Email</dt><dd>{a.email}</dd>
            <dt className="text-slate-500">Phone</dt><dd>{a.phone}</dd>
            <dt className="text-slate-500">Type</dt><dd>{a.applicationType === 'internship_domain' ? 'Internship domain' : 'AI in my field'}</dd>
            <dt className="text-slate-500">Selections</dt><dd>{a.selections.join(', ')}</dd>
            <dt className="text-slate-500">Additional info</dt><dd className="whitespace-pre-wrap">{a.additionalInformation ?? '—'}</dd>
          </dl>
          <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-4">
            <span className="flex-1 text-slate-600">{a.resumeFilename} · {formatBytes(a.resumeSize)}</span>
            <button type="button" className={secondaryBtn} onClick={async () => setPreview(await fetchResumeObjectUrl(`/admin/applications/${a.applicationId}/resume`))}><Eye className="size-4" aria-hidden /> Preview</button>
            <button type="button" className={secondaryBtn} onClick={() => downloadFile(`/admin/applications/${a.applicationId}/resume?download=1`, a.resumeFilename).catch((e: Error) => toast(e.message, 'error'))}><Download className="size-4" aria-hidden /> Download</button>
          </div>
        </section>
        <section className="rounded-2xl border border-slate-200 bg-white p-5 text-sm">
          <h2 className="mb-3 font-bold text-brand-navy">Interview</h2>
          {a.booking ? (
            <>
              <p className="font-medium">{formatLongDate(a.booking.interviewDate)} · {a.booking.timeLabel} IST · <span className="capitalize">{a.booking.interviewMode}</span></p>
              <p className="mt-1 text-slate-600">Interviewer: {a.interviewerName ?? '—'} · Status: {statusLabel(a.booking.status)}</p>
              <Link to={`/admin/bookings/${a.booking.bookingId}`} className={`${secondaryBtn} mt-3`}>Manage booking {a.booking.bookingId}</Link>
            </>
          ) : <p className="text-slate-500">No interview booked.</p>}
          {a.evaluation && (
            <div className="mt-4 border-t border-slate-100 pt-4">
              <h3 className="font-semibold text-slate-700">Evaluation (internal)</h3>
              <p className="mt-1">{a.evaluation.attendance === 'present' ? `Marks ${a.evaluation.marks}/100` : 'Absent'} · <Badge value={a.evaluation.selectionStatus} /> · by {a.evaluation.evaluatorName ?? '—'}</p>
              {a.evaluation.feedback && <p className="mt-2 whitespace-pre-wrap text-slate-600">{a.evaluation.feedback}</p>}
            </div>
          )}
          {a.bookingHistory.length > 1 && (
            <div className="mt-4 border-t border-slate-100 pt-4">
              <h3 className="font-semibold text-slate-700">All bookings</h3>
              <ul className="mt-1 space-y-1 text-slate-600">{a.bookingHistory.map((b) => <li key={b.bookingId}>{b.bookingId}: {b.interviewDate} {b.timeLabel} · {statusLabel(b.status)}{b.cancellationReason ? ` (${b.cancellationReason})` : ''}</li>)}</ul>
            </div>
          )}
        </section>
      </div>
      <section className="rounded-2xl border border-slate-200 bg-white p-5 text-sm">
        <h2 className="mb-3 font-bold text-brand-navy">Emails</h2>
        {a.emails.length === 0 ? <p className="text-slate-500">No emails.</p> : (
          <ul className="space-y-1">{a.emails.map((e) => <li key={e.id} className="flex flex-wrap gap-2"><span className="w-56">{statusLabel(e.emailType)}</span><Badge value={e.status === 'sent' ? 'completed' : e.status === 'failed' ? 'rejected' : 'pending'} label={statusLabel(e.status)} /><span className="text-slate-500">{istDateTime(e.createdAt)} · {e.attempts} attempt(s)</span></li>)}</ul>
        )}
        <Link to="/admin/email-logs" className="mt-2 inline-block text-brand-blue">Open email logs</Link>
      </section>
      {preview && <iframe title="Resume preview" src={preview} className="h-[70vh] w-full rounded-xl border border-slate-200" />}
      {editing && <EditApplicationDialog app={a} open onClose={() => setEditing(false)} />}
      <Dialog open={confirmArchive} onClose={() => setConfirmArchive(false)} title="Archive application?" size="md">
        <p className="text-sm text-slate-600">The application will be hidden from active lists, the candidate's links will stop working and the email and phone number become free for a new application. You can recover it later. Applications with an upcoming interview must have it cancelled first.</p>
        <div className="mt-6 flex justify-end gap-2">
          <button type="button" className={secondaryBtn} onClick={() => setConfirmArchive(false)}>Cancel</button>
          <button type="button" className={primaryBtn} onClick={() => doArchive('archive')} disabled={archive.isPending}>Archive</button>
        </div>
      </Dialog>
    </div>
  );
}
