import { NextRequest, NextResponse } from 'next/server';
import { authorizeMutation, parseValidatedBody, rpcErrorResponse } from '@/lib/api-helpers';
import { startStaffActivitySchema, updateStaffActivitySchema } from '@/lib/validation';

export async function POST(request: NextRequest) {
  const auth = await authorizeMutation(request);
  if (!auth.ok) return auth.response;

  const parsed = await parseValidatedBody(request, startStaffActivitySchema);
  if (!parsed.ok) return parsed.response;

  const { data, error } = await auth.session.supabase.rpc('crm_start_staff_activity', {
    p_activity_type: parsed.data.activity_type,
    p_description: parsed.data.description,
  });

  if (error) {
    return rpcErrorResponse(error, 'Failed to start staff activity');
  }

  return NextResponse.json({ ok: true, data });
}

export async function PATCH(request: NextRequest) {
  const auth = await authorizeMutation(request);
  if (!auth.ok) return auth.response;

  const parsed = await parseValidatedBody(request, updateStaffActivitySchema);
  if (!parsed.ok) return parsed.response;

  const { data, error } = await auth.session.supabase.rpc('crm_update_staff_activity', {
    p_activity_id: parsed.data.activity_id,
    p_status: parsed.data.status,
    p_description: parsed.data.description ?? null,
  });

  if (error) {
    return rpcErrorResponse(error, 'Failed to update staff activity');
  }

  return NextResponse.json({ ok: true, data });
}
