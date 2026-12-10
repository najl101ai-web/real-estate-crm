'use client';

import React, { useMemo, useState } from 'react';
import { AlertTriangle, Clock } from 'lucide-react';
import { computeDailyStaffCounts } from '@/lib/domain';
import { formatIST, getTodayISTDateString, isAvailabilityStale } from '@/lib/format';
import type {
  LeadActivityRow,
  LeadAssignmentRow,
  SafeStaffMember,
  SiteVisitRow,
  StaffActivityRow,
} from '@/types/database';
import { AvailabilityBadge, Badge } from '@/components/ui/Badge';
import { EmptyState } from '@/components/ui/Feedback';
import { PageHeader } from '@/components/ui/PageHeader';
import { ui } from '@/components/ui/Styles';

export function TeamClient({
  staff,
  assignments,
  leadActivities,
  staffActivities,
  siteVisits,
}: {
  staff: SafeStaffMember[];
  assignments: LeadAssignmentRow[];
  leadActivities: LeadActivityRow[];
  staffActivities: StaffActivityRow[];
  siteVisits: SiteVisitRow[];
}) {
  const [istDate, setIstDate] = useState(getTodayISTDateString());
  const [showInactive, setShowInactive] = useState(false);

  const visibleStaff = useMemo(
    () => (showInactive ? staff : staff.filter((s) => s.is_active)),
    [staff, showInactive],
  );

  const activeLeadCountByStaff = useMemo(() => {
    const map = new Map<string, number>();
    for (const a of assignments) {
      if (!a.unassigned_at) {
        map.set(a.salesperson_id, (map.get(a.salesperson_id) ?? 0) + 1);
      }
    }
    return map;
  }, [assignments]);

  const dailySummaryByStaff = useMemo(() => {
    const summaries = computeDailyStaffCounts(
      visibleStaff,
      leadActivities,
      staffActivities,
      siteVisits,
      istDate,
    );
    return new Map(summaries.map((s) => [s.staffId, s]));
  }, [visibleStaff, leadActivities, staffActivities, siteVisits, istDate]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Team Operations"
        description="Staff availability, active assignments, and recorded daily work. Missing records are shown as “No recorded activity” — never inferred as absence."
        actions={
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2">
              <label htmlFor="team-ist-date" className="text-xs font-medium text-slate-700">
                IST Date
              </label>
              <input
                id="team-ist-date"
                type="date"
                value={istDate}
                onChange={(e) => setIstDate(e.target.value)}
                className={ui.inputCompact}
              />
            </div>

            <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-medium text-slate-700">
              <input
                type="checkbox"
                checked={showInactive}
                onChange={(e) => setShowInactive(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-600/20"
              />
              Include inactive staff
            </label>
          </div>
        }
      />

      {visibleStaff.length === 0 ? (
        <EmptyState
          title="No staff profiles found"
          description="Active salespersons and managers appear here."
        />
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {visibleStaff.map((member) => {
            const activeLeads = activeLeadCountByStaff.get(member.id) ?? 0;
            const summary = dailySummaryByStaff.get(member.id);
            const stale = isAvailabilityStale(member.availability_updated_at);

            return (
              <div
                key={member.id}
                className={`${ui.card} space-y-4`}
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <h2 className="text-base font-semibold tracking-tight text-slate-900">
                        {member.full_name}
                      </h2>
                      <Badge tone="navy">{member.role}</Badge>
                      {!member.is_active && <Badge tone="rose">Inactive</Badge>}
                    </div>
                    <p className="mt-0.5 text-xs text-slate-500">
                      {member.specialization ?? 'General'}
                      {member.service_areas ? ` • Areas: ${member.service_areas}` : ''}
                    </p>
                  </div>

                  <div className="flex flex-col items-end gap-1">
                    <AvailabilityBadge status={member.availability_status} />
                    <span className="inline-flex items-center gap-1 text-[11px] tabular-nums text-slate-500">
                      <Clock className="h-3 w-3" />
                      {member.availability_updated_at
                        ? formatIST(member.availability_updated_at)
                        : 'Never updated'}
                    </span>
                    {stale && (
                      <span className="inline-flex items-center gap-1 rounded-md border border-amber-200/80 bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-800">
                        <AlertTriangle className="h-3 w-3" /> Stale (&gt;4h)
                      </span>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2.5 text-xs sm:grid-cols-4">
                  <div className="rounded-lg border border-slate-200/70 bg-slate-50/70 p-2.5">
                    <p className="text-[11px] font-medium text-slate-500">Active Leads</p>
                    <p className="mt-0.5 text-lg font-semibold tabular-nums text-slate-900">
                      {activeLeads}
                    </p>
                  </div>
                  <div className="rounded-lg border border-slate-200/70 bg-slate-50/70 p-2.5">
                    <p className="text-[11px] font-medium text-slate-500">Ongoing Now</p>
                    <p className="mt-0.5 text-lg font-semibold tabular-nums text-slate-900">
                      {summary?.ongoingCount ?? 0}
                    </p>
                  </div>
                  <div className="rounded-lg border border-slate-200/70 bg-slate-50/70 p-2.5">
                    <p className="text-[11px] font-medium text-slate-500">Lead Work</p>
                    <p className="mt-0.5 text-lg font-semibold tabular-nums text-slate-900">
                      {summary?.completedLeadActivities ?? 0}
                    </p>
                  </div>
                  <div className="rounded-lg border border-slate-200/70 bg-slate-50/70 p-2.5">
                    <p className="text-[11px] font-medium text-slate-500">Visits / Gen.</p>
                    <p className="mt-0.5 text-lg font-semibold tabular-nums text-slate-900">
                      {summary?.completedSiteVisits ?? 0} /{' '}
                      {summary?.completedGeneralActivities ?? 0}
                    </p>
                  </div>
                </div>

                {(!summary || summary.totalRecordedCount === 0) && (
                  <p className="text-xs italic text-slate-500">
                    No recorded activity on {istDate} (IST).
                  </p>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
