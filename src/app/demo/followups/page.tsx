'use client';

import React from 'react';
import { useDemo } from '@/components/demo/DemoProvider';
import { FollowupsClient } from '@/components/followups/FollowupsClient';

export default function DemoFollowupsPage() {
  const { currentStaff, scopedDataset, nowMs } = useDemo();

  return (
    <FollowupsClient
      isManager={currentStaff.role === 'manager'}
      currentStaffId={currentStaff.id}
      activities={scopedDataset.activities}
      leads={scopedDataset.leads}
      customers={scopedDataset.customers}
      assignments={scopedDataset.assignments}
      staff={scopedDataset.staff}
      serverNowMs={nowMs}
    />
  );
}
