'use client';

import React from 'react';
import Link from 'next/link';
import { ShieldCheck } from 'lucide-react';
import { useDemo } from '@/components/demo/DemoProvider';
import { AlertBanner } from '@/components/ui/Feedback';
import { ui } from '@/components/ui/Styles';

export function DemoManagerRoleGuard({ sectionName }: { sectionName: string }) {
  const { switchRole } = useDemo();

  return (
    <div className="mx-auto max-w-xl space-y-4 py-8">
      <AlertBanner
        tone="warning"
        title="Manager Role Required"
        message={`In the CRM's role-scoped access model, ${sectionName} is restricted to active Managers. You are currently previewing the Salesperson workspace.`}
      />
      <div className="flex flex-wrap items-center gap-2.5">
        <button
          type="button"
          onClick={() => switchRole('manager')}
          className={ui.btnPrimary}
        >
          <ShieldCheck className="h-4 w-4" />
          Switch to Demo Manager View
        </button>
        <Link href="/demo" className={ui.btnSecondary}>
          Return to Demo Overview
        </Link>
      </div>
    </div>
  );
}
