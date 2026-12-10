'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { CONTACT_OUTCOMES, STAFF_ACTIVITY_TYPES } from '@/lib/constants';
import { computeDailyStaffCounts } from '@/lib/domain';
import { formatIST, getTodayISTDateString, humanizeCode, toISTDateString } from '@/lib/format';
import type {
  CustomerRow,
  LeadActivityRow,
  LeadRow,
  SafeStaffMember,
  SiteVisitRow,
  StaffActivityRow,
} from '@/types/database';
import { Badge } from '@/components/ui/Badge';
import { SectionCard } from '@/components/ui/Card';
import { AlertBanner, EmptyState } from '@/components/ui/Feedback';
import { PageHeader } from '@/components/ui/PageHeader';
import { ui } from '@/components/ui/Styles';

export function ActivityClient({
  isManager,
  currentStaff,
  staff,
  leadActivities,
  staffActivities,
  siteVisits,
  leads,
  customers,
}: {
  isManager: boolean;
  currentStaff: SafeStaffMember;
  staff: SafeStaffMember[];
  leadActivities: LeadActivityRow[];
  staffActivities: StaffActivityRow[];
  siteVisits: SiteVisitRow[];
  leads: LeadRow[];
  customers: CustomerRow[];
}) {
  const router = useRouter();
  const [istDate, setIstDate] = useState(getTodayISTDateString());
  const [staffFilter, setStaffFilter] = useState('all');

  // Own general staff activity form
  const [activityType, setActivityType] = useState('property_inspection');
  const [description, setDescription] = useState('');
  const [starting, setStarting] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ tone: 'success' | 'error'; message: string } | null>(
    null,
  );

  const staffMap = useMemo(() => new Map(staff.map((s) => [s.id, s])), [staff]);
  const leadMap = useMemo(() => new Map(leads.map((l) => [l.id, l])), [leads]);
  const customerMap = useMemo(() => new Map(customers.map((c) => [c.id, c])), [customers]);

  const reportStaffList = useMemo(() => {
    const base = isManager ? staff.filter((s) => s.is_active) : [currentStaff];
    if (isManager && staffFilter !== 'all') {
      return base.filter((s) => s.id === staffFilter);
    }
    return base;
  }, [isManager, staff, currentStaff, staffFilter]);

  const dailyRows = useMemo(
    () =>
      computeDailyStaffCounts(
        reportStaffList,
        leadActivities,
        staffActivities,
        siteVisits,
        istDate,
      ),
    [reportStaffList, leadActivities, staffActivities, siteVisits, istDate],
  );

  const ownOngoingGeneral = useMemo(
    () =>
      staffActivities.filter(
        (g) => g.salesperson_id === currentStaff.id && g.status === 'ongoing',
      ),
    [staffActivities, currentStaff.id],
  );

  const ownOngoingLeadActivities = useMemo(
    () =>
      leadActivities.filter(
        (a) => a.salesperson_id === currentStaff.id && a.activity_status === 'ongoing',
      ),
    [leadActivities, currentStaff.id],
  );

  const [ongoingLeadOutcomeMap, setOngoingLeadOutcomeMap] = useState<Record<string, string>>({});

  const dayGeneralActivities = useMemo(() => {
    return staffActivities.filter((g) => {
      if (isManager && staffFilter !== 'all' && g.salesperson_id !== staffFilter) return false;
      const targetTs = g.status === 'completed' ? g.completed_at : g.started_at;
      return toISTDateString(targetTs) === istDate;
    });
  }, [staffActivities, isManager, staffFilter, istDate]);

  const dayLeadActivities = useMemo(() => {
    return leadActivities.filter((a) => {
      if (a.activity_type === 'repeat_enquiry') return false;
      if (isManager && staffFilter !== 'all' && a.salesperson_id !== staffFilter) return false;
      const targetTs =
        a.activity_status === 'completed'
          ? (a.completed_at ?? a.created_at)
          : (a.started_at ?? a.created_at);
      return toISTDateString(targetTs) === istDate;
    });
  }, [leadActivities, isManager, staffFilter, istDate]);

  async function handleStartGeneral(e: React.FormEvent) {
    e.preventDefault();
    setStarting(true);
    setFeedback(null);

    try {
      const res = await fetch('/api/rpc/staff-activities', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ activity_type: activityType, description }),
      });
      const json = (await res.json()) as { ok?: boolean; message?: string };
      if (!res.ok || !json.ok) {
        setFeedback({ tone: 'error', message: json.message ?? 'Could not start activity.' });
        return;
      }
      setDescription('');
      setFeedback({ tone: 'success', message: 'General staff activity started.' });
      router.refresh();
    } catch {
      setFeedback({ tone: 'error', message: 'Network error starting staff activity.' });
    } finally {
      setStarting(false);
    }
  }

  async function handleUpdateOngoingLeadActivity(
    act: LeadActivityRow,
    status: 'completed' | 'cancelled',
  ) {
    setBusyId(act.id);
    setFeedback(null);
    const isContact = ['phone', 'whatsapp', 'email', 'in_person'].includes(
      act.contact_method ?? '',
    );
    const outcome =
      status === 'completed' && isContact
        ? (ongoingLeadOutcomeMap[act.id] ?? act.outcome ?? 'connected')
        : null;

    try {
      const res = await fetch('/api/rpc/interactions', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          activity_id: act.id,
          activity_status: status,
          outcome,
        }),
      });
      const json = (await res.json()) as { ok?: boolean; message?: string };
      if (!res.ok || !json.ok) {
        setFeedback({
          tone: 'error',
          message: json.message ?? 'Could not finalize ongoing lead activity.',
        });
        return;
      }
      setFeedback({ tone: 'success', message: `Ongoing lead activity marked ${status}.` });
      router.refresh();
    } catch {
      setFeedback({ tone: 'error', message: 'Network error updating lead activity.' });
    } finally {
      setBusyId(null);
    }
  }

  async function handleUpdateGeneral(id: string, status: 'completed' | 'cancelled') {
    setBusyId(id);
    setFeedback(null);
    try {
      const res = await fetch('/api/rpc/staff-activities', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ activity_id: id, status }),
      });
      const json = (await res.json()) as { ok?: boolean; message?: string };
      if (!res.ok || !json.ok) {
        setFeedback({ tone: 'error', message: json.message ?? 'Could not update activity.' });
        return;
      }
      setFeedback({ tone: 'success', message: `General activity marked ${status}.` });
      router.refresh();
    } catch {
      setFeedback({ tone: 'error', message: 'Network error updating activity.' });
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={isManager ? 'Recorded Activity & Daily Report' : 'My Activity & Daily Summary'}
        description="IST date view uses completed_at for completed work and started_at for ongoing work."
        actions={
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2">
              <label htmlFor="activity-ist-date" className="text-xs font-medium text-slate-700">
                IST Date
              </label>
              <input
                id="activity-ist-date"
                type="date"
                value={istDate}
                onChange={(e) => setIstDate(e.target.value)}
                className={ui.inputCompact}
              />
            </div>

            {isManager && (
              <select
                aria-label="Filter by staff member"
                value={staffFilter}
                onChange={(e) => setStaffFilter(e.target.value)}
                className={ui.inputCompact}
              >
                <option value="all">All Active Staff</option>
                {staff
                  .filter((s) => s.is_active)
                  .map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.full_name}
                    </option>
                  ))}
              </select>
            )}
          </div>
        }
      />

      {feedback && <AlertBanner tone={feedback.tone} message={feedback.message} />}

      {/* Own General Staff Activity Tracker */}
      <SectionCard
        title="Log General Staff Activity (Non-Lead Work)"
        subtitle="Start general activities and complete or cancel them explicitly. No forced durations."
        className="space-y-4"
      >
        <form onSubmit={handleStartGeneral} className="grid gap-3 sm:grid-cols-4">
          <select
            aria-label="General activity type"
            value={activityType}
            onChange={(e) => setActivityType(e.target.value)}
            className={ui.input}
          >
            {STAFF_ACTIVITY_TYPES.map((t) => (
              <option key={t.value} value={t.value}>
                {t.label}
              </option>
            ))}
          </select>

          <input
            type="text"
            required
            aria-label="Activity description"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Describe general task..."
            className={`${ui.input} sm:col-span-2`}
          />

          <button
            type="submit"
            disabled={starting}
            className={ui.btnPrimary}
          >
            {starting ? 'Starting...' : 'Start Activity'}
          </button>
        </form>

        {ownOngoingGeneral.length > 0 && (
          <div className="space-y-2 border-t border-slate-100 pt-3">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-amber-800">
              My Ongoing General Activities
            </h3>
            {ownOngoingGeneral.map((g) => (
              <div
                key={g.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200/80 bg-amber-50/70 px-3.5 py-2.5 text-xs"
              >
                <div>
                  <span className="font-semibold text-slate-900">
                    {humanizeCode(g.activity_type)}
                  </span>{' '}
                  — <span className="text-slate-700">{g.description}</span>
                  <p className="text-[11px] tabular-nums text-slate-500">
                    Started: {formatIST(g.started_at)}
                  </p>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={busyId === g.id}
                    onClick={() => handleUpdateGeneral(g.id, 'completed')}
                    className={ui.btnSuccess}
                  >
                    Complete
                  </button>
                  <button
                    type="button"
                    disabled={busyId === g.id}
                    onClick={() => handleUpdateGeneral(g.id, 'cancelled')}
                    className="inline-flex h-8 items-center justify-center rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 shadow-xs transition-colors hover:bg-slate-50 disabled:opacity-50"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {ownOngoingLeadActivities.length > 0 && (
          <div className="space-y-2 border-t border-slate-100 pt-3">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-amber-800">
              My Ongoing Lead Activities ({ownOngoingLeadActivities.length})
            </h3>
            <p className="text-[11px] text-slate-500">
              Finalize your own ongoing lead activities here, including historical work on
              reassigned leads.
            </p>
            {ownOngoingLeadActivities.map((act) => {
              const lead = leadMap.get(act.lead_id);
              const customer = lead ? customerMap.get(lead.customer_id) : undefined;
              const isContact = ['phone', 'whatsapp', 'email', 'in_person'].includes(
                act.contact_method ?? '',
              );
              return (
                <div
                  key={act.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200/80 bg-amber-50/70 px-3.5 py-2.5 text-xs"
                >
                  <div>
                    <span className="font-semibold text-slate-900">
                      {customer ? customer.full_name : 'Assigned / Historical Lead'}
                    </span>{' '}
                    — {humanizeCode(act.contact_method)} • {humanizeCode(act.activity_type)}
                    <p className="text-[11px] tabular-nums text-slate-500">
                      Started: {formatIST(act.started_at ?? act.created_at)}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {isContact && (
                      <select
                        aria-label="Outcome for ongoing lead activity"
                        value={ongoingLeadOutcomeMap[act.id] ?? act.outcome ?? 'connected'}
                        onChange={(e) =>
                          setOngoingLeadOutcomeMap((prev) => ({
                            ...prev,
                            [act.id]: e.target.value,
                          }))
                        }
                        className={ui.inputCompact}
                      >
                        {CONTACT_OUTCOMES.map((o) => (
                          <option key={o.value} value={o.value}>
                            {o.label}
                          </option>
                        ))}
                      </select>
                    )}
                    <button
                      type="button"
                      disabled={busyId === act.id}
                      onClick={() => handleUpdateOngoingLeadActivity(act, 'completed')}
                      className={ui.btnSuccess}
                    >
                      Complete
                    </button>
                    <button
                      type="button"
                      disabled={busyId === act.id}
                      onClick={() => handleUpdateOngoingLeadActivity(act, 'cancelled')}
                      className="inline-flex h-8 items-center justify-center rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 shadow-xs transition-colors hover:bg-slate-50 disabled:opacity-50"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </SectionCard>

      {/* Daily Recorded Activity Summary Table (No rankings; visits separated) */}
      <SectionCard
        title={`Daily Recorded Summary (${istDate} IST)`}
        actions={
          <span className="text-xs text-slate-500">
            No rankings • Site visits separated from lead interactions
          </span>
        }
        className="space-y-3"
      >
        <div className="overflow-x-auto rounded-lg border border-slate-200/70">
          <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
            <thead className={ui.tableHead}>
              <tr>
                <th className="px-3.5 py-2.5">Staff Member</th>
                <th className="px-3.5 py-2.5">Completed Lead Interactions</th>
                <th className="px-3.5 py-2.5">Completed Site Visits</th>
                <th className="px-3.5 py-2.5">Completed General Work</th>
                <th className="px-3.5 py-2.5">Ongoing (Started Today)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {dailyRows.map((row) => (
                <tr key={row.staffId} className={ui.tableRow}>
                  <td className="px-3.5 py-2.5 font-semibold text-slate-900">
                    {row.fullName}{' '}
                    <span className="font-normal text-slate-500">({row.role})</span>
                  </td>
                  <td className="px-3.5 py-2.5 tabular-nums text-slate-800">
                    {row.completedLeadActivities}
                  </td>
                  <td className="px-3.5 py-2.5 tabular-nums text-slate-800">
                    {row.completedSiteVisits}
                  </td>
                  <td className="px-3.5 py-2.5 tabular-nums text-slate-800">
                    {row.completedGeneralActivities}
                  </td>
                  <td className="px-3.5 py-2.5 tabular-nums text-slate-800">
                    {row.totalRecordedCount === 0 ? (
                      <span className="text-slate-400">No recorded activity</span>
                    ) : (
                      row.ongoingCount
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-[11px] text-slate-500">
          Counts reflect recorded work only; missing records do not imply absence.
        </p>
      </SectionCard>

      {/* Detailed Logs for Selected IST Date */}
      <div className="grid gap-6 lg:grid-cols-2">
        <SectionCard title={`Lead Activities (${istDate})`} className="space-y-3">
          {dayLeadActivities.length === 0 ? (
            <EmptyState
              title="No recorded lead activities for this IST date"
              description="Completed or ongoing lead interactions matching this IST date appear here."
            />
          ) : (
            <div className="space-y-2.5 text-xs">
              {dayLeadActivities.map((act) => {
                const actor = act.salesperson_id ? staffMap.get(act.salesperson_id) : null;
                const lead = leadMap.get(act.lead_id);
                const customer = lead ? customerMap.get(lead.customer_id) : undefined;
                return (
                  <div
                    key={act.id}
                    className="rounded-lg border border-slate-200/80 p-3 transition-colors hover:bg-slate-50/60"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <Link
                        href={`/leads/${act.lead_id}`}
                        className="font-semibold text-blue-700 hover:text-blue-800 hover:underline"
                      >
                        {customer?.full_name ?? 'Lead'}
                      </Link>
                      <Badge tone={act.activity_status === 'completed' ? 'emerald' : 'amber'} dot>
                        {humanizeCode(act.activity_status)}
                      </Badge>
                    </div>
                    <p className="mt-1 text-slate-700">
                      {humanizeCode(act.contact_method)} • {humanizeCode(act.activity_type)}
                      {act.outcome ? ` • ${humanizeCode(act.outcome)}` : ''}
                    </p>
                    <p className="mt-0.5 tabular-nums text-slate-500">
                      {actor?.full_name ?? 'Staff member'} •{' '}
                      {formatIST(act.completed_at ?? act.started_at ?? act.created_at)}
                    </p>
                  </div>
                );
              })}
            </div>
          )}
        </SectionCard>

        <SectionCard title={`General Staff Activities (${istDate})`} className="space-y-3">
          {dayGeneralActivities.length === 0 ? (
            <EmptyState
              title="No general staff activities for this IST date"
              description="General non-lead activities logged for this IST date appear here."
            />
          ) : (
            <div className="space-y-2.5 text-xs">
              {dayGeneralActivities.map((g) => {
                const actor = staffMap.get(g.salesperson_id);
                return (
                  <div
                    key={g.id}
                    className="rounded-lg border border-slate-200/80 p-3 transition-colors hover:bg-slate-50/60"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-slate-900">
                        {humanizeCode(g.activity_type)}
                      </span>
                      <Badge tone={g.status === 'completed' ? 'emerald' : 'amber'} dot>
                        {humanizeCode(g.status)}
                      </Badge>
                    </div>
                    <p className="mt-1 text-slate-700">{g.description}</p>
                    <p className="mt-0.5 tabular-nums text-slate-500">
                      {actor?.full_name ?? 'Staff member'} •{' '}
                      {formatIST(g.completed_at ?? g.started_at)}
                    </p>
                  </div>
                );
              })}
            </div>
          )}
        </SectionCard>
      </div>
    </div>
  );
}
