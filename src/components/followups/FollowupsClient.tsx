'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Ban } from 'lucide-react';
import { performCrmMutation, useCrmRuntime } from '@/lib/crm-runtime';
import { isTerminalLead } from '@/lib/domain';
import { formatIST, humanizeCode } from '@/lib/format';
import type {
  CustomerRow,
  LeadActivityRow,
  LeadAssignmentRow,
  LeadRow,
  SafeStaffMember,
} from '@/types/database';
import { Badge } from '@/components/ui/Badge';
import { AlertBanner, EmptyState } from '@/components/ui/Feedback';
import { PageHeader } from '@/components/ui/PageHeader';
import { ui } from '@/components/ui/Styles';

export function FollowupsClient({
  isManager,
  currentStaffId,
  activities,
  leads,
  customers,
  assignments,
  staff,
  serverNowMs,
}: {
  isManager: boolean;
  currentStaffId: string;
  activities: LeadActivityRow[];
  leads: LeadRow[];
  customers: CustomerRow[];
  assignments: LeadAssignmentRow[];
  staff: SafeStaffMember[];
  serverNowMs: number;
}) {
  const router = useRouter();
  const runtime = useCrmRuntime();
  const [statusFilter, setStatusFilter] = useState<'pending' | 'completed' | 'cancelled' | 'all'>(
    'pending',
  );
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ tone: 'success' | 'error'; message: string } | null>(
    null,
  );

  const leadMap = useMemo(() => new Map(leads.map((l) => [l.id, l])), [leads]);
  const customerMap = useMemo(() => new Map(customers.map((c) => [c.id, c])), [customers]);
  const staffMap = useMemo(() => new Map(staff.map((s) => [s.id, s])), [staff]);
  const activeOwnerByLead = useMemo(() => {
    const map = new Map<string, string>();
    for (const a of assignments) {
      if (!a.unassigned_at && !map.has(a.lead_id)) {
        map.set(a.lead_id, a.salesperson_id);
      }
    }
    return map;
  }, [assignments]);

  const followups = useMemo(() => {
    return activities
      .filter((a) => a.followup_status !== 'none')
      .filter((a) => (statusFilter === 'all' ? true : a.followup_status === statusFilter))
      .sort((a, b) => {
        const da = a.next_action_due_at ? new Date(a.next_action_due_at).getTime() : 0;
        const db = b.next_action_due_at ? new Date(b.next_action_due_at).getTime() : 0;
        return da - db;
      });
  }, [activities, statusFilter]);

  async function handleAction(activityId: string, nextStatus: 'completed' | 'cancelled') {
    setBusyId(activityId);
    setFeedback(null);
    try {
      const result = await performCrmMutation(runtime, '/api/rpc/followups', 'PATCH', {
        activity_id: activityId,
        followup_status: nextStatus,
      });
      if (!result.ok) {
        setFeedback({ tone: 'error', message: result.message ?? 'Could not update follow-up.' });
        return;
      }
      setFeedback({
        tone: 'success',
        message: `Follow-up marked ${nextStatus}. Lead status remains manual.`,
      });
      if (!runtime.isDemo) {
        router.refresh();
      }
    } catch {
      setFeedback({ tone: 'error', message: 'Network error updating follow-up.' });
    } finally {
      setBusyId(null);
    }
  }

  const nowMs = serverNowMs;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Confirmed Follow-ups"
        description="Explicitly confirmed follow-up commitments. Completing or cancelling does not automatically move leads to dormant."
        actions={
          <select
            aria-label="Filter follow-ups"
            value={statusFilter}
            onChange={(e) =>
              setStatusFilter(e.target.value as 'pending' | 'completed' | 'cancelled' | 'all')
            }
            className={ui.inputCompact}
          >
            <option value="pending">Pending Follow-ups</option>
            <option value="completed">Completed</option>
            <option value="cancelled">Cancelled</option>
            <option value="all">All</option>
          </select>
        }
      />

      {feedback && <AlertBanner tone={feedback.tone} message={feedback.message} />}

      {followups.length === 0 ? (
        <EmptyState
          title="No follow-ups in this view"
          description="Follow-ups are scheduled manually from lead interactions."
        />
      ) : (
        <div className="space-y-3">
          {followups.map((item) => {
            const lead = leadMap.get(item.lead_id);
            const customer = lead ? customerMap.get(lead.customer_id) : undefined;
            const ownerId = activeOwnerByLead.get(item.lead_id);
            const canMutate =
              item.followup_status === 'pending' && (isManager || ownerId === currentStaffId);
            const overdue =
              item.followup_status === 'pending' &&
              item.next_action_due_at &&
              new Date(item.next_action_due_at).getTime() <= nowMs;
            const actor = item.salesperson_id ? staffMap.get(item.salesperson_id) : null;

            return (
              <div
                key={item.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-white p-4 shadow-xs transition-colors hover:border-slate-300"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link
                      href={runtime.href(`/leads/${item.lead_id}`)}
                      className="text-sm font-semibold text-blue-700 hover:text-blue-800 hover:underline"
                    >
                      {customer?.full_name ?? 'Lead'}
                    </Link>
                    <Badge
                      tone={
                        item.followup_status === 'pending'
                          ? overdue
                            ? 'rose'
                            : 'amber'
                          : item.followup_status === 'completed'
                            ? 'emerald'
                            : 'slate'
                      }
                      dot
                    >
                      {overdue ? 'Overdue' : humanizeCode(item.followup_status)}
                    </Badge>
                    {lead?.do_not_contact && (
                      <Badge tone="rose">
                        <Ban className="h-3 w-3" /> Do Not Contact
                      </Badge>
                    )}
                    {lead && isTerminalLead(lead) && (
                      <Badge tone="slate">Terminal Lead ({humanizeCode(lead.status)})</Badge>
                    )}
                  </div>
                  <p className="text-sm font-medium text-slate-900">
                    {item.next_action ?? 'Follow-up'}
                  </p>
                  <p className="text-xs tabular-nums text-slate-500">
                    Due (IST): {formatIST(item.next_action_due_at)} • Logged by:{' '}
                    {actor?.full_name ?? 'Staff member'}
                  </p>
                </div>

                {canMutate && (
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={busyId === item.id}
                      onClick={() => handleAction(item.id, 'completed')}
                      className={ui.btnSuccess}
                    >
                      Complete
                    </button>
                    <button
                      type="button"
                      disabled={busyId === item.id}
                      onClick={() => handleAction(item.id, 'cancelled')}
                      className="inline-flex h-8 items-center justify-center rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 shadow-xs transition-colors hover:bg-slate-50 disabled:opacity-50"
                    >
                      Cancel
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
