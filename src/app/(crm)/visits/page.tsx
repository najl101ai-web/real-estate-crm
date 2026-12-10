import React from 'react';
import { requireStaffContext } from '@/lib/auth';
import { fetchOverviewBundle, fetchProperties } from '@/lib/queries';
import { VisitsClient } from '@/components/visits/VisitsClient';

export const dynamic = 'force-dynamic';

export default async function VisitsPage() {
  const { supabase, staff } = await requireStaffContext();
  const isManager = staff.role === 'manager';

  const [bundle, properties] = await Promise.all([
    fetchOverviewBundle(supabase, isManager),
    fetchProperties(supabase),
  ]);

  return (
    <VisitsClient
      isManager={isManager}
      currentStaffId={staff.id}
      visits={bundle.visits}
      leads={bundle.leads}
      customers={bundle.customers}
      assignments={bundle.assignments}
      properties={properties}
      staff={bundle.staff}
      serverNowMs={bundle.serverNowMs}
    />
  );
}
