'use client';

import React from 'react';
import { DemoManagerRoleGuard } from '@/components/demo/DemoManagerRoleGuard';
import { useDemo } from '@/components/demo/DemoProvider';
import { NotificationFailuresView } from '@/components/notifications/NotificationFailuresView';

export default function DemoNotificationFailuresPage() {
  const { currentStaff, scopedDataset } = useDemo();

  if (currentStaff.role !== 'manager') {
    return <DemoManagerRoleGuard sectionName="Notification Failures" />;
  }

  return <NotificationFailuresView failures={scopedDataset.notificationFailures} />;
}
