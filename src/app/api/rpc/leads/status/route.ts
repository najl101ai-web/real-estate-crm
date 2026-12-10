import { NextRequest, NextResponse } from 'next/server';
import { authorizeMutation, parseValidatedBody, rpcErrorResponse } from '@/lib/api-helpers';
import { updateLeadStatusSchema } from '@/lib/validation';

export async function PATCH(request: NextRequest) {
  const auth = await authorizeMutation(request);
  if (!auth.ok) return auth.response;

  const parsed = await parseValidatedBody(request, updateLeadStatusSchema);
  if (!parsed.ok) return parsed.response;

  const { data, error } = await auth.session.supabase.rpc('crm_update_lead_status', {
    p_lead_id: parsed.data.lead_id,
    p_status: parsed.data.status ?? null,
    p_do_not_contact: parsed.data.do_not_contact ?? null,
  });

  if (error) {
    return rpcErrorResponse(error, 'Failed to update lead status');
  }

  return NextResponse.json({ ok: true, data });
}
