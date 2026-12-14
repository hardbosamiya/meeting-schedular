import { useEffect, useId, useRef, useState } from 'react';
import { Controller, useForm, type FieldPath } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { AlertCircle, Loader2, Mail } from 'lucide-react';
import {
  OTHER_FIELD_SLUG,
  type ApplicationCreatedResponse,
  type ResumeUploadResponse,
} from '@dv/shared';
import { Dialog } from '../../components/Dialog';
import { MultiSelect } from '../../components/MultiSelect';
import { api, ApiError } from '../../services/api';
import { usePublicDomains, usePublicFields } from '../../services/publicApi';
import { ResumeField } from './ResumeField';
import {
  applicationFormSchema,
  emptyApplicationForm,
  phoneWithCountryCode,
  type ApplicationFormInput,
  type ApplicationFormValues,
} from './applicationFormSchema';
import type { ApplyTab, OpenApplyOptions } from './ApplyModalContext';

interface ApplicationModalProps {
  open: boolean;
  onClose: () => void;
  request: OpenApplyOptions & { nonce: number };
  /** Called after a successful submission; the booking popup takes over from here. */
  onSubmitted: (result: ApplicationCreatedResponse) => void;
}

type View =
  | { kind: 'form' }
  | { kind: 'duplicate'; email: string; phone: string; recovery: 'idle' | 'sending' | 'sent' | 'error' };

const TABS: { id: ApplyTab; label: string }[] = [
  { id: 'internship_domain', label: 'Internship domain' },
  { id: 'ai_in_my_field', label: 'AI in my field' },
];

const inputClass = (invalid?: boolean) =>
  `w-full rounded-xl border bg-white px-3.5 py-3 text-slate-800 placeholder:text-slate-500 transition focus:outline-none focus:ring-2 ${
    invalid ? 'border-red-400 focus:ring-red-200' : 'border-slate-300 focus:border-brand-blue focus:ring-brand-blue/20'
  }`;

function FieldLabel({ htmlFor, children, required }: { htmlFor: string; children: React.ReactNode; required?: boolean }) {
  return (
    <label htmlFor={htmlFor} className="mb-1.5 block text-sm font-semibold text-slate-700">
      {children}
      {required && (
        <span className="ml-0.5 text-red-600" aria-hidden>
          *
        </span>
      )}
      {required && <span className="sr-only"> (required)</span>}
    </label>
  );
}

function FieldError({ id, message }: { id: string; message?: string }) {
  if (!message) return null;
  return (
    <p id={id} className="mt-1.5 flex items-center gap-1 text-sm text-red-600" role="alert">
      <AlertCircle className="size-4 shrink-0" aria-hidden /> {message}
    </p>
  );
}

const SERVER_FIELD_MAP: Record<string, FieldPath<ApplicationFormInput>> = {
  domainSlugs: 'domainSlugs',
  fieldSlugs: 'fieldSlugs',
  customField: 'customField',
  fullName: 'fullName',
  email: 'email',
  phone: 'phone',
  additionalInformation: 'additionalInformation',
  resume: 'resume',
  resumeUploadId: 'resume',
  resumeUploadToken: 'resume',
};

