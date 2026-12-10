import { describe, expect, it } from 'vitest';
import {
  aiAnalysisSchema,
  leadIntakeSchema,
  propertySchema,
  recordInteractionSchema,
  scheduleSiteVisitSchema,
  updateOngoingActivitySchema,
  updateSiteVisitSchema,
} from '@/lib/validation';

describe('Zod validation schemas', () => {
  it('validates lead intake budgets and phone format', () => {
    const valid = leadIntakeSchema.safeParse({
      full_name: 'Synthetic Lead',
      phone: '9876543210',
      email: '',
      budget_min: 4000000,
      budget_max: 9000000,
    });
    expect(valid.success).toBe(true);

    const invertedBudget = leadIntakeSchema.safeParse({
      full_name: 'Synthetic Lead',
      phone: '+91 9876543210',
      budget_min: 9500000,
      budget_max: 5000000,
    });
    expect(invertedBudget.success).toBe(false);
  });

  it('requires 1-8000 characters for AI interaction notes', () => {
    expect(aiAnalysisSchema.safeParse({ notes: '   ' }).success).toBe(false);
    expect(aiAnalysisSchema.safeParse({ notes: 'Customer prefers 3BHK villa' }).success).toBe(true);
    expect(aiAnalysisSchema.safeParse({ notes: 'a'.repeat(8001) }).success).toBe(false);
  });

  it('requires outcome on completed contact interactions and blocks repeat_enquiry', () => {
    const missingOutcome = recordInteractionSchema.safeParse({
      lead_id: '11111111-1111-4111-8111-111111111111',
      contact_method: 'phone',
      activity_status: 'completed',
      outcome: null,
    });
    expect(missingOutcome.success).toBe(false);

    const repeatAttempt = recordInteractionSchema.safeParse({
      lead_id: '11111111-1111-4111-8111-111111111111',
      contact_method: 'phone',
      activity_status: 'completed',
      outcome: 'repeat_enquiry',
    });
    expect(repeatAttempt.success).toBe(false);

    const noAnswer = recordInteractionSchema.safeParse({
      lead_id: '11111111-1111-4111-8111-111111111111',
      contact_method: 'phone',
      activity_status: 'completed',
      outcome: 'no_answer',
    });
    expect(noAnswer.success).toBe(true);
  });

  it('validates positive property price and non-negative bedrooms', () => {
    expect(
      propertySchema.safeParse({
        property_name: 'Demo Plot',
        property_type: 'Residential Plot',
        location: 'Kozhikode',
        price: 0,
      }).success,
    ).toBe(false);

    expect(
      propertySchema.safeParse({
        property_name: 'Demo Plot',
        property_type: 'Residential Plot',
        location: 'Kozhikode',
        price: 4500000,
        bedrooms: null,
        availability_status: 'available',
      }).success,
    ).toBe(true);
  });

  it('enforces future timestamps on server-side site visit scheduling and rescheduling while allowing historical completion', () => {
    const pastIso = new Date(Date.now() - 60 * 60 * 1000).toISOString();
    const futureIso = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString();
    const uuid = '11111111-1111-4111-8111-111111111111';

    expect(
      scheduleSiteVisitSchema.safeParse({
        lead_id: uuid,
        property_id: uuid,
        scheduled_at: pastIso,
      }).success,
    ).toBe(false);

    expect(
      scheduleSiteVisitSchema.safeParse({
        lead_id: uuid,
        property_id: uuid,
        scheduled_at: futureIso,
      }).success,
    ).toBe(true);

    // Rescheduling to past fails
    expect(
      updateSiteVisitSchema.safeParse({
        visit_id: uuid,
        status: 'scheduled',
        scheduled_at: pastIso,
      }).success,
    ).toBe(false);

    // Rescheduling to future succeeds
    expect(
      updateSiteVisitSchema.safeParse({
        visit_id: uuid,
        status: 'scheduled',
        scheduled_at: futureIso,
      }).success,
    ).toBe(true);

    // Completing/cancelling a historical visit without scheduled_at succeeds
    expect(
      updateSiteVisitSchema.safeParse({
        visit_id: uuid,
        status: 'completed',
        outcome: 'interested',
      }).success,
    ).toBe(true);
  });

  it('enforces future timestamps when confirming manual follow-ups while preserving historical completion', () => {
    const pastIso = new Date(Date.now() - 60 * 60 * 1000).toISOString();
    const futureIso = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString();
    const uuid = '11111111-1111-4111-8111-111111111111';

    expect(
      recordInteractionSchema.safeParse({
        lead_id: uuid,
        contact_method: 'phone',
        activity_status: 'completed',
        outcome: 'connected',
        followup_status: 'pending',
        next_action: 'Call client back',
        next_action_due_at: pastIso,
      }).success,
    ).toBe(false);

    expect(
      recordInteractionSchema.safeParse({
        lead_id: uuid,
        contact_method: 'phone',
        activity_status: 'completed',
        outcome: 'connected',
        followup_status: 'pending',
        next_action: 'Call client back',
        next_action_due_at: futureIso,
      }).success,
    ).toBe(true);

    // Ongoing activity update confirming a new pending follow-up in the past fails
    expect(
      updateOngoingActivitySchema.safeParse({
        activity_id: uuid,
        activity_status: 'completed',
        outcome: 'connected',
        followup_status: 'pending',
        next_action: 'Follow up',
        next_action_due_at: pastIso,
      }).success,
    ).toBe(false);

    // Completing an ongoing activity without setting a past follow-up succeeds
    expect(
      updateOngoingActivitySchema.safeParse({
        activity_id: uuid,
        activity_status: 'completed',
        outcome: 'connected',
      }).success,
    ).toBe(true);
  });
});
