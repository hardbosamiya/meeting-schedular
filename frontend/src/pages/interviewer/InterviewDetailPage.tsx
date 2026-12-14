import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { ArrowLeft, Copy, Download, ExternalLink, Eye, FileText, Loader2, Mail, MapPin, Pencil, Phone } from 'lucide-react';
import { FEEDBACK_MAX_LENGTH, meetingUrlSchema, type InterviewDetail } from '@dv/shared';
import { Badge, ErrorBox, Field, PageHeader, Skeleton, inputCls, primaryBtn, secondaryBtn } from '../../components/ui';
import { useToast } from '../../components/Toast';
import { ApiError } from '../../services/api';
import { fetchResumeObjectUrl, useInterviewDetail, useSaveEvaluation, useSaveMeetingLink } from '../../services/staffApi';
import { formatLongDate } from '../../utils/dates';
import { formatBytes } from '../../features/apply/ResumeField';

function Card({ title, children, actions }: { title: string; children: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="mb-4 flex items-center justify-between gap-3">
        <h2 className="text-base font-bold text-brand-navy">{title}</h2>
        {actions}
      </div>
      {children}
    </section>
  );
}

function ResumeCard({ detail }: { detail: InterviewDetail }) {
  const [url, setUrl] = useState<string | null>(null);
  const [state, setState] = useState<'idle' | 'loading' | 'error'>('idle');
  useEffect(() => () => {
    if (url) URL.revokeObjectURL(url);
  }, [url]);

  const path = `/interviewer/resumes/${detail.bookingId}`;
  const preview = async () => {
    setState('loading');
    try {
      setUrl(await fetchResumeObjectUrl(path));
      setState('idle');
    } catch {
      setState('error');
    }
  };
  const download = async () => {
    try {
      const objectUrl = await fetchResumeObjectUrl(`${path}?download=1`);
      const a = document.createElement('a');
      a.href = objectUrl;
      a.download = detail.candidate.resumeFilename;
      a.click();
      setTimeout(() => URL.revokeObjectURL(objectUrl), 10_000);
    } catch {
      setState('error');
    }
  };

  return (
    <Card title="Resume">
      <div className="flex flex-wrap items-center gap-3">
        <FileText className="size-8 text-brand-blue" aria-hidden />
        <div className="min-w-0 flex-1">
          <p className="truncate font-medium text-slate-800">{detail.candidate.resumeFilename}</p>
          <p className="text-xs text-slate-500">{formatBytes(detail.candidate.resumeSize)} · PDF</p>
        </div>
        <button type="button" className={secondaryBtn} onClick={preview} disabled={state === 'loading'}>
          {state === 'loading' ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Eye className="size-4" aria-hidden />} Preview
        </button>
        <button type="button" className={secondaryBtn} onClick={download}>
          <Download className="size-4" aria-hidden /> Download
        </button>
      </div>
      {state === 'error' && <div className="mt-3"><ErrorBox message="The resume could not be loaded." /></div>}
      {url && <iframe title={`Resume of ${detail.candidate.fullName}`} src={url} className="mt-4 h-[70vh] w-full rounded-xl border border-slate-200" />}
    </Card>
  );
}

