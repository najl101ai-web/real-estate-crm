import React from 'react';
import { requireStaffContext } from '@/lib/auth';
import { CrmShell } from '@/components/layout/CrmShell';

export const dynamic = 'force-dynamic';

export default async function CrmLayout({ children }: { children: React.ReactNode }) {
  const { staff, serverNowMs } = await requireStaffContext();
  return (
    <CrmShell staff={staff} serverNowMs={serverNowMs}>
      {children}
    </CrmShell>
  );
}
