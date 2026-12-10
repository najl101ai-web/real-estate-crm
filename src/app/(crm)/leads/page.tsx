import React from 'react';
import { requireStaffContext } from '@/lib/auth';
import { fetchScopedLeadsBundle } from '@/lib/queries';
import { LeadsWorkspace } from '@/components/leads/LeadsWorkspace';

export const dynamic = 'force-dynamic';

export default async function LeadsPage({
  searchParams,
}: {
  searchParams: Promise<{ owner?: string }>;
}) {
  const { supabase, staff } = await requireStaffContext();
  const params = await searchParams;
  const bundle = await fetchScopedLeadsBundle(supabase);

  return (
    <LeadsWorkspace
      isManager={staff.role === 'manager'}
      leads={bundle.leads}
      customers={bundle.customers}
      assignments={bundle.assignments}
      activities={bundle.activities}
      staff={bundle.staff}
      initialOwnerFilter={params.owner ?? 'all'}
    />
  );
}
