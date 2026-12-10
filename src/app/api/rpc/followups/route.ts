import { NextRequest, NextResponse } from 'next/server';
import { authorizeMutation, parseValidatedBody, rpcErrorResponse } from '@/lib/api-helpers';
import { updateFollowupStatusSchema } from '@/lib/validation';

export async function PATCH(request: NextRequest) {
  const auth = await authorizeMutation(request);
  if (!auth.ok) return auth.response;

  const parsed = await parseValidatedBody(request, updateFollowupStatusSchema);
  if (!parsed.ok) return parsed.response;

  const { data, error } = await auth.session.supabase.rpc('crm_update_followup_status', {
    p_activity_id: parsed.data.activity_id,
    p_followup_status: parsed.data.followup_status,
    p_notes: parsed.data.notes,
  });

  if (error) {
    return rpcErrorResponse(error, 'Failed to update follow-up status');
  }

  return NextResponse.json({ ok: true, data });
}
