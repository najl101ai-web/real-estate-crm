import React from 'react';
import Link from 'next/link';
import {
  Activity,
  AlertTriangle,
  CalendarClock,
  ClipboardList,
  MapPin,
  PhoneOff,
  UserPlus,
} from 'lucide-react';
import { requireStaffContext } from '@/lib/auth';
import {
  computeDailyStaffCounts,
  hasSuccessfulConversation,
  hasValidFirstContact,
  isTerminalLead,
  isVisitNeedingReview,
} from '@/lib/domain';
import { formatBudgetRange, formatIST, getTodayISTDateString, toISTDateString } from '@/lib/format';
import { fetchOverviewBundle } from '@/lib/queries';
import { LeadStatusBadge, PriorityBadge, VisitStatusBadge } from '@/components/ui/Badge';
import { KpiCard, SectionCard } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/Feedback';
import { PageHeader } from '@/components/ui/PageHeader';
import { ui } from '@/components/ui/Styles';

export const dynamic = 'force-dynamic';

export default async function OverviewPage() {
  const { supabase, staff } = await requireStaffContext();
  const isManager = staff.role === 'manager';
  const bundle = await fetchOverviewBundle(supabase, isManager);

  const todayIST = getTodayISTDateString();
  const nowMs = bundle.serverNowMs;

  const customerMap = new Map(bundle.customers.map((c) => [c.id, c]));
  const staffMap = new Map(bundle.staff.map((s) => [s.id, s]));

  // Active assignment per lead
  const activeAssignmentByLead = new Map(
    bundle.assignments.filter((a) => !a.unassigned_at).map((a) => [a.lead_id, a]),
  );

  // Group activities by lead
  const activitiesByLead = new Map<string, typeof bundle.activities>();
  for (const act of bundle.activities) {
    const arr = activitiesByLead.get(act.lead_id) ?? [];
    arr.push(act);
    activitiesByLead.set(act.lead_id, arr);
  }

  const activeLeads = bundle.leads.filter((l) => !isTerminalLead(l) && !l.do_not_contact);
  const unassignedLeads = activeLeads.filter((l) => !activeAssignmentByLead.has(l.id));

  const pendingFirstContactLeads = activeLeads.filter((l) => {
    const acts = activitiesByLead.get(l.id) ?? [];
    return !hasValidFirstContact(acts);
  });

  const attemptedNoAnswerLeads = activeLeads.filter((l) => {
    const acts = activitiesByLead.get(l.id) ?? [];
    return hasValidFirstContact(acts) && !hasSuccessfulConversation(acts);
  });

  const dueFollowups = bundle.activities.filter((a) => {
    if (a.followup_status !== 'pending' || !a.next_action_due_at) return false;
    const dueMs = new Date(a.next_action_due_at).getTime();
    const dueIST = toISTDateString(a.next_action_due_at);
    return dueMs <= nowMs || dueIST === todayIST;
  });

  const scheduledVisits = bundle.visits.filter((v) =>
    ['scheduled', 'ongoing', 'rescheduled'].includes(v.status),
  );

  const visitsNeedingReview = scheduledVisits.filter((v) =>
    isVisitNeedingReview(v, activeAssignmentByLead.get(v.lead_id)?.salesperson_id),
  );

  const dailySummary = computeDailyStaffCounts(
    isManager ? bundle.staff.filter((s) => s.is_active) : [staff],
    bundle.activities,
    bundle.staffActivities,
    bundle.visits,
    todayIST,
  );

  const totalCompletedInteractionsToday = dailySummary.reduce(
    (sum, r) => sum + r.completedLeadActivities,
    0,
  );
  const totalCompletedGeneralToday = dailySummary.reduce(
    (sum, r) => sum + r.completedGeneralActivities,
    0,
  );
  const totalCompletedVisitsToday = dailySummary.reduce(
    (sum, r) => sum + r.completedSiteVisits,
    0,
  );
  const totalOngoingNow = dailySummary.reduce((sum, r) => sum + r.ongoingCount, 0);

  return (
    <div className="space-y-6">
      <PageHeader
        title={isManager ? 'Operations Overview' : 'My Operations Overview'}
        description={`Live scoped records for ${todayIST} (IST). All counts reflect recorded database state.`}
        actions={
          <>
            <Link href="/leads" className={ui.btnPrimary}>
              {isManager ? 'Manage Leads' : 'View My Leads'}
            </Link>
            <Link href="/activity" className={ui.btnSecondary}>
              Recorded Activity ({todayIST})
            </Link>
          </>
        }
      />

      {/* KPI Strip */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {isManager ? (
          <KpiCard
            href="/leads?owner=unassigned"
            label="Unassigned Leads"
            value={unassignedLeads.length}
            helper="Active leads awaiting salesperson assignment"
            accent="blue"
            icon={<UserPlus className="h-4 w-4" />}
          />
        ) : (
          <KpiCard
            href="/leads"
            label="My Active Leads"
            value={activeLeads.length}
            helper="Currently assigned active leads"
            accent="blue"
            icon={<ClipboardList className="h-4 w-4" />}
          />
        )}

        <KpiCard
          href="/leads"
          label="Pending First Contact"
          value={pendingFirstContactLeads.length}
          helper={`No completed contact attempt (${attemptedNoAnswerLeads.length} with no-answer only)`}
          accent="amber"
          icon={<PhoneOff className="h-4 w-4" />}
        />

        <KpiCard
          href="/followups"
          label="Due Follow-ups"
          value={dueFollowups.length}
          helper="Pending follow-ups due today or overdue"
          accent="rose"
          icon={<CalendarClock className="h-4 w-4" />}
        />

        <KpiCard
          href="/visits"
          label="Scheduled Visits"
          value={scheduledVisits.length}
          helper={
            visitsNeedingReview.length > 0
              ? `${visitsNeedingReview.length} needing owner review`
              : 'Scheduled or ongoing site visits'
          }
          accent="emerald"
          icon={<MapPin className="h-4 w-4" />}
        />
      </div>

      {/* Recorded Activity Today (Separated counts, no double counting) */}
      <SectionCard
        title={`Recorded Activity Today (${todayIST} IST)`}
        icon={<Activity className="h-4 w-4" />}
        actions={
          <Link href="/activity" className="text-xs font-semibold text-blue-700 hover:text-blue-800 hover:underline">
            Open daily report &amp; tracker →
          </Link>
        }
      >
        <div className="grid gap-3 sm:grid-cols-4">
          <div className="rounded-lg border border-slate-200/70 bg-slate-50/70 p-3.5">
            <p className="text-[11px] font-medium text-slate-500">Lead Interactions</p>
            <p className="mt-1 text-xl font-semibold tabular-nums tracking-tight text-slate-900">
              {totalCompletedInteractionsToday}
            </p>
          </div>
          <div className="rounded-lg border border-slate-200/70 bg-slate-50/70 p-3.5">
            <p className="text-[11px] font-medium text-slate-500">Completed Site Visits</p>
            <p className="mt-1 text-xl font-semibold tabular-nums tracking-tight text-slate-900">
              {totalCompletedVisitsToday}
            </p>
          </div>
          <div className="rounded-lg border border-slate-200/70 bg-slate-50/70 p-3.5">
            <p className="text-[11px] font-medium text-slate-500">General Staff Activities</p>
            <p className="mt-1 text-xl font-semibold tabular-nums tracking-tight text-slate-900">
              {totalCompletedGeneralToday}
            </p>
          </div>
          <div className="rounded-lg border border-slate-200/70 bg-slate-50/70 p-3.5">
            <p className="text-[11px] font-medium text-slate-500">Currently Ongoing</p>
            <p className="mt-1 text-xl font-semibold tabular-nums tracking-tight text-slate-900">
              {totalOngoingNow}
            </p>
          </div>
        </div>
        <p className="mt-3 text-xs text-slate-500">
          Site visits are counted separately from lead interactions to avoid double counting. Counts
          reflect recorded work only; missing records do not imply absence.
        </p>
      </SectionCard>

      {isManager && bundle.unresolvedFailures.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-amber-200 bg-amber-50/90 px-4 py-3 text-sm text-amber-900 shadow-xs">
          <div className="flex items-center gap-2.5">
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-700" />
            <span>
              <strong>{bundle.unresolvedFailures.length}</strong> unresolved n8n notification{' '}
              {bundle.unresolvedFailures.length === 1 ? 'failure' : 'failures'} logged.
            </span>
          </div>
          <Link
            href="/notification-failures"
            className="text-xs font-semibold text-amber-950 underline underline-offset-2"
          >
            Review failures
          </Link>
        </div>
      )}

      {/* Action Queues */}
      <div className="grid gap-6 lg:grid-cols-2">
        <SectionCard
          title="Pending First Contact"
          actions={
            <Link href="/leads" className="text-xs font-semibold text-blue-700 hover:text-blue-800 hover:underline">
              All leads →
            </Link>
          }
        >
          {pendingFirstContactLeads.length === 0 ? (
            <EmptyState
              title="No active leads awaiting first contact"
              description="All active scoped leads have at least one completed valid contact attempt."
            />
          ) : (
            <div className="divide-y divide-slate-100">
              {pendingFirstContactLeads.slice(0, 6).map((lead) => {
                const customer = customerMap.get(lead.customer_id);
                const assignment = activeAssignmentByLead.get(lead.id);
                const owner = assignment ? staffMap.get(assignment.salesperson_id) : null;
                return (
                  <Link
                    key={lead.id}
                    href={`/leads/${lead.id}`}
                    className="-mx-2 flex items-center justify-between gap-3 rounded-lg px-2 py-3 transition-colors hover:bg-slate-50"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-slate-900">
                        {customer?.full_name ?? 'Customer'}
                      </p>
                      <p className="truncate text-xs text-slate-500">
                        {lead.property_type ?? 'Any property'} •{' '}
                        {lead.preferred_location ?? 'Any location'} •{' '}
                        {formatBudgetRange(lead.budget_min, lead.budget_max)}
                      </p>
                      <p className="mt-0.5 text-[11px] tabular-nums text-slate-400">
                        {owner ? `Owner: ${owner.full_name}` : 'Unassigned'} •{' '}
                        {formatIST(lead.created_at)}
                      </p>
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1">
                      <PriorityBadge priority={lead.priority} />
                      <LeadStatusBadge status={lead.status} />
                    </div>
                  </Link>
                );
              })}
            </div>
          )}
        </SectionCard>

        <SectionCard
          title="Due Follow-ups & Visits"
          actions={
            <Link
              href="/followups"
              className="text-xs font-semibold text-blue-700 hover:text-blue-800 hover:underline"
            >
              Follow-ups →
            </Link>
          }
        >
          {dueFollowups.length === 0 && scheduledVisits.length === 0 ? (
            <EmptyState
              title="No due follow-ups or scheduled visits"
              description="Confirmed follow-ups and scheduled site visits will appear here."
            />
          ) : (
            <div className="space-y-2.5">
              {dueFollowups.slice(0, 4).map((f) => {
                const lead = bundle.leads.find((l) => l.id === f.lead_id);
                const customer = lead ? customerMap.get(lead.customer_id) : undefined;
                return (
                  <Link
                    key={f.id}
                    href={`/leads/${f.lead_id}`}
                    className="block rounded-lg border border-slate-200/80 p-3 transition-colors hover:border-slate-300 hover:bg-slate-50/60"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-rose-700">
                        Pending Follow-up
                      </span>
                      <span className="text-xs tabular-nums text-slate-500">
                        Due {formatIST(f.next_action_due_at)}
                      </span>
                    </div>
                    <p className="mt-1 text-sm font-medium text-slate-900">
                      {customer?.full_name ?? 'Lead'} — {f.next_action}
                    </p>
                  </Link>
                );
              })}

              {scheduledVisits.slice(0, 4).map((v) => {
                const lead = bundle.leads.find((l) => l.id === v.lead_id);
                const customer = lead ? customerMap.get(lead.customer_id) : undefined;
                const needsReview = isVisitNeedingReview(
                  v,
                  activeAssignmentByLead.get(v.lead_id)?.salesperson_id,
                );
                return (
                  <Link
                    key={v.id}
                    href={`/leads/${v.lead_id}`}
                    className="block rounded-lg border border-slate-200/80 p-3 transition-colors hover:border-slate-300 hover:bg-slate-50/60"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <VisitStatusBadge status={v.status} />
                        {needsReview && (
                          <span className="rounded-md border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[11px] font-medium text-amber-800">
                            Owner review needed
                          </span>
                        )}
                      </div>
                      <span className="text-xs tabular-nums text-slate-500">{formatIST(v.scheduled_at)}</span>
                    </div>
                    <p className="mt-1 text-sm font-medium text-slate-900">
                      Site Visit: {customer?.full_name ?? 'Lead'}
                    </p>
                  </Link>
                );
              })}
            </div>
          )}
        </SectionCard>
      </div>
    </div>
  );
}
