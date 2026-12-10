import React from 'react';
import { requireStaffContext } from '@/lib/auth';
import { fetchProperties } from '@/lib/queries';
import { PropertiesClient } from '@/components/properties/PropertiesClient';

export const dynamic = 'force-dynamic';

export default async function PropertiesPage() {
  const { supabase, staff } = await requireStaffContext();
  const properties = await fetchProperties(supabase);

  return <PropertiesClient isManager={staff.role === 'manager'} properties={properties} />;
}
