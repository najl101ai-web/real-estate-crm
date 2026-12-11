'use client';

import React from 'react';
import { CustomersClient } from '@/components/customers/CustomersClient';
import { DemoManagerRoleGuard } from '@/components/demo/DemoManagerRoleGuard';
import { useDemo } from '@/components/demo/DemoProvider';

export default function DemoCustomersPage() {
  const { currentStaff, scopedDataset } = useDemo();

  if (currentStaff.role !== 'manager') {
    return <DemoManagerRoleGuard sectionName="the Customers directory" />;
  }

  return (
    <CustomersClient customers={scopedDataset.customers} leads={scopedDataset.leads} />
  );
}
