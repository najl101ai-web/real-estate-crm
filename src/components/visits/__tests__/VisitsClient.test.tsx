// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { VisitsClient } from '@/components/visits/VisitsClient';
import type {
  CustomerRow,
  LeadAssignmentRow,
  LeadRow,
  PropertyRow,
  SafeStaffMember,
} from '@/types/database';

const refreshMock = vi.fn();

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    refresh: refreshMock,
  }),
}));

const LEAD_ID = '11111111-1111-4111-8111-111111111111';
const CUST_ID = '55555555-5555-4555-8555-555555555555';
const STAFF_ID = '22222222-2222-4222-8222-222222222222';
const PROP_ID = '33333333-3333-4333-8333-333333333333';

const FIXED_NOW_MS = Date.parse('2026-12-05T12:05:00+05:30');

const lead: LeadRow = {
  id: LEAD_ID,
  customer_id: CUST_ID,
  lead_source: 'Website',
  property_type: 'Villa',
  preferred_location: 'Kozhikode',
  budget_min: 4500000,
  budget_max: 9500000,
  purchase_timeline: 'within_1_month',
  requirements_notes: null,
  status: 'new',
  qualification_status: 'qualified',
  priority: 'high',
  priority_score: 100,
  created_at: '2026-12-01T00:00:00Z',
  updated_at: '2026-12-01T00:00:00Z',
  do_not_contact: false,
};

const customer: CustomerRow = {
  id: CUST_ID,
  full_name: 'Demo Customer',
  phone: '+91 9876543210',
  email: null,
  created_at: '2026-12-01T00:00:00Z',
  updated_at: '2026-12-01T00:00:00Z',
};

const assignment: LeadAssignmentRow = {
  id: '66666666-6666-4666-8666-666666666666',
  lead_id: LEAD_ID,
  salesperson_id: STAFF_ID,
  assigned_by: 'Demo Manager',
  assigned_at: '2026-12-01T01:00:00Z',
  unassigned_at: null,
  assignment_reason: null,
};

const prop: PropertyRow = {
  id: PROP_ID,
  property_name: 'Demo Villa A',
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

const staff: SafeStaffMember = {
  id: STAFF_ID,
  full_name: 'Salesperson One',
  email: 'sales1@example.com',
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

describe('VisitsClient schedule site visit form', () => {
  beforeEach(() => {
    refreshMock.mockReset();
    vi.restoreAllMocks();
    vi.spyOn(Date, 'now').mockReturnValue(FIXED_NOW_MS);
  });

  afterEach(() => {
    cleanup();
  });

  it('uses noValidate and displays visible validation errors for missing lead, property, and datetime', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const { container } = render(
      <VisitsClient
        isManager={false}
        currentStaffId={STAFF_ID}
        visits={[]}
        leads={[lead]}
        customers={[customer]}
        assignments={[assignment]}
        properties={[prop]}
        staff={[staff]}
        serverNowMs={FIXED_NOW_MS}
      />,
    );

    const form = container.querySelector('form');
    expect(form?.hasAttribute('novalidate')).toBe(true);

    const dateInput = screen.getByLabelText(/Visit Date \(IST\)/i) as HTMLInputElement;
    expect(dateInput.min).toBe('2026-12-05');

    fireEvent.click(screen.getByRole('button', { name: /Schedule Site Visit/i }));

    const alerts = await screen.findAllByRole('alert');
    expect(alerts.some((a) => a.textContent?.includes('select an active lead'))).toBe(true);
    expect(alerts.some((a) => a.textContent?.includes('select an available property'))).toBe(true);
    expect(alerts.some((a) => a.textContent?.includes('visit date'))).toBe(true);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('disables elapsed slots on today and submits valid future visit from /visits page', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ ok: true, data: { id: 'visit-2' } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    render(
      <VisitsClient
        isManager={false}
        currentStaffId={STAFF_ID}
        visits={[]}
        leads={[lead]}
        customers={[customer]}
        assignments={[assignment]}
        properties={[prop]}
        staff={[staff]}
        serverNowMs={FIXED_NOW_MS}
      />,
    );

    fireEvent.change(screen.getByLabelText(/Select lead/i), { target: { value: LEAD_ID } });
    fireEvent.change(screen.getByLabelText(/Select available property/i), {
      target: { value: PROP_ID },
    });
    fireEvent.change(screen.getByLabelText(/Visit Date \(IST\)/i), {
      target: { value: '2026-12-05' },
    });

    const timeSelect = screen.getByLabelText(/Time Slot \(IST\)/i) as HTMLSelectElement;
    const elapsedOption = Array.from(timeSelect.options).find((o) => o.value === '11:00');
    expect(elapsedOption?.disabled).toBe(true);

    fireEvent.change(timeSelect, { target: { value: '14:00' } });
    fireEvent.click(screen.getByRole('button', { name: /Schedule Site Visit/i }));

    await waitFor(() => {
      expect(screen.getByRole('status').textContent).toContain('Site visit scheduled.');
    });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(JSON.parse(String(fetchSpy.mock.calls[0][1]?.body))).toMatchObject({
      lead_id: LEAD_ID,
      property_id: PROP_ID,
      scheduled_at: '2026-12-05T08:30:00.000Z',
    });
    expect(refreshMock).toHaveBeenCalledTimes(1);
  });
});
