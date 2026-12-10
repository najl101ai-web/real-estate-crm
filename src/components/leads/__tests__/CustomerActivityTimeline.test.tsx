// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { CustomerActivityTimeline } from '@/components/leads/CustomerActivityTimeline';
import { LeadDetailClient } from '@/components/leads/LeadDetailClient';
import type {
  CustomerRow,
  LeadActivityRow,
  LeadAssignmentRow,
  LeadRow,
  PropertyRow,
  SafeStaffMember,
  SiteVisitRow,
} from '@/types/database';

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    refresh: vi.fn(),
  }),
}));

const LEAD_ID = '11111111-1111-4111-8111-111111111111';
const STAFF_ID = '22222222-2222-4222-8222-222222222222';
const OTHER_STAFF_ID = '99999999-9999-4999-8999-999999999999';
const PROP_ID = '33333333-3333-4333-8333-333333333333';

const lead: LeadRow = {
  id: LEAD_ID,
  customer_id: 'cust-1',
  lead_source: 'website',
  property_type: 'Villa',
  preferred_location: 'Kozhikode',
  budget_min: 7000000,
  budget_max: 11000000,
  purchase_timeline: '1_3_months',
  requirements_notes: 'Sea-facing preferred',
  status: 'site_visit_scheduled',
  qualification_status: 'qualified',
  priority: 'high',
  priority_score: 88,
  created_at: '2026-12-01T04:00:00Z',
  updated_at: '2026-12-05T05:00:00Z',
  do_not_contact: false,
};

const customer: CustomerRow = {
  id: 'cust-1',
  full_name: 'Neha Nair',
  phone: '+91-9000000001',
  email: 'neha@example.com',
  created_at: '2026-12-01T04:00:00Z',
  updated_at: '2026-12-01T04:00:00Z',
};

const staffMember: SafeStaffMember = {
  id: STAFF_ID,
  full_name: 'Rahul Verma',
  email: 'rahul@example.com',
  phone: null,
  specialization: 'Villas',
  service_areas: 'Kozhikode',
  is_active: true,
  role: 'salesperson',
  availability_status: 'available',
  availability_updated_at: '2026-12-05T04:00:00Z',
  created_at: '2026-12-01T00:00:00Z',
  updated_at: '2026-12-05T04:00:00Z',
};

const property: PropertyRow = {
  id: PROP_ID,
  property_name: 'Hillside Residency',
  property_type: 'Villa',
  location: 'Kozhikode',
  price: 9500000,
  bedrooms: 3,
  description: null,
  features: null,
  availability_status: 'available',
  created_at: '2026-12-01T00:00:00Z',
  updated_at: '2026-12-01T00:00:00Z',
};

const assignments: LeadAssignmentRow[] = [
  {
    id: 'assign-1',
    lead_id: LEAD_ID,
    salesperson_id: STAFF_ID,
    assigned_by: 'manager',
    assigned_at: '2026-12-01T04:05:00Z',
    unassigned_at: null,
    assignment_reason: 'Kozhikode specialist',
  },
];

