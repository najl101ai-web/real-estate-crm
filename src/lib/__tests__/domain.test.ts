import { describe, expect, it } from 'vitest';
import {
  canActorMutateSiteVisit,
  canScheduleOutreach,
  computeDailyStaffCounts,
  hasSuccessfulConversation,
  hasValidFirstContact,
  isVisitNeedingReview,
  matchPropertiesForLead,
} from '@/lib/domain';
import {
  formatBudgetRange,
  formatINR,
  fromDatetimeLocalISTToUTC,
  isAvailabilityStale,
  toISTDateString,
} from '@/lib/format';
import type {
  LeadActivityRow,
  PropertyRow,
  SafeStaffMember,
  SiteVisitRow,
  StaffActivityRow,
} from '@/types/database';

const makeStaff = (overrides: Partial<SafeStaffMember> = {}): SafeStaffMember => ({
  id: '11111111-1111-4111-8111-111111111111',
  full_name: 'Demo Staff',
  email: 'staff@example.com',
  phone: null,
  specialization: null,
  service_areas: null,
  is_active: true,
  role: 'salesperson',
  availability_status: 'available',
  availability_updated_at: '2026-12-02T10:00:00Z',
  created_at: '2026-12-01T00:00:00Z',
  updated_at: '2026-12-02T10:00:00Z',
  ...overrides,
});

const makeLeadActivity = (overrides: Partial<LeadActivityRow> = {}): LeadActivityRow => ({
  id: '22222222-2222-4222-8222-222222222222',
  lead_id: '33333333-3333-4333-8333-333333333333',
  salesperson_id: '11111111-1111-4111-8111-111111111111',
  contact_method: 'phone',
  outcome: 'connected',
  notes: null,
  next_action: null,
  next_action_due_at: null,
  created_at: '2026-12-02T05:00:00Z',
  activity_type: 'interaction',
  activity_status: 'completed',
  started_at: '2026-12-02T05:00:00Z',
  completed_at: '2026-12-02T05:05:00Z',
  followup_status: 'none',
  ...overrides,
});

describe('format helpers (INR & IST)', () => {
  it('formats INR currency in en-IN grouping', () => {
    expect(formatINR(9500000)).toBe('₹95,00,000');
    expect(formatBudgetRange(4500000, 9500000)).toBe('₹45,00,000 – ₹95,00,000');
    expect(formatBudgetRange(null, 5500000)).toBe('Up to ₹55,00,000');
  });

  it('converts IST datetime-local inputs (with and without seconds) to UTC ISO and rejects invalid dates', () => {
    // 2026-12-02 15:30 IST (+05:30) == 2026-12-02T10:00:00.000Z
    expect(fromDatetimeLocalISTToUTC('2026-12-02T15:30')).toBe('2026-12-02T10:00:00.000Z');
    expect(fromDatetimeLocalISTToUTC('2026-12-02T15:30:45')).toBe('2026-12-02T10:00:45.000Z');
    expect(fromDatetimeLocalISTToUTC('2026-02-30T10:00')).toBeNull();
    expect(fromDatetimeLocalISTToUTC('not-a-date')).toBeNull();
    expect(fromDatetimeLocalISTToUTC('')).toBeNull();
    expect(toISTDateString('2026-12-02T20:00:00.000Z')).toBe('2026-12-03');
  });

  it('flags availability stale after 4 hours', () => {
    const base = new Date('2026-12-02T10:00:00Z').getTime();
    expect(isAvailabilityStale('2026-12-02T06:30:00Z', base)).toBe(false);
    expect(isAvailabilityStale('2026-12-02T05:59:00Z', base)).toBe(true);
    expect(isAvailabilityStale(null, base)).toBe(true);
  });
});

