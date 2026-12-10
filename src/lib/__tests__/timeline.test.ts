import { describe, expect, it } from 'vitest';
import { buildCustomerActivityTimeline, parseInteractionAiNotes } from '@/lib/timeline';
import type {
  LeadActivityRow,
  PropertyRow,
  SafeStaffMember,
  SiteVisitRow,
} from '@/types/database';

const LEAD_ID = '11111111-1111-4111-8111-111111111111';
const STAFF_A = '22222222-2222-4222-8222-222222222222';
const STAFF_B = '33333333-3333-4333-8333-333333333333';
const PROP_A = '44444444-4444-4444-8444-444444444444';

const staffA: SafeStaffMember = {
  id: STAFF_A,
  full_name: 'Asha Menon',
  email: 'asha@example.com',
  phone: null,
  specialization: null,
  service_areas: null,
  is_active: true,
  role: 'salesperson',
  availability_status: 'available',
  availability_updated_at: '2026-12-05T05:00:00Z',
  created_at: '2026-12-01T00:00:00Z',
  updated_at: '2026-12-05T05:00:00Z',
};

const propA: PropertyRow = {
  id: PROP_A,
  property_name: 'Palm Grove Villa',
  property_type: 'Villa',
  location: 'Kozhikode',
  price: 9500000,
  bedrooms: 4,
  description: null,
  features: null,
  availability_status: 'available',
  created_at: '2026-12-01T00:00:00Z',
  updated_at: '2026-12-01T00:00:00Z',
};

const makeActivity = (overrides: Partial<LeadActivityRow> = {}): LeadActivityRow => ({
  id: 'act-1',
  lead_id: LEAD_ID,
  salesperson_id: STAFF_A,
  contact_method: 'phone',
  outcome: 'connected',
  notes: 'Initial discovery call',
  next_action: null,
  next_action_due_at: null,
  created_at: '2026-12-05T04:00:00Z',
  activity_type: 'interaction',
  activity_status: 'completed',
  started_at: '2026-12-05T04:00:00Z',
  completed_at: '2026-12-05T04:10:00Z',
  followup_status: 'none',
  ...overrides,
});

const makeVisit = (overrides: Partial<SiteVisitRow> = {}): SiteVisitRow => ({
  id: 'visit-1',
  lead_id: LEAD_ID,
  property_id: PROP_A,
  salesperson_id: STAFF_A,
  scheduled_at: '2026-12-10T05:30:00Z',
  status: 'scheduled',
  started_at: null,
  completed_at: null,
  outcome: null,
  notes: null,
  created_at: '2026-12-05T05:00:00Z',
  updated_at: '2026-12-05T05:00:00Z',
  ...overrides,
});

