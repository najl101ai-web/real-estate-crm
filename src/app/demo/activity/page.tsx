'use client';

import React from 'react';
import { ActivityClient } from '@/components/activity/ActivityClient';
import { useDemo } from '@/components/demo/DemoProvider';

export default function DemoActivityPage() {
  const { currentStaff, scopedDataset } = useDemo();

  return (
    <ActivityClient
      isManager={currentStaff.role === 'manager'}
      currentStaff={currentStaff}
      staff={scopedDataset.staff}
      leadActivities={scopedDataset.activities}
      staffActivities={scopedDataset.staffActivities}
      siteVisits={scopedDataset.visits}
      leads={scopedDataset.leads}
      customers={scopedDataset.customers}
    />
  );
}
