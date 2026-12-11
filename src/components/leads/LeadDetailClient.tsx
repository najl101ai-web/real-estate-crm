'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, Ban, Phone, Mail } from 'lucide-react';
import { useCrmRuntime } from '@/lib/crm-runtime';
import { canScheduleOutreach, hasValidFirstContact, isVisitNeedingReview } from '@/lib/domain';
import { formatBudgetRange, formatIST, humanizeCode } from '@/lib/format';
import type {
  CustomerRow,
  LeadActivityRow,
  LeadAssignmentRow,
  LeadRow,
  PropertyRow,
  SafeStaffMember,
  SiteVisitRow,
} from '@/types/database';
import { Badge, LeadStatusBadge, PriorityBadge } from '@/components/ui/Badge';
import { LeadAssignmentPanel } from '@/components/leads/LeadAssignmentPanel';
import { LeadStatusPanel } from '@/components/leads/LeadStatusPanel';
import { LeadInteractionPanel } from '@/components/leads/LeadInteractionPanel';
import { LeadPropertyMatchPanel } from '@/components/leads/LeadPropertyMatchPanel';
import { LeadVisitsAndFollowups } from '@/components/leads/LeadVisitsAndFollowups';
import { CustomerActivityTimeline } from '@/components/leads/CustomerActivityTimeline';