function MeetingLinkCard({ detail }: { detail: InterviewDetail }) {
  const toast = useToast();
  const save = useSaveMeetingLink(detail.bookingId);
  const [editing, setEditing] = useState(!detail.meetingLink);
  const [value, setValue] = useState(detail.meetingLink ?? '');
  const [error, setError] = useState<string | null>(null);
  const editable = detail.isActive && detail.bookingStatus === 'confirmed' && new Date(detail.endTime) > new Date();

  if (detail.interviewMode === 'offline') {
    return (
      <Card title="Location">
        <p className="flex gap-2 text-sm text-slate-700">
          <MapPin className="mt-0.5 size-4 shrink-0 text-brand-blue" aria-hidden /> Offline interview at {detail.officeAddress ?? 'the office'}. No meeting link is needed.
        </p>
      </Card>
    );
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = meetingUrlSchema.safeParse(value);
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Please enter a valid https:// link');
      return;
    }
    setError(null);
    try {
      const r = await save.mutateAsync(parsed.data);
      setEditing(false);
      if (r.emailStatus === 'sent') toast('Meeting link saved and emailed to the candidate.');
      else if (r.emailStatus === 'unchanged') toast('The meeting link is unchanged.');
      else toast('Meeting link saved, but the email to the candidate failed. An administrator can resend it.', 'error');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'The link could not be saved.');
    }
  };

  return (
    <Card
      title="Meeting link"
      actions={detail.meetingLink && !editing && editable ? (
        <button type="button" className={secondaryBtn} onClick={() => setEditing(true)}>
          <Pencil className="size-4" aria-hidden /> Edit Meeting Link
        </button>
      ) : undefined}
    >
      {detail.meetingLink && !editing ? (
        <div className="flex flex-wrap items-center gap-2">
          <a href={detail.meetingLink} target="_blank" rel="noopener noreferrer" className="break-all font-medium text-brand-blue hover:underline">{detail.meetingLink}</a>
          <button type="button" className={secondaryBtn} onClick={() => navigator.clipboard?.writeText(detail.meetingLink!).then(() => toast('Link copied.'))}>
            <Copy className="size-4" aria-hidden /> Copy
          </button>
          <a href={detail.meetingLink} target="_blank" rel="noopener noreferrer" className={secondaryBtn}>
            <ExternalLink className="size-4" aria-hidden /> Open
          </a>
        </div>
      ) : editable ? (
        <form onSubmit={submit} noValidate className="flex flex-col gap-3 sm:flex-row sm:items-start">
          <div className="flex-1">
            <label htmlFor="meeting-link" className="sr-only">Meeting link</label>
            <input
              id="meeting-link"
              type="url"
              inputMode="url"
              value={value}
              onChange={(e) => setValue(e.target.value)}
              placeholder="https://meet.google.com/…"
              className={inputCls(!!error)}
              aria-invalid={!!error || undefined}
            />
            {error ? <p className="mt-1.5 text-sm text-red-600" role="alert">{error}</p> : <p className="mt-1 text-xs text-slate-500">The candidate is emailed automatically when you save.</p>}
          </div>
          <button type="submit" className={primaryBtn} disabled={save.isPending}>
            {save.isPending && <Loader2 className="size-4 animate-spin" aria-hidden />} {detail.meetingLink ? 'Save Meeting Link' : 'Add Meeting Link'}
          </button>
          {detail.meetingLink && (
            <button type="button" className={secondaryBtn} onClick={() => { setEditing(false); setValue(detail.meetingLink ?? ''); setError(null); }}>
              Cancel
            </button>
          )}
        </form>
      ) : (
        <p className="text-sm text-slate-500">No meeting link was added.</p>
      )}
    </Card>
  );
}

const evaluationForm = z
  .object({
    attendance: z.enum(['present', 'absent']),
    marks: z.string(),
    feedback: z.string().max(FEEDBACK_MAX_LENGTH),
    selectionStatus: z.enum(['pending', 'selected', 'rejected', 'on_hold']),
  })
  .superRefine((v, ctx) => {
    if (v.attendance === 'present') {
      const n = Number(v.marks);
      if (v.marks.trim() === '' || !Number.isInteger(n) || n < 0 || n > 100) ctx.addIssue({ code: 'custom', path: ['marks'], message: 'Enter whole marks from 0 to 100' });
      if (v.feedback.trim().length < 10) ctx.addIssue({ code: 'custom', path: ['feedback'], message: 'Please write at least a short feedback note' });
    } else if (v.selectionStatus === 'selected' || v.selectionStatus === 'on_hold') {
      ctx.addIssue({ code: 'custom', path: ['selectionStatus'], message: 'An absent candidate can only be Pending or Rejected' });
    }
  });
type EvalValues = z.infer<typeof evaluationForm>;

