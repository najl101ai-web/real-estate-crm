'use client';

import React, { useMemo, useState } from 'react';
import {
  CalendarClock,
  CheckCircle2,
  History,
  Inbox,
  MapPin,
  MessageSquare,
  Sparkles,
  XCircle,
} from 'lucide-react';
import { formatIST, humanizeCode } from '@/lib/format';
import {
  buildCustomerActivityTimeline,
  type CustomerTimelineEvent,
  type CustomerTimelineEventKind,
} from '@/lib/timeline';
import type {
  LeadActivityRow,
  PropertyRow,
  SafeStaffMember,
  SiteVisitRow,
} from '@/types/database';
import { Badge, VisitStatusBadge } from '@/components/ui/Badge';
import { SectionCard } from '@/components/ui/Card';
import { AlertBanner, EmptyState } from '@/components/ui/Feedback';

type TimelineFilter = 'all' | 'interaction' | 'site_visit';

const EVENT_NODE_STYLES: Record<
  CustomerTimelineEventKind,
  { iconBg: string; border: string; icon: React.ReactNode }
> = {
  interaction: {
    iconBg: 'border-blue-200 bg-blue-50 text-blue-700',
    border: 'border-slate-200/80 bg-white',
    icon: <MessageSquare className="h-3.5 w-3.5" />,
  },
  ai_interaction: {
    iconBg: 'border-sky-200 bg-sky-50 text-sky-700',
    border: 'border-sky-200/70 bg-white',
    icon: <Sparkles className="h-3.5 w-3.5" />,
  },
  repeat_enquiry: {
    iconBg: 'border-slate-200 bg-slate-100 text-slate-600',
    border: 'border-slate-200/80 bg-slate-50/70',
    icon: <Inbox className="h-3.5 w-3.5" />,
  },
  site_visit_scheduled: {
    iconBg: 'border-sky-200 bg-sky-50 text-sky-700',
    border: 'border-slate-200/80 bg-white',
    icon: <CalendarClock className="h-3.5 w-3.5" />,
  },
  site_visit_started: {
    iconBg: 'border-amber-200 bg-amber-50 text-amber-700',
    border: 'border-amber-200/70 bg-amber-50/20',
    icon: <MapPin className="h-3.5 w-3.5" />,
  },
  site_visit_completed: {
    iconBg: 'border-emerald-200 bg-emerald-50 text-emerald-700',
    border: 'border-emerald-200/70 bg-emerald-50/20',
    icon: <CheckCircle2 className="h-3.5 w-3.5" />,
  },
  site_visit_cancelled: {
    iconBg: 'border-rose-200 bg-rose-50 text-rose-700',
    border: 'border-rose-200/70 bg-rose-50/20',
    icon: <XCircle className="h-3.5 w-3.5" />,
  },
};

function renderTimestamp(iso: string | null): string {
  if (!iso) return 'Timestamp not recorded';
  const formatted = formatIST(iso);
  return formatted === '—' ? 'Timestamp not recorded' : `${formatted} IST`;
}

