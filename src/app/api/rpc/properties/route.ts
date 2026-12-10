import { NextRequest, NextResponse } from 'next/server';
import { authorizeMutation, parseValidatedBody, rpcErrorResponse } from '@/lib/api-helpers';
import { propertySchema, updatePropertySchema } from '@/lib/validation';

export async function POST(request: NextRequest) {
  const auth = await authorizeMutation(request, { managerOnly: true });
  if (!auth.ok) return auth.response;

  const parsed = await parseValidatedBody(request, propertySchema);
  if (!parsed.ok) return parsed.response;

  const { data, error } = await auth.session.supabase.rpc('crm_create_property', {
    p_property_name: parsed.data.property_name,
    p_property_type: parsed.data.property_type,
    p_location: parsed.data.location,
    p_price: parsed.data.price,
    p_bedrooms: parsed.data.bedrooms,
    p_description: parsed.data.description,
    p_features: parsed.data.features,
    p_availability_status: parsed.data.availability_status,
  });

  if (error) {
    return rpcErrorResponse(error, 'Failed to create property');
  }

  return NextResponse.json({ ok: true, data });
}

export async function PATCH(request: NextRequest) {
  const auth = await authorizeMutation(request, { managerOnly: true });
  if (!auth.ok) return auth.response;

  const parsed = await parseValidatedBody(request, updatePropertySchema);
  if (!parsed.ok) return parsed.response;

  const { data, error } = await auth.session.supabase.rpc('crm_update_property', {
    p_property_id: parsed.data.property_id,
    p_property_name: parsed.data.property_name,
    p_property_type: parsed.data.property_type,
    p_location: parsed.data.location,
    p_price: parsed.data.price,
    p_bedrooms: parsed.data.bedrooms,
    p_description: parsed.data.description,
    p_features: parsed.data.features,
    p_availability_status: parsed.data.availability_status,
  });

  if (error) {
    return rpcErrorResponse(error, 'Failed to update property');
  }

  return NextResponse.json({ ok: true, data });
}
