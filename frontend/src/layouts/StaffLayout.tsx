import { useEffect, useState } from 'react';
import { Link, Navigate, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  Award,
  CalendarDays,
  FileSpreadsheet,
  FileText,
  Grid3x3,
  Mail,
  ScrollText,
  Settings,
  CalendarCheck,
  CalendarClock,
  ClipboardCheck,
  ClipboardList,
  LayoutDashboard,
  ListChecks,
  LogOut,
  Menu,
  UserCircle,
  Users,
  X,
  type LucideIcon,
} from 'lucide-react';
import type { Role } from '@dv/shared';
import { Logo } from '../components/Logo';
import { ToastProvider } from '../components/Toast';
import { Spinner } from '../components/ui';
import { useLogout, useMe } from '../services/staffApi';
import { homeFor } from '../pages/staff/AuthPages';

interface NavItem {
  to: string;
  label: string;
  Icon: LucideIcon;
  end?: boolean;
}

const NAV: Record<Role, NavItem[]> = {
  interviewer: [
    { to: '/interviewer', label: 'Dashboard', Icon: LayoutDashboard, end: true },
    { to: '/interviewer/today', label: "Today's Interviews", Icon: CalendarCheck },
    { to: '/interviewer/upcoming', label: 'Upcoming Interviews', Icon: CalendarClock },
    { to: '/interviewer/interviews', label: 'All Interviews', Icon: ClipboardList, end: true },
    { to: '/interviewer/completed', label: 'Completed Interviews', Icon: ListChecks },
    { to: '/interviewer/evaluations', label: 'Candidate Evaluations', Icon: ClipboardCheck },
    { to: '/interviewer/profile', label: 'Profile', Icon: UserCircle },
  ],
  admin: [
    { to: '/admin', label: 'Dashboard', Icon: LayoutDashboard, end: true },
    { to: '/admin/applications', label: 'Applications', Icon: FileText },
    { to: '/admin/bookings', label: 'Interview Bookings', Icon: ClipboardList },
    { to: '/admin/calendar', label: 'Interview Calendar', Icon: CalendarDays },
    { to: '/admin/interviewers', label: 'Interviewers', Icon: Users },
    { to: '/admin/eligibility', label: 'Domain Eligibility', Icon: Grid3x3 },
    { to: '/admin/evaluations', label: 'Evaluations', Icon: ClipboardCheck },
    { to: '/admin/selected', label: 'Selected Candidates', Icon: Award },
    { to: '/admin/email-logs', label: 'Email Logs', Icon: Mail },
    { to: '/admin/reports', label: 'Reports and Exports', Icon: FileSpreadsheet },
    { to: '/admin/settings', label: 'Website Settings', Icon: Settings },
    { to: '/admin/audit-logs', label: 'Audit Logs', Icon: ScrollText },
    { to: '/admin/profile', label: 'Profile', Icon: UserCircle },
  ],
};

/** Authenticated shell for staff: checks the session and role, then renders the sidebar and page. */
export function StaffLayout({ role }: { role: Role }) {
  const me = useMe();
  const logout = useLogout();
  const navigate = useNavigate();
  const location = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);
  useEffect(() => setMenuOpen(false), [location.pathname]);

  if (me.isPending) return <div className="p-8"><Spinner /></div>;
  if (!me.data) return <Navigate to={`/staff/login?next=${encodeURIComponent(location.pathname)}`} replace />;
  if (me.data.mustChangePassword) return <Navigate to="/staff/change-password" replace />;
  if (me.data.role !== role) return <Navigate to={homeFor(me.data)} replace />;

  const signOut = async () => {
    await logout.mutateAsync().catch(() => undefined);
    navigate('/staff/login', { replace: true });
  };

  const nav = (
    <nav aria-label="Staff" className="flex flex-1 flex-col gap-1">
      {NAV[role].map(({ to, label, Icon, end }) => (
        <NavLink
          key={to}
          to={to}
          end={end}
          className={({ isActive }) =>
            `flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition ${
              isActive ? 'bg-white/15 text-white' : 'text-white/75 hover:bg-white/10 hover:text-white'
            }`
          }
        >
          <Icon className="size-5 shrink-0" aria-hidden /> {label}
        </NavLink>
      ))}
      <button type="button" onClick={signOut} className="mt-auto flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium text-white/75 hover:bg-white/10 hover:text-white">
        <LogOut className="size-5" aria-hidden /> Logout
      </button>
    </nav>
  );

  return (
    <ToastProvider>
      <div className="min-h-dvh bg-slate-50 lg:flex">
        <aside className="sticky top-0 hidden h-dvh w-64 shrink-0 flex-col overflow-y-auto bg-brand-navy p-4 lg:flex">
          <Link to={homeFor(me.data)} className="mb-6 rounded-xl bg-white px-3 py-2">
            <Logo className="h-9 w-auto" />
          </Link>
          {nav}
        </aside>

        <header className="flex items-center justify-between bg-brand-navy px-4 py-3 lg:hidden">
          <Link to={homeFor(me.data)} className="rounded-lg bg-white px-2 py-1">
            <Logo className="h-7 w-auto" />
          </Link>
          <button type="button" className="rounded-lg p-2 text-white" aria-label={menuOpen ? 'Close menu' : 'Open menu'} aria-expanded={menuOpen} onClick={() => setMenuOpen((o) => !o)}>
            {menuOpen ? <X className="size-6" aria-hidden /> : <Menu className="size-6" aria-hidden />}
          </button>
        </header>
        {menuOpen && <div className="flex flex-col bg-brand-navy px-4 pb-4 lg:hidden">{nav}</div>}

        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-end gap-3 border-b border-slate-200 bg-white px-4 py-3 text-sm sm:px-8">
            <span className="text-slate-600">
              {me.data.name} · <span className="capitalize">{me.data.role}</span>
            </span>
          </div>
          <main className="mx-auto max-w-6xl px-4 py-6 sm:px-8 sm:py-8">
            <Outlet />
          </main>
        </div>
      </div>
    </ToastProvider>
  );
}
