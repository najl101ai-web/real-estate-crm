'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  Activity,
  AlertTriangle,
  Building2,
  CalendarClock,
  ClipboardList,
  LayoutDashboard,
  LogOut,
  MapPin,
  Menu,
  Users,
  UserCheck,
  X,
} from 'lucide-react';
import type { SafeStaffMember } from '@/types/database';
import { useCrmRuntime } from '@/lib/crm-runtime';
import { AvailabilityControl } from '@/components/layout/AvailabilityControl';
import { Badge } from '@/components/ui/Badge';

interface NavItem {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}

export function CrmShell({
  staff,
  serverNowMs,
  banner,
  children,
}: {
  staff: SafeStaffMember;
  serverNowMs?: number;
  banner?: React.ReactNode;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const runtime = useCrmRuntime();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  const isManager = staff.role === 'manager';

  const navItems: NavItem[] = isManager
    ? [
        { href: '/', label: 'Overview', icon: LayoutDashboard },
        { href: '/leads', label: 'Leads', icon: ClipboardList },
        { href: '/customers', label: 'Customers', icon: UserCheck },
        { href: '/team', label: 'Team', icon: Users },
        { href: '/properties', label: 'Properties', icon: Building2 },
        { href: '/visits', label: 'Visits', icon: MapPin },
        { href: '/followups', label: 'Follow-ups', icon: CalendarClock },
        { href: '/activity', label: 'Activity', icon: Activity },
        { href: '/notification-failures', label: 'Notification failures', icon: AlertTriangle },
      ]
    : [
        { href: '/', label: 'Overview', icon: LayoutDashboard },
        { href: '/leads', label: 'My leads', icon: ClipboardList },
        { href: '/properties', label: 'Properties', icon: Building2 },
        { href: '/visits', label: 'Visits', icon: MapPin },
        { href: '/followups', label: 'Follow-ups', icon: CalendarClock },
        { href: '/activity', label: 'My activity', icon: Activity },
      ];

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') setMobileOpen(false);
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  async function handleLogout() {
    if (runtime.isDemo) {
      router.push('/login');
      return;
    }
    setLoggingOut(true);
    try {
      await fetch('/api/auth/logout', { method: 'POST' });
    } finally {
      router.push('/login');
      router.refresh();
    }
  }

  const sidebarContent = (
    <div className="flex h-full flex-col overflow-hidden bg-[#0F172A] text-slate-100">
      <div className="flex shrink-0 items-center justify-between border-b border-white/10 px-5 py-4">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-600 text-white shadow-xs">
            <Building2 className="h-4 w-4" aria-hidden="true" />
          </div>
          <div>
            <p className="text-xs font-semibold tracking-wider text-white">REAL ESTATE CRM</p>
            <p className="text-[11px] text-slate-400">Sales Operations</p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          className="rounded-lg p-1 text-slate-400 hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 lg:hidden"
          aria-label="Close navigation menu"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      <nav
        aria-label="Primary CRM navigation"
        className="min-h-0 flex-1 space-y-0.5 overflow-x-hidden overflow-y-auto px-3 py-4"
      >
        <p className="mb-2 px-3 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
          {isManager ? 'Management' : 'Workspace'}
        </p>
        {navItems.map((item) => {
          const targetHref = runtime.href(item.href);
          const active =
            item.href === '/'
              ? pathname === targetHref
              : pathname === targetHref || pathname.startsWith(`${targetHref}/`);
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={targetHref}
              onClick={() => setMobileOpen(false)}
              className={`group flex items-center gap-3 rounded-lg px-3 py-2 text-[13px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                active
                  ? 'bg-white/10 text-white ring-1 ring-white/10'
                  : 'text-slate-300 hover:bg-white/5 hover:text-white'
              }`}
            >
              <Icon
                className={`h-4 w-4 shrink-0 transition-colors ${
                  active ? 'text-blue-400' : 'text-slate-400 group-hover:text-slate-200'
                }`}
                aria-hidden="true"
              />
              <span className="truncate">{item.label}</span>
            </Link>
          );
        })}
      </nav>

      <div className="shrink-0 border-t border-white/10 bg-slate-950/30 px-4 py-4">
        <div className="mb-3 rounded-lg border border-white/10 bg-white/5 px-3 py-2.5">
          <p className="truncate text-xs font-semibold text-white">{staff.full_name}</p>
          <div className="mt-1.5 flex items-center gap-2">
            <span className="inline-flex items-center rounded-md bg-blue-500/20 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-blue-200 ring-1 ring-blue-400/25">
              {staff.role}
            </span>
            {staff.service_areas && (
              <span className="truncate text-[11px] text-slate-400">{staff.service_areas}</span>
            )}
          </div>
        </div>
        <button
          type="button"
          onClick={handleLogout}
          disabled={loggingOut}
          className="flex w-full items-center justify-center gap-2 rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-xs font-medium text-slate-200 transition hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:opacity-60"
        >
          <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
          {runtime.isDemo ? 'Exit Demo' : loggingOut ? 'Signing out...' : 'Sign out'}
        </button>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-[#F8FAFC]">
      {/* Desktop Sidebar */}
      <aside className="hidden border-r border-slate-800/80 lg:sticky lg:top-0 lg:block lg:h-screen lg:w-64 lg:shrink-0 lg:self-start">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-900/60 backdrop-blur-[1px]"
            onClick={() => setMobileOpen(false)}
            aria-hidden="true"
          />
          <div className="relative z-10 h-full w-72 max-w-[85vw] shadow-xl">{sidebarContent}</div>
        </div>
      )}

      {/* Main Content */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 border-b border-slate-200/90 bg-white/95 px-4 py-3 backdrop-blur-xs sm:px-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => setMobileOpen(true)}
                className="rounded-lg border border-slate-200 bg-white p-2 text-slate-700 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600/40 lg:hidden"
                aria-label="Open navigation menu"
              >
                <Menu className="h-4 w-4" />
              </button>
              <div className="flex items-center gap-2">
                <Badge tone="sky">IST (Asia/Kolkata)</Badge>
                <span className="hidden text-xs font-medium text-slate-500 sm:inline">
                  {isManager ? 'Manager Workspace' : 'Salesperson Workspace'}
                </span>
              </div>
            </div>

            <AvailabilityControl
              initialStatus={staff.availability_status}
              initialUpdatedAt={staff.availability_updated_at}
              initialNowMs={serverNowMs}
            />
          </div>
        </header>

        {banner}

        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6">{children}</main>
      </div>
    </div>
  );
}
