import React from 'react';
import { requireStaffContext } from '@/lib/auth';
import { fetchScopedLeadsBundle } from '@/lib/queries';
import { FollowupsClient } from '@/components/followups/FollowupsClient';

export const dynamic = 'force-dynamic';

export default async function FollowupsPage() {
  const { supabase, staff } = await requireStaffContext();
  const bundle = await fetchScopedLeadsBundle(supabase);

  return (
    <FollowupsClient
      isManager={staff.role === 'manager'}
      currentStaffId={staff.id}
      activities={bundle.activities}
      leads={bundle.leads}
      customers={bundle.customers}
      assignments={bundle.assignments}
      staff={bundle.staff}
      serverNowMs={bundle.serverNowMs}
    />
  );
}
