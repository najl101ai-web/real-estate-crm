'use client';

import React from 'react';
import { DemoManagerRoleGuard } from '@/components/demo/DemoManagerRoleGuard';
import { useDemo } from '@/components/demo/DemoProvider';
import { TeamClient } from '@/components/team/TeamClient';

export default function DemoTeamPage() {
  const { currentStaff, scopedDataset } = useDemo();

  if (currentStaff.role !== 'manager') {
    return <DemoManagerRoleGuard sectionName="Team Operations" />;
  }

  return (
    <TeamClient
      staff={scopedDataset.staff}
      assignments={scopedDataset.assignments}
      leadActivities={scopedDataset.activities}
      staffActivities={scopedDataset.staffActivities}
      siteVisits={scopedDataset.visits}
    />
  );
}
