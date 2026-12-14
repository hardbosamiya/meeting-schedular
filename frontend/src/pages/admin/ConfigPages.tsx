import { useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, CheckCircle2, Loader2, Plus, Trash2, TriangleAlert } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { CANDIDATE_EMAIL_NOTE_TYPES, type AdminSettings, type EligibilityChangeReport, type EligibilityMatrix, type UpdateSettingsInput } from '@dv/shared';
import { ErrorBox, Field, PageHeader, Skeleton, inputCls, primaryBtn, secondaryBtn } from '../../components/ui';
import { Dialog } from '../../components/Dialog';
import { useToast } from '../../components/Toast';
import { api, ApiError } from '../../services/api';
import { runRetention, saveEligibility, saveSettings, useAdminSettings, useEligibility } from '../../services/adminApi';

type Row = EligibilityMatrix['domains'][number];

function RotationOrder({ matrix }: { matrix: EligibilityMatrix }) {
  const [order, setOrder] = useState(matrix.interviewers);
  const [saving, setSaving] = useState(false);
  const toast = useToast();
  const qc = useQueryClient();
  useEffect(() => setOrder(matrix.interviewers), [matrix]);
  const move = (i: number, dir: -1 | 1) => {
    const next = [...order];
    [next[i], next[i + dir]] = [next[i + dir]!, next[i]!];
    setOrder(next);
  };
  const dirty = order.some((o, i) => o.id !== matrix.interviewers[i]?.id);
  const save = async () => {
    setSaving(true);
    try {
      await api.put('/admin/rotation', { order: order.map((o) => o.id) });
      toast('Rotation order saved. The rotation continues from its current position.');
      void qc.invalidateQueries({ queryKey: ['admin'] });
    } catch (err) {
      toast(err instanceof ApiError ? err.message : 'Could not save the order.', 'error');
    } finally {
      setSaving(false);
    }
  };
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5">
      <h2 className="font-bold text-brand-navy">Rotation order</h2>
      <p className="mb-3 text-sm text-slate-600">New bookings are assigned round-robin in this order, skipping interviewers who are inactive, ineligible or busy.</p>
      <ol className="space-y-2">
        {order.map((o, i) => (
          <li key={o.id} className="flex items-center gap-3 rounded-xl border border-slate-200 px-3 py-2 text-sm">
            <span className="w-6 font-semibold text-slate-500">{i + 1}</span>
            <span className="flex-1 font-medium">{o.name}{!o.isActive && <span className="ml-2 text-xs text-slate-400">(inactive)</span>}</span>
            <button type="button" className="rounded p-1 hover:bg-slate-100 disabled:opacity-30" aria-label={`Move ${o.name} up`} disabled={i === 0} onClick={() => move(i, -1)}><ArrowUp className="size-4" aria-hidden /></button>
            <button type="button" className="rounded p-1 hover:bg-slate-100 disabled:opacity-30" aria-label={`Move ${o.name} down`} disabled={i === order.length - 1} onClick={() => move(i, 1)}><ArrowDown className="size-4" aria-hidden /></button>
          </li>
        ))}
      </ol>
      <button type="button" className={`${primaryBtn} mt-3`} disabled={!dirty || saving} onClick={save}>{saving && <Loader2 className="size-4 animate-spin" aria-hidden />} Save order</button>
    </section>
  );
}

