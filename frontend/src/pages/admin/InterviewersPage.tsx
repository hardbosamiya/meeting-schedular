import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Loader2, MailPlus, Plus, UserCheck, UserX } from 'lucide-react';
import { createInterviewerSchema, type InterviewerAccount } from '@dv/shared';
import { Dialog } from '../../components/Dialog';
import { Badge, EmptyState, ErrorBox, Field, PageHeader, Skeleton, inputCls, primaryBtn, secondaryBtn } from '../../components/ui';
import { useToast } from '../../components/Toast';
import { ApiError } from '../../services/api';
import { useCreateInterviewer, useInterviewerAccounts, useSendPasswordLink, useUpdateInterviewer } from '../../services/staffApi';

function CreateInterviewerDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const create = useCreateInterviewer();
  const toast = useToast();
  const [error, setError] = useState<string | null>(null);
  const { register, handleSubmit, formState, reset } = useForm<{ name: string; email: string }, unknown, { name: string; email: string }>({
    resolver: zodResolver(createInterviewerSchema),
  });
  const submit = handleSubmit(async (v) => {
    setError(null);
    try {
      const r = await create.mutateAsync(v);
      toast(r.setupEmail === 'sent' ? `Account created. A set-password link was emailed to ${v.email}.` : 'Account created, but the set-password email failed. Use "Send password link" to retry.', r.setupEmail === 'sent' ? 'success' : 'error');
      reset();
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'The account could not be created.');
    }
  });
  return (
    <Dialog open={open} onClose={onClose} title="Add interviewer" size="md">
      <form onSubmit={submit} noValidate className="space-y-4">
        <Field id="iv-name" label="Full name" required error={formState.errors.name?.message}>
          <input id="iv-name" data-autofocus className={inputCls(!!formState.errors.name)} {...register('name')} />
        </Field>
        <Field id="iv-email" label="Email" required hint="They will receive a link to choose their own password." error={formState.errors.email?.message}>
          <input id="iv-email" type="email" className={inputCls(!!formState.errors.email)} {...register('email')} />
        </Field>
        {error && <ErrorBox message={error} />}
        <div className="flex justify-end gap-2">
          <button type="button" className={secondaryBtn} onClick={onClose}>Cancel</button>
          <button type="submit" className={primaryBtn} disabled={formState.isSubmitting}>
            {formState.isSubmitting && <Loader2 className="size-4 animate-spin" aria-hidden />} Create account
          </button>
        </div>
      </form>
    </Dialog>
  );
}

function ConfirmDialog({ target, onClose }: { target: InterviewerAccount | null; onClose: () => void }) {
  const update = useUpdateInterviewer();
  const toast = useToast();
  const [error, setError] = useState<string | null>(null);
  if (!target) return <Dialog open={false} onClose={onClose} title="">{null}</Dialog>;
  const deactivate = target.isActive;
  const confirm = async () => {
    setError(null);
    try {
      await update.mutateAsync({ id: target.id, isActive: !deactivate });
      toast(`${target.name} ${deactivate ? 'deactivated' : 'activated'}.`);
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'The change could not be saved.');
    }
  };
  return (
    <Dialog open onClose={onClose} title={deactivate ? 'Deactivate interviewer?' : 'Activate interviewer?'} size="md">
      <p className="text-sm text-slate-600">
        {deactivate
          ? `${target.name} will be signed out, will not be able to sign in, and will not receive new interviews. Accounts with upcoming interviews cannot be deactivated until those are reassigned or cancelled.`
          : `${target.name} will be able to sign in and will rejoin the interview rotation.`}
      </p>
      {error && <div className="mt-4"><ErrorBox message={error} /></div>}
      <div className="mt-6 flex justify-end gap-2">
        <button type="button" className={secondaryBtn} onClick={onClose}>Cancel</button>
        <button type="button" className={deactivate ? `${primaryBtn} bg-red-600 hover:bg-red-700` : primaryBtn} onClick={confirm} disabled={update.isPending}>
          {update.isPending && <Loader2 className="size-4 animate-spin" aria-hidden />} {deactivate ? 'Deactivate' : 'Activate'}
        </button>
      </div>
    </Dialog>
  );
}

