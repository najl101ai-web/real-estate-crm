import React from 'react';
import { humanizeCode } from '@/lib/format';

type Tone = 'slate' | 'rose' | 'amber' | 'emerald' | 'sky' | 'navy';

const TONE_CLASSES: Record<Tone, string> = {
  slate: 'bg-slate-100 text-slate-700 border-slate-200/80',
  rose: 'bg-rose-50 text-rose-700 border-rose-200/80',
  amber: 'bg-amber-50 text-amber-800 border-amber-200/80',
  emerald: 'bg-emerald-50 text-emerald-700 border-emerald-200/80',
  sky: 'bg-blue-50 text-blue-700 border-blue-200/80',
  navy: 'bg-slate-900/5 text-slate-900 border-slate-900/15',
};

const DOT_CLASSES: Record<Tone, string> = {
  slate: 'bg-slate-400',
  rose: 'bg-rose-500',
  amber: 'bg-amber-500',
  emerald: 'bg-emerald-500',
  sky: 'bg-blue-600',
  navy: 'bg-slate-800',
};

export function Badge({
  children,
  tone = 'slate',
  dot = false,
  className = '',
}: {
  children: React.ReactNode;
  tone?: Tone;
  dot?: boolean;
  className?: string;
}) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11px] font-medium whitespace-nowrap ${TONE_CLASSES[tone]} ${className}`}
    >
      {dot && <span className={`h-1.5 w-1.5 rounded-full ${DOT_CLASSES[tone]}`} aria-hidden="true" />}
      {children}
    </span>
  );
}

export function PriorityBadge({ priority }: { priority: string | null | undefined }) {
  const norm = (priority ?? '').toLowerCase();
  const tone: Tone =
    norm === 'high' ? 'rose' : norm === 'medium' ? 'amber' : norm === 'low' ? 'emerald' : 'slate';
  return (
    <Badge tone={tone} dot>
      {priority ? humanizeCode(priority) : 'Unclassified'}
    </Badge>
  );
}

export function LeadStatusBadge({ status }: { status: string | null | undefined }) {
  const norm = (status ?? '').toLowerCase();
  let tone: Tone = 'slate';
  if (norm === 'won') tone = 'emerald';
  else if (norm === 'lost' || norm === 'closed') tone = 'rose';
  else if (norm === 'negotiation' || norm === 'site_visit_scheduled') tone = 'navy';
  else if (norm === 'followup_scheduled' || norm === 'discussion_in_progress') tone = 'sky';
  else if (norm === 'new' || norm === 'awaiting_response') tone = 'amber';
  return <Badge tone={tone}>{humanizeCode(status, 'Unknown')}</Badge>;
}

export function AvailabilityBadge({ status }: { status: string | null | undefined }) {
  const norm = (status ?? '').toLowerCase();
  let tone: Tone = 'slate';
  if (norm === 'available') tone = 'emerald';
  else if (norm === 'with_customer') tone = 'sky';
  else if (norm === 'at_site_visit') tone = 'amber';
  else if (norm === 'unavailable') tone = 'rose';
  return (
    <Badge tone={tone} dot>
      {humanizeCode(status, 'Unknown')}
    </Badge>
  );
}

export function PropertyStatusBadge({ status }: { status: string | null | undefined }) {
  const norm = (status ?? '').toLowerCase();
  const tone: Tone =
    norm === 'available'
      ? 'emerald'
      : norm === 'reserved'
        ? 'amber'
        : norm === 'sold'
          ? 'navy'
          : 'slate';
  return (
    <Badge tone={tone} dot>
      {humanizeCode(status, 'Unknown')}
    </Badge>
  );
}

export function VisitStatusBadge({ status }: { status: string | null | undefined }) {
  const norm = (status ?? '').toLowerCase();
  const tone: Tone =
    norm === 'completed'
      ? 'emerald'
      : norm === 'ongoing'
        ? 'amber'
        : norm === 'scheduled' || norm === 'rescheduled'
          ? 'sky'
          : norm === 'cancelled'
            ? 'rose'
            : 'slate';
  return (
    <Badge tone={tone} dot>
      {humanizeCode(status, 'Unknown')}
    </Badge>
  );
}
