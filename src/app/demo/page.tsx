'use client';

import React from 'react';
import { useDemo } from '@/components/demo/DemoProvider';
import { OverviewView } from '@/components/overview/OverviewView';

export default function DemoOverviewPage() {
  const { currentStaff, scopedDataset, nowMs } = useDemo();

  const unresolvedFailures = scopedDataset.notificationFailures.filter((f) => !f.resolved_at);

  return (
    <OverviewView
      currentStaff={currentStaff}
      leads={scopedDataset.leads}
      customers={scopedDataset.customers}
      assignments={scopedDataset.assignments}
      activities={scopedDataset.activities}
      staff={scopedDataset.staff}
      visits={scopedDataset.visits}
      staffActivities={scopedDataset.staffActivities}
      unresolvedFailures={unresolvedFailures}
      serverNowMs={nowMs}
    />
  );
}