export function InterviewersPage() {
  const accounts = useInterviewerAccounts();
  const sendLink = useSendPasswordLink();
  const toast = useToast();
  const [creating, setCreating] = useState(false);
  const [toggling, setToggling] = useState<InterviewerAccount | null>(null);

  const resend = async (a: InterviewerAccount) => {
    try {
      const r = await sendLink.mutateAsync(a.id);
      toast(r.emailStatus === 'sent' ? `Password link sent to ${a.email}.` : 'The email could not be sent. Check the email settings.', r.emailStatus === 'sent' ? 'success' : 'error');
    } catch (err) {
      toast(err instanceof ApiError ? err.message : 'The link could not be sent.', 'error');
    }
  };

  return (
    <div>
      <PageHeader
        title="Interviewers"
        subtitle="Create and manage interviewer accounts. New interviewers receive an email link to set their own password."
        actions={<button type="button" className={primaryBtn} onClick={() => setCreating(true)}><Plus className="size-4" aria-hidden /> Add interviewer</button>}
      />
      {accounts.isPending && <Skeleton className="h-64" />}
      {accounts.isError && <ErrorBox message="Interviewers could not be loaded." />}
      {accounts.data && accounts.data.length === 0 && <EmptyState title="No interviewers yet" text="Add the five interviewers to start scheduling interviews." />}
      {accounts.data && accounts.data.length > 0 && (
        <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th scope="col" className="px-4 py-3">#</th>
                <th scope="col" className="px-4 py-3">Interviewer</th>
                <th scope="col" className="px-4 py-3">Status</th>
                <th scope="col" className="px-4 py-3">Eligible domains</th>
                <th scope="col" className="px-4 py-3">Upcoming</th>
                <th scope="col" className="px-4 py-3">Completed</th>
                <th scope="col" className="px-4 py-3">Last sign-in</th>
                <th scope="col" className="px-4 py-3"><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {accounts.data.map((a) => (
                <tr key={a.id}>
                  <td className="px-4 py-3 text-slate-500">{(a.rotationPosition ?? 0) + 1}</td>
                  <td className="px-4 py-3">
                    <p className="font-semibold text-slate-800">{a.name}</p>
                    <p className="text-xs text-slate-500">{a.email}</p>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex flex-col items-start gap-1">
                      <Badge value={a.isActive ? 'active' : 'inactive'} />
                      {!a.accountSetUp && <Badge value="pending" label="Password not set" />}
                    </div>
                  </td>
                  <td className="max-w-64 px-4 py-3 text-slate-700">{a.eligibleDomains.length ? a.eligibleDomains.join(', ') : '—'}</td>
                  <td className="px-4 py-3">{a.upcomingInterviews}</td>
                  <td className="px-4 py-3">{a.completedInterviews}</td>
                  <td className="whitespace-nowrap px-4 py-3 text-slate-600">{a.lastLoginAt ? new Date(a.lastLoginAt).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' }) : 'Never'}</td>
                  <td className="px-4 py-3">
                    <div className="flex justify-end gap-2">
                      {a.isActive && (
                        <button type="button" className={secondaryBtn} onClick={() => resend(a)} title={a.accountSetUp ? 'Send password reset link' : 'Resend set-up link'}>
                          <MailPlus className="size-4" aria-hidden /> <span className="hidden xl:inline">{a.accountSetUp ? 'Reset link' : 'Setup link'}</span>
                        </button>
                      )}
                      <button type="button" className={secondaryBtn} onClick={() => setToggling(a)}>
                        {a.isActive ? <UserX className="size-4" aria-hidden /> : <UserCheck className="size-4" aria-hidden />}
                        <span className="hidden xl:inline">{a.isActive ? 'Deactivate' : 'Activate'}</span>
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <CreateInterviewerDialog open={creating} onClose={() => setCreating(false)} />
      <ConfirmDialog target={toggling} onClose={() => setToggling(null)} />
    </div>
  );
}
