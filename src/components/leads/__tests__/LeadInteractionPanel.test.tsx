// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { LeadInteractionPanel } from '@/components/leads/LeadInteractionPanel';
import { maxDuration as aiAnalyzeMaxDuration } from '@/app/api/ai/analyze/route';
import { maxDuration as leadIntakeMaxDuration } from '@/app/api/leads/intake/route';

const refreshMock = vi.fn();

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    refresh: refreshMock,
  }),
}));

const LEAD_ID = '11111111-1111-4111-8111-111111111111';
const STAFF_ID = '22222222-2222-4222-8222-222222222222';
// 2026-12-05 12:05:00 IST == 2026-12-05T06:35:00.000Z
const FIXED_NOW_MS = Date.parse('2026-12-05T12:05:00+05:30');

describe('LeadInteractionPanel follow-up IST validation & Vercel config', () => {
  beforeEach(() => {
    refreshMock.mockReset();
    vi.restoreAllMocks();
    vi.spyOn(Date, 'now').mockReturnValue(FIXED_NOW_MS);
  });

  afterEach(() => {
    cleanup();
  });

  it('configures Vercel maxDuration = 60 on long-running n8n API routes', () => {
    expect(aiAnalyzeMaxDuration).toBe(60);
    expect(leadIntakeMaxDuration).toBe(60);
  });

  it('prevents creating new manual follow-ups in the past and submits future IST follow-ups as UTC ISO', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ ok: true, data: {} }),
    });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <LeadInteractionPanel
        leadId={LEAD_ID}
        currentStaffId={STAFF_ID}
        canMutate={true}
        canScheduleOutreach={true}
        ownOngoingActivities={[]}
        serverNowMs={FIXED_NOW_MS}
      />,
    );

    fireEvent.click(screen.getByLabelText(/Confirm manual follow-up reminder/i));
    fireEvent.change(screen.getByLabelText(/Next Action/i), {
      target: { value: 'Call customer with quote' },
    });

    const dateInput = screen.getByLabelText(/Follow-up Date \(IST\)/i) as HTMLInputElement;
    const timeSelect = screen.getByLabelText(/Follow-up Time Slot \(IST\)/i) as HTMLSelectElement;

    expect(dateInput.min).toBe('2026-12-05');

    // Today IST at 12:05 -> 11:00 must be disabled
    fireEvent.change(dateInput, { target: { value: '2026-12-05' } });
    const elapsedOpt = Array.from(timeSelect.options).find((o) => o.value === '11:00');
    expect(elapsedOpt?.disabled).toBe(true);

    // Attempting submit with past date is rejected locally before hitting API
    fireEvent.change(dateInput, { target: { value: '2026-12-04' } });
    fireEvent.change(timeSelect, { target: { value: '16:00' } });
    fireEvent.click(screen.getByRole('button', { name: /Save Interaction/i }));

    expect(
      screen.getAllByText(/Follow-up date and time must be in the future \(IST\)\./i).length,
    ).toBeGreaterThanOrEqual(1);
    expect(fetchMock).not.toHaveBeenCalled();

    // Selecting tomorrow 15:30 IST -> 2026-12-06T10:00:00.000Z succeeds
    fireEvent.change(dateInput, { target: { value: '2026-12-06' } });
    fireEvent.change(timeSelect, { target: { value: '15:30' } });
    fireEvent.click(screen.getByRole('button', { name: /Save Interaction/i }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const body = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body));
    expect(body).toMatchObject({
      lead_id: LEAD_ID,
      followup_status: 'pending',
      next_action: 'Call customer with quote',
      next_action_due_at: '2026-12-06T10:00:00.000Z',
    });
  });

  it('allows saving a normal interaction without confirming a follow-up', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ ok: true, data: {} }),
    });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <LeadInteractionPanel
        leadId={LEAD_ID}
        currentStaffId={STAFF_ID}
        canMutate={true}
        canScheduleOutreach={true}
        ownOngoingActivities={[]}
        serverNowMs={FIXED_NOW_MS}
      />,
    );

    fireEvent.change(screen.getByLabelText(/Interaction Notes/i), {
      target: { value: 'Shared brochure over phone' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Save Interaction/i }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const body = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body));
    expect(body).toMatchObject({
      followup_status: 'none',
      next_action: null,
      next_action_due_at: null,
    });
  });
});