export function LeadDetailClient({
  lead,
  customer,
  isManager,
  currentStaffId,
  assignments,
  activities,
  visits,
  properties,
  staff,
  timelineLoadError,
  serverNowMs,
}: {
  lead: LeadRow;
  customer: CustomerRow | null;
  isManager: boolean;
  currentStaffId: string;
  assignments: LeadAssignmentRow[];
  activities: LeadActivityRow[];
  visits: SiteVisitRow[];
  properties: PropertyRow[];
  staff: SafeStaffMember[];
  timelineLoadError?: string | null;
  serverNowMs?: number;
}) {
  const runtime = useCrmRuntime();
  const availableProperties = properties.filter((p) => p.availability_status === 'available');
  const [selectedPropertyId, setSelectedPropertyId] = useState<string>(
    () => availableProperties[0]?.id ?? '',
  );

  const activeAssignment = assignments.find((a) => !a.unassigned_at) ?? null;
  const currentOwnerId = activeAssignment?.salesperson_id ?? null;
  const canMutate = isManager || currentOwnerId === currentStaffId;
  const outreachAllowed = canScheduleOutreach(lead);

  const ownOngoingActivities = activities.filter(
    (a) => a.salesperson_id === currentStaffId && a.activity_status === 'ongoing',
  );
  const pendingFollowups = activities.filter((a) => a.followup_status === 'pending');

  const pendingVisitReviewCount = visits.filter((v) =>
    isVisitNeedingReview(v, currentOwnerId),
  ).length;

  const firstContacted = hasValidFirstContact(activities);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Link
            href={runtime.href('/leads')}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Back to Leads
          </Link>
          <div>
            <h1 className="text-xl font-bold text-slate-900 sm:text-2xl">
              {customer?.full_name ?? 'Lead Details'}
            </h1>
            <p className="text-xs text-slate-500">
              Lead ID: {lead.id} • Created {formatIST(lead.created_at)}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <PriorityBadge priority={lead.priority} />
          {lead.priority_score !== null && (
            <Badge tone="slate">Priority Score: {lead.priority_score}</Badge>
          )}
          <LeadStatusBadge status={lead.status} />
          <Badge tone={firstContacted ? 'emerald' : 'amber'}>
            {firstContacted ? 'Contact Attempted' : 'Pending First Contact'}
          </Badge>
          {lead.do_not_contact && (
            <Badge tone="rose">
              <Ban className="h-3 w-3" /> Do Not Contact
            </Badge>
          )}
        </div>
      </div>

      {/* Customer & Requirements Summary */}
      <div className="grid gap-6 lg:grid-cols-3">
        <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
          <h2 className="text-base font-semibold text-slate-900">Customer Profile</h2>
          <dl className="space-y-2 text-xs">
            <div className="flex items-center justify-between gap-2">
              <dt className="text-slate-500">Full Name</dt>
              <dd className="font-semibold text-slate-900">{customer?.full_name ?? '—'}</dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="inline-flex items-center gap-1 text-slate-500">
                <Phone className="h-3.5 w-3.5" /> Phone
              </dt>
              <dd className="font-medium text-slate-900">{customer?.phone ?? '—'}</dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="inline-flex items-center gap-1 text-slate-500">
                <Mail className="h-3.5 w-3.5" /> Email
              </dt>
              <dd className="font-medium text-slate-900">{customer?.email ?? 'Not provided'}</dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="text-slate-500">Lead Source</dt>
              <dd className="font-medium text-slate-900">{lead.lead_source ?? 'Not specified'}</dd>
            </div>
          </dl>
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-3 lg:col-span-2">
          <h2 className="text-base font-semibold text-slate-900">Property Requirements</h2>
          <dl className="grid gap-3 text-xs sm:grid-cols-2">
            <div>
              <dt className="text-slate-500">Property Type</dt>
              <dd className="mt-0.5 font-semibold text-slate-900">
                {lead.property_type ?? 'Not specified'}
              </dd>
            </div>
            <div>
              <dt className="text-slate-500">Preferred Location</dt>
              <dd className="mt-0.5 font-semibold text-slate-900">
                {lead.preferred_location ?? 'Not specified'}
              </dd>
            </div>
            <div>
              <dt className="text-slate-500">Budget Range (INR)</dt>
              <dd className="mt-0.5 font-semibold text-blue-700">
                {formatBudgetRange(lead.budget_min, lead.budget_max)}
              </dd>
            </div>
            <div>
              <dt className="text-slate-500">Purchase Timeline &amp; Qualification</dt>
              <dd className="mt-0.5 font-semibold text-slate-900">
                {humanizeCode(lead.purchase_timeline, 'Not specified')} (
                {humanizeCode(lead.qualification_status, 'Pending')})
              </dd>
            </div>
          </dl>
          <div className="border-t border-slate-100 pt-2.5 text-xs">
            <p className="font-medium text-slate-500">Requirements Notes</p>
            <p className="mt-1 whitespace-pre-wrap text-slate-800">
              {lead.requirements_notes ?? 'None provided.'}
            </p>
          </div>
        </section>
      </div>

      {/* Assignment & Status Controls */}
      <div className="grid gap-6 lg:grid-cols-2">
        <LeadAssignmentPanel
          leadId={lead.id}
          isManager={isManager}
          currentStaffId={currentStaffId}
          activeAssignment={activeAssignment}
          assignmentHistory={assignments}
          staff={staff}
          pendingVisitReviewCount={pendingVisitReviewCount}
        />

        <LeadStatusPanel
          leadId={lead.id}
          initialStatus={lead.status}
          initialDoNotContact={lead.do_not_contact}
          canEdit={canMutate}
        />
      </div>

      {/* Interaction Logging + AI Advisory + Visits & Follow-ups */}
      <div className="grid gap-6 lg:grid-cols-2">
        <LeadInteractionPanel
          leadId={lead.id}
          currentStaffId={currentStaffId}
          canMutate={canMutate}
          canScheduleOutreach={outreachAllowed}
          ownOngoingActivities={ownOngoingActivities}
          serverNowMs={serverNowMs}
        />

        <LeadVisitsAndFollowups
          leadId={lead.id}
          isManager={isManager}
          currentStaffId={currentStaffId}
          currentOwnerId={currentOwnerId}
          canMutate={canMutate}
          canScheduleOutreach={outreachAllowed}
          pendingFollowups={pendingFollowups}
          visits={visits}
          availableProperties={availableProperties}
          allProperties={properties}
          staff={staff}
          selectedPropertyId={selectedPropertyId}
          onSelectPropertyId={setSelectedPropertyId}
          serverNowMs={serverNowMs}
        />
      </div>

      {/* Matching Properties */}
      <LeadPropertyMatchPanel
        lead={lead}
        properties={properties}
        canScheduleVisit={canMutate && outreachAllowed}
        onSelectProperty={(id) => setSelectedPropertyId(id)}
      />

      {/* Customer Activity Timeline */}
      <CustomerActivityTimeline
        activities={activities}
        visits={visits}
        properties={properties}
        staff={staff}
        loadError={timelineLoadError}
      />
    </div>
  );
}
