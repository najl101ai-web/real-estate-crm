import React from 'react';
import { AlertCircle, CheckCircle2, Info, Inbox } from 'lucide-react';

export function AlertBanner({
  tone = 'info',
  title,
  message,
}: {
  tone?: 'info' | 'success' | 'warning' | 'error';
  title?: string;
  message: string;
}) {
  const styles = {
    info: 'border-blue-200 bg-blue-50/80 text-blue-950',
    success: 'border-emerald-200 bg-emerald-50/80 text-emerald-950',
    warning: 'border-amber-200 bg-amber-50/80 text-amber-950',
    error: 'border-rose-200 bg-rose-50/80 text-rose-950',
  }[tone];

  const iconColor = {
    info: 'text-blue-600',
    success: 'text-emerald-600',
    warning: 'text-amber-600',
    error: 'text-rose-600',
  }[tone];

  const Icon =
    tone === 'success' ? CheckCircle2 : tone === 'error' || tone === 'warning' ? AlertCircle : Info;

  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className={`flex items-start gap-2.5 rounded-xl border px-4 py-3 text-xs leading-relaxed sm:text-sm ${styles}`}
    >
      <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${iconColor}`} aria-hidden="true" />
      <div className="min-w-0">
        {title && <p className="font-semibold">{title}</p>}
        <p className="opacity-95">{message}</p>
      </div>
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="rounded-xl border border-dashed border-slate-300/90 bg-slate-50/50 px-6 py-10 text-center">
      <div className="mx-auto mb-3 flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-400">
        <Inbox className="h-4 w-4" aria-hidden="true" />
      </div>
      <p className="text-sm font-semibold text-slate-800">{title}</p>
      <p className="mx-auto mt-1 max-w-md text-xs text-slate-500">{description}</p>
      {action && <div className="mt-4 flex justify-center">{action}</div>}
    </div>
  );
}