export function EligibilityPage() {
  const q = useEligibility();
  const toast = useToast();
  const qc = useQueryClient();
  const [rows, setRows] = useState<Row[]>([]);
  const [report, setReport] = useState<EligibilityChangeReport | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (q.data) setRows(q.data.domains);
  }, [q.data]);
  if (q.isPending) return <Skeleton className="h-96" />;
  if (q.isError || !q.data) return <ErrorBox message="Eligibility could not be loaded." />;
  const m = q.data;
  const toggle = (slug: string, id: string) =>
    setRows((rs) => rs.map((r) => (r.slug !== slug ? r : { ...r, eligibleInterviewerIds: r.eligibleInterviewerIds.includes(id) ? r.eligibleInterviewerIds.filter((x) => x !== id) : [...r.eligibleInterviewerIds, id] })));
  const setRequired = (slug: string, n: number) => setRows((rs) => rs.map((r) => (r.slug === slug ? { ...r, requiredInterviewerCount: n } : r)));
  const changed = rows.filter((r) => {
    const o = m.domains.find((d) => d.slug === r.slug)!;
    return o.requiredInterviewerCount !== r.requiredInterviewerCount || [...o.eligibleInterviewerIds].sort().join() !== [...r.eligibleInterviewerIds].sort().join();
  });
  const payload = (dryRun: boolean) => ({ dryRun, domains: changed.map((r) => ({ slug: r.slug, requiredInterviewerCount: r.requiredInterviewerCount, eligibleInterviewerIds: r.eligibleInterviewerIds })) });

  const review = async () => {
    setBusy(true);
    try {
      setReport(await saveEligibility(payload(true)));
    } catch (err) {
      toast(err instanceof ApiError ? err.message : 'Validation failed.', 'error');
    } finally {
      setBusy(false);
    }
  };
  const confirm = async () => {
    setBusy(true);
    try {
      const r = await saveEligibility(payload(false));
      if (r.saved) {
        toast('Eligibility saved.');
        setReport(null);
        void qc.invalidateQueries({ queryKey: ['admin'] });
      } else setReport(r);
    } catch (err) {
      toast(err instanceof ApiError ? err.message : 'Saving failed.', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader title="Domain Eligibility" subtitle="Tick which interviewers can interview for each domain. A candidate is always assigned an interviewer eligible for every domain they selected." />
      <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th scope="col" className="px-4 py-3 text-left">Domain</th>
              {m.interviewers.map((iv) => <th key={iv.id} scope="col" className="px-3 py-3 text-center">{iv.name}{!iv.isActive && <span className="block normal-case text-slate-400">inactive</span>}</th>)}
              <th scope="col" className="px-3 py-3 text-center">Required</th>
              <th scope="col" className="px-3 py-3 text-left">Booking</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map((r) => {
              const activeCount = r.eligibleInterviewerIds.filter((id) => m.interviewers.find((i) => i.id === id)?.isActive).length;
              const ok = activeCount === r.requiredInterviewerCount;
              return (
                <tr key={r.slug}>
                  <th scope="row" className="px-4 py-3 text-left font-semibold text-slate-800">{r.name}</th>
                  {m.interviewers.map((iv) => (
                    <td key={iv.id} className="px-3 py-3 text-center">
                      <input type="checkbox" className="size-4 accent-brand-navy" aria-label={`${iv.name} interviews for ${r.name}`} checked={r.eligibleInterviewerIds.includes(iv.id)} onChange={() => toggle(r.slug, iv.id)} />
                    </td>
                  ))}
                  <td className="px-3 py-3 text-center">
                    <input type="number" min={1} max={50} aria-label={`Required interviewers for ${r.name}`} className="w-16 rounded-lg border border-slate-300 px-2 py-1 text-center" value={r.requiredInterviewerCount} onChange={(e) => setRequired(r.slug, Math.max(1, Number(e.target.value) || 1))} />
                  </td>
                  <td className="px-3 py-3">
                    {ok ? <span className="inline-flex items-center gap-1 text-emerald-700"><CheckCircle2 className="size-4" aria-hidden /> Open</span>
                      : <span className="inline-flex items-center gap-1 text-amber-700"><TriangleAlert className="size-4" aria-hidden /> Closed ({activeCount}/{r.requiredInterviewerCount})</span>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={primaryBtn} disabled={!changed.length || busy} onClick={review}>{busy && <Loader2 className="size-4 animate-spin" aria-hidden />} Review &amp; save {changed.length ? `(${changed.length} change${changed.length > 1 ? 's' : ''})` : ''}</button>
        {changed.length > 0 && <button type="button" className={secondaryBtn} onClick={() => setRows(m.domains)}>Discard changes</button>}
      </div>
      <RotationOrder matrix={m} />
      <Dialog open={report !== null} onClose={() => setReport(null)} title="Review eligibility changes" size="md">
        {report && (
          <div className="space-y-4 text-sm">
            {report.conflicts.length > 0 && (
              <div className="rounded-xl bg-red-50 p-4 text-red-800">
                <p className="font-semibold">These changes cannot be saved yet</p>
                <ul className="mt-2 list-disc space-y-1 pl-5">
                  {report.conflicts.map((c) => <li key={c.slug + c.interviewerName}>{c.interviewerName} has upcoming {c.domainName} interviews ({c.bookings.join(', ')}). Reassign or reschedule them first.</li>)}
                </ul>
              </div>
            )}
            {report.warnings.length > 0 && (
              <ul className="list-disc space-y-1 rounded-xl bg-amber-50 p-4 pl-8 text-amber-900">{report.warnings.map((w) => <li key={w}>{w}</li>)}</ul>
            )}
            {!report.conflicts.length && !report.warnings.length && <p>No problems found.</p>}
            <div className="flex justify-end gap-2">
              <button type="button" className={secondaryBtn} onClick={() => setReport(null)}>Back</button>
              {!report.conflicts.length && <button type="button" className={primaryBtn} onClick={confirm} disabled={busy}>Save changes</button>}
            </div>
          </div>
        )}
      </Dialog>
    </div>
  );
}

const NOTE_LABELS: Record<(typeof CANDIDATE_EMAIL_NOTE_TYPES)[number], string> = {
  application_acknowledgment: 'Application acknowledgment',
  booking_confirmation: 'Interview booking confirmation',
  meeting_link: 'Online meeting link',
  reschedule_confirmation: 'Rescheduling confirmation',
  cancellation: 'Cancellation',
  booking_recovery: 'Secure link recovery',
};

export function SettingsPage() {
  const q = useAdminSettings();
  const toast = useToast();
  const qc = useQueryClient();
  const [s, setS] = useState<AdminSettings | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [retention, setRetention] = useState<{ applications: number; cutoff: string } | null>(null);
  useEffect(() => {
    if (q.data) setS(q.data);
  }, [q.data]);
  if (q.isPending || !s) return <Skeleton className="h-96" />;
  if (q.isError) return <ErrorBox message="Settings could not be loaded." />;

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      const body: UpdateSettingsInput = {
        companyName: s.companyName,
        companyEmail: s.companyEmail ?? '',
        companyPhone: s.companyPhone,
        officeAddress: s.officeAddress,
        officeMapUrl: s.officeMapUrl ?? '',
        about: s.about,
        faqs: s.faqs.filter((f) => f.question.trim() && f.answer.trim()),
        privacyPolicy: s.privacyPolicy,
        termsAndConditions: s.termsAndConditions,
        dataRetentionMonths: s.dataRetentionMonths,
        emailNotes: Object.fromEntries(Object.entries(s.emailNotes).filter(([, v]) => v?.trim())),
      };
      setS(await saveSettings(body));
      toast('Settings saved. The website shows the changes straight away.');
      void qc.invalidateQueries({ queryKey: ['public'] });
    } catch (err) {
      setError(err instanceof ApiError ? (err.fields ? Object.entries(err.fields).map(([k, v]) => `${k}: ${v}`).join(' · ') : err.message) : 'Saving failed.');
    } finally {
      setSaving(false);
    }
  };

  const section = 'rounded-2xl border border-slate-200 bg-white p-5 space-y-4';
  return (
    <div className="space-y-6">
      <PageHeader title="Website Settings" subtitle={s.updatedAt ? `Last saved ${new Date(s.updatedAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST` : undefined}
        actions={<button type="button" className={primaryBtn} onClick={save} disabled={saving}>{saving && <Loader2 className="size-4 animate-spin" aria-hidden />} Save all settings</button>} />
      {error && <ErrorBox message={error} />}
      <section className={section}>
        <h2 className="font-bold text-brand-navy">Company and office</h2>
        <div className="grid gap-4 md:grid-cols-3">
          <Field id="s-name" label="Company name" required><input id="s-name" className={inputCls()} value={s.companyName} onChange={(e) => setS({ ...s, companyName: e.target.value })} /></Field>
          <Field id="s-email" label="Company email"><input id="s-email" type="email" className={inputCls()} value={s.companyEmail ?? ''} onChange={(e) => setS({ ...s, companyEmail: e.target.value })} /></Field>
          <Field id="s-phone" label="Contact number"><input id="s-phone" className={inputCls()} value={s.companyPhone ?? ''} onChange={(e) => setS({ ...s, companyPhone: e.target.value })} /></Field>
        </div>
        <Field id="s-office" label="Office address (used for offline interviews)" hint="Leave empty to disable offline interviews."><textarea id="s-office" rows={2} className={inputCls()} value={s.officeAddress ?? ''} onChange={(e) => setS({ ...s, officeAddress: e.target.value })} /></Field>
        <Field id="s-map" label="Google Maps link (https)"><input id="s-map" className={inputCls()} value={s.officeMapUrl ?? ''} onChange={(e) => setS({ ...s, officeMapUrl: e.target.value })} /></Field>
      </section>
      <section className={section}>
        <h2 className="font-bold text-brand-navy">About section</h2>
        <Field id="s-ah" label="Heading"><input id="s-ah" className={inputCls()} value={s.about.heading} onChange={(e) => setS({ ...s, about: { ...s.about, heading: e.target.value } })} /></Field>
        <Field id="s-ab" label="Text"><textarea id="s-ab" rows={5} className={inputCls()} value={s.about.body} onChange={(e) => setS({ ...s, about: { ...s.about, body: e.target.value, isPlaceholder: false } })} /></Field>
      </section>
      <section className={section}>
        <div className="flex items-center justify-between"><h2 className="font-bold text-brand-navy">FAQ</h2>
          <button type="button" className={secondaryBtn} onClick={() => setS({ ...s, faqs: [...s.faqs, { question: '', answer: '' }] })}><Plus className="size-4" aria-hidden /> Add question</button></div>
        {s.faqs.map((f, i) => (
          <div key={i} className="grid gap-2 rounded-xl border border-slate-200 p-3 md:grid-cols-[1fr_2fr_auto]">
            <input aria-label={`Question ${i + 1}`} className={inputCls()} value={f.question} placeholder="Question" onChange={(e) => setS({ ...s, faqs: s.faqs.map((x, j) => (j === i ? { ...x, question: e.target.value } : x)) })} />
            <textarea aria-label={`Answer ${i + 1}`} rows={2} className={inputCls()} value={f.answer} placeholder="Answer" onChange={(e) => setS({ ...s, faqs: s.faqs.map((x, j) => (j === i ? { ...x, answer: e.target.value } : x)) })} />
            <button type="button" className="self-start rounded-lg p-2 text-slate-500 hover:bg-red-50 hover:text-red-600" aria-label={`Remove question ${i + 1}`} onClick={() => setS({ ...s, faqs: s.faqs.filter((_, j) => j !== i) })}><Trash2 className="size-4" aria-hidden /></button>
          </div>
        ))}
      </section>
      <section className={section}>
        <h2 className="font-bold text-brand-navy">Email templates</h2>
        <p className="text-sm text-slate-600">Optional extra paragraph added to each candidate email (e.g. what to bring). The rest of each email is generated automatically.</p>
        <div className="grid gap-4 md:grid-cols-2">
          {CANDIDATE_EMAIL_NOTE_TYPES.map((t) => (
            <Field key={t} id={`n-${t}`} label={NOTE_LABELS[t]}><textarea id={`n-${t}`} rows={2} maxLength={1000} className={inputCls()} value={s.emailNotes[t] ?? ''} onChange={(e) => setS({ ...s, emailNotes: { ...s.emailNotes, [t]: e.target.value } })} /></Field>
          ))}
        </div>
      </section>
      <section className={section}>
        <h2 className="font-bold text-brand-navy">Privacy policy and terms</h2>
        <Field id="s-pp" label="Privacy policy"><textarea id="s-pp" rows={8} className={`${inputCls()} font-mono text-xs`} value={s.privacyPolicy} onChange={(e) => setS({ ...s, privacyPolicy: e.target.value })} /></Field>
        <Field id="s-tc" label="Terms and conditions"><textarea id="s-tc" rows={6} className={`${inputCls()} font-mono text-xs`} value={s.termsAndConditions} onChange={(e) => setS({ ...s, termsAndConditions: e.target.value })} /></Field>
      </section>
      <section className={section}>
        <h2 className="font-bold text-brand-navy">Data retention</h2>
        <Field id="s-ret" label="Keep personal data of finished applications for (months)" hint="Archived, cancelled, closed and completed applications older than this can be anonymised and their resumes deleted.">
          <input id="s-ret" type="number" min={1} max={120} className={`${inputCls()} w-32`} value={s.dataRetentionMonths} onChange={(e) => setS({ ...s, dataRetentionMonths: Math.max(1, Number(e.target.value) || 1) })} />
        </Field>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className={secondaryBtn} onClick={async () => setRetention(await runRetention(true))}>Check what would be deleted</button>
          {retention && <span className="text-sm text-slate-700">{retention.applications} application(s) last changed before {new Date(retention.cutoff).toLocaleDateString('en-IN')}.</span>}
          {retention && retention.applications > 0 && (
            <button type="button" className={`${primaryBtn} bg-red-600 hover:bg-red-700`} onClick={async () => {
              const r = await runRetention(false);
              toast(`${r.applications} application(s) anonymised and ${r.resumesDeleted} resume(s) deleted.`);
              setRetention(null);
            }}>Delete permanently</button>
          )}
        </div>
      </section>
    </div>
  );
}
