// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { LeadVisitsAndFollowups } from '@/components/leads/LeadVisitsAndFollowups';
import type { PropertyRow, SafeStaffMember, SiteVisitRow } from '@/types/database';

const refreshMock = vi.fn();

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    refresh: refreshMock,
  }),
}));

const LEAD_ID = '11111111-1111-4111-8111-111111111111';
const STAFF_ID = '22222222-2222-4222-8222-222222222222';
const PROP_A_ID = '33333333-3333-4333-8333-333333333333';
const PROP_B_ID = '44444444-4444-4444-8444-444444444444';

// Fixed IST reference: 2026-12-05 12:05:00 IST == 2026-12-05T06:35:00.000Z
const FIXED_NOW_MS = Date.parse('2026-12-05T12:05:00+05:30');

const propA: PropertyRow = {
  id: PROP_A_ID,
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

const propB: PropertyRow = {
  ...propA,
  id: PROP_B_ID,
  property_name: 'Demo Apartment B',
  property_type: 'Apartment',
  location: 'Malappuram',
  price: 5500000,
};

const staffMember: SafeStaffMember = {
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

const historicalScheduledVisit: SiteVisitRow = {
  id: '77777777-7777-4777-8777-777777777777',
  lead_id: LEAD_ID,
  property_id: PROP_A_ID,
  salesperson_id: STAFF_ID,
  // 2026-12-05 11:00 IST (already elapsed relative to 12:05 IST)
  scheduled_at: '2026-12-05T05:30:00Z',
  status: 'scheduled',
  started_at: null,
  completed_at: null,
  outcome: null,
  notes: null,
  created_at: '2026-12-04T05:00:00Z',
  updated_at: '2026-12-04T05:00:00Z',
};

function Harness({
  availableProperties = [propA, propB],
  initialSelectedPropertyId = PROP_A_ID,
  visits = [],
}: {
  availableProperties?: PropertyRow[];
  initialSelectedPropertyId?: string;
  visits?: SiteVisitRow[];
}) {
  const [selectedId, setSelectedId] = React.useState(initialSelectedPropertyId);
  return (
    <LeadVisitsAndFollowups
      leadId={LEAD_ID}
      isManager={false}
      currentStaffId={STAFF_ID}
      currentOwnerId={STAFF_ID}
      canMutate={true}
      canScheduleOutreach={true}
      pendingFollowups={[]}
      visits={visits}
      availableProperties={availableProperties}
      allProperties={[propA, propB]}
      staff={[staffMember]}
      selectedPropertyId={selectedId}
      onSelectPropertyId={setSelectedId}
      serverNowMs={FIXED_NOW_MS}
    />
  );
}

describe('LeadVisitsAndFollowups schedule & reschedule date-time validation', () => {
  beforeEach(() => {
    refreshMock.mockReset();
    vi.restoreAllMocks();
    vi.spyOn(Date, 'now').mockReturnValue(FIXED_NOW_MS);
  });

  afterEach(() => {
    cleanup();
  });

  it('disables past dates via min attribute and disables elapsed time slots for today IST', () => {
    const { container } = render(<Harness />);
    const form = container.querySelector('form');
    expect(form?.hasAttribute('novalidate')).toBe(true);

    const dateInput = screen.getByLabelText(/Date \(IST\)/i) as HTMLInputElement;
    expect(dateInput.min).toBe('2026-12-05');

    // Select today's date
    fireEvent.change(dateInput, { target: { value: '2026-12-05' } });

    const timeSelect = screen.getByLabelText(/Time Slot \(IST\)/i) as HTMLSelectElement;
    const elapsedOption = Array.from(timeSelect.options).find((o) => o.value === '11:00');
    const noonOption = Array.from(timeSelect.options).find((o) => o.value === '12:00');
    const futureOption = Array.from(timeSelect.options).find((o) => o.value === '12:15');

    expect(elapsedOption?.disabled).toBe(true);
    expect(noonOption?.disabled).toBe(true);
    expect(futureOption?.disabled).toBe(false);
  });

  it('clears elapsed time slot when switching date from tomorrow back to today and rejects past date submission', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    render(<Harness />);

    const dateInput = screen.getByLabelText(/Date \(IST\)/i) as HTMLInputElement;
    const timeSelect = screen.getByLabelText(/Time Slot \(IST\)/i) as HTMLSelectElement;

    // Pick tomorrow at 11:00 AM (valid for tomorrow)
    fireEvent.change(dateInput, { target: { value: '2026-12-06' } });
    fireEvent.change(timeSelect, { target: { value: '11:00' } });
    expect(timeSelect.value).toBe('11:00');

    // Switch back to today (12:05 PM IST) -> elapsed 11:00 AM slot must clear
    fireEvent.change(dateInput, { target: { value: '2026-12-05' } });
    expect(timeSelect.value).toBe('');

    // Try submitting with missing time
    fireEvent.click(screen.getByRole('button', { name: /Schedule Site Visit/i }));
    const alerts = await screen.findAllByRole('alert');
    expect(alerts.some((el) => el.textContent?.includes('future time slot'))).toBe(true);
    expect(fetchSpy).not.toHaveBeenCalled();

    // Force a past date string directly -> submission still blocked with clear error
    fireEvent.change(dateInput, { target: { value: '2026-12-04' } });
    fireEvent.click(screen.getByRole('button', { name: /Schedule Site Visit/i }));
    await waitFor(() => {
      expect(
        screen.getAllByRole('alert').some((el) => el.textContent?.includes('Past dates')),
      ).toBe(true);
    });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('clears selection without silent substitution when selected property becomes unavailable', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const { rerender } = render(
      <Harness availableProperties={[propA, propB]} initialSelectedPropertyId={PROP_A_ID} />,
    );

    rerender(<Harness availableProperties={[propB]} initialSelectedPropertyId={PROP_A_ID} />);

    const propSelect = screen.getByLabelText(/Available Property/i) as HTMLSelectElement;
    expect(propSelect.value).toBe('');
    expect(screen.getByText(/previously selected property is no longer available/i)).toBeTruthy();

    fireEvent.change(screen.getByLabelText(/Date \(IST\)/i), { target: { value: '2026-12-05' } });
    fireEvent.change(screen.getByLabelText(/Time Slot \(IST\)/i), { target: { value: '15:30' } });
    fireEvent.click(screen.getByRole('button', { name: /Schedule Site Visit/i }));

    await waitFor(() => {
      expect(screen.getAllByRole('alert').some((a) => a.textContent?.includes('no longer available'))).toBe(
        true,
      );
    });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('submits valid future IST date/time, converts accurately to UTC, refreshes, and resets form', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ ok: true, data: { id: 'visit-1' } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    render(<Harness />);

    const dateInput = screen.getByLabelText(/Date \(IST\)/i) as HTMLInputElement;
    const timeSelect = screen.getByLabelText(/Time Slot \(IST\)/i) as HTMLSelectElement;
    const notesInput = screen.getByLabelText(/Visit Notes/i) as HTMLInputElement;

    fireEvent.change(dateInput, { target: { value: '2026-12-05' } });
    fireEvent.change(timeSelect, { target: { value: '15:30' } });
    fireEvent.change(notesInput, { target: { value: 'Meet at main gate' } });
    fireEvent.click(screen.getByRole('button', { name: /Schedule Site Visit/i }));

    await waitFor(() => {
      expect(screen.getByRole('status').textContent).toContain('Site visit scheduled.');
    });

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [, init] = fetchSpy.mock.calls[0];
    expect(JSON.parse(String(init?.body))).toEqual({
      lead_id: LEAD_ID,
      property_id: PROP_A_ID,
      scheduled_at: '2026-12-05T10:00:00.000Z',
      salesperson_id: STAFF_ID,
      notes: 'Meet at main gate',
    });
    expect(refreshMock).toHaveBeenCalledTimes(1);
    expect(dateInput.value).toBe('');
    expect(timeSelect.value).toBe('');
    expect(notesInput.value).toBe('');
  });

  it('preserves entered values and displays error when submission fails', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({ ok: false, message: 'Site visits can only be scheduled for available properties' }),
        { status: 400, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    render(<Harness />);

    const dateInput = screen.getByLabelText(/Date \(IST\)/i) as HTMLInputElement;
    const timeSelect = screen.getByLabelText(/Time Slot \(IST\)/i) as HTMLSelectElement;
    const notesInput = screen.getByLabelText(/Visit Notes/i) as HTMLInputElement;

    fireEvent.change(dateInput, { target: { value: '2026-12-05' } });
    fireEvent.change(timeSelect, { target: { value: '15:30' } });
    fireEvent.change(notesInput, { target: { value: 'Keep my notes' } });
    fireEvent.click(screen.getByRole('button', { name: /Schedule Site Visit/i }));

    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toContain(
        'Site visits can only be scheduled for available properties',
      );
    });

    expect(dateInput.value).toBe('2026-12-05');
    expect(timeSelect.value).toBe('15:30');
    expect(notesInput.value).toBe('Keep my notes');
    expect(refreshMock).not.toHaveBeenCalled();
  });

  it('prevents duplicate submissions while request is in flight', async () => {
    let resolveFetch!: (value: Response) => void;
    const pendingFetch = new Promise<Response>((resolve) => {
      resolveFetch = resolve;
    });
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockReturnValue(pendingFetch);

    render(<Harness />);

    fireEvent.change(screen.getByLabelText(/Date \(IST\)/i), { target: { value: '2026-12-05' } });
    fireEvent.change(screen.getByLabelText(/Time Slot \(IST\)/i), { target: { value: '15:30' } });

    const button = screen.getByRole('button', { name: /Schedule Site Visit/i }) as HTMLButtonElement;
    const form = button.closest('form')!;

    fireEvent.submit(form);
    fireEvent.submit(form);

    await waitFor(() => {
      expect(button.disabled).toBe(true);
      expect(button.textContent).toBe('Scheduling...');
    });
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    resolveFetch(
      new Response(JSON.stringify({ ok: true, data: { id: 'visit-1' } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    await waitFor(() => {
      expect(button.disabled).toBe(false);
      expect(screen.getByRole('status').textContent).toContain('Site visit scheduled.');
    });
  });

  it('blocks rescheduling to elapsed time while allowing future reschedule and historical completion', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ ok: true, data: { ...historicalScheduledVisit } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    render(<Harness visits={[historicalScheduledVisit]} />);

    const rescheduleDate = screen.getByLabelText(/Reschedule visit date \(IST\)/i) as HTMLInputElement;
    const rescheduleTime = screen.getByLabelText(
      /Reschedule visit time slot \(IST\)/i,
    ) as HTMLSelectElement;

    // Historical visit was at 11:00 AM today (elapsed) -> dropdown must NOT treat 11:00 as valid
    expect(rescheduleTime.value).toBe('');

    // Clicking Reschedule without choosing a future time must fail cleanly without network call
    fireEvent.click(screen.getByRole('button', { name: /^Reschedule$/i }));
    await waitFor(() => {
      expect(screen.getAllByRole('alert').some((a) => a.textContent?.includes('future'))).toBe(true);
    });
    expect(fetchSpy).not.toHaveBeenCalled();

    // Selecting a future time slot succeeds
    expect(rescheduleDate.value).toBe('2026-12-05');
    fireEvent.change(rescheduleTime, { target: { value: '16:00' } });
    fireEvent.click(screen.getByRole('button', { name: /^Reschedule$/i }));

    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledTimes(1);
    });
    expect(JSON.parse(String(fetchSpy.mock.calls[0][1]?.body))).toEqual({
      visit_id: historicalScheduledVisit.id,
      status: 'scheduled',
      scheduled_at: '2026-12-05T10:30:00.000Z',
    });

    // Historical visit completion remains permitted
    fireEvent.click(screen.getByRole('button', { name: /^Complete$/i }));
    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledTimes(2);
    });
  });
});
