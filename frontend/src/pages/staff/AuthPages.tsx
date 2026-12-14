import { useEffect, useRef, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Loader2, LockKeyhole } from 'lucide-react';
import { emailSchema, passwordSchema, type StaffUser } from '@dv/shared';
import { Logo } from '../../components/Logo';
import { ErrorBox, Field, inputCls, primaryBtn } from '../../components/ui';
import { api, ApiError } from '../../services/api';
import { useChangePassword, useLogin, useMe } from '../../services/staffApi';

export function homeFor(user: StaffUser): string {
  if (user.mustChangePassword) return '/staff/change-password';
  return user.role === 'admin' ? '/admin' : '/interviewer';
}

function AuthCard({ title, subtitle, children }: { title: string; subtitle?: string; children: React.ReactNode }) {
  return (
    <div className="flex min-h-dvh items-center justify-center bg-gradient-to-b from-brand-mist to-white px-4 py-10">
      <div className="w-full max-w-md rounded-2xl bg-white p-7 shadow-xl ring-1 ring-slate-200 sm:p-9">
        <Link to="/" aria-label="DATA VIDWAN home">
          <Logo className="mx-auto h-11 w-auto" />
        </Link>
        <h1 className="mt-6 text-center text-xl font-bold text-brand-navy">{title}</h1>
        {subtitle && <p className="mt-1 text-center text-sm text-slate-600">{subtitle}</p>}
        <div className="mt-6">{children}</div>
      </div>
    </div>
  );
}

const loginForm = z.object({ email: emailSchema, password: z.string().min(1, 'Password is required') });

export function StaffLoginPage() {
  const me = useMe();
  const login = useLogin();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [error, setError] = useState<string | null>(null);
  const { register, handleSubmit, formState } = useForm<z.input<typeof loginForm>, unknown, z.output<typeof loginForm>>({ resolver: zodResolver(loginForm) });

  if (me.data) return <Navigate to={homeFor(me.data)} replace />;

  const onSubmit = handleSubmit(async (values) => {
    setError(null);
    try {
      const user = await login.mutateAsync(values);
      const next = params.get('next');
      navigate(user.mustChangePassword ? '/staff/change-password' : next?.startsWith(`/${user.role}`) ? next : homeFor(user), { replace: true });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Sign-in failed. Please try again.');
    }
  });

  return (
    <AuthCard title="Staff sign in" subtitle="For DATA VIDWAN administrators and interviewers">
      <form onSubmit={onSubmit} noValidate className="space-y-4">
        <Field id="email" label="Email" error={formState.errors.email?.message}>
          <input id="email" type="email" autoComplete="username" className={inputCls(!!formState.errors.email)} {...register('email')} />
        </Field>
        <Field id="password" label="Password" error={formState.errors.password?.message}>
          <input id="password" type="password" autoComplete="current-password" className={inputCls(!!formState.errors.password)} {...register('password')} />
        </Field>
        {error && <ErrorBox message={error} />}
        <button type="submit" disabled={formState.isSubmitting} className={`${primaryBtn} w-full py-3`}>
          {formState.isSubmitting && <Loader2 className="size-4 animate-spin" aria-hidden />} Sign in
        </button>
        <p className="text-center text-sm">
          <Link to="/staff/forgot-password" className="font-medium text-brand-blue hover:underline">
            Forgot your password?
          </Link>
        </p>
      </form>
    </AuthCard>
  );
}

export function ForgotPasswordPage() {
  const [sent, setSent] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { register, handleSubmit, formState } = useForm<{ email: string }, unknown, { email: string }>({ resolver: zodResolver(z.object({ email: emailSchema })) });
  const onSubmit = handleSubmit(async ({ email }) => {
    setError(null);
    try {
      setSent((await api.post<{ message: string }>('/auth/forgot-password', { email })).message);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Please try again later.');
    }
  });
  return (
    <AuthCard title="Reset your password" subtitle="We will email you a link to choose a new password.">
      {sent ? (
        <p className="rounded-xl bg-emerald-50 px-4 py-3 text-sm text-emerald-800" role="status">{sent}</p>
      ) : (
        <form onSubmit={onSubmit} noValidate className="space-y-4">
          <Field id="email" label="Email" error={formState.errors.email?.message}>
            <input id="email" type="email" autoComplete="username" className={inputCls(!!formState.errors.email)} {...register('email')} />
          </Field>
          {error && <ErrorBox message={error} />}
          <button type="submit" disabled={formState.isSubmitting} className={`${primaryBtn} w-full py-3`}>
            {formState.isSubmitting && <Loader2 className="size-4 animate-spin" aria-hidden />} Send reset link
          </button>
        </form>
      )}
      <p className="mt-5 text-center text-sm">
        <Link to="/staff/login" className="font-medium text-brand-blue hover:underline">Back to sign in</Link>
      </p>
    </AuthCard>
  );
}

const newPasswordForm = z
  .object({ newPassword: passwordSchema, confirm: z.string() })
  .refine((v) => v.newPassword === v.confirm, { path: ['confirm'], message: 'Passwords do not match' });
const PASSWORD_HINT = 'At least 12 characters, with upper-case, lower-case and a number.';

