import { NextRequest, NextResponse } from 'next/server';
import { authorizeMutation, parseValidatedBody, rpcErrorResponse } from '@/lib/api-helpers';
import { recordInteractionSchema, updateOngoingActivitySchema } from '@/lib/validation';

export async function POST(request: NextRequest) {
  const auth = await authorizeMutation(request);
  if (!auth.ok) return auth.response;

  const parsed = await parseValidatedBody(request, recordInteractionSchema);
  if (!parsed.ok) return parsed.response;

  const { data, error } = await auth.session.supabase.rpc('crm_record_lead_interaction', {
    p_lead_id: parsed.data.lead_id,
    p_contact_method: parsed.data.contact_method,
    p_activity_type: parsed.data.activity_type,
    p_activity_status: parsed.data.activity_status,
    p_outcome: parsed.data.outcome,
    p_notes: parsed.data.notes,
    p_next_action: parsed.data.next_action,
    p_next_action_due_at: parsed.data.next_action_due_at ?? null,
    p_followup_status: parsed.data.followup_status,
  });

  if (error) {
    return rpcErrorResponse(error, 'Failed to record lead interaction');
  }

  return NextResponse.json({ ok: true, data });
}

export async function PATCH(request: NextRequest) {
  const auth = await authorizeMutation(request);
  if (!auth.ok) return auth.response;

  const parsed = await parseValidatedBody(request, updateOngoingActivitySchema);
  if (!parsed.ok) return parsed.response;

  const { data, error } = await auth.session.supabase.rpc('crm_update_own_ongoing_activity', {
    p_activity_id: parsed.data.activity_id,
    p_activity_status: parsed.data.activity_status,
    p_outcome: parsed.data.outcome,
    p_notes: parsed.data.notes,
    p_next_action: parsed.data.next_action,
    p_next_action_due_at: parsed.data.next_action_due_at ?? null,
    p_followup_status: parsed.data.followup_status ?? null,
  });

  if (error) {
    return rpcErrorResponse(error, 'Failed to update ongoing activity');
  }

  return NextResponse.json({ ok: true, data });
}
