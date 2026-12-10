import React from 'react';
import Link from 'next/link';
import { ui } from '@/components/ui/Styles';

export function SectionCard({
  title,
  subtitle,
  icon,
  actions,
  children,
  className = '',
}: {
  title?: string;
  subtitle?: string;
  icon?: React.ReactNode;
  actions?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section className={`${ui.card} p-5 ${className}`}>
      {(title || actions) && (
        <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            {title && (
              <div className="flex items-center gap-2">
                {icon && (
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-700">
                    {icon}
                  </span>
                )}
                <h2 className="text-sm font-semibold text-slate-900 sm:text-base">{title}</h2>
              </div>
            )}
            {subtitle && <p className="mt-1 text-xs text-slate-500">{subtitle}</p>}
          </div>
          {actions && <div className="shrink-0">{actions}</div>}
        </div>
      )}
      {children}
    </section>
  );
}

type KpiAccent = 'blue' | 'amber' | 'rose' | 'emerald' | 'slate';

const ACCENT_STYLES: Record<KpiAccent, string> = {
  blue: 'bg-blue-50 text-blue-600 ring-1 ring-blue-600/15',
  amber: 'bg-amber-50 text-amber-700 ring-1 ring-amber-600/15',
  rose: 'bg-rose-50 text-rose-600 ring-1 ring-rose-600/15',
  emerald: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-600/15',
  slate: 'bg-slate-100 text-slate-600 ring-1 ring-slate-600/10',
};

export function KpiCard({
  label,
  value,
  helper,
  icon,
  accent = 'blue',
  href,
}: {
  label: string;
  value: number | string;
  helper: string;
  icon: React.ReactNode;
  accent?: KpiAccent;
  href?: string;
}) {
  const inner = (
    <div className="flex h-full flex-col justify-between">
      <div className="flex items-start justify-between gap-3">
        <span className="text-xs font-medium text-slate-500">{label}</span>
        <span
          className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${ACCENT_STYLES[accent]}`}
        >
          {icon}
        </span>
      </div>
      <div className="mt-3">
        <p className="text-2xl font-semibold tracking-tight text-slate-900 tabular-nums sm:text-3xl">
          {value}
        </p>
        <p className="mt-1 text-xs text-slate-500">{helper}</p>
      </div>
    </div>
  );

  if (href) {
    return (
      <Link
        href={href}
        className={`${ui.card} block p-4 transition hover:border-slate-300 hover:shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600/40`}
      >
        {inner}
      </Link>
    );
  }

  return <div className={`${ui.card} p-4`}>{inner}</div>;
}