export function ApplicationModal({ open, onClose, request, onSubmitted }: ApplicationModalProps) {
  const uid = useId();
  const ids = (name: string) => ({ input: `${uid}-${name}`, error: `${uid}-${name}-error` });
  const domains = usePublicDomains();
  const fields = usePublicFields();
  const [view, setView] = useState<View>({ kind: 'form' });
  const [formError, setFormError] = useState<string | null>(null);
  /** The last successful upload, reused if the same file is resubmitted after a validation error. */
  const uploadRef = useRef<{ file: File; upload: ResumeUploadResponse } | null>(null);

  const form = useForm<ApplicationFormInput, unknown, ApplicationFormValues>({
    resolver: zodResolver(applicationFormSchema),
    defaultValues: emptyApplicationForm,
    mode: 'onTouched',
  });
  const { register, control, handleSubmit, watch, setValue, setError, reset, formState } = form;
  const applicationType = watch('applicationType');
  const fieldSlugs = watch('fieldSlugs');

  // Each "Apply Now" opens the form on the requested tab, pre-selecting a domain if given.
  // Candidate details already typed are kept.
  useEffect(() => {
    if (!request.nonce) return;
    if (view.kind !== 'form') setView({ kind: 'form' });
    setFormError(null);
    const tab = request.tab ?? (request.domainSlug ? 'internship_domain' : form.getValues('applicationType'));
    setValue('applicationType', tab);
    if (request.domainSlug) {
      const current = form.getValues('domainSlugs');
      if (!current.includes(request.domainSlug)) setValue('domainSlugs', [...current, request.domainSlug]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [request.nonce]);

  const switchTab = (tab: ApplyTab) => {
    setValue('applicationType', tab);
    form.clearErrors(['domainSlugs', 'fieldSlugs', 'customField']);
  };

  const onTabKey = (e: React.KeyboardEvent, index: number) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    e.preventDefault();
    const next = TABS[(index + (e.key === 'ArrowRight' ? 1 : TABS.length - 1)) % TABS.length]!;
    switchTab(next.id);
    document.getElementById(`${uid}-tab-${next.id}`)?.focus();
  };

  const submit = handleSubmit(async (values) => {
    setFormError(null);
    const file = values.resume as File;
    try {
      let upload = uploadRef.current?.file === file ? uploadRef.current.upload : null;
      if (!upload) {
        upload = await api.post<ResumeUploadResponse>('/uploads/resume', undefined, {
          rawBody: file,
          headers: { 'Content-Type': 'application/pdf', 'X-Upload-Filename': encodeURIComponent(file.name) },
        });
        uploadRef.current = { file, upload };
      }
      const phone = phoneWithCountryCode(values.phone);
      const common = {
        fullName: values.fullName,
        email: values.email,
        phone,
        additionalInformation: values.additionalInformation.trim() || undefined,
        resumeUploadId: upload.uploadId,
        resumeUploadToken: upload.uploadToken,
      };
      const payload =
        values.applicationType === 'internship_domain'
          ? { applicationType: 'internship_domain' as const, domainSlugs: values.domainSlugs, ...common }
          : {
              applicationType: 'ai_in_my_field' as const,
              fieldSlugs: values.fieldSlugs,
              customField: values.fieldSlugs.includes(OTHER_FIELD_SLUG) ? values.customField : undefined,
              ...common,
            };
      const result = await api.post<ApplicationCreatedResponse>('/applications', payload);
      // Start fresh next time; the booking popup now continues the flow.
      reset(emptyApplicationForm);
      uploadRef.current = null;
      onSubmitted(result);
    } catch (err) {
      if (!(err instanceof ApiError)) {
        setFormError('Something went wrong. Please try again.');
        return;
      }
      if (err.code === 'DUPLICATE_APPLICATION') {
        setView({ kind: 'duplicate', email: values.email, phone: phoneWithCountryCode(values.phone), recovery: 'idle' });
        return;
      }
      if (err.fields) {
        let first: FieldPath<ApplicationFormInput> | null = null;
        for (const [key, message] of Object.entries(err.fields)) {
          const target = SERVER_FIELD_MAP[key];
          if (target) {
            setError(target, { type: 'server', message });
            first ??= target;
          }
        }
        if (first === 'resume') uploadRef.current = null;
        if (first) {
          setFormError(err.message);
          return;
        }
      }
      if (err.code === 'PAYLOAD_TOO_LARGE' || err.code === 'UNSUPPORTED_MEDIA_TYPE') {
        uploadRef.current = null;
        setError('resume', { type: 'server', message: err.message });
        return;
      }
      setFormError(err.message);
    }
  });

  const requestRecovery = async () => {
    if (view.kind !== 'duplicate') return;
    setView({ ...view, recovery: 'sending' });
    try {
      await api.post('/applications/recover', { email: view.email, phone: view.phone });
      setView({ ...view, recovery: 'sent' });
    } catch {
      setView({ ...view, recovery: 'error' });
    }
  };

  const busy = formState.isSubmitting;
  const err = formState.errors;
  const otherSelected = fieldSlugs.includes(OTHER_FIELD_SLUG);

  return (
    <Dialog
      open={open}
      onClose={busy ? () => undefined : onClose}
      title="Apply for an internship"
    >

      {view.kind === 'duplicate' && (
        <div className="py-4 text-center">
          <Mail className="mx-auto size-10 text-brand-blue" aria-hidden />
          <h3 className="mt-3 text-lg font-bold text-brand-navy">You have already applied</h3>
          <p className="mx-auto mt-2 max-w-md text-slate-600">
            An application already exists for this email address or phone number. Each candidate can have one active
            application, which can cover several domains.
          </p>
          {view.recovery === 'sent' ? (
            <p className="mx-auto mt-5 max-w-md rounded-xl bg-emerald-50 px-4 py-3 text-sm text-emerald-800" role="status">
              If an active application matches these details, we have sent a secure link to its registered email address.
            </p>
          ) : (
            <button
              type="button"
              onClick={requestRecovery}
              disabled={view.recovery === 'sending'}
              className="mt-5 inline-flex items-center gap-2 rounded-xl bg-brand-navy px-5 py-3 font-semibold text-white hover:bg-brand-navy-dark disabled:opacity-60"
            >
              {view.recovery === 'sending' && <Loader2 className="size-4 animate-spin" aria-hidden />}
              Email me a secure link
            </button>
          )}
          {view.recovery === 'error' && (
            <p className="mt-3 text-sm text-red-600" role="alert">
              We could not send the link right now. Please try again in a few minutes.
            </p>
          )}
          <div className="mt-4">
            <button type="button" onClick={() => setView({ kind: 'form' })} className="text-sm font-medium text-brand-blue hover:underline">
              Back to the form
            </button>
          </div>
        </div>
      )}

      {view.kind === 'form' && (
        <form onSubmit={submit} noValidate>
          <p className="text-sm text-slate-600">
            Fields marked <span className="text-red-600">*</span> are required. Applying is free.
          </p>

          <div role="tablist" aria-label="Application type" className="mt-4 grid grid-cols-2 rounded-xl bg-slate-100 p-1">
            {TABS.map((t, i) => {
              const selected = applicationType === t.id;
              return (
                <button
                  key={t.id}
                  id={`${uid}-tab-${t.id}`}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  aria-controls={`${uid}-panel`}
                  tabIndex={selected ? 0 : -1}
                  onClick={() => switchTab(t.id)}
                  onKeyDown={(e) => onTabKey(e, i)}
                  className={`rounded-lg px-3 py-2.5 text-sm font-semibold transition ${
                    selected ? 'bg-white text-brand-navy shadow-sm' : 'text-slate-600 hover:text-brand-navy'
                  }`}
                >
                  {t.label}
                </button>
              );
            })}
          </div>

          <div
            id={`${uid}-panel`}
            role="tabpanel"
            aria-labelledby={`${uid}-tab-${applicationType}`}
            className="mt-5 grid grid-cols-1 gap-x-5 gap-y-4 md:grid-cols-2"
          >
            {applicationType === 'internship_domain' ? (
              <div className="md:col-span-2">
                <FieldLabel htmlFor={ids('domains').input} required>
                  Internship domains
                </FieldLabel>
                <Controller
                  control={control}
                  name="domainSlugs"
                  render={({ field }) => (
                    <MultiSelect
                      id={ids('domains').input}
                      label="Internship domains"
                      placeholder={domains.isPending ? 'Loading domains…' : 'Select one or more domains'}
                      options={(domains.data ?? []).map((d) => ({ value: d.slug, label: d.name }))}
                      value={field.value}
                      onChange={field.onChange}
                      onBlur={field.onBlur}
                      invalid={!!err.domainSlugs}
                      describedBy={err.domainSlugs ? ids('domains').error : undefined}
                      disabled={busy || domains.isPending}
                    />
                  )}
                />
                <FieldError id={ids('domains').error} message={err.domainSlugs?.message} />
              </div>
            ) : (
              <>
                <div className={otherSelected ? '' : 'md:col-span-2'}>
                  <FieldLabel htmlFor={ids('fields').input} required>
                    Your field
                  </FieldLabel>
                  <Controller
                    control={control}
                    name="fieldSlugs"
                    render={({ field }) => (
                      <MultiSelect
                        id={ids('fields').input}
                        label="Your field"
                        placeholder={fields.isPending ? 'Loading fields…' : 'Select one or more fields'}
                        options={(fields.data ?? []).map((f) => ({ value: f.slug, label: f.name }))}
                        value={field.value}
                        onChange={field.onChange}
                        onBlur={field.onBlur}
                        invalid={!!err.fieldSlugs}
                        describedBy={err.fieldSlugs ? ids('fields').error : undefined}
                        disabled={busy || fields.isPending}
                      />
                    )}
                  />
                  <FieldError id={ids('fields').error} message={err.fieldSlugs?.message} />
                </div>
                {otherSelected && (
                  <div>
                    <FieldLabel htmlFor={ids('custom').input} required>
                      Please specify your field
                    </FieldLabel>
                    <input
                      id={ids('custom').input}
                      className={inputClass(!!err.customField)}
                      placeholder="e.g. Agriculture"
                      aria-invalid={!!err.customField || undefined}
                      aria-describedby={err.customField ? ids('custom').error : undefined}
                      disabled={busy}
                      {...register('customField')}
                    />
                    <FieldError id={ids('custom').error} message={err.customField?.message} />
                  </div>
                )}
              </>
            )}

            <div>
              <FieldLabel htmlFor={ids('name').input} required>
                Full name
              </FieldLabel>
              <input
                id={ids('name').input}
                autoComplete="name"
                className={inputClass(!!err.fullName)}
                placeholder="Your full name"
                aria-invalid={!!err.fullName || undefined}
                aria-describedby={err.fullName ? ids('name').error : undefined}
                disabled={busy}
                {...register('fullName')}
              />
              <FieldError id={ids('name').error} message={err.fullName?.message} />
            </div>

            <div>
              <FieldLabel htmlFor={ids('email').input} required>
                Email address
              </FieldLabel>
              <input
                id={ids('email').input}
                type="email"
                autoComplete="email"
                inputMode="email"
                className={inputClass(!!err.email)}
                placeholder="you@example.com"
                aria-invalid={!!err.email || undefined}
                aria-describedby={err.email ? ids('email').error : undefined}
                disabled={busy}
                {...register('email')}
              />
              <FieldError id={ids('email').error} message={err.email?.message} />
            </div>

            <div>
              <FieldLabel htmlFor={ids('phone').input} required>
                Phone number
              </FieldLabel>
              <div className="flex">
                <span className="inline-flex items-center rounded-l-xl border border-r-0 border-slate-300 bg-slate-50 px-3 text-sm font-medium text-slate-600" aria-hidden>
                  +91
                </span>
                <input
                  id={ids('phone').input}
                  type="tel"
                  autoComplete="tel-national"
                  inputMode="tel"
                  className={`${inputClass(!!err.phone)} rounded-l-none`}
                  placeholder="98765 43210"
                  aria-invalid={!!err.phone || undefined}
                  aria-describedby={`${ids('phone').input}-hint${err.phone ? ` ${ids('phone').error}` : ''}`}
                  disabled={busy}
                  {...register('phone')}
                />
              </div>
              <p id={`${ids('phone').input}-hint`} className="mt-1 text-xs text-slate-500">
                Indian numbers use +91. For other countries, type the number starting with +.
              </p>
              <FieldError id={ids('phone').error} message={err.phone?.message} />
            </div>

            <div>
              <FieldLabel htmlFor={ids('resume').input} required>
                Resume (PDF)
              </FieldLabel>
              <Controller
                control={control}
                name="resume"
                render={({ field }) => (
                  <ResumeField
                    id={ids('resume').input}
                    value={field.value ?? null}
                    onChange={(f) => {
                      field.onChange(f);
                      void form.trigger('resume');
                    }}
                    invalid={!!err.resume}
                    describedBy={err.resume ? ids('resume').error : undefined}
                    disabled={busy}
                  />
                )}
              />
              <FieldError id={ids('resume').error} message={err.resume?.message} />
            </div>

            <div className="md:col-span-2">
              <FieldLabel htmlFor={ids('info').input}>Anything you&apos;d like to add?</FieldLabel>
              <textarea
                id={ids('info').input}
                rows={3}
                className={inputClass(!!err.additionalInformation)}
                placeholder="Your college, availability, portfolio or LinkedIn link..."
                aria-invalid={!!err.additionalInformation || undefined}
                aria-describedby={err.additionalInformation ? ids('info').error : undefined}
                disabled={busy}
                {...register('additionalInformation')}
              />
              <FieldError id={ids('info').error} message={err.additionalInformation?.message} />
            </div>
          </div>

          {formError && (
            <div className="mt-5 flex items-start gap-2 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700" role="alert">
              <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden /> {formError}
            </div>
          )}

          <button
            type="submit"
            disabled={busy}
            className="mt-6 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-brand-navy px-6 py-3.5 text-base font-semibold text-white shadow-sm transition hover:bg-brand-navy-dark disabled:cursor-not-allowed disabled:opacity-70"
          >
            {busy && <Loader2 className="size-5 animate-spin" aria-hidden />}
            {busy ? 'Submitting…' : 'Submit Application'}
          </button>
        </form>
      )}
    </Dialog>
  );
}
