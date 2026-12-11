import { canActorMutateSiteVisit, canScheduleOutreach } from '@/lib/domain';
import {
  DEMO_MANAGER_ID,
  DEMO_SALESPERSON_ID,
  createInitialDemoDataset,
  type DemoDataset,
} from '@/lib/demo-data';
import {
  assignLeadSchema,
  availabilityUpdateSchema,
  leadIntakeSchema,
  propertySchema,
  recordInteractionSchema,
  scheduleSiteVisitSchema,
  startStaffActivitySchema,
  updateFollowupStatusSchema,
  updateLeadStatusSchema,
  updateOngoingActivitySchema,
  updatePropertySchema,
  updateSiteVisitSchema,
  updateStaffActivitySchema,
} from '@/lib/validation';
import type {
  CustomerRow,
  LeadActivityRow,
  LeadAssignmentRow,
  LeadRow,
  PropertyRow,
  SafeStaffMember,
  SiteVisitRow,
  StaffActivityRow,
  StaffRole,
} from '@/types/database';

export const DEMO_STORAGE_KEY = 'crm_portfolio_demo_state_v1';

export interface PersistedDemoState {
  version: 1;
  activeRole: StaffRole;
  dataset: DemoDataset;
}

export interface DemoMutationResponse {
  ok: boolean;
  status: number;
  message?: string;
  data?: unknown;
}

function generateUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/[xy]/g, (ch) => {
    const r = (Math.random() * 16) | 0;
    const v = ch === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export function loadPersistedDemoState(nowMs: number = Date.now()): PersistedDemoState {
  const fallback: PersistedDemoState = {
    version: 1,
    activeRole: 'manager',
    dataset: createInitialDemoDataset(nowMs),
  };

  if (typeof window === 'undefined') return fallback;

  try {
    const raw = window.localStorage.getItem(DEMO_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<PersistedDemoState>;
    if (
      parsed &&
      parsed.version === 1 &&
      (parsed.activeRole === 'manager' || parsed.activeRole === 'salesperson') &&
      parsed.dataset &&
      Array.isArray(parsed.dataset.leads) &&
      Array.isArray(parsed.dataset.staff) &&
      Array.isArray(parsed.dataset.properties)
    ) {
      return parsed as PersistedDemoState;
    }
  } catch {
    // Ignore malformed localStorage state and fall back to fresh synthetic data.
  }

  return fallback;
}

export function savePersistedDemoState(state: PersistedDemoState): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(DEMO_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota or private browsing write errors; in-memory state still works.
  }
}

export function clearPersistedDemoState(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(DEMO_STORAGE_KEY);
  } catch {
    // Ignore storage removal errors.
  }
}

export function getDemoActor(dataset: DemoDataset, role: StaffRole): SafeStaffMember {
  const targetId = role === 'manager' ? DEMO_MANAGER_ID : DEMO_SALESPERSON_ID;
  const found = dataset.staff.find((s) => s.id === targetId && s.is_active);
  if (found) return found;
  const fallback = dataset.staff.find((s) => s.role === role && s.is_active) ?? dataset.staff[0];
  return fallback;
}

/**
 * Applies the same visibility rules as `02_access_and_demo.sql` RLS policies
 * when switching between Demo Manager and Demo Salesperson.
 */
export function getScopedDemoDataset(
  dataset: DemoDataset,
  actor: SafeStaffMember,
): DemoDataset {
  if (actor.role === 'manager') {
    return dataset;
  }

  const accessibleLeadIds = new Set(
    dataset.assignments
      .filter((a) => !a.unassigned_at && a.salesperson_id === actor.id)
      .map((a) => a.lead_id),
  );

  const leads = dataset.leads.filter((l) => accessibleLeadIds.has(l.id));
  const customerIds = new Set(leads.map((l) => l.customer_id));

  return {
    staff: dataset.staff.filter((s) => s.id === actor.id),
    properties: dataset.properties,
    customers: dataset.customers.filter((c) => customerIds.has(c.id)),
    leads,
    assignments: dataset.assignments.filter((a) => a.salesperson_id === actor.id),
    activities: dataset.activities.filter(
      (a) => accessibleLeadIds.has(a.lead_id) || a.salesperson_id === actor.id,
    ),
    staffActivities: dataset.staffActivities.filter((sa) => sa.salesperson_id === actor.id),
    visits: dataset.visits.filter(
      (v) => accessibleLeadIds.has(v.lead_id) || v.salesperson_id === actor.id,
    ),
    notificationFailures: [],
  };
}

