import { Suspense, createContext, lazy, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { ApplicationCreatedResponse } from '@dv/shared';

// The form and booking popups (with their validation and phone-number libraries) are loaded on
// demand, keeping the landing page small. They are preloaded once the browser is idle.
const loadApplicationModal = () => import('./ApplicationModal');
const loadBookingModal = () => import('../booking/BookingModal');
const ApplicationModal = lazy(() => loadApplicationModal().then((m) => ({ default: m.ApplicationModal })));
const BookingModal = lazy(() => loadBookingModal().then((m) => ({ default: m.BookingModal })));

function ModalLoading() {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40" role="status" aria-label="Loading">
      <span className="size-10 animate-spin rounded-full border-4 border-white/40 border-t-white" />
    </div>
  );
}

export type ApplyTab = 'internship_domain' | 'ai_in_my_field';

export interface OpenApplyOptions {
  tab?: ApplyTab;
  /** Pre-select this internship domain (the candidate can still add more). */
  domainSlug?: string;
}

interface ApplyModalApi {
  openApply: (options?: OpenApplyOptions) => void;
}

const ApplyModalContext = createContext<ApplyModalApi | null>(null);

/**
 * Provides openApply() to every "Apply Now" button and renders the two popups:
 * the application form, then (automatically on success) the interview booking popup.
 */
export function ApplyModalProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [request, setRequest] = useState<OpenApplyOptions & { nonce: number }>({ nonce: 0 });
  const [submitted, setSubmitted] = useState<ApplicationCreatedResponse | null>(null);
  const [used, setUsed] = useState(false);

  useEffect(() => {
    const preload = () => {
      void loadApplicationModal();
      void loadBookingModal();
    };
    const w = window as Window & { requestIdleCallback?: (cb: () => void) => number };
    if (w.requestIdleCallback) w.requestIdleCallback(preload);
    else setTimeout(preload, 2000);
  }, []);

  const openApply = useCallback((options: OpenApplyOptions = {}) => {
    setRequest((r) => ({ ...options, nonce: r.nonce + 1 }));
    setUsed(true);
    setOpen(true);
  }, []);

  const value = useMemo(() => ({ openApply }), [openApply]);

  return (
    <ApplyModalContext.Provider value={value}>
      {children}
      {used && (
        <Suspense fallback={<ModalLoading />}>
          <ApplicationModal
            open={open}
            onClose={() => setOpen(false)}
            request={request}
            onSubmitted={(result) => {
              setOpen(false);
              // Let the first popup animate out before the booking popup opens.
              setTimeout(() => setSubmitted(result), 200);
            }}
          />
          <BookingModal application={submitted} onClose={() => setSubmitted(null)} />
        </Suspense>
      )}
    </ApplyModalContext.Provider>
  );
}

export function useApplyModal(): ApplyModalApi {
  const ctx = useContext(ApplyModalContext);
  if (!ctx) throw new Error('useApplyModal must be used inside ApplyModalProvider');
  return ctx;
}