describe('buildCustomerActivityTimeline', () => {
  it('combines interactions and site visit lifecycle milestones sorted newest first by actual recorded timestamps', () => {
    const callBeforeVisit = makeActivity({
      id: 'act-call-1',
      completed_at: '2026-12-05T04:00:00Z',
      created_at: '2026-12-05T04:00:00Z',
      followup_status: 'pending',
      next_action: 'Confirm loan pre-approval',
      next_action_due_at: '2026-12-07T06:00:00Z',
    });

    const aiFollowupCall = makeActivity({
      id: 'act-ai-2',
      contact_method: 'whatsapp',
      notes: 'AI Summary: Prefers east-facing villa near beach.\nRequirements: 4 BHK; Covered parking\nCustomer requested brochure PDF.',
      completed_at: '2026-12-05T06:30:00Z',
      created_at: '2026-12-05T06:30:00Z',
    });

    const completedVisit = makeVisit({
      id: 'visit-1',
      created_at: '2026-12-05T05:00:00Z',
      scheduled_at: '2026-12-10T05:30:00Z', // future appointment must NOT place scheduling ahead of 06:30 / 07:00 events
      started_at: '2026-12-05T06:00:00Z',
      completed_at: '2026-12-05T07:00:00Z',
      updated_at: '2026-12-05T07:00:00Z',
      status: 'completed',
      outcome: 'interested',
      notes: 'Loved the courtyard layout',
    });

    const events = buildCustomerActivityTimeline({
      activities: [callBeforeVisit, aiFollowupCall],
      visits: [completedVisit],
      properties: [propA],
      staff: [staffA],
    });

    expect(events.map((e) => e.id)).toEqual([
      'visit:visit-1:completed', // 07:00Z
      'activity:act-ai-2', // 06:30Z
      'visit:visit-1:started', // 06:00Z
      'visit:visit-1:scheduled', // 05:00Z (created_at, NOT 12-10 scheduled_at!)
      'activity:act-call-1', // 04:00Z
    ]);

    expect(events[0].outcome).toBe('interested');
    expect(events[0].notes).toBe('Loved the courtyard layout');
    expect(events[0].propertyName).toBe('Palm Grove Villa');
    expect(events[1].kind).toBe('ai_interaction');
    expect(events[1].parsedAiNotes).toEqual({
      aiSummary: 'Prefers east-facing villa near beach.',
      aiRequirements: ['4 BHK', 'Covered parking'],
      remainingNotes: 'Customer requested brochure PDF.',
    });
    // Completing a site visit must NEVER mutate pending follow-up status
    expect(events[4].followupStatus).toBe('pending');
  });

  it('prevents duplicate timeline events and does not synthesize a start event on one-click completion', () => {
    const activity = makeActivity({ id: 'act-dup' });
    const oneClickCompletedVisit = makeVisit({
      id: 'visit-oneclick',
      created_at: '2026-12-05T04:00:00Z',
      started_at: '2026-12-05T06:00:00Z',
      completed_at: '2026-12-05T06:00:00Z',
      status: 'completed',
      outcome: 'follow_up_needed',
    });

    const events = buildCustomerActivityTimeline({
      activities: [activity, activity],
      visits: [oneClickCompletedVisit, oneClickCompletedVisit],
      properties: [propA],
      staff: [staffA],
    });

    expect(events.map((e) => e.id)).toEqual([
      'visit:visit-oneclick:completed',
      'activity:act-dup',
      'visit:visit-oneclick:scheduled',
    ]);
  });

  it('handles missing or invalid historical timestamps safely without fabricating dates', () => {
    const missingActivityTs = makeActivity({
      id: 'act-no-ts',
      created_at: '',
      started_at: null,
      completed_at: null,
    });

    const missingVisitTs = makeVisit({
      id: 'visit-missing-ts',
      created_at: 'invalid-date',
      scheduled_at: '2026-12-12T06:00:00Z',
      started_at: null,
      completed_at: null,
      status: 'completed',
      outcome: 'interested',
    });

    const datedActivity = makeActivity({
      id: 'act-dated',
      completed_at: '2026-12-05T08:00:00Z',
    });

    const events = buildCustomerActivityTimeline({
      activities: [missingActivityTs, datedActivity],
      visits: [missingVisitTs],
      properties: [propA],
      staff: [staffA],
    });

    expect(events[0].id).toBe('activity:act-dated');
    const visitCompleted = events.find((e) => e.id === 'visit:visit-missing-ts:completed');
    const visitScheduled = events.find((e) => e.id === 'visit:visit-missing-ts:scheduled');
    const actNoTs = events.find((e) => e.id === 'activity:act-no-ts');

    expect(visitCompleted?.occurredAt).toBeNull();
    expect(visitScheduled?.occurredAt).toBeNull();
    expect(actNoTs?.occurredAt).toBeNull();
  });

  it('includes cancelled site visits and preserves RBAC fallback when prior staff is hidden by RLS', () => {
    const cancelledByPriorOwner = makeVisit({
      id: 'visit-cancelled',
      salesperson_id: STAFF_B, // omitted from `staff` due to crm_staff_read RLS for non-manager
      created_at: '2026-12-04T05:00:00Z',
      updated_at: '2026-12-05T06:00:00Z',
      status: 'cancelled',
      notes: 'Customer postponed indefinitely',
    });

    const events = buildCustomerActivityTimeline({
      activities: [],
      visits: [cancelledByPriorOwner],
      properties: [propA],
      staff: [staffA],
    });

    expect(events.map((e) => e.id)).toEqual([
      'visit:visit-cancelled:cancelled',
      'visit:visit-cancelled:scheduled',
    ]);
    expect(events[0].actorLabel).toBe('Staff member');
    expect(events[0].notes).toBe('Customer postponed indefinitely');
  });

  it('parses AI notes cleanly without losing non-AI lines', () => {
    expect(parseInteractionAiNotes('Plain call notes only')).toEqual({
      aiSummary: null,
      aiRequirements: [],
      remainingNotes: 'Plain call notes only',
    });
  });
});
