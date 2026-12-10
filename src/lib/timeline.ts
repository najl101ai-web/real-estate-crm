import { humanizeCode } from '@/lib/format';
import type {
  LeadActivityRow,
  PropertyRow,
  SafeStaffMember,
  SiteVisitRow,
} from '@/types/database';

export type CustomerTimelineEventKind =
  | 'interaction'
  | 'ai_interaction'
  | 'repeat_enquiry'
  | 'site_visit_scheduled'
  | 'site_visit_started'
  | 'site_visit_completed'
  | 'site_visit_cancelled';

export type CustomerTimelineCategory = 'interaction' | 'site_visit';

export interface ParsedInteractionNotes {
  aiSummary: string | null;
  aiRequirements: string[];
  remainingNotes: string | null;
}

export interface CustomerTimelineEvent {
  id: string;
  category: CustomerTimelineCategory;
  kind: CustomerTimelineEventKind;
  occurredAt: string | null;
  occurredAtMs: number | null;
  title: string;
  actorLabel: string;
  // Interaction-specific fields
  activityStatus?: string;
  contactMethod?: string | null;
  activityType?: string;
  outcome?: string | null;
  notes?: string | null;
  parsedAiNotes?: ParsedInteractionNotes;
  followupStatus?: string;
  nextAction?: string | null;
  nextActionDueAt?: string | null;
  // Site-visit-specific fields
  visitId?: string;
  propertyId?: string;
  propertyName?: string;
  propertyLocation?: string | null;
  visitStatus?: string;
  scheduledAppointmentAt?: string | null;
}

const STAGE_SORT_RANK: Record<CustomerTimelineEventKind, number> = {
  site_visit_completed: 6,
  site_visit_cancelled: 5,
  site_visit_started: 4,
  ai_interaction: 3,
  interaction: 2,
  repeat_enquiry: 1,
  site_visit_scheduled: 0,
};

function parseValidTimestamp(iso: string | null | undefined): {
  iso: string | null;
  ms: number | null;
} {
  if (!iso || typeof iso !== 'string') {
    return { iso: null, ms: null };
  }
  const trimmed = iso.trim();
  if (!trimmed) {
    return { iso: null, ms: null };
  }
  const ms = Date.parse(trimmed);
  if (Number.isNaN(ms)) {
    return { iso: null, ms: null };
  }
  return { iso: trimmed, ms };
}

/**
 * Extracts structured AI Summary and Requirements lines produced by the
 * advisory AI copy helper (`AI Summary:` / `Requirements:`) while preserving
 * any additional manual lines intact.
 */
export function parseInteractionAiNotes(notes: string | null | undefined): ParsedInteractionNotes {
  if (!notes || !notes.trim()) {
    return { aiSummary: null, aiRequirements: [], remainingNotes: null };
  }

  let aiSummary: string | null = null;
  let aiRequirements: string[] = [];
  const otherLines: string[] = [];

  for (const line of notes.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!aiSummary && /^ai summary\s*:/i.test(trimmed)) {
      const value = trimmed.replace(/^ai summary\s*:/i, '').trim();
      if (value) {
        aiSummary = value;
        continue;
      }
    }
    if (aiRequirements.length === 0 && /^requirements\s*:/i.test(trimmed)) {
      const rawReqs = trimmed.replace(/^requirements\s*:/i, '').trim();
      const parts = rawReqs
        .split(';')
        .map((p) => p.trim())
        .filter(Boolean);
      if (parts.length > 0) {
        aiRequirements = parts;
        continue;
      }
    }
    otherLines.push(line);
  }

  const remaining = otherLines.join('\n').trim();
  return {
    aiSummary,
    aiRequirements,
    remainingNotes: remaining.length > 0 ? remaining : null,
  };
}

function buildVisitEventBase(
  visit: SiteVisitRow,
  property: PropertyRow | undefined,
  actor: SafeStaffMember | undefined,
) {
  return {
    category: 'site_visit' as const,
    visitId: visit.id,
    propertyId: visit.property_id,
    propertyName: property?.property_name ?? 'Property',
    propertyLocation: property?.location ?? null,
    actorLabel: actor?.full_name ?? (visit.salesperson_id ? 'Staff member' : 'Staff'),
    scheduledAppointmentAt: parseValidTimestamp(visit.scheduled_at).iso,
  };
}

/**
 * Projects authorized `lead_activities` and `site_visits` records into a unified,
 * deduplicated, newest-first Customer Activity Timeline without fabricating
 * historical timestamps or double-counting visits as interactions.
 */