function TimelineEventCard({ event }: { event: CustomerTimelineEvent }) {
  const style = EVENT_NODE_STYLES[event.kind];
  const isSiteVisit = event.category === 'site_visit';
  const isRepeat = event.kind === 'repeat_enquiry';
  const isAi = event.kind === 'ai_interaction';
  const hasAiSummary = Boolean(
    event.parsedAiNotes?.aiSummary || event.parsedAiNotes?.aiRequirements.length,
  );

  return (
    <li className="relative pl-10 sm:pl-11">
      <span
        aria-hidden="true"
        className={`absolute top-3.5 left-0 z-10 flex h-8 w-8 items-center justify-center rounded-full border shadow-2xs ${style.iconBg}`}
      >
        {style.icon}
      </span>

      <div className={`rounded-lg border p-3.5 text-xs shadow-xs transition-colors ${style.border}`}>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-semibold text-slate-900">
              {isSiteVisit && event.propertyName
                ? `${event.title} — ${event.propertyName}`
                : event.title}
            </span>

            {isSiteVisit ? (
              <>
                <Badge tone="sky">Site Visit</Badge>
                {event.visitStatus && <VisitStatusBadge status={event.visitStatus} />}
                {event.outcome && (
                  <Badge tone="emerald">Outcome: {humanizeCode(event.outcome)}</Badge>
                )}
              </>
            ) : (
              <>
                {isAi && <Badge tone="sky">AI-Analyzed Interaction</Badge>}
                {!isRepeat && !isAi && <Badge tone="slate">Interaction</Badge>}
                {event.activityStatus && (
                  <Badge
                    tone={
                      event.activityStatus === 'completed'
                        ? 'emerald'
                        : event.activityStatus === 'ongoing'
                          ? 'amber'
                          : 'slate'
                    }
                    dot
                  >
                    {humanizeCode(event.activityStatus)}
                  </Badge>
                )}
                {event.outcome && !isRepeat && (
                  <Badge tone="navy">{humanizeCode(event.outcome)}</Badge>
                )}
                {event.followupStatus && event.followupStatus !== 'none' && (
                  <Badge tone={event.followupStatus === 'pending' ? 'amber' : 'slate'}>
                    Follow-up: {humanizeCode(event.followupStatus)}
                  </Badge>
                )}
              </>
            )}
          </div>

          <time
            dateTime={event.occurredAt ?? undefined}
            className="shrink-0 tabular-nums text-[11px] font-medium text-slate-500"
          >
            {renderTimestamp(event.occurredAt)}
          </time>
        </div>

        {isSiteVisit ? (
          <div className="mt-1.5 space-y-1.5 text-slate-600">
            <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500">
              <span>
                Salesperson: <strong className="font-medium text-slate-700">{event.actorLabel}</strong>
              </span>
              {event.propertyName && (
                <span>
                  • Property: <strong className="font-medium text-slate-700">{event.propertyName}</strong>
                  {event.propertyLocation ? ` (${event.propertyLocation})` : ''}
                </span>
              )}
              {event.scheduledAppointmentAt && (
                <span className="tabular-nums">
                  • Scheduled for: {formatIST(event.scheduledAppointmentAt)} IST
                </span>
              )}
            </p>
            {event.notes && (
              <p className="whitespace-pre-wrap text-slate-700">{event.notes}</p>
            )}
          </div>
        ) : (
          <div className="mt-1.5 space-y-1.5">
            <p className="text-[11px] text-slate-500">
              Recorded by: <strong className="font-medium text-slate-700">{event.actorLabel}</strong>
            </p>

            {hasAiSummary && event.parsedAiNotes ? (
              <div className="space-y-1.5 rounded-md border border-sky-200/80 bg-sky-50/50 p-2.5 text-slate-800">
                {event.parsedAiNotes.aiSummary && (
                  <p>
                    <strong className="font-semibold text-sky-950">AI Summary:</strong>{' '}
                    {event.parsedAiNotes.aiSummary}
                  </p>
                )}
                {event.parsedAiNotes.aiRequirements.length > 0 && (
                  <div>
                    <strong className="font-semibold text-sky-950">Requirements:</strong>
                    <div className="mt-1 flex flex-wrap gap-1.5">
                      {event.parsedAiNotes.aiRequirements.map((req, idx) => (
                        <span
                          key={idx}
                          className="inline-flex items-center rounded-md border border-sky-200/80 bg-white px-2 py-0.5 text-[11px] font-medium text-sky-950"
                        >
                          {req}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
                {event.parsedAiNotes.remainingNotes && (
                  <p className="whitespace-pre-wrap border-t border-sky-200/60 pt-1.5 text-slate-700">
                    {event.parsedAiNotes.remainingNotes}
                  </p>
                )}
              </div>
            ) : (
              event.notes && (
                <p className="whitespace-pre-wrap text-slate-700">{event.notes}</p>
              )
            )}

            {event.nextAction && (
              <p className="text-slate-700">
                <strong className="font-semibold text-slate-900">Next Action:</strong>{' '}
                {event.nextAction} (Due:{' '}
                <span className="tabular-nums">{formatIST(event.nextActionDueAt)}</span>)
              </p>
            )}
          </div>
        )}
      </div>
    </li>
  );
}

export function CustomerActivityTimeline({
  activities,
  visits,
  properties,
  staff,
  loadError,
}: {
  activities: LeadActivityRow[];
  visits: SiteVisitRow[];
  properties: PropertyRow[];
  staff: SafeStaffMember[];
  loadError?: string | null;
}) {
  const [filter, setFilter] = useState<TimelineFilter>('all');

  const events = useMemo(
    () =>
      buildCustomerActivityTimeline({
        activities,
        visits,
        properties,
        staff,
      }),
    [activities, visits, properties, staff],
  );

  const interactionCount = useMemo(
    () => events.filter((e) => e.category === 'interaction').length,
    [events],
  );
  const visitEventCount = events.length - interactionCount;

  const visibleEvents = useMemo(
    () => (filter === 'all' ? events : events.filter((e) => e.category === filter)),
    [events, filter],
  );

  return (
    <SectionCard
      title={`Customer Activity Timeline (${events.length})`}
      subtitle="Unified chronological record of interactions, AI-assisted notes, and site visit milestones. Site visits remain separate from interactions in daily activity metrics."
      icon={<History className="h-4 w-4 text-blue-600" />}
      actions={
        events.length > 0 ? (
          <div
            role="group"
            aria-label="Filter timeline events"
            className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-[11px] font-semibold"
          >
            {(
              [
                { key: 'all', label: `All (${events.length})` },
                { key: 'interaction', label: `Interactions (${interactionCount})` },
                { key: 'site_visit', label: `Site Visits (${visitEventCount})` },
              ] as const
            ).map((tab) => {
              const active = filter === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setFilter(tab.key)}
                  className={`rounded-md px-2.5 py-1 transition-colors ${
                    active
                      ? 'bg-white text-slate-900 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        ) : null
      }
      className="space-y-4"
    >
      {loadError && (
        <AlertBanner
          tone="error"
          title="Partial timeline load error"
          message={loadError}
        />
      )}

      {visibleEvents.length === 0 ? (
        <EmptyState
          title={
            events.length === 0
              ? 'No customer activity recorded yet'
              : 'No events in this timeline filter'
          }
          description={
            events.length === 0
              ? 'Recorded interactions, repeat enquiries, and site visit events will appear here chronologically.'
              : 'Switch the filter above to view other customer timeline events.'
          }
        />
      ) : (
        <ol
          aria-label="Customer Activity Timeline"
          className="relative space-y-3.5 before:absolute before:top-4 before:bottom-4 before:left-4 before:w-px before:bg-slate-200"
        >
          {visibleEvents.map((event) => (
            <TimelineEventCard key={event.id} event={event} />
          ))}
        </ol>
      )}
    </SectionCard>
  );
}
