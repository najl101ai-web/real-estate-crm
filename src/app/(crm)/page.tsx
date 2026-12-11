import React from 'react';
import { requireStaffContext } from '@/lib/auth';
import { fetchOverviewBundle } from '@/lib/queries';
import { OverviewView } from '@/components/overview/OverviewView';

export const dynamic = 'force-dynamic';

export default async function OverviewPage() {
  const { supabase, staff } = await requireStaffContext();
  const isManager = staff.role === 'manager';
  const bundle = await fetchOverviewBundle(supabase, isManager);

  return (
    <OverviewView
      currentStaff={staff}
      leads={bundle.leads}
      customers={bundle.customers}
      assignments={bundle.assignments}
      activities={bundle.activities}
      staff={bundle.staff}
      visits={bundle.visits}
      staffActivities={bundle.staffActivities}
      unresolvedFailures={bundle.unresolvedFailures}
      serverNowMs={bundle.serverNowMs}
    />
  );
}