export function buildCustomerActivityTimeline({
  activities,
  visits,
  properties,
  staff,
}: {
  activities: LeadActivityRow[];
  visits: SiteVisitRow[];
  properties: PropertyRow[];
  staff: SafeStaffMember[];
}): CustomerTimelineEvent[] {
  const propertyMap = new Map(properties.map((p) => [p.id, p]));
  const staffMap = new Map(staff.map((s) => [s.id, s]));
  const seenIds = new Set<string>();
  const events: CustomerTimelineEvent[] = [];

  const pushUnique = (event: CustomerTimelineEvent) => {
    if (seenIds.has(event.id)) return;
    seenIds.add(event.id);
    events.push(event);
  };

  for (const act of activities) {
    const isRepeat =
      act.activity_type === 'repeat_enquiry' || act.outcome === 'repeat_enquiry';
    const parsedAiNotes = isRepeat ? undefined : parseInteractionAiNotes(act.notes);
    const hasAiInsights = Boolean(
      parsedAiNotes && (parsedAiNotes.aiSummary || parsedAiNotes.aiRequirements.length > 0),
    );
    const kind: CustomerTimelineEventKind = isRepeat
      ? 'repeat_enquiry'
      : hasAiInsights
        ? 'ai_interaction'
        : 'interaction';

    const actor = act.salesperson_id ? staffMap.get(act.salesperson_id) : undefined;
    const rawTimestamp = act.completed_at ?? act.started_at ?? act.created_at;
    const { iso, ms } = parseValidTimestamp(rawTimestamp);

    pushUnique({
      id: `activity:${act.id}`,
      category: 'interaction',
      kind,
      occurredAt: iso,
      occurredAtMs: ms,
      title: isRepeat
        ? 'Inbound Repeat Enquiry (Does not count as contact)'
        : `${humanizeCode(act.contact_method)} • ${humanizeCode(act.activity_type)}`,
      actorLabel: isRepeat
        ? 'Intake Workflow'
        : actor?.full_name ?? (act.salesperson_id ? 'Staff member' : 'System'),
      activityStatus: act.activity_status,
      contactMethod: act.contact_method,
      activityType: act.activity_type,
      outcome: act.outcome,
      notes: act.notes,
      parsedAiNotes,
      followupStatus: act.followup_status,
      nextAction: act.next_action,
      nextActionDueAt: act.next_action_due_at,
    });
  }

  for (const visit of visits) {
    const property = propertyMap.get(visit.property_id);
    const actor = visit.salesperson_id ? staffMap.get(visit.salesperson_id) : undefined;
    const base = buildVisitEventBase(visit, property, actor);
    const status = String(visit.status ?? '').toLowerCase();
    const isScheduledCurrent = status === 'scheduled' || status === 'rescheduled';

    // 1. Site Visit Scheduled — always anchored to created_at, never future scheduled_at
    const createdTs = parseValidTimestamp(visit.created_at);
    pushUnique({
      ...base,
      id: `visit:${visit.id}:scheduled`,
      kind: 'site_visit_scheduled',
      occurredAt: createdTs.iso,
      occurredAtMs: createdTs.ms,
      title: 'Site Visit Scheduled',
      visitStatus: isScheduledCurrent ? status : 'scheduled',
      notes: isScheduledCurrent ? visit.notes : null,
      outcome: isScheduledCurrent ? visit.outcome : null,
    });

    // 2. Site Visit Started — emitted when visit is ongoing OR has a distinct recorded started_at
    const startedTs = parseValidTimestamp(visit.started_at);
    const completedTs = parseValidTimestamp(visit.completed_at);
    const completedMatchesStarted =
      status === 'completed' &&
      startedTs.ms !== null &&
      completedTs.ms !== null &&
      startedTs.ms === completedTs.ms;

    if (status === 'ongoing' || (startedTs.ms !== null && !completedMatchesStarted)) {
      pushUnique({
        ...base,
        id: `visit:${visit.id}:started`,
        kind: 'site_visit_started',
        occurredAt: startedTs.iso,
        occurredAtMs: startedTs.ms,
        title: 'Site Visit Started',
        visitStatus: 'ongoing',
        notes: status === 'ongoing' ? visit.notes : null,
        outcome: status === 'ongoing' ? visit.outcome : null,
      });
    }

    // 3. Site Visit Completed
    if (status === 'completed') {
      pushUnique({
        ...base,
        id: `visit:${visit.id}:completed`,
        kind: 'site_visit_completed',
        occurredAt: completedTs.iso,
        occurredAtMs: completedTs.ms,
        title: 'Site Visit Completed',
        visitStatus: 'completed',
        outcome: visit.outcome,
        notes: visit.notes,
      });
    }

    // 4. Site Visit Cancelled
    if (status === 'cancelled') {
      const updatedTs = parseValidTimestamp(visit.updated_at);
      pushUnique({
        ...base,
        id: `visit:${visit.id}:cancelled`,
        kind: 'site_visit_cancelled',
        occurredAt: updatedTs.iso,
        occurredAtMs: updatedTs.ms,
        title: 'Site Visit Cancelled',
        visitStatus: 'cancelled',
        outcome: visit.outcome,
        notes: visit.notes,
      });
    }
  }

  events.sort((a, b) => {
    if (a.occurredAtMs !== null && b.occurredAtMs !== null) {
      if (b.occurredAtMs !== a.occurredAtMs) {
        return b.occurredAtMs - a.occurredAtMs;
      }
      const rankDiff = STAGE_SORT_RANK[b.kind] - STAGE_SORT_RANK[a.kind];
      if (rankDiff !== 0) return rankDiff;
      return a.id.localeCompare(b.id);
    }
    if (a.occurredAtMs !== null) return -1;
    if (b.occurredAtMs !== null) return 1;
    const rankDiff = STAGE_SORT_RANK[b.kind] - STAGE_SORT_RANK[a.kind];
    if (rankDiff !== 0) return rankDiff;
    return a.id.localeCompare(b.id);
  });

  return events;
}
