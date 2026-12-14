import { createBrowserRouter } from 'react-router-dom';
import { PublicLayout } from '../layouts/PublicLayout';
import { HomePage } from '../pages/HomePage';
import { LegalPage } from '../pages/LegalPage';
import { NotFoundPage } from '../pages/NotFoundPage';

/**
 * Application routes. The staff area is loaded lazily, so candidates never download
 * the interviewer and administrator code.
 */
export const router = createBrowserRouter([
  {
    element: <PublicLayout />,
    children: [
      { path: '/', element: <HomePage /> },
      { path: '/booking', lazy: async () => ({ Component: (await import('../pages/BookingPage')).BookingPage }) },
      { path: '/privacy', element: <LegalPage kind="privacy" /> },
      { path: '/terms', element: <LegalPage kind="terms" /> },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
  {
    path: '/staff/login',
    lazy: async () => ({ Component: (await import('../pages/staff/AuthPages')).StaffLoginPage }),
  },
  {
    path: '/staff/forgot-password',
    lazy: async () => ({ Component: (await import('../pages/staff/AuthPages')).ForgotPasswordPage }),
  },
  {
    path: '/staff/reset-password',
    lazy: async () => ({ Component: (await import('../pages/staff/AuthPages')).ResetPasswordPage }),
  },
  {
    path: '/staff/change-password',
    lazy: async () => ({ Component: (await import('../pages/staff/AuthPages')).ForcedPasswordChangePage }),
  },
  {
    path: '/interviewer',
    lazy: async () => {
      const { StaffLayout } = await import('../layouts/StaffLayout');
      return { Component: () => <StaffLayout role="interviewer" /> };
    },
    children: [
      { index: true, lazy: async () => ({ Component: (await import('../pages/interviewer/InterviewerPages')).InterviewerDashboardPage }) },
      { path: 'today', lazy: async () => { const m = await import('../pages/interviewer/InterviewerPages'); return { Component: () => <m.InterviewListPage key="today" view="today" /> }; } },
      { path: 'upcoming', lazy: async () => { const m = await import('../pages/interviewer/InterviewerPages'); return { Component: () => <m.InterviewListPage key="upcoming" view="upcoming" /> }; } },
      { path: 'interviews', lazy: async () => { const m = await import('../pages/interviewer/InterviewerPages'); return { Component: () => <m.InterviewListPage key="all" view="all" /> }; } },
      { path: 'completed', lazy: async () => { const m = await import('../pages/interviewer/InterviewerPages'); return { Component: () => <m.InterviewListPage key="completed" view="completed" /> }; } },
      { path: 'evaluations', lazy: async () => { const m = await import('../pages/interviewer/InterviewerPages'); return { Component: () => <m.InterviewListPage key="evaluations" view="evaluations" /> }; } },
      { path: 'interviews/:bookingId', lazy: async () => ({ Component: (await import('../pages/interviewer/InterviewDetailPage')).InterviewDetailPage }) },
      { path: 'profile', lazy: async () => ({ Component: (await import('../pages/interviewer/InterviewerPages')).StaffProfilePage }) },
    ],
  },
  {
    path: '/admin',
    lazy: async () => {
      const { StaffLayout } = await import('../layouts/StaffLayout');
      return { Component: () => <StaffLayout role="admin" /> };
    },
    children: [
      { index: true, lazy: async () => ({ Component: (await import('../pages/admin/AdminDashboardPage')).AdminDashboardPage }) },
      { path: 'applications', lazy: async () => ({ Component: (await import('../pages/admin/ApplicationsPages')).ApplicationsPage }) },
      { path: 'applications/:id', lazy: async () => ({ Component: (await import('../pages/admin/ApplicationsPages')).ApplicationDetailPage }) },
      { path: 'bookings', lazy: async () => ({ Component: (await import('../pages/admin/BookingsPages')).BookingsPage }) },
      { path: 'bookings/:id', lazy: async () => ({ Component: (await import('../pages/admin/BookingsPages')).AdminBookingDetailPage }) },
      { path: 'calendar', lazy: async () => ({ Component: (await import('../pages/admin/BookingsPages')).CalendarPage }) },
      { path: 'interviewers', lazy: async () => ({ Component: (await import('../pages/admin/InterviewersPage')).InterviewersPage }) },
      { path: 'eligibility', lazy: async () => ({ Component: (await import('../pages/admin/ConfigPages')).EligibilityPage }) },
      { path: 'evaluations', lazy: async () => { const m = await import('../pages/admin/RecordsPages'); return { Component: () => <m.EvaluationsPage key="all" /> }; } },
      { path: 'selected', lazy: async () => { const m = await import('../pages/admin/RecordsPages'); return { Component: () => <m.EvaluationsPage key="selected" fixedStatus="selected" /> }; } },
      { path: 'email-logs', lazy: async () => ({ Component: (await import('../pages/admin/RecordsPages')).EmailLogsPage }) },
      { path: 'reports', lazy: async () => ({ Component: (await import('../pages/admin/RecordsPages')).ReportsPage }) },
      { path: 'settings', lazy: async () => ({ Component: (await import('../pages/admin/ConfigPages')).SettingsPage }) },
      { path: 'audit-logs', lazy: async () => ({ Component: (await import('../pages/admin/RecordsPages')).AuditLogsPage }) },
      { path: 'profile', lazy: async () => ({ Component: (await import('../pages/interviewer/InterviewerPages')).StaffProfilePage }) },
    ],
  },
]);
