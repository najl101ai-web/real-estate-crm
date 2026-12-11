'use client';

import React from 'react';
import { useDemo } from '@/components/demo/DemoProvider';
import { PropertiesClient } from '@/components/properties/PropertiesClient';

export default function DemoPropertiesPage() {
  const { currentStaff, scopedDataset } = useDemo();

  return (
    <PropertiesClient
      isManager={currentStaff.role === 'manager'}
      properties={scopedDataset.properties}
    />
  );
}
