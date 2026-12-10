import { describe, expect, it, vi } from 'vitest';
import {
  submitSiteVisitSchedule,
  validateSiteVisitRescheduleInput,
  validateSiteVisitScheduleInput,
} from '@/lib/site-visit-form';

const LEAD_ID = '11111111-1111-4111-8111-111111111111';
const PROP_ID = '22222222-2222-4222-8222-222222222222';
const STAFF_ID = '33333333-3333-4333-8333-333333333333';

// 2026-12-05 12:05:00 IST == 2026-12-05T06:35:00.000Z
const NOW_IST_NOON_PLUS_5 = Date.parse('2026-12-05T12:05:00+05:30');

describe('site visit scheduling & rescheduling validation', () => {
  it('rejects missing, date-only, or invalid date and time with clear field error', () => {
    const missing = validateSiteVisitScheduleInput({
      leadId: LEAD_ID,
      propertyId: PROP_ID,
      availablePropertyIds: new Set([PROP_ID]),
      scheduledLocal: '',
      notes: '',
      nowMs: NOW_IST_NOON_PLUS_5,
    });
    expect(missing.ok).toBe(false);
    if (!missing.ok) {
      expect(missing.errors.scheduledLocal).toContain('visit date');
    }

    const dateOnly = validateSiteVisitScheduleInput({
      leadId: LEAD_ID,
      propertyId: PROP_ID,
      availablePropertyIds: new Set([PROP_ID]),
      scheduledLocal: '2026-12-05',
      notes: '',
      nowMs: NOW_IST_NOON_PLUS_5,
    });
    expect(dateOnly.ok).toBe(false);
    if (!dateOnly.ok) {
      expect(dateOnly.errors.scheduledLocal).toContain('future time slot');
    }

    const invalidCalendar = validateSiteVisitScheduleInput({
      leadId: LEAD_ID,
      propertyId: PROP_ID,
      availablePropertyIds: new Set([PROP_ID]),
      scheduledLocal: '2026-02-30T10:00',
      notes: '',
      nowMs: NOW_IST_NOON_PLUS_5,
    });
    expect(invalidCalendar.ok).toBe(false);
    if (!invalidCalendar.ok) {
      expect(invalidCalendar.errors.scheduledLocal).toContain('valid visit date and time');
    }
  });

  it('rejects past dates and elapsed time slots on the same IST day', () => {
    // Yesterday in IST
    const pastDay = validateSiteVisitScheduleInput({
      leadId: LEAD_ID,
      propertyId: PROP_ID,
      availablePropertyIds: new Set([PROP_ID]),
      scheduledLocal: '2026-12-04T15:30',
      notes: '',
      nowMs: NOW_IST_NOON_PLUS_5,
    });
    expect(pastDay.ok).toBe(false);
    if (!pastDay.ok) {
      expect(pastDay.errors.scheduledLocal).toContain('must be in the future');
    }

    // Same day 11:00 AM IST when now is 12:05 PM IST (exact bug repro case)
    const elapsedToday = validateSiteVisitScheduleInput({
      leadId: LEAD_ID,
      propertyId: PROP_ID,
      availablePropertyIds: new Set([PROP_ID]),
      scheduledLocal: '2026-12-05T11:00',
      notes: '',
      nowMs: NOW_IST_NOON_PLUS_5,
    });
    expect(elapsedToday.ok).toBe(false);
    if (!elapsedToday.ok) {
      expect(elapsedToday.errors.scheduledLocal).toContain('must be in the future');
    }
  });

  it('validates rescheduling against past dates/elapsed slots and allows future slots', () => {
    const elapsedReschedule = validateSiteVisitRescheduleInput(
      '2026-12-05T11:00',
      NOW_IST_NOON_PLUS_5,
    );
    expect(elapsedReschedule.ok).toBe(false);
    if (!elapsedReschedule.ok) {
      expect(elapsedReschedule.message).toContain('must be in the future');
    }

    const futureReschedule = validateSiteVisitRescheduleInput(
      '2026-12-05T12:15',
      NOW_IST_NOON_PLUS_5,
    );
    expect(futureReschedule).toEqual({
      ok: true,
      scheduled_at: '2026-12-05T06:45:00.000Z',
    });
  });

  it('rejects missing or unavailable property without silently substituting another', () => {
    const missingProp = validateSiteVisitScheduleInput({
      leadId: LEAD_ID,
      propertyId: '',
      availablePropertyIds: new Set([PROP_ID]),
      scheduledLocal: '2026-12-05T15:30',
      notes: '',
      nowMs: NOW_IST_NOON_PLUS_5,
    });
    expect(missingProp.ok).toBe(false);
    if (!missingProp.ok) {
      expect(missingProp.errors.propertyId).toContain('select an available property');
    }

    const unavailableProp = validateSiteVisitScheduleInput({
      leadId: LEAD_ID,
      propertyId: '99999999-9999-4999-8999-999999999999',
      availablePropertyIds: new Set([PROP_ID]),
      scheduledLocal: '2026-12-05T15:30',
      notes: '',
      stalePropertySelected: true,
      nowMs: NOW_IST_NOON_PLUS_5,
    });
    expect(unavailableProp.ok).toBe(false);
    if (!unavailableProp.ok) {
      expect(unavailableProp.errors.propertyId).toContain('no longer available');
    }
  });

  it('accepts valid future IST datetime with and without seconds and handles IST->UTC date boundary', () => {
    const withoutSeconds = validateSiteVisitScheduleInput({
      leadId: LEAD_ID,
      propertyId: PROP_ID,
      availablePropertyIds: new Set([PROP_ID]),
      scheduledLocal: '2026-12-05T15:30',
      notes: '  Gate 2  ',
      nowMs: NOW_IST_NOON_PLUS_5,
    });
    expect(withoutSeconds.ok).toBe(true);
    if (withoutSeconds.ok) {
      expect(withoutSeconds.payload).toEqual({
        lead_id: LEAD_ID,
        property_id: PROP_ID,
        scheduled_at: '2026-12-05T10:00:00.000Z',
        notes: 'Gate 2',
      });
    }

    const withSeconds = validateSiteVisitScheduleInput({
      leadId: LEAD_ID,
      propertyId: PROP_ID,
      availablePropertyIds: new Set([PROP_ID]),
      scheduledLocal: '2026-12-05T15:30:25',
      notes: '',
      nowMs: NOW_IST_NOON_PLUS_5,
    });
    expect(withSeconds.ok).toBe(true);
    if (withSeconds.ok) {
      expect(withSeconds.payload.scheduled_at).toBe('2026-12-05T10:00:25.000Z');
      expect(withSeconds.payload.notes).toBeNull();
    }

    // 2026-12-06 01:00 IST == 2026-12-05 19:30 UTC (different UTC date)
    const earlyMorningIST = validateSiteVisitScheduleInput({
      leadId: LEAD_ID,
      propertyId: PROP_ID,
      availablePropertyIds: new Set([PROP_ID]),
      scheduledLocal: '2026-12-06T01:00',
      notes: '',
      nowMs: NOW_IST_NOON_PLUS_5,
    });
    expect(earlyMorningIST.ok).toBe(true);
    if (earlyMorningIST.ok) {
      expect(earlyMorningIST.payload.scheduled_at).toBe('2026-12-05T19:30:00.000Z');
    }
  });

  it('handles successful submission and returns failure feedback on API/network errors', async () => {
    const successFetch = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ ok: true, data: { id: 'visit-1' } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    const okRes = await submitSiteVisitSchedule(
      {
        lead_id: LEAD_ID,
        property_id: PROP_ID,
        scheduled_at: '2026-12-05T10:00:00.000Z',
        salesperson_id: STAFF_ID,
        notes: null,
      },
      successFetch,
    );
    expect(okRes).toEqual({ ok: true, message: 'Site visit scheduled.' });
    expect(successFetch).toHaveBeenCalledTimes(1);

    const errorFetch = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({ ok: false, message: 'Site visits can only be scheduled for available properties' }),
        { status: 400, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    const failRes = await submitSiteVisitSchedule(
      {
        lead_id: LEAD_ID,
        property_id: PROP_ID,
        scheduled_at: '2026-12-05T10:00:00.000Z',
        salesperson_id: STAFF_ID,
        notes: null,
      },
      errorFetch,
    );
    expect(failRes).toEqual({
      ok: false,
      message: 'Site visits can only be scheduled for available properties',
    });

    const netErrFetch = vi.fn<typeof fetch>().mockRejectedValue(new Error('offline'));
    const netRes = await submitSiteVisitSchedule(
      {
        lead_id: LEAD_ID,
        property_id: PROP_ID,
        scheduled_at: '2026-12-05T10:00:00.000Z',
        salesperson_id: STAFF_ID,
        notes: null,
      },
      netErrFetch,
    );
    expect(netRes.ok).toBe(false);
    expect(netRes.message).toContain('Network error');
  });
});