describe('domain rules (first contact, outreach, matching, daily counts)', () => {
  it('never counts repeat enquiries or ongoing activities as completed first contact', () => {
    const repeat = makeLeadActivity({
      salesperson_id: null,
      contact_method: 'inbound_enquiry',
      outcome: 'repeat_enquiry',
      activity_type: 'repeat_enquiry',
    });
    const ongoing = makeLeadActivity({ activity_status: 'ongoing', completed_at: null });
    expect(hasValidFirstContact([repeat, ongoing])).toBe(false);
  });

  it('counts no_answer as a contact attempt, not a successful conversation', () => {
    const noAnswer = makeLeadActivity({ outcome: 'no_answer' });
    expect(hasValidFirstContact([noAnswer])).toBe(true);
    expect(hasSuccessfulConversation([noAnswer])).toBe(false);
  });

  it('blocks outreach scheduling on do_not_contact or terminal leads', () => {
    expect(canScheduleOutreach({ status: 'new', do_not_contact: false })).toBe(true);
    expect(canScheduleOutreach({ status: 'new', do_not_contact: true })).toBe(false);
    expect(canScheduleOutreach({ status: 'won', do_not_contact: false })).toBe(false);
    expect(canScheduleOutreach({ status: 'dormant', do_not_contact: false })).toBe(false);
  });

  it('surfaces visit owner review and prevents new owner from mutating prior owner visits', () => {
    const visit: Pick<SiteVisitRow, 'status' | 'salesperson_id'> = {
      status: 'scheduled',
      salesperson_id: 'owner-a',
    };
    expect(isVisitNeedingReview(visit, 'owner-b')).toBe(true);
    expect(isVisitNeedingReview(visit, 'owner-a')).toBe(false);
    expect(isVisitNeedingReview({ status: 'completed', salesperson_id: 'owner-a' }, 'owner-b')).toBe(
      false,
    );

    // New owner B cannot mutate prior owner A's visit; manager can review/update it.
    expect(canActorMutateSiteVisit(visit, 'owner-b', 'owner-b', false)).toBe(false);
    expect(canActorMutateSiteVisit(visit, 'owner-b', 'manager-1', true)).toBe(true);
    // Current owner A can mutate their own visit; completed visits cannot be mutated.
    expect(canActorMutateSiteVisit(visit, 'owner-a', 'owner-a', false)).toBe(true);
    expect(
      canActorMutateSiteVisit({ status: 'completed', salesperson_id: 'owner-a' }, 'owner-a', 'owner-a', false),
    ).toBe(false);
  });

  it('matches available properties case-insensitively with widening support', () => {
    const props: PropertyRow[] = [
      {
        id: 'p1',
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
      },
      {
        id: 'p2',
        property_name: 'Sold Villa',
        property_type: 'Villa',
        location: 'Kozhikode',
        price: 8000000,
        bedrooms: 3,
        description: null,
        features: null,
        availability_status: 'sold',
        created_at: '2026-12-01T00:00:00Z',
        updated_at: '2026-12-01T00:00:00Z',
      },
      {
        id: 'p3',
        property_name: 'Demo Apt B',
        property_type: 'Apartment',
        location: 'Malappuram',
        price: 5500000,
        bedrooms: 2,
        description: null,
        features: null,
        availability_status: 'available',
        created_at: '2026-12-01T00:00:00Z',
        updated_at: '2026-12-01T00:00:00Z',
      },
    ];

    const lead = {
      property_type: 'villa',
      preferred_location: 'kozhikode',
      budget_min: 4000000,
      budget_max: 10000000,
    };

    const strict = matchPropertiesForLead(props, lead);
    expect(strict.matches.map((p) => p.id)).toEqual(['p1']);

    const widened = matchPropertiesForLead(props, lead, {
      ignoreType: true,
      ignoreLocation: true,
    });
    expect(widened.matches.map((p) => p.id)).toEqual(['p1', 'p3']);
  });

  it('computes daily counts separating site visits from lead interactions in IST', () => {
    const staff = makeStaff();
    const leadActs: LeadActivityRow[] = [
      makeLeadActivity({ id: 'a1', completed_at: '2026-12-02T10:00:00Z' }),
      makeLeadActivity({
        id: 'a2',
        activity_type: 'repeat_enquiry',
        completed_at: '2026-12-02T10:00:00Z',
      }),
      makeLeadActivity({
        id: 'a3',
        activity_type: 'site_visit',
        completed_at: '2026-12-02T10:00:00Z',
      }),
    ];
    const staffActs: StaffActivityRow[] = [
      {
        id: 'g1',
        salesperson_id: staff.id,
        activity_type: 'admin',
        description: 'Review docs',
        status: 'completed',
        started_at: '2026-12-02T09:00:00Z',
        completed_at: '2026-12-02T10:00:00Z',
        created_at: '2026-12-02T09:00:00Z',
      },
    ];
    const visits: SiteVisitRow[] = [
      {
        id: 'v1',
        lead_id: '33333333-3333-4333-8333-333333333333',
        property_id: 'p1',
        salesperson_id: staff.id,
        scheduled_at: '2026-12-02T10:00:00Z',
        status: 'completed',
        started_at: '2026-12-02T10:00:00Z',
        completed_at: '2026-12-02T11:00:00Z',
        outcome: 'interested',
        notes: null,
        created_at: '2026-12-02T09:00:00Z',
        updated_at: '2026-12-02T11:00:00Z',
      },
    ];

    const summary = computeDailyStaffCounts([staff], leadActs, staffActs, visits, '2026-12-02');
    expect(summary[0]).toMatchObject({
      completedLeadActivities: 1,
      completedGeneralActivities: 1,
      completedSiteVisits: 1,
      ongoingCount: 0,
    });
  });
});
