import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  AvailabilityResponse,
  BookingConfirmedResponse,
  CandidateDetailsResponse,
  ConfirmBookingInput,
  RescheduleBookingInput,
} from '@dv/shared';
import { api } from './api';

export const bookingKeys = {
  details: ['booking', 'details'] as const,
  availability: ['booking', 'availability'] as const,
};

export function useCandidateDetails(enabled = true) {
  return useQuery({
    queryKey: bookingKeys.details,
    queryFn: () => api.get<CandidateDetailsResponse>('/booking/details'),
    enabled,
    retry: false,
  });
}

export function useAvailability(enabled = true) {
  return useQuery({
    queryKey: bookingKeys.availability,
    queryFn: () => api.get<AvailabilityResponse>('/booking/availability'),
    enabled,
    staleTime: 15_000,
    refetchInterval: 60_000,
  });
}

/** A fresh idempotency key per user action: retries of the same request replay its result. */
function idempotencyKey(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export function useBookingMutation(kind: 'confirm' | 'reschedule') {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: ConfirmBookingInput | RescheduleBookingInput) =>
      api.post<BookingConfirmedResponse>(`/booking/${kind}`, input, { headers: { 'Idempotency-Key': idempotencyKey() } }),
    onSuccess: (data) => {
      qc.setQueryData(bookingKeys.details, data);
      void qc.invalidateQueries({ queryKey: bookingKeys.availability });
    },
  });
}

export function exchangeBookingToken(token: string) {
  return api.post<CandidateDetailsResponse>('/booking/session', { token });
}
