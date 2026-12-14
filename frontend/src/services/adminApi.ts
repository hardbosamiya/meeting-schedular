import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  AdminApplicationDetail,
  AdminApplicationRow,
  AdminDashboard,
  AdminEvaluationRow,
  AdminSettings,
  AuditRow,
  CalendarDay,
  EligibilityChangeReport,
  EligibilityMatrix,
  EmailLogRow,
  InterviewDetail,
  InterviewListItem,
  Paginated,
  ReassignOption,
  RetentionReport,
  SelectionStatus,
  UpdateSettingsInput,
} from '@dv/shared';
import { api } from './api';

export function qs(params: Record<string, unknown>): string {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== '') p.set(k, String(v));
  const s = p.toString();
  return s ? `?${s}` : '';
}

const API_BASE = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/$/, '') ?? '/api';

/** Download a file from an authenticated API route (exports, resumes). */
export async function downloadFile(path: string, fallbackName: string): Promise<void> {
  const res = await fetch(`${API_BASE}${path}`, { credentials: 'include' });
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
    throw new Error(body?.error?.message ?? 'The download failed.');
  }
  const name = /filename="([^"]+)"/.exec(res.headers.get('content-disposition') ?? '')?.[1] ?? fallbackName;
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export const useAdminDashboard = () => useQuery({ queryKey: ['admin', 'dashboard'], queryFn: () => api.get<AdminDashboard>('/admin/dashboard') });

export const useAdminApplications = (params: Record<string, unknown>) =>
  useQuery({
    queryKey: ['admin', 'applications', params],
    queryFn: () => api.get<Paginated<AdminApplicationRow>>(`/admin/applications${qs(params)}`),
    placeholderData: keepPreviousData,
  });

export const useAdminApplication = (id: string) =>
  useQuery({ queryKey: ['admin', 'application', id], queryFn: () => api.get<AdminApplicationDetail>(`/admin/applications/${id}`) });

export function useAdminMutation<TInput, TOutput = unknown>(fn: (input: TInput) => Promise<TOutput>, invalidate: unknown[][] = [['admin']]) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => invalidate.forEach((key) => void qc.invalidateQueries({ queryKey: key })),
  });
}

export const useAdminBookings = (params: Record<string, unknown>) =>
  useQuery({
    queryKey: ['admin', 'bookings', params],
    queryFn: () => api.get<Paginated<InterviewListItem>>(`/admin/bookings${qs(params)}`),
    placeholderData: keepPreviousData,
  });

export const useAdminBooking = (id: string) =>
  useQuery({ queryKey: ['admin', 'booking', id], queryFn: () => api.get<InterviewDetail>(`/admin/bookings/${id}`) });

export const useReassignOptions = (id: string, enabled: boolean) =>
  useQuery({
    queryKey: ['admin', 'reassign-options', id],
    queryFn: () => api.get<{ items: ReassignOption[] }>(`/admin/bookings/${id}/reassign-options`).then((r) => r.items),
    enabled,
  });

export const useCalendar = (params: Record<string, unknown>) =>
  useQuery({
    queryKey: ['admin', 'calendar', params],
    queryFn: () => api.get<{ days: CalendarDay[] }>(`/admin/calendar${qs(params)}`).then((r) => r.days),
    placeholderData: keepPreviousData,
  });

export const useEligibility = () => useQuery({ queryKey: ['admin', 'eligibility'], queryFn: () => api.get<EligibilityMatrix>('/admin/eligibility') });

export const saveEligibility = (body: { dryRun: boolean; domains: { slug: string; requiredInterviewerCount: number; eligibleInterviewerIds: string[] }[] }) =>
  api.put<EligibilityChangeReport>('/admin/eligibility', body);

export const useEvaluations = (params: Record<string, unknown>) =>
  useQuery({
    queryKey: ['admin', 'evaluations', params],
    queryFn: () => api.get<Paginated<AdminEvaluationRow>>(`/admin/evaluations${qs(params)}`),
    placeholderData: keepPreviousData,
  });

export const updateSelection = (bookingId: string, selectionStatus: SelectionStatus) =>
  api.patch<{ selectionStatus: SelectionStatus }>(`/admin/evaluations/${bookingId}`, { selectionStatus });

export const useEmailLogs = (params: Record<string, unknown>) =>
  useQuery({
    queryKey: ['admin', 'email-logs', params],
    queryFn: () => api.get<Paginated<EmailLogRow>>(`/admin/email-logs${qs(params)}`),
    placeholderData: keepPreviousData,
  });

export const useAuditLogs = (params: Record<string, unknown>) =>
  useQuery({
    queryKey: ['admin', 'audit', params],
    queryFn: () => api.get<Paginated<AuditRow>>(`/admin/audit-logs${qs(params)}`),
    placeholderData: keepPreviousData,
  });

export const useAdminSettings = () => useQuery({ queryKey: ['admin', 'settings'], queryFn: () => api.get<AdminSettings>('/admin/settings') });
export const saveSettings = (input: UpdateSettingsInput) => api.patch<AdminSettings>('/admin/settings', input);
export const runRetention = (dryRun: boolean) => api.post<RetentionReport>('/admin/maintenance/retention', { dryRun });