describe('CustomerActivityTimeline component', () => {
  afterEach(() => {
    cleanup();
  });

  it('renders Customer Activity Timeline with interactions, AI insights, pending follow-up status, and completed site visit outcome in IST order', () => {
    const activities: LeadActivityRow[] = [
      {
        id: 'act-1',
        lead_id: LEAD_ID,
        salesperson_id: STAFF_ID,
        contact_method: 'phone',
        outcome: 'connected',
        notes: 'AI Summary: Buyer wants gated villa.\nRequirements: 3 BHK; Quiet street',
        next_action: 'Share floor plan PDF',
        next_action_due_at: '2026-12-06T05:30:00Z',
        created_at: '2026-12-05T04:00:00Z',
        activity_type: 'interaction',
        activity_status: 'completed',
        started_at: '2026-12-05T04:00:00Z',
        completed_at: '2026-12-05T04:15:00Z', // 09:45 am IST
        followup_status: 'pending',
      },
      {
        id: 'act-2',
        lead_id: LEAD_ID,
        salesperson_id: OTHER_STAFF_ID, // hidden by RLS for salesperson
        contact_method: 'inbound_enquiry',
        outcome: 'repeat_enquiry',
        notes: 'Customer submitted second web enquiry',
        next_action: null,
        next_action_due_at: null,
        created_at: '2026-12-05T03:00:00Z',
        activity_type: 'repeat_enquiry',
        activity_status: 'completed',
        started_at: null,
        completed_at: '2026-12-05T03:00:00Z',
        followup_status: 'none',
      },
    ];

    const visits: SiteVisitRow[] = [
      {
        id: 'visit-1',
        lead_id: LEAD_ID,
        property_id: PROP_ID,
        salesperson_id: STAFF_ID,
        scheduled_at: '2026-12-08T05:30:00Z', // 11:00 am IST future appointment
        status: 'completed',
        started_at: '2026-12-05T05:00:00Z', // 10:30 am IST
        completed_at: '2026-12-05T06:00:00Z', // 11:30 am IST
        outcome: 'interested',
        notes: 'Requested structural inspection report',
        created_at: '2026-12-05T04:30:00Z', // 10:00 am IST
        updated_at: '2026-12-05T06:00:00Z',
      },
    ];

    render(
      <CustomerActivityTimeline
        activities={activities}
        visits={visits}
        properties={[property]}
        staff={[staffMember]}
      />,
    );

    expect(
      screen.getByRole('heading', { name: /Customer Activity Timeline \(5\)/i }),
    ).toBeTruthy();

    const list = screen.getByRole('list', { name: /Customer Activity Timeline/i });
    const items = within(list).getAllByRole('listitem');
    expect(items).toHaveLength(5);

    // Newest first chronological order check
    expect(items[0].textContent).toContain('Site Visit Completed — Hillside Residency');
    expect(items[0].textContent).toContain('Outcome: Interested');
    expect(items[0].textContent).toContain('Requested structural inspection report');
    expect(items[0].textContent).toContain('11:30 am IST');
    expect(items[0].textContent).toContain('Rahul Verma');

    expect(items[1].textContent).toContain('Site Visit Started — Hillside Residency');
    expect(items[2].textContent).toContain('Site Visit Scheduled — Hillside Residency');
    expect(items[2].textContent).toContain('10:00 am IST'); // created_at, not 11:00 am Dec 8 appointment

    expect(items[3].textContent).toContain('AI-Analyzed Interaction');
    expect(items[3].textContent).toContain('Buyer wants gated villa.');
    expect(items[3].textContent).toContain('Share floor plan PDF');
    expect(items[3].textContent).toContain('Follow-up: Pending');

    expect(items[4].textContent).toContain('Inbound Repeat Enquiry');
    expect(items[4].textContent).toContain('Intake Workflow');

    // Filter tabs work client-side without losing full count
    fireEvent.click(screen.getByRole('button', { name: /Site Visits \(3\)/i }));
    expect(within(screen.getByRole('list', { name: /Customer Activity Timeline/i })).getAllByRole('listitem')).toHaveLength(3);

    fireEvent.click(screen.getByRole('button', { name: /Interactions \(2\)/i }));
    expect(within(screen.getByRole('list', { name: /Customer Activity Timeline/i })).getAllByRole('listitem')).toHaveLength(2);
  });

  it('preserves empty, partial error, and missing timestamp states safely', () => {
    const { rerender } = render(
      <CustomerActivityTimeline
        activities={[]}
        visits={[]}
        properties={[]}
        staff={[]}
        loadError="Scoped query warning"
      />,
    );

    expect(screen.getByRole('alert').textContent).toContain('Scoped query warning');
    expect(screen.getByText(/No customer activity recorded yet/i)).toBeTruthy();

    rerender(
      <CustomerActivityTimeline
        activities={[]}
        visits={[
          {
            id: 'visit-no-ts',
            lead_id: LEAD_ID,
            property_id: PROP_ID,
            salesperson_id: OTHER_STAFF_ID,
            scheduled_at: '2026-12-09T05:30:00Z',
            status: 'scheduled',
            started_at: null,
            completed_at: null,
            outcome: null,
            notes: null,
            created_at: '',
            updated_at: '',
          },
        ]}
        properties={[property]}
        staff={[staffMember]}
      />,
    );

    expect(screen.getByText('Timestamp not recorded')).toBeTruthy();
    expect(screen.getByText('Staff member')).toBeTruthy();
  });

  it('updates Customer Activity Timeline immediately in LeadDetailClient when visits props update after refresh', () => {
    const initialVisit: SiteVisitRow = {
      id: 'visit-live',
      lead_id: LEAD_ID,
      property_id: PROP_ID,
      salesperson_id: STAFF_ID,
      scheduled_at: '2026-12-08T05:30:00Z',
      status: 'scheduled',
      started_at: null,
      completed_at: null,
      outcome: null,
      notes: 'Evening slot',
      created_at: '2026-12-05T05:00:00Z',
      updated_at: '2026-12-05T05:00:00Z',
    };

    const { rerender } = render(
      <LeadDetailClient
        lead={lead}
        customer={customer}
        isManager={false}
        currentStaffId={STAFF_ID}
        assignments={assignments}
        activities={[]}
        visits={[initialVisit]}
        properties={[property]}
        staff={[staffMember]}
        serverNowMs={Date.parse('2026-12-05T12:00:00+05:30')}
      />,
    );

    expect(
      screen.getByRole('heading', { name: /Customer Activity Timeline \(1\)/i }),
    ).toBeTruthy();

    const completedVisit: SiteVisitRow = {
      ...initialVisit,
      status: 'completed',
      started_at: '2026-12-05T06:00:00Z',
      completed_at: '2026-12-05T07:00:00Z',
      outcome: 'offer_discussion',
      notes: 'Ready for token advance',
      updated_at: '2026-12-05T07:00:00Z',
    };

    rerender(
      <LeadDetailClient
        lead={lead}
        customer={customer}
        isManager={false}
        currentStaffId={STAFF_ID}
        assignments={assignments}
        activities={[]}
        visits={[completedVisit]}
        properties={[property]}
        staff={[staffMember]}
        serverNowMs={Date.parse('2026-12-05T12:00:00+05:30')}
      />,
    );

    expect(
      screen.getByRole('heading', { name: /Customer Activity Timeline \(3\)/i }),
    ).toBeTruthy();
    const list = screen.getByRole('list', { name: /Customer Activity Timeline/i });
    expect(list.textContent).toContain('Site Visit Completed — Hillside Residency');
    expect(list.textContent).toContain('Outcome: Offer Discussion');
    expect(list.textContent).toContain('Ready for token advance');
  });
});
