import { NextRequest, NextResponse } from 'next/server';
import { authorizeMutation, parseValidatedBody, rpcErrorResponse } from '@/lib/api-helpers';
import { scheduleSiteVisitSchema, updateSiteVisitSchema } from '@/lib/validation';

export async function POST(request: NextRequest) {
  const auth = await authorizeMutation(request);
  if (!auth.ok) return auth.response;

  const parsed = await parseValidatedBody(request, scheduleSiteVisitSchema);
  if (!parsed.ok) return parsed.response;

  const { data, error } = await auth.session.supabase.rpc('crm_schedule_site_visit', {
    p_lead_id: parsed.data.lead_id,
    p_property_id: parsed.data.property_id,
    p_scheduled_at: parsed.data.scheduled_at,
    p_salesperson_id: parsed.data.salesperson_id ?? null,
    p_notes: parsed.data.notes,
  });

  if (error) {
    return rpcErrorResponse(error, 'Failed to schedule site visit');
  }

  return NextResponse.json({ ok: true, data });
}

export async function PATCH(request: NextRequest) {
  const auth = await authorizeMutation(request);
  if (!auth.ok) return auth.response;

  const parsed = await parseValidatedBody(request, updateSiteVisitSchema);
  if (!parsed.ok) return parsed.response;

  const { data, error } = await auth.session.supabase.rpc('crm_update_site_visit', {
    p_visit_id: parsed.data.visit_id,
    p_status: parsed.data.status ?? null,
    p_scheduled_at: parsed.data.scheduled_at ?? null,
    p_outcome: parsed.data.outcome ?? null,
    p_notes: parsed.data.notes ?? null,
  });

  if (error) {
    return rpcErrorResponse(error, 'Failed to update site visit');
  }

  return NextResponse.json({ ok: true, data });
}
