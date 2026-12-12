import clsx from 'clsx';
import { Bell, Clock, GraduationCap, LogOut, Menu, PanelLeftClose, PanelLeftOpen, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { homeFor, useAuth } from '../../context/AuthContext';
import { NAV, ROLE_LABEL } from '../../constants/navigation';
import { useApi } from '../../hooks/useApi';
import { fmtDateTime } from '../../utils/format';
import { ConfirmDialog } from '../common/ui';

function Brand({ collapsed }) {
  return (
    <div className="flex items-center gap-2.5 px-4 py-5">
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white/10">
        <GraduationCap className="h-5 w-5 text-white" aria-hidden />
      </span>
      {!collapsed && (
        <div>
          <p className="text-sm font-semibold leading-tight text-white">UniversityOS</p>
          <p className="text-[11px] text-brand-200">COMSATS Abbottabad</p>
        </div>
      )}
    </div>
  );
}

function NavItems({ items, collapsed, onNavigate, onLogout }) {
  return (
    <nav className="flex flex-1 flex-col gap-0.5 overflow-y-auto px-2 pb-4" aria-label="Main">
      {items.map(({ to, label, icon: Icon, end }) => (
        <NavLink
          key={to}
          to={to}
          end={end}
          onClick={onNavigate}
          title={collapsed ? label : undefined}
          className={({ isActive }) =>
            clsx('group flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors', isActive ? 'bg-white/15 text-white' : 'text-brand-100 hover:bg-white/10 hover:text-white', collapsed && 'justify-center px-2')
          }
        >
          <Icon className="h-[18px] w-[18px] shrink-0" aria-hidden />
          {!collapsed && <span className="truncate">{label}</span>}
        </NavLink>
      ))}
      <button onClick={onLogout} title={collapsed ? 'Logout' : undefined} className={clsx('mt-2 flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium text-brand-100 hover:bg-white/10 hover:text-white', collapsed && 'justify-center px-2')}>
        <LogOut className="h-[18px] w-[18px]" aria-hidden />
        {!collapsed && 'Logout'}
      </button>
    </nav>
  );
}

export default function AppLayout() {
  const { user, logout, registrationClock } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [confirmLogout, setConfirmLogout] = useState(false);
  const items = NAV[user.role];
  const { data: unread } = useApi('/notifications/unread-count', { poll: 30_000, deps: [location.pathname] });

  useEffect(() => setMobileOpen(false), [location.pathname]);

  const doLogout = async () => {
    await logout();
    navigate('/login', { replace: true });
  };
  const current = items.find((i) => (i.end ? location.pathname === i.to : location.pathname.startsWith(i.to)))?.label ?? '';

  return (
    <div className="flex min-h-screen">
      {/* Desktop sidebar */}
      <aside className={clsx('sticky top-0 hidden h-screen flex-col bg-brand-900 transition-[width] duration-200 lg:flex', collapsed ? 'w-[72px]' : 'w-64')}>
        <Brand collapsed={collapsed} />
        <NavItems items={items} collapsed={collapsed} onLogout={() => setConfirmLogout(true)} />
      </aside>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-40 lg:hidden" role="dialog" aria-modal="true">
          <div className="absolute inset-0 bg-slate-900/50" onClick={() => setMobileOpen(false)} aria-hidden />
          <aside className="relative flex h-full w-72 flex-col bg-brand-900">
            <button className="absolute right-3 top-5 rounded-md p-1 text-brand-100 hover:bg-white/10" onClick={() => setMobileOpen(false)} aria-label="Close menu">
              <X className="h-5 w-5" />
            </button>
            <Brand />
            <NavItems items={items} onNavigate={() => setMobileOpen(false)} onLogout={() => setConfirmLogout(true)} />
          </aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-16 items-center gap-3 border-b border-slate-200 bg-white/90 px-4 backdrop-blur sm:px-6">
          <button className="rounded-md p-1.5 text-slate-600 hover:bg-slate-100 lg:hidden" onClick={() => setMobileOpen(true)} aria-label="Open menu">
            <Menu className="h-5 w-5" />
          </button>
          <button className="hidden rounded-md p-1.5 text-slate-500 hover:bg-slate-100 lg:block" onClick={() => setCollapsed((c) => !c)} aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}>
            {collapsed ? <PanelLeftOpen className="h-5 w-5" /> : <PanelLeftClose className="h-5 w-5" />}
          </button>
          <p className="truncate text-sm font-medium text-slate-500">{current}</p>
          <div className="ml-auto flex items-center gap-2">
            <Link to={`${homeFor(user.role)}/notifications`} className="relative rounded-full p-2 text-slate-500 hover:bg-slate-100" aria-label={`Notifications${unread?.unread ? `, ${unread.unread} unread` : ''}`}>
              <Bell className="h-5 w-5" />
              {unread?.unread > 0 && <span className="absolute right-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-500 px-1 text-[10px] font-bold text-white">{unread.unread > 99 ? '99+' : unread.unread}</span>}
            </Link>
            <div className="hidden text-right sm:block">
              <p className="text-sm font-medium leading-tight text-slate-800">{user.name}</p>
              <p className="text-xs text-slate-500">
                {ROLE_LABEL[user.role]} · {user.rollNumber}
              </p>
            </div>
            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-brand-100 text-sm font-semibold text-brand-800" aria-hidden>
              {user.name
                .replace(/^(Dr\.|Prof\.)\s*/, '')
                .split(' ')
                .map((p) => p[0])
                .slice(0, 2)
                .join('')}
            </span>
          </div>
        </header>
        {registrationClock && (
          <div className="flex items-center gap-2 border-b border-amber-200 bg-amber-50 px-4 py-1.5 text-xs text-amber-900 sm:px-6" role="status">
            <Clock className="h-3.5 w-3.5" aria-hidden />
            Demo registration clock active: registration windows and slots are evaluated as of <strong>{fmtDateTime(registrationClock)}</strong>.
          </div>
        )}
        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 lg:px-8">
          <Outlet />
        </main>
      </div>
      <ConfirmDialog open={confirmLogout} onClose={() => setConfirmLogout(false)} onConfirm={doLogout} title="Log out?" message="You will need to sign in again to access your portal." confirmLabel="Log out" />
    </div>
  );
}
