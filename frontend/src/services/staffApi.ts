import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  EvaluationInput,
  InterviewDetail,
  InterviewListItem,
  InterviewListQuery,
  InterviewerAccount,
  InterviewerDashboard,
  Paginated,
  StaffUser,
} from '@dv/shared';
import { api } from './api';

export const staffKeys = {
  me: ['staff', 'me'] as const,
  dashboard: ['interviewer', 'dashboard'] as const,
  interviews: (q: Partial<InterviewListQuery>) => ['interviewer', 'interviews', q] as const,
  interview: (id: string) => ['interviewer', 'interview', id] as const,
  interviewers: ['admin', 'interviewers'] as const,
};

export function useMe() {
  return useQuery({
    queryKey: staffKeys.me,
    queryFn: () => api.get<{ user: StaffUser }>('/auth/me').then((r) => r.user),
    retry: false,
    staleTime: 60_000,
  });
}

export function useLogin() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { email: string; password: string }) => api.post<{ user: StaffUser }>('/auth/login', input).then((r) => r.user),
    onSuccess: (user) => {
      qc.clear();
      qc.setQueryData(staffKeys.me, user);
    },
  });
}

export function useLogout() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.post<void>('/auth/logout'),
    onSettled: () => qc.clear(),
  });
}

export function useChangePassword() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { currentPassword: string; newPassword: string }) =>
      api.post<{ user: StaffUser }>('/auth/change-password', input).then((r) => r.user),
    onSuccess: (user) => qc.setQueryData(staffKeys.me, user),
  });
}

function toQueryString(q: Partial<InterviewListQuery>): string {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(q)) if (v !== undefined && v !== '') p.set(k, String(v));
  return p.toString();
}

export function useInterviewerDashboard() {
  return useQuery({ queryKey: staffKeys.dashboard, queryFn: () => api.get<InterviewerDashboard>('/interviewer/dashboard') });
}

export function useInterviewList(q: Partial<InterviewListQuery>) {
  return useQuery({
    queryKey: staffKeys.interviews(q),
    queryFn: () => api.get<Paginated<InterviewListItem>>(`/interviewer/interviews?${toQueryString(q)}`),
    placeholderData: (prev) => prev,
  });
}

export function useInterviewDetail(bookingId: string) {
  return useQuery({ queryKey: staffKeys.interview(bookingId), queryFn: () => api.get<InterviewDetail>(`/interviewer/interviews/${bookingId}`) });
}

export function useSaveMeetingLink(bookingId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (meetingLink: string) =>
      api.patch<{ meetingLink: string; emailStatus: 'sent' | 'failed' | 'unchanged' }>(`/interviewer/interviews/${bookingId}/meeting-link`, { meetingLink }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: staffKeys.interview(bookingId) });
      void qc.invalidateQueries({ queryKey: ['interviewer', 'interviews'] });
    },
  });
}

export function useSaveEvaluation(bookingId: string, isUpdate: boolean) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: EvaluationInput) =>
      (isUpdate ? api.patch : api.post)<InterviewDetail>(`/interviewer/interviews/${bookingId}/evaluation`, input),
    onSuccess: (detail) => {
      qc.setQueryData(staffKeys.interview(bookingId), detail);
      void qc.invalidateQueries({ queryKey: ['interviewer', 'interviews'] });
      void qc.invalidateQueries({ queryKey: staffKeys.dashboard });
    },
  });
}

/** Fetch a resume with the staff cookie and return an object URL (revoke it when done). */
export async function fetchResumeObjectUrl(path: string): Promise<string> {
  const base = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/$/, '') ?? '/api';
  const res = await fetch(`${base}${path}`, { credentials: 'include' });
  if (!res.ok) throw new Error('Resume could not be loaded');
  return URL.createObjectURL(new Blob([await res.arrayBuffer()], { type: 'application/pdf' }));
}

// ---------- Admin ----------

export function useInterviewerAccounts() {
  return useQuery({
    queryKey: staffKeys.interviewers,
    queryFn: () => api.get<{ items: InterviewerAccount[] }>('/admin/interviewers').then((r) => r.items),
  });
}

export function useCreateInterviewer() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { name: string; email: string }) =>
      api.post<{ interviewer: InterviewerAccount; setupEmail: 'sent' | 'failed' }>('/admin/interviewers', input),
    onSuccess: () => void qc.invalidateQueries({ queryKey: staffKeys.interviewers }),
  });
}

export function useUpdateInterviewer() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...input }: { id: string; name?: string; isActive?: boolean }) =>
      api.patch<{ interviewer: InterviewerAccount }>(`/admin/interviewers/${id}`, input),
    onSuccess: () => void qc.invalidateQueries({ queryKey: staffKeys.interviewers }),
  });
}

export function useSendPasswordLink() {
  return useMutation({
    mutationFn: (id: string) => api.post<{ emailStatus: 'sent' | 'failed' }>(`/admin/interviewers/${id}/password-link`),
  });
}
