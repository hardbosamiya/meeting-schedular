import { useQuery } from '@tanstack/react-query';
import type { PublicDomain, PublicField, PublicSettings } from '@dv/shared';
import { api } from './api';

export function usePublicDomains() {
  return useQuery({
    queryKey: ['public', 'domains'],
    queryFn: () => api.get<{ items: PublicDomain[] }>('/public/domains').then((r) => r.items),
    staleTime: 5 * 60_000,
  });
}

export function usePublicFields() {
  return useQuery({
    queryKey: ['public', 'fields'],
    queryFn: () => api.get<{ items: PublicField[] }>('/public/fields').then((r) => r.items),
    staleTime: 5 * 60_000,
  });
}

export function usePublicSettings() {
  return useQuery({
    queryKey: ['public', 'settings'],
    queryFn: () => api.get<PublicSettings>('/public/settings'),
    staleTime: 5 * 60_000,
  });
}
