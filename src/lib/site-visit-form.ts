import { fromDatetimeLocalISTToUTC, getTodayISTDateString } from '@/lib/format';

export interface SiteVisitFormFieldErrors {
  leadId?: string;
  propertyId?: string;
  scheduledLocal?: string;
  notes?: string;
}

export interface ValidateSiteVisitInput {
  leadId: string;
  propertyId: string;
  availablePropertyIds: ReadonlySet<string>;
  scheduledLocal: string;
  notes: string;
  requireLeadSelection?: boolean;
  stalePropertySelected?: boolean;
  nowMs?: number;
}

export interface ValidatedSiteVisitPayload {
  lead_id: string;
  property_id: string;
  scheduled_at: string;
  notes: string | null;
}

export type SiteVisitValidationResult =
  | { ok: true; payload: ValidatedSiteVisitPayload }
  | { ok: false; errors: SiteVisitFormFieldErrors; summary: string };

function validateFutureScheduledIST(
  scheduledLocal: string,
  nowMs: number,
  contextLabel: 'Site visit' | 'Rescheduled',
): { ok: true; utcIso: string } | { ok: false; message: string } {
  const trimmed = scheduledLocal.trim();
  if (!trimmed) {
    return {
      ok: false,
      message: 'Please select both a visit date and a future time slot (IST).',
    };
  }

  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    if (trimmed < getTodayISTDateString(new Date(nowMs))) {
      return {
        ok: false,
        message: `${contextLabel} date and time must be in the future (IST). Past dates and elapsed time slots are not allowed.`,
      };
    }
    return {
      ok: false,
      message: 'Please select a future time slot (IST) for the selected date.',
    };
  }

  if (/^T\d{2}:\d{2}(:\d{2})?$/.test(trimmed)) {
    return {
      ok: false,
      message: 'Please select a visit date (IST).',
    };
  }

  const utcIso = fromDatetimeLocalISTToUTC(trimmed);
  if (!utcIso) {
    return {
      ok: false,
      message:
        'Enter a valid visit date and time in IST (YYYY-MM-DDTHH:mm or YYYY-MM-DDTHH:mm:ss).',
    };
  }

  if (Date.parse(utcIso) <= nowMs) {
    return {
      ok: false,
      message: `${contextLabel} date and time must be in the future (IST). Past dates and elapsed time slots are not allowed.`,
    };
  }

  return { ok: true, utcIso };
}

export function validateSiteVisitScheduleInput(
  input: ValidateSiteVisitInput,
): SiteVisitValidationResult {
  const errors: SiteVisitFormFieldErrors = {};
  const nowMs = input.nowMs ?? Date.now();

  if (input.requireLeadSelection && !input.leadId.trim()) {
    errors.leadId = 'Please select an active lead.';
  }

  if (input.stalePropertySelected) {
    errors.propertyId =
      'The previously selected property is no longer available. Please select another available property.';
  } else if (!input.propertyId.trim() || !input.availablePropertyIds.has(input.propertyId)) {
    errors.propertyId = 'Please select an available property.';
  }

  const dateValidation = validateFutureScheduledIST(input.scheduledLocal, nowMs, 'Site visit');
  if (!dateValidation.ok) {
    errors.scheduledLocal = dateValidation.message;
  }

  const trimmedNotes = input.notes.trim();
  if (trimmedNotes.length > 2000) {
    errors.notes = 'Visit notes must be 2000 characters or fewer.';
  }

  if (Object.keys(errors).length > 0 || !dateValidation.ok) {
    const summary =
      errors.leadId ??
      errors.propertyId ??
      errors.scheduledLocal ??
      errors.notes ??
      'Please check the site visit fields.';
    return { ok: false, errors, summary };
  }

  return {
    ok: true,
    payload: {
      lead_id: input.leadId,
      property_id: input.propertyId,
      scheduled_at: dateValidation.utcIso,
      notes: trimmedNotes || null,
    },
  };
}

export function validateSiteVisitRescheduleInput(
  scheduledLocal: string,
  nowMs: number = Date.now(),
): { ok: true; scheduled_at: string } | { ok: false; message: string } {
  const result = validateFutureScheduledIST(scheduledLocal, nowMs, 'Rescheduled');
  if (!result.ok) {
    return result;
  }
  return { ok: true, scheduled_at: result.utcIso };
}

export interface SubmitSiteVisitResult {
  ok: boolean;
  message: string;
}

export async function submitSiteVisitSchedule(
  body: ValidatedSiteVisitPayload & { salesperson_id: string },
  fetchImpl: typeof fetch = fetch,
): Promise<SubmitSiteVisitResult> {
  try {
    const res = await fetchImpl('/api/rpc/site-visits', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const json = (await res.json()) as { ok?: boolean; message?: string };
    if (!res.ok || !json.ok) {
      return {
        ok: false,
        message: json.message ?? 'Could not schedule site visit.',
      };
    }
    return { ok: true, message: 'Site visit scheduled.' };
  } catch {
    return {
      ok: false,
      message: 'Network error scheduling site visit.',
    };
  }
}
