'use client';

import React from 'react';
import { useDemo } from '@/components/demo/DemoProvider';
import { VisitsClient } from '@/components/visits/VisitsClient';

export default function DemoVisitsPage() {
  const { currentStaff, scopedDataset, nowMs } = useDemo();

  return (
    <VisitsClient
      isManager={currentStaff.role === 'manager'}
      currentStaffId={currentStaff.id}
      visits={scopedDataset.visits}
      leads={scopedDataset.leads}
      customers={scopedDataset.customers}
      assignments={scopedDataset.assignments}
      properties={scopedDataset.properties}
      staff={scopedDataset.staff}
      serverNowMs={nowMs}
    />
  );
}
