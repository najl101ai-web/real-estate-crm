import React from 'react';
import { requireStaffContext } from '@/lib/auth';
import { fetchOverviewBundle } from '@/lib/queries';
import { ActivityClient } from '@/components/activity/ActivityClient';

export const dynamic = 'force-dynamic';

export default async function ActivityPage() {
  const { supabase, staff } = await requireStaffContext();
  const isManager = staff.role === 'manager';
  const bundle = await fetchOverviewBundle(supabase, isManager);

  return (
    <ActivityClient
      isManager={isManager}
      currentStaff={staff}
      staff={bundle.staff}
      leadActivities={bundle.activities}
      staffActivities={bundle.staffActivities}
      siteVisits={bundle.visits}
      leads={bundle.leads}
      customers={bundle.customers}
    />
  );
}
