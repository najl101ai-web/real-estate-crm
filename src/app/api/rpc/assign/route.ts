import { NextRequest, NextResponse } from 'next/server';
import { authorizeMutation, parseValidatedBody, rpcErrorResponse } from '@/lib/api-helpers';
import { assignLeadSchema } from '@/lib/validation';

export async function POST(request: NextRequest) {
  const auth = await authorizeMutation(request, { managerOnly: true });
  if (!auth.ok) return auth.response;

  const parsed = await parseValidatedBody(request, assignLeadSchema);
  if (!parsed.ok) return parsed.response;

  const { data, error } = await auth.session.supabase.rpc('crm_assign_lead', {
    p_lead_id: parsed.data.lead_id,
    p_salesperson_id: parsed.data.salesperson_id,
    p_assignment_reason: parsed.data.assignment_reason,
  });

  if (error) {
    return rpcErrorResponse(error, 'Failed to assign lead');
  }

  return NextResponse.json({ ok: true, data });
}
