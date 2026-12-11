'use client';

import React from 'react';
import Link from 'next/link';
import { RotateCcw, ShieldAlert, Sparkles } from 'lucide-react';
import { useDemo } from '@/components/demo/DemoProvider';
import { Badge } from '@/components/ui/Badge';
import { AlertBanner } from '@/components/ui/Feedback';

export function DemoBanner() {
  const { activeRole, switchRole, resetDemo, resetNotice, dismissResetNotice } = useDemo();

  return (
    <div className="border-b border-amber-200/90 bg-amber-50/90 px-4 py-3 text-xs text-amber-950 sm:px-6">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-start gap-2.5">
          <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-amber-300/80 bg-white text-amber-700 shadow-2xs">
            <ShieldAlert className="h-4 w-4" aria-hidden="true" />
          </span>
          <div className="min-w-0 space-y-0.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold text-amber-950">Public Portfolio Demo Mode</span>
              <Badge tone="sky">
                <Sparkles className="h-3 w-3" aria-hidden="true" />
                Synthetic Browser-Local Data
              </Badge>
            </div>
            <p className="text-[11px] leading-relaxed text-amber-900 sm:text-xs">
              Live AI processing, background n8n automations, email, and Telegram notifications are
              disabled in the public demo. Changes are saved only in your browser and never touch
              production data or credentials.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label="Switch demo role"
            className="inline-flex rounded-lg border border-amber-300/80 bg-white p-0.5 shadow-2xs"
          >
            <button
              type="button"
              onClick={() => switchRole('manager')}
              aria-pressed={activeRole === 'manager'}
              className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                activeRole === 'manager'
                  ? 'bg-[#0F172A] text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Manager View
            </button>
            <button
              type="button"
              onClick={() => switchRole('salesperson')}
              aria-pressed={activeRole === 'salesperson'}
              className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                activeRole === 'salesperson'
                  ? 'bg-[#0F172A] text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Salesperson View
            </button>
          </div>

          <button
            type="button"
            onClick={resetDemo}
            className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-[11px] font-semibold text-amber-950 shadow-2xs transition hover:bg-amber-100/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-600/40"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            Reset Demo Data
          </button>

          <Link
            href="/login"
            className="inline-flex items-center rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-[11px] font-semibold text-slate-700 shadow-2xs transition hover:bg-slate-50 hover:text-slate-900"
          >
            Exit to Sign In
          </Link>
        </div>
      </div>

      {resetNotice && (
        <div className="mx-auto mt-2.5 flex max-w-7xl items-center justify-between gap-2">
          <div className="flex-1">
            <AlertBanner tone="success" message={resetNotice} />
          </div>
          <button
            type="button"
            onClick={dismissResetNotice}
            className="shrink-0 rounded-md px-2 py-1 text-[11px] font-medium text-emerald-900 hover:bg-emerald-100"
          >
            Dismiss
          </button>
        </div>
      )}
    </div>
  );
}