/** Completes both new-account setup links and password-reset links (/staff/reset-password#t=...). */
export function ResetPasswordPage() {
  const tokenRef = useRef<string | null>(null);
  if (tokenRef.current === null) {
    tokenRef.current = new URLSearchParams(window.location.hash.slice(1)).get('t') ?? '';
  }
  useEffect(() => {
    if (window.location.hash) window.history.replaceState(null, '', window.location.pathname);
  }, []);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { register, handleSubmit, formState } = useForm<z.input<typeof newPasswordForm>, unknown, z.output<typeof newPasswordForm>>({ resolver: zodResolver(newPasswordForm) });

  const onSubmit = handleSubmit(async ({ newPassword }) => {
    setError(null);
    try {
      await api.post('/auth/reset-password', { token: tokenRef.current, newPassword });
      setDone(true);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Please try again.');
    }
  });

  if (!tokenRef.current) {
    return (
      <AuthCard title="Link not valid">
        <ErrorBox message="This link is incomplete. Please use the link from your email, or request a new one." />
        <p className="mt-5 text-center text-sm"><Link to="/staff/forgot-password" className="font-medium text-brand-blue hover:underline">Request a new link</Link></p>
      </AuthCard>
    );
  }
  return (
    <AuthCard title="Choose your password" subtitle={done ? undefined : PASSWORD_HINT}>
      {done ? (
        <div className="space-y-4 text-center">
          <p className="rounded-xl bg-emerald-50 px-4 py-3 text-sm text-emerald-800" role="status">Your password has been set.</p>
          <Link to="/staff/login" className={`${primaryBtn} w-full py-3`}>Sign in</Link>
        </div>
      ) : (
        <form onSubmit={onSubmit} noValidate className="space-y-4">
          <Field id="newPassword" label="New password" error={formState.errors.newPassword?.message}>
            <input id="newPassword" type="password" autoComplete="new-password" className={inputCls(!!formState.errors.newPassword)} {...register('newPassword')} />
          </Field>
          <Field id="confirm" label="Confirm new password" error={formState.errors.confirm?.message}>
            <input id="confirm" type="password" autoComplete="new-password" className={inputCls(!!formState.errors.confirm)} {...register('confirm')} />
          </Field>
          {error && <ErrorBox message={error} />}
          <button type="submit" disabled={formState.isSubmitting} className={`${primaryBtn} w-full py-3`}>
            {formState.isSubmitting && <Loader2 className="size-4 animate-spin" aria-hidden />} Set password
          </button>
        </form>
      )}
    </AuthCard>
  );
}

const changeForm = z
  .object({ currentPassword: z.string().min(1, 'Current password is required'), newPassword: passwordSchema, confirm: z.string() })
  .refine((v) => v.newPassword === v.confirm, { path: ['confirm'], message: 'Passwords do not match' });

/** Password change form, used on the forced first-login page and on the Profile page. */
export function ChangePasswordForm({ onDone }: { onDone?: (user: StaffUser) => void }) {
  const change = useChangePassword();
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState(false);
  const { register, handleSubmit, formState, setError: setFieldError, reset } = useForm<z.input<typeof changeForm>, unknown, z.output<typeof changeForm>>({ resolver: zodResolver(changeForm) });
  const onSubmit = handleSubmit(async ({ currentPassword, newPassword }) => {
    setError(null);
    setOk(false);
    try {
      const user = await change.mutateAsync({ currentPassword, newPassword });
      reset();
      setOk(true);
      onDone?.(user);
    } catch (err) {
      if (err instanceof ApiError && err.fields?.currentPassword) setFieldError('currentPassword', { message: err.fields.currentPassword });
      else if (err instanceof ApiError && err.fields?.newPassword) setFieldError('newPassword', { message: err.fields.newPassword });
      else setError(err instanceof ApiError ? err.message : 'Please try again.');
    }
  });
  return (
    <form onSubmit={onSubmit} noValidate className="space-y-4">
      <Field id="currentPassword" label="Current password" error={formState.errors.currentPassword?.message}>
        <input id="currentPassword" type="password" autoComplete="current-password" className={inputCls(!!formState.errors.currentPassword)} {...register('currentPassword')} />
      </Field>
      <Field id="newPassword" label="New password" hint={PASSWORD_HINT} error={formState.errors.newPassword?.message}>
        <input id="newPassword" type="password" autoComplete="new-password" className={inputCls(!!formState.errors.newPassword)} {...register('newPassword')} />
      </Field>
      <Field id="confirm" label="Confirm new password" error={formState.errors.confirm?.message}>
        <input id="confirm" type="password" autoComplete="new-password" className={inputCls(!!formState.errors.confirm)} {...register('confirm')} />
      </Field>
      {error && <ErrorBox message={error} />}
      {ok && <p className="rounded-xl bg-emerald-50 px-4 py-3 text-sm text-emerald-800" role="status">Password changed. Other sessions have been signed out.</p>}
      <button type="submit" disabled={formState.isSubmitting} className={primaryBtn}>
        {formState.isSubmitting && <Loader2 className="size-4 animate-spin" aria-hidden />} Change password
      </button>
    </form>
  );
}

export function ForcedPasswordChangePage() {
  const me = useMe();
  const navigate = useNavigate();
  const location = useLocation();
  if (me.isPending) return null;
  if (!me.data) return <Navigate to={`/staff/login?next=${encodeURIComponent(location.pathname)}`} replace />;
  return (
    <AuthCard title="Change your password" subtitle="For security, please choose a new password before continuing.">
      <div className="mb-4 flex items-center gap-2 rounded-xl bg-brand-mist px-4 py-3 text-sm text-brand-navy">
        <LockKeyhole className="size-4" aria-hidden /> Signed in as {me.data.email}
      </div>
      <ChangePasswordForm onDone={(user) => navigate(homeFor(user), { replace: true })} />
    </AuthCard>
  );
}
