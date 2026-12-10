import { NextRequest, NextResponse } from 'next/server';
import { authorizeMutation, parseValidatedBody, rpcErrorResponse } from '@/lib/api-helpers';
import { availabilityUpdateSchema } from '@/lib/validation';

export async function POST(request: NextRequest) {
  const auth = await authorizeMutation(request);
  if (!auth.ok) return auth.response;

  const parsed = await parseValidatedBody(request, availabilityUpdateSchema);
  if (!parsed.ok) return parsed.response;

  const { data, error } = await auth.session.supabase.rpc('crm_update_own_availability', {
    p_availability_status: parsed.data.availability_status,
  });

  if (error) {
    return rpcErrorResponse(error, 'Failed to update availability status');
  }

  return NextResponse.json({ ok: true, data });
}
