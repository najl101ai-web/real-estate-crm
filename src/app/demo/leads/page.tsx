'use client';

import React, { Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { useDemo } from '@/components/demo/DemoProvider';
import { LeadsWorkspace } from '@/components/leads/LeadsWorkspace';

function DemoLeadsInner() {
  const searchParams = useSearchParams();
  const ownerParam = searchParams.get('owner') ?? 'all';
  const { currentStaff, scopedDataset } = useDemo();

  return (
    <LeadsWorkspace
      isManager={currentStaff.role === 'manager'}
      leads={scopedDataset.leads}
      customers={scopedDataset.customers}
      assignments={scopedDataset.assignments}
      activities={scopedDataset.activities}
      staff={scopedDataset.staff}
      initialOwnerFilter={ownerParam}
    />
  );
}

export default function DemoLeadsPage() {
  return (
    <Suspense fallback={<div className="text-sm text-slate-500">Loading demo leads...</div>}>
      <DemoLeadsInner />
    </Suspense>
  );
}