function EvaluationCard({ detail }: { detail: InterviewDetail }) {
  const toast = useToast();
  const save = useSaveEvaluation(detail.bookingId, Boolean(detail.evaluation));
  const ev = detail.evaluation;
  const { register, handleSubmit, watch, formState } = useForm<EvalValues>({
    resolver: zodResolver(evaluationForm),
    defaultValues: {
      attendance: ev?.attendance ?? 'present',
      marks: ev?.marks != null ? String(ev.marks) : '',
      feedback: ev?.feedback ?? '',
      selectionStatus: ev?.selectionStatus ?? 'pending',
    },
  });
  const [error, setError] = useState<string | null>(null);
  const attendance = watch('attendance');

  if (!detail.canEvaluate) {
    return (
      <Card title="Evaluation">
        <p className="text-sm text-slate-500">
          {detail.bookingStatus === 'cancelled' ? 'This interview was cancelled.' : 'You can record the evaluation once the interview has started.'}
        </p>
      </Card>
    );
  }

  const onSubmit = handleSubmit(async (v) => {
    setError(null);
    try {
      await save.mutateAsync(
        v.attendance === 'present'
          ? { attendance: 'present', marks: Number(v.marks), feedback: v.feedback.trim(), selectionStatus: v.selectionStatus }
          : { attendance: 'absent', feedback: v.feedback.trim() || undefined, selectionStatus: v.selectionStatus as 'pending' | 'rejected' },
      );
      toast('Evaluation saved. It is visible only to staff.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'The evaluation could not be saved.');
    }
  });

  return (
    <Card title="Evaluation" actions={ev ? <span className="text-xs text-slate-500">Last updated {new Date(ev.updatedAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST</span> : undefined}>
      <p className="mb-4 rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-600">
        Confidential: marks, feedback and decisions are never shown or emailed to candidates. Domains in this interview: {detail.selections.join(', ')}.
      </p>
      <form onSubmit={onSubmit} noValidate className="grid gap-4 sm:grid-cols-2">
        <fieldset>
          <legend className="mb-1.5 text-sm font-semibold text-slate-700">Attendance <span className="text-red-600" aria-hidden>*</span></legend>
          <div className="flex gap-4">
            {(['present', 'absent'] as const).map((a) => (
              <label key={a} className="flex items-center gap-2 text-sm capitalize">
                <input type="radio" value={a} {...register('attendance')} className="size-4 accent-brand-navy" /> {a}
              </label>
            ))}
          </div>
        </fieldset>
        <Field id="marks" label="Marks (out of 100)" required={attendance === 'present'} error={formState.errors.marks?.message}>
          <input id="marks" type="number" min={0} max={100} step={1} inputMode="numeric" disabled={attendance === 'absent'} className={inputCls(!!formState.errors.marks)} {...register('marks')} />
        </Field>
        <div className="sm:col-span-2">
          <Field id="feedback" label="Feedback" required={attendance === 'present'} error={formState.errors.feedback?.message}>
            <textarea id="feedback" rows={5} className={inputCls(!!formState.errors.feedback)} placeholder="Strengths, areas to improve, and your recommendation…" {...register('feedback')} />
          </Field>
        </div>
        <Field id="selectionStatus" label="Selection status" required error={formState.errors.selectionStatus?.message}>
          <select id="selectionStatus" className={inputCls(!!formState.errors.selectionStatus)} {...register('selectionStatus')}>
            <option value="pending">Pending</option>
            <option value="selected" disabled={attendance === 'absent'}>Selected</option>
            <option value="rejected">Rejected</option>
            <option value="on_hold" disabled={attendance === 'absent'}>On Hold</option>
          </select>
        </Field>
        <div className="flex items-end">
          <button type="submit" className={primaryBtn} disabled={save.isPending}>
            {save.isPending && <Loader2 className="size-4 animate-spin" aria-hidden />} {ev ? 'Update evaluation' : 'Save evaluation'}
          </button>
        </div>
        {error && <div className="sm:col-span-2"><ErrorBox message={error} /></div>}
      </form>
    </Card>
  );
}

export function InterviewDetailPage() {
  const { bookingId = '' } = useParams();
  const detail = useInterviewDetail(bookingId);

  if (detail.isPending) return <Skeleton className="h-96" />;
  if (detail.isError || !detail.data) {
    return (
      <div>
        <Link to="/interviewer/interviews" className="mb-4 inline-flex items-center gap-1 text-sm font-medium text-brand-blue"><ArrowLeft className="size-4" aria-hidden /> All interviews</Link>
        <ErrorBox message={detail.error instanceof ApiError && detail.error.status === 404 ? 'This interview was not found or is not assigned to you.' : 'The interview could not be loaded.'} />
      </div>
    );
  }
  const d = detail.data;
  return (
    <div className="space-y-5">
      <Link to="/interviewer/interviews" className="inline-flex items-center gap-1 text-sm font-medium text-brand-blue hover:text-brand-navy"><ArrowLeft className="size-4" aria-hidden /> All interviews</Link>
      <PageHeader
        title={d.candidate.fullName}
        subtitle={`${formatLongDate(d.interviewDate)} · ${d.timeLabel} IST · ${d.interviewMode === 'online' ? 'Online' : 'Offline'}`}
        actions={<div className="flex gap-2"><Badge value={d.bookingStatus} /><Badge value={d.evaluationStatus} label={`Evaluation ${d.evaluationStatus}`} /></div>}
      />
      <div className="grid gap-5 lg:grid-cols-2">
        <Card title="Candidate">
          <dl className="space-y-3 text-sm">
            <div><dt className="text-slate-500">Application</dt><dd className="font-mono font-medium">{d.applicationId} · Booking {d.bookingId}</dd></div>
            <div><dt className="text-slate-500">Application type</dt><dd className="font-medium">{d.candidate.applicationType === 'internship_domain' ? 'Internship domain' : 'AI in my field'}</dd></div>
            <div><dt className="text-slate-500">{d.candidate.applicationType === 'internship_domain' ? 'Selected domains' : 'Selected fields'}</dt>
              <dd className="mt-1 flex flex-wrap gap-1.5">{d.candidate.selections.map((s) => <span key={s} className="rounded-full bg-brand-mist px-2.5 py-0.5 text-xs font-medium text-brand-navy">{s}</span>)}</dd>
            </div>
            <div className="flex items-center gap-2"><Mail className="size-4 text-brand-blue" aria-hidden /><a href={`mailto:${d.candidate.email}`} className="hover:underline">{d.candidate.email}</a></div>
            <div className="flex items-center gap-2"><Phone className="size-4 text-brand-blue" aria-hidden /><a href={`tel:${d.candidate.phone}`} className="hover:underline">{d.candidate.phone}</a></div>
            <div><dt className="text-slate-500">Additional information</dt><dd className="whitespace-pre-wrap">{d.candidate.additionalInformation ?? '—'}</dd></div>
            <div><dt className="text-slate-500">Applied</dt><dd>{new Date(d.candidate.appliedAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST</dd></div>
          </dl>
        </Card>
        <div className="space-y-5">
          <MeetingLinkCard detail={d} />
          <Card title="Interview history">
            {d.history.length === 0 ? (
              <p className="text-sm text-slate-500">No changes since booking.</p>
            ) : (
              <ul className="space-y-2 text-sm">
                {d.history.map((h, i) => (
                  <li key={i} className="rounded-lg bg-slate-50 px-3 py-2">
                    <span className="capitalize">{h.change}</span> by {h.changedByRole} on {new Date(h.changedAt).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' })} — previously {formatLongDate(h.interviewDate)}, {h.timeLabel} ({h.interviewMode})
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>
      <ResumeCard detail={d} />
      <EvaluationCard key={d.evaluation?.updatedAt ?? 'new'} detail={d} />
    </div>
  );
}
