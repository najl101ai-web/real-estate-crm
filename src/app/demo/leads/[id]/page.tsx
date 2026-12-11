'use client';

import React from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useDemo } from '@/components/demo/DemoProvider';
import { LeadDetailClient } from '@/components/leads/LeadDetailClient';
import { EmptyState } from '@/components/ui/Feedback';
import { ui } from '@/components/ui/Styles';

export default function DemoLeadDetailPage() {
  const params = useParams<{ id: string }>();
  const leadId = params?.id;
  const { currentStaff, scopedDataset, nowMs } = useDemo();

  const lead = scopedDataset.leads.find((l) => l.id === leadId) ?? null;

  if (!lead) {
    return (
      <div className="mx-auto max-w-xl py-8">
        <EmptyState
          title="Demo lead not found in current scope"
          description="This synthetic lead may not exist or may not be assigned to the active Salesperson view."
          action={
            <Link href="/demo/leads" className={ui.btnPrimary}>
              Back to Demo Leads
            </Link>
          }
        />
      </div>
    );
  }

  const customer = scopedDataset.customers.find((c) => c.id === lead.customer_id) ?? null;
  const assignments = scopedDataset.assignments.filter((a) => a.lead_id === lead.id);
  const activities = scopedDataset.activities.filter((a) => a.lead_id === lead.id);
  const visits = scopedDataset.visits.filter((v) => v.lead_id === lead.id);

  return (
    <LeadDetailClient
      lead={lead}
      customer={customer}
      isManager={currentStaff.role === 'manager'}
      currentStaffId={currentStaff.id}
      assignments={assignments}
      activities={activities}
      visits={visits}
      properties={scopedDataset.properties}
      staff={scopedDataset.staff}
      timelineLoadError={null}
      serverNowMs={nowMs}
    />
  );
}