function getActiveOwnerId(assignments: LeadAssignmentRow[], leadId: string): string | null {
  return assignments.find((a) => a.lead_id === leadId && !a.unassigned_at)?.salesperson_id ?? null;
}

function computePriorityFromTimeline(timeline: string | null): {
  priority: 'high' | 'medium' | 'low' | null;
  priority_score: number | null;
} {
  switch (timeline) {
    case 'within_1_month':
      return { priority: 'high', priority_score: 100 };
    case 'within_3_months':
      return { priority: 'medium', priority_score: 60 };
    case 'within_6_months':
      return { priority: 'low', priority_score: 30 };
    case 'more_than_6_months':
      return { priority: 'low', priority_score: 10 };
    default:
      return { priority: null, priority_score: null };
  }
}

export function applyDemoMutation(
  dataset: DemoDataset,
  actor: SafeStaffMember,
  endpoint: string,
  method: string,
  payload: unknown,
  nowMs: number = Date.now(),
): { nextDataset: DemoDataset; result: DemoMutationResponse } {
  const nowIso = new Date(nowMs).toISOString();
  const isManager = actor.role === 'manager';

  if (endpoint === '/api/ai/analyze') {
    return {
      nextDataset: dataset,
      result: {
        ok: false,
        status: 403,
        message: 'Live AI processing is disabled in the public portfolio demo.',
      },
    };
  }

  if (endpoint === '/api/auth/logout') {
    return {
      nextDataset: dataset,
      result: { ok: true, status: 200 },
    };
  }

  if (endpoint === '/api/leads/intake' && method === 'POST') {
    if (!isManager) {
      return {
        nextDataset: dataset,
        result: { ok: false, status: 403, message: 'Manager authorization required' },
      };
    }

    const parsed = leadIntakeSchema.safeParse(payload);
    if (!parsed.success) {
      return {
        nextDataset: dataset,
        result: {
          ok: false,
          status: 400,
          message: parsed.error.issues[0]?.message ?? 'Validation failed',
        },
      };
    }

    const input = parsed.data;
    const normalizedPhone = input.phone.replace(/[\s()-]/g, '');
    const existingCustomer = dataset.customers.find(
      (c) => c.phone.replace(/[\s()-]/g, '') === normalizedPhone,
    );

    const customerId = existingCustomer?.id ?? generateUuid();
    const nextCustomers: CustomerRow[] = existingCustomer
      ? dataset.customers
      : [
          {
            id: customerId,
            full_name: input.full_name,
            phone: input.phone,
            email: input.email,
            created_at: nowIso,
            updated_at: nowIso,
          },
          ...dataset.customers,
        ];

    const { priority, priority_score } = computePriorityFromTimeline(input.purchase_timeline);
    const newLead: LeadRow = {
      id: generateUuid(),
      customer_id: customerId,
      lead_source: input.lead_source ?? 'Website',
      property_type: input.property_type,
      preferred_location: input.preferred_location,
      budget_min: input.budget_min,
      budget_max: input.budget_max,
      purchase_timeline: input.purchase_timeline,
      requirements_notes: input.requirements_notes,
      status: 'new',
      qualification_status:
        input.budget_max || input.preferred_location || input.property_type
          ? 'qualified'
          : 'pending',
      priority,
      priority_score,
      created_at: nowIso,
      updated_at: nowIso,
      do_not_contact: false,
    };

    return {
      nextDataset: {
        ...dataset,
        customers: nextCustomers,
        leads: [newLead, ...dataset.leads],
      },
      result: {
        ok: true,
        status: 200,
        data: { lead_id: newLead.id },
        message:
          'Synthetic lead saved to browser-local demo state (live n8n workflow, AI scoring, email, and Telegram notifications are disabled).',
      },
    };
  }

  if (endpoint === '/api/rpc/availability' && method === 'POST') {
    const parsed = availabilityUpdateSchema.safeParse(payload);
    if (!parsed.success) {
      return {
        nextDataset: dataset,
        result: {
          ok: false,
          status: 400,
          message: parsed.error.issues[0]?.message ?? 'Invalid availability status',
        },
      };
    }

    const nextStaff = dataset.staff.map((s) =>
      s.id === actor.id
        ? {
            ...s,
            availability_status: parsed.data.availability_status,
            availability_updated_at: nowIso,
            updated_at: nowIso,
          }
        : s,
    );

    return {
      nextDataset: { ...dataset, staff: nextStaff },
      result: {
        ok: true,
        status: 200,
        data: {
          id: actor.id,
          availability_status: parsed.data.availability_status,
          availability_updated_at: nowIso,
        },
      },
    };
  }

  if (endpoint === '/api/rpc/assign' && method === 'POST') {
    if (!isManager) {
      return {
        nextDataset: dataset,
        result: { ok: false, status: 403, message: 'Manager authorization required' },
      };
    }
    const parsed = assignLeadSchema.safeParse(payload);
    if (!parsed.success) {
      return {
        nextDataset: dataset,
        result: {
          ok: false,
          status: 400,
          message: parsed.error.issues[0]?.message ?? 'Validation failed',
        },
      };
    }

    const { lead_id, salesperson_id, assignment_reason } = parsed.data;
    const lead = dataset.leads.find((l) => l.id === lead_id);
    if (!lead) {
      return { nextDataset: dataset, result: { ok: false, status: 404, message: 'Lead not found' } };
    }

    const current = dataset.assignments.find((a) => a.lead_id === lead_id && !a.unassigned_at);

    if (salesperson_id === null) {
      if (!current) {
        return {
          nextDataset: dataset,
          result: {
            ok: true,
            status: 200,
            data: { action: 'noop', changed: false, pending_visit_review_count: 0 },
          },
        };
      }

      const pendingVisits = dataset.visits.filter(
        (v) =>
          v.lead_id === lead_id &&
          v.salesperson_id === current.salesperson_id &&
          ['scheduled', 'ongoing', 'rescheduled'].includes(v.status),
      ).length;

      return {
        nextDataset: {
          ...dataset,
          assignments: dataset.assignments.map((a) =>
            a.id === current.id ? { ...a, unassigned_at: nowIso } : a,
          ),
          leads: dataset.leads.map((l) => (l.id === lead_id ? { ...l, updated_at: nowIso } : l)),
        },
        result: {
          ok: true,
          status: 200,
          data: {
            action: 'unassigned',
            changed: true,
            pending_visit_review_count: pendingVisits,
          },
        },
      };
    }

    const target = dataset.staff.find((s) => s.id === salesperson_id && s.is_active);
    if (!target) {
      return {
        nextDataset: dataset,
        result: {
          ok: false,
          status: 400,
          message: 'Target salesperson must be an active staff member',
        },
      };
    }

    if (current && current.salesperson_id === salesperson_id) {
      return {
        nextDataset: dataset,
        result: {
          ok: true,
          status: 200,
          data: { action: 'noop', changed: false, pending_visit_review_count: 0 },
        },
      };
    }

    const pendingVisits = current
      ? dataset.visits.filter(
          (v) =>
            v.lead_id === lead_id &&
            v.salesperson_id === current.salesperson_id &&
            ['scheduled', 'ongoing', 'rescheduled'].includes(v.status),
        ).length
      : 0;

    const newAssignment: LeadAssignmentRow = {
      id: generateUuid(),
      lead_id,
      salesperson_id,
      assigned_by: actor.full_name,
      assigned_at: nowIso,
      unassigned_at: null,
      assignment_reason,
    };

    const nextAssignments = [
      newAssignment,
      ...dataset.assignments.map((a) =>
        current && a.id === current.id ? { ...a, unassigned_at: nowIso } : a,
      ),
    ];

    return {
      nextDataset: {
        ...dataset,
        assignments: nextAssignments,
        leads: dataset.leads.map((l) => (l.id === lead_id ? { ...l, updated_at: nowIso } : l)),
      },
      result: {
        ok: true,
        status: 200,
        data: {
          action: current ? 'reassigned' : 'assigned',
          changed: true,
          assignment_id: newAssignment.id,
          pending_visit_review_count: pendingVisits,
        },
      },
    };
  }

  if (endpoint === '/api/rpc/leads/status' && method === 'PATCH') {
    const parsed = updateLeadStatusSchema.safeParse(payload);
    if (!parsed.success) {
      return {
        nextDataset: dataset,
        result: {
          ok: false,
          status: 400,
          message: parsed.error.issues[0]?.message ?? 'Validation failed',
        },
      };
    }

    const lead = dataset.leads.find((l) => l.id === parsed.data.lead_id);
    if (!lead) {
      return { nextDataset: dataset, result: { ok: false, status: 404, message: 'Lead not found' } };
    }

    const ownerId = getActiveOwnerId(dataset.assignments, lead.id);
    if (!isManager && ownerId !== actor.id) {
      return {
        nextDataset: dataset,
        result: {
          ok: false,
          status: 403,
          message: 'Only manager or current lead owner may update lead status',
        },
      };
    }

    const nextLeads = dataset.leads.map((l) =>
      l.id === lead.id
        ? {
            ...l,
            status: parsed.data.status ?? l.status,
            do_not_contact: parsed.data.do_not_contact ?? l.do_not_contact,
            updated_at: nowIso,
          }
        : l,
    );

    return {
      nextDataset: { ...dataset, leads: nextLeads },
      result: { ok: true, status: 200, data: { lead_id: lead.id } },
    };
  }

  if (endpoint === '/api/rpc/interactions' && method === 'POST') {
    const parsed = recordInteractionSchema.safeParse(payload);
    if (!parsed.success) {
      return {
        nextDataset: dataset,
        result: {
          ok: false,
          status: 400,
          message: parsed.error.issues[0]?.message ?? 'Validation failed',
        },
      };
    }

    const input = parsed.data;
    const lead = dataset.leads.find((l) => l.id === input.lead_id);
    if (!lead) {
      return { nextDataset: dataset, result: { ok: false, status: 404, message: 'Lead not found' } };
    }

    const ownerId = getActiveOwnerId(dataset.assignments, lead.id);
    if (!isManager && ownerId !== actor.id) {
      return {
        nextDataset: dataset,
        result: {
          ok: false,
          status: 403,
          message: 'Only manager or current lead owner may record interactions',
        },
      };
    }

    if (input.followup_status === 'pending' && !canScheduleOutreach(lead)) {
      return {
        nextDataset: dataset,
        result: {
          ok: false,
          status: 400,
          message:
            'Cannot schedule outreach follow-up when Do Not Contact is active or lead status is terminal',
        },
      };
    }

    const newActivity: LeadActivityRow = {
      id: generateUuid(),
      lead_id: lead.id,
      salesperson_id: actor.id,
      contact_method: input.contact_method,
      outcome: input.outcome,
      notes: input.notes,
      next_action: input.followup_status === 'pending' ? input.next_action : null,
      next_action_due_at:
        input.followup_status === 'pending' ? (input.next_action_due_at ?? null) : null,
      created_at: nowIso,
      activity_type: input.activity_type,
      activity_status: input.activity_status,
      started_at: nowIso,
      completed_at: input.activity_status === 'completed' ? nowIso : null,
      followup_status: input.followup_status,
    };

    return {
      nextDataset: {
        ...dataset,
        activities: [newActivity, ...dataset.activities],
        leads: dataset.leads.map((l) => (l.id === lead.id ? { ...l, updated_at: nowIso } : l)),
      },
      result: { ok: true, status: 200, data: newActivity },
    };
  }

  if (endpoint === '/api/rpc/interactions' && method === 'PATCH') {
    const parsed = updateOngoingActivitySchema.safeParse(payload);
    if (!parsed.success) {
      return {
        nextDataset: dataset,
        result: {
          ok: false,
          status: 400,
          message: parsed.error.issues[0]?.message ?? 'Validation failed',
        },
      };
    }

    const act = dataset.activities.find((a) => a.id === parsed.data.activity_id);
    if (!act) {
      return {
        nextDataset: dataset,
        result: { ok: false, status: 404, message: 'Activity not found' },
      };
    }

    if (act.salesperson_id !== actor.id) {
      return {
        nextDataset: dataset,
        result: { ok: false, status: 403, message: 'You may only update your own ongoing activity' },
      };
    }

    if (act.activity_status !== 'ongoing') {
      return {
        nextDataset: dataset,
        result: {
          ok: false,
          status: 400,
          message: 'Only ongoing activities may be updated through this operation',
        },
      };
    }

    const updated: LeadActivityRow = {
      ...act,
      activity_status: parsed.data.activity_status,
      outcome:
        parsed.data.activity_status === 'completed'
          ? (parsed.data.outcome ?? act.outcome)
          : null,
      notes: parsed.data.notes !== undefined ? parsed.data.notes : act.notes,
      completed_at: parsed.data.activity_status === 'completed' ? nowIso : act.completed_at,
    };

    return {
      nextDataset: {
        ...dataset,
        activities: dataset.activities.map((a) => (a.id === act.id ? updated : a)),
      },
      result: { ok: true, status: 200, data: updated },
    };
  }

  if (endpoint === '/api/rpc/followups' && method === 'PATCH') {
    const parsed = updateFollowupStatusSchema.safeParse(payload);
    if (!parsed.success) {
      return {
        nextDataset: dataset,
        result: {
          ok: false,
          status: 400,
          message: parsed.error.issues[0]?.message ?? 'Validation failed',
        },
      };
    }

    const act = dataset.activities.find((a) => a.id === parsed.data.activity_id);
    if (!act) {
      return {
        nextDataset: dataset,
        result: { ok: false, status: 404, message: 'Follow-up activity not found' },
      };
    }

    const ownerId = getActiveOwnerId(dataset.assignments, act.lead_id);
    if (!isManager && ownerId !== actor.id) {
      return {
        nextDataset: dataset,
        result: {
          ok: false,
          status: 403,
          message: 'Only manager or current lead owner may update follow-ups',
        },
      };
    }

    if (act.followup_status !== 'pending') {
      return {
        nextDataset: dataset,
        result: {
          ok: false,
          status: 400,
          message: 'Only pending follow-ups can be completed or cancelled',
        },
      };
    }

    const nextActivities = dataset.activities.map((a) =>
      a.id === act.id
        ? {
            ...a,
            followup_status: parsed.data.followup_status,
            notes: parsed.data.notes ?? a.notes,
          }
        : a,
    );

    return {
      nextDataset: { ...dataset, activities: nextActivities },
      result: { ok: true, status: 200, data: { id: act.id } },
    };
  }

  if (endpoint === '/api/rpc/site-visits' && method === 'POST') {
    const parsed = scheduleSiteVisitSchema.safeParse(payload);
    if (!parsed.success) {
      return {
        nextDataset: dataset,
        result: {
          ok: false,
          status: 400,
          message: parsed.error.issues[0]?.message ?? 'Validation failed',
        },
      };
    }

    const input = parsed.data;
    const lead = dataset.leads.find((l) => l.id === input.lead_id);
    if (!lead) {
      return { nextDataset: dataset, result: { ok: false, status: 404, message: 'Lead not found' } };
    }

    const ownerId = getActiveOwnerId(dataset.assignments, lead.id);
    if (!isManager && ownerId !== actor.id) {
      return {
        nextDataset: dataset,
        result: {
          ok: false,
          status: 403,
          message: 'Only manager or current lead owner may schedule site visits',
        },
      };
    }

    if (!canScheduleOutreach(lead)) {
      return {
        nextDataset: dataset,
        result: {
          ok: false,
          status: 400,
          message: 'Cannot schedule site visit when Do Not Contact is active or lead is closed',
        },
      };
    }

    const prop = dataset.properties.find((p) => p.id === input.property_id);
    if (!prop || prop.availability_status !== 'available') {
      return {
        nextDataset: dataset,
        result: {
          ok: false,
          status: 400,
          message: 'Site visits can only be scheduled for available properties',
        },
      };
    }

    const visitSalespersonId = isManager ? (input.salesperson_id ?? ownerId ?? actor.id) : actor.id;
    const visitStaff = dataset.staff.find((s) => s.id === visitSalespersonId && s.is_active);
    if (!visitStaff) {
      return {
        nextDataset: dataset,
        result: {
          ok: false,
          status: 400,
          message: 'Selected visit salesperson must be an active staff member',
        },
      };
    }

    const newVisit: SiteVisitRow = {
      id: generateUuid(),
      lead_id: lead.id,
      property_id: prop.id,
      salesperson_id: visitSalespersonId,
      scheduled_at: input.scheduled_at,
      status: 'scheduled',
      started_at: null,
      completed_at: null,
      outcome: null,
      notes: input.notes,
      created_at: nowIso,
      updated_at: nowIso,
    };

    return {
      nextDataset: {
        ...dataset,
        visits: [...dataset.visits, newVisit],
      },
      result: { ok: true, status: 200, data: newVisit },
    };
  }

  if (endpoint === '/api/rpc/site-visits' && method === 'PATCH') {
    const parsed = updateSiteVisitSchema.safeParse(payload);
    if (!parsed.success) {
      return {
        nextDataset: dataset,
        result: {
          ok: false,
          status: 400,
          message: parsed.error.issues[0]?.message ?? 'Validation failed',
        },
      };
    }

    const visit = dataset.visits.find((v) => v.id === parsed.data.visit_id);
    if (!visit) {
      return {
        nextDataset: dataset,
        result: { ok: false, status: 404, message: 'Site visit not found' },
      };
    }

    const ownerId = getActiveOwnerId(dataset.assignments, visit.lead_id);
    if (!canActorMutateSiteVisit(visit, ownerId, actor.id, isManager)) {
      return {
        nextDataset: dataset,
        result: {
          ok: false,
          status: 403,
          message: 'This site visit belongs to another salesperson or is already completed',
        },
      };
    }

    const targetStatus = parsed.data.status ?? visit.status;
    if (visit.status === 'ongoing' && targetStatus === 'scheduled') {
      return {
        nextDataset: dataset,
        result: {
          ok: false,
          status: 400,
          message: 'Ongoing site visits cannot be moved back to scheduled',
        },
      };
    }

    const updated: SiteVisitRow = {
      ...visit,
      status: targetStatus,
      scheduled_at: parsed.data.scheduled_at ?? visit.scheduled_at,
      started_at:
        targetStatus === 'ongoing' && !visit.started_at
          ? nowIso
          : targetStatus === 'completed' && !visit.started_at
            ? nowIso
            : visit.started_at,
      completed_at: targetStatus === 'completed' ? nowIso : visit.completed_at,
      outcome:
        targetStatus === 'completed'
          ? (parsed.data.outcome ?? visit.outcome)
          : (parsed.data.outcome ?? visit.outcome),
      notes: parsed.data.notes !== undefined ? parsed.data.notes : visit.notes,
      updated_at: nowIso,
    };

    return {
      nextDataset: {
        ...dataset,
        visits: dataset.visits.map((v) => (v.id === visit.id ? updated : v)),
      },
      result: { ok: true, status: 200, data: updated },
    };
  }

  if (endpoint === '/api/rpc/properties' && method === 'POST') {
    if (!isManager) {
      return {
        nextDataset: dataset,
        result: { ok: false, status: 403, message: 'Manager authorization required' },
      };
    }
    const parsed = propertySchema.safeParse(payload);
    if (!parsed.success) {
      return {
        nextDataset: dataset,
        result: {
          ok: false,
          status: 400,
          message: parsed.error.issues[0]?.message ?? 'Validation failed',
        },
      };
    }

    const newProp: PropertyRow = {
      id: generateUuid(),
      property_name: parsed.data.property_name,
      property_type: parsed.data.property_type,
      location: parsed.data.location,
      price: parsed.data.price,
      bedrooms: parsed.data.bedrooms ?? null,
      description: parsed.data.description,
      features: parsed.data.features,
      availability_status: parsed.data.availability_status,
      created_at: nowIso,
      updated_at: nowIso,
    };

    return {
      nextDataset: { ...dataset, properties: [newProp, ...dataset.properties] },
      result: { ok: true, status: 200, data: newProp },
    };
  }

  if (endpoint === '/api/rpc/properties' && method === 'PATCH') {
    if (!isManager) {
      return {
        nextDataset: dataset,
        result: { ok: false, status: 403, message: 'Manager authorization required' },
      };
    }
    const parsed = updatePropertySchema.safeParse(payload);
    if (!parsed.success) {
      return {
        nextDataset: dataset,
        result: {
          ok: false,
          status: 400,
          message: parsed.error.issues[0]?.message ?? 'Validation failed',
        },
      };
    }

    const existing = dataset.properties.find((p) => p.id === parsed.data.property_id);
    if (!existing) {
      return {
        nextDataset: dataset,
        result: { ok: false, status: 404, message: 'Property not found' },
      };
    }

    const updatedProp: PropertyRow = {
      ...existing,
      property_name: parsed.data.property_name,
      property_type: parsed.data.property_type,
      location: parsed.data.location,
      price: parsed.data.price,
      bedrooms: parsed.data.bedrooms ?? null,
      description: parsed.data.description,
      features: parsed.data.features,
      availability_status: parsed.data.availability_status,
      updated_at: nowIso,
    };

    return {
      nextDataset: {
        ...dataset,
        properties: dataset.properties.map((p) => (p.id === existing.id ? updatedProp : p)),
      },
      result: { ok: true, status: 200, data: updatedProp },
    };
  }

  if (endpoint === '/api/rpc/staff-activities' && method === 'POST') {
    const parsed = startStaffActivitySchema.safeParse(payload);
    if (!parsed.success) {
      return {
        nextDataset: dataset,
        result: {
          ok: false,
          status: 400,
          message: parsed.error.issues[0]?.message ?? 'Validation failed',
        },
      };
    }

    const newStaffAct: StaffActivityRow = {
      id: generateUuid(),
      salesperson_id: actor.id,
      activity_type: parsed.data.activity_type,
      description: parsed.data.description,
      status: 'ongoing',
      started_at: nowIso,
      completed_at: null,
      created_at: nowIso,
    };

    return {
      nextDataset: {
        ...dataset,
        staffActivities: [newStaffAct, ...dataset.staffActivities],
      },
      result: { ok: true, status: 200, data: newStaffAct },
    };
  }

  if (endpoint === '/api/rpc/staff-activities' && method === 'PATCH') {
    const parsed = updateStaffActivitySchema.safeParse(payload);
    if (!parsed.success) {
      return {
        nextDataset: dataset,
        result: {
          ok: false,
          status: 400,
          message: parsed.error.issues[0]?.message ?? 'Validation failed',
        },
      };
    }

    const existing = dataset.staffActivities.find((sa) => sa.id === parsed.data.activity_id);
    if (!existing) {
      return {
        nextDataset: dataset,
        result: { ok: false, status: 404, message: 'Staff activity not found' },
      };
    }

    if (existing.salesperson_id !== actor.id) {
      return {
        nextDataset: dataset,
        result: { ok: false, status: 403, message: 'You may only update your own activities' },
      };
    }

    const updated: StaffActivityRow = {
      ...existing,
      status: parsed.data.status,
      description: parsed.data.description ?? existing.description,
      completed_at: parsed.data.status === 'completed' ? nowIso : existing.completed_at,
    };

    return {
      nextDataset: {
        ...dataset,
        staffActivities: dataset.staffActivities.map((sa) => (sa.id === existing.id ? updated : sa)),
      },
      result: { ok: true, status: 200, data: updated },
    };
  }

  return {
    nextDataset: dataset,
    result: { ok: false, status: 400, message: `Unsupported demo operation: ${method} ${endpoint}` },
  };
}
