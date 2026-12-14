import { useQuery } from '@tanstack/react-query';
import { api } from '../services/api';

/** Privacy policy / terms, editable by the administrator. Rendered as plain text (never as HTML). */
export function LegalPage({ kind }: { kind: 'privacy' | 'terms' }) {
  const q = useQuery({
    queryKey: ['public', 'legal', kind],
    queryFn: () => api.get<{ content: string }>(`/public/legal/${kind}`),
  });
  return (
    <article className="mx-auto max-w-3xl px-4 py-12 sm:px-6">
      <h1 className="text-2xl font-bold text-brand-navy">{kind === 'privacy' ? 'Privacy Policy' : 'Terms and Conditions'}</h1>
      {q.isPending && <p className="mt-6 text-slate-500">Loading…</p>}
      {q.isError && <p className="mt-6 text-red-700">This page could not be loaded.</p>}
      {q.data && <div className="mt-6 whitespace-pre-wrap leading-relaxed text-slate-700">{q.data.content}</div>}
    </article>
  );
}
