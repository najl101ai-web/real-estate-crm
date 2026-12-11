'use client';

import React from 'react';
import { CrmShell } from '@/components/layout/CrmShell';
import { DemoBanner } from '@/components/demo/DemoBanner';
import { DemoProvider, useDemo } from '@/components/demo/DemoProvider';

function DemoShellInner({ children }: { children: React.ReactNode }) {
  const { currentStaff, nowMs, resetCount } = useDemo();

  return (
    <CrmShell
      key={`${currentStaff.id}-${resetCount}`}
      staff={currentStaff}
      serverNowMs={nowMs}
      banner={<DemoBanner />}
    >
      <div>{children}</div>
    </CrmShell>
  );
}

export function DemoShellLayout({
  initialNowMs,
  children,
}: {
  initialNowMs: number;
  children: React.ReactNode;
}) {
  return (
    <DemoProvider initialNowMs={initialNowMs}>
      <DemoShellInner>{children}</DemoShellInner>
    </DemoProvider>
  );
}
