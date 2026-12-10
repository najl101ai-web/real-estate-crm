import React from 'react';
import { notFound } from 'next/navigation';
import { requireStaffContext } from '@/lib/auth';
import { fetchLeadDetailBundle } from '@/lib/queries';
import { LeadDetailClient } from '@/components/leads/LeadDetailClient';

export const dynamic = 'force-dynamic';

export default async function LeadDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const { supabase, staff } = await requireStaffContext();

  const bundle = await fetchLeadDetailBundle(supabase, id);
  if (!bundle) {
    notFound();
  }

  return (
    <LeadDetailClient
      lead={bundle.lead}
      customer={bundle.customer}
      isManager={staff.role === 'manager'}
      currentStaffId={staff.id}
      assignments={bundle.assignments}
      activities={bundle.activities}
      visits={bundle.visits}
      properties={bundle.properties}
      staff={bundle.staff}
      timelineLoadError={bundle.timelineLoadError}
      serverNowMs={bundle.serverNowMs}
    />
  );
}
