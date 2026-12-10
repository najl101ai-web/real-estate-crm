'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { AlertTriangle, UserCheck } from 'lucide-react';
import { formatIST } from '@/lib/format';
import type { LeadAssignmentRow, SafeStaffMember } from '@/types/database';
import { AlertBanner } from '@/components/ui/Feedback';
import { Badge } from '@/components/ui/Badge';
import { SectionCard } from '@/components/ui/Card';
import { ui } from '@/components/ui/Styles';

export function LeadAssignmentPanel({
  leadId,
  isManager,
  currentStaffId,
  activeAssignment,
  assignmentHistory,
  staff,
  pendingVisitReviewCount,
}: {
  leadId: string;
  isManager: boolean;
  currentStaffId: string;
  activeAssignment: LeadAssignmentRow | null;
  assignmentHistory: LeadAssignmentRow[];
  staff: SafeStaffMember[];
  pendingVisitReviewCount: number;
}) {
  const router = useRouter();
  const [selectedStaffId, setSelectedStaffId] = useState(activeAssignment?.salesperson_id ?? '');
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: 'success' | 'error' | 'info'; message: string } | null>(
    null,
  );

  const staffMap = new Map(staff.map((s) => [s.id, s]));
  const activeStaffOptions = staff.filter((s) => s.is_active);

  async function submitAssignment(targetId: string | null) {
    setSaving(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/rpc/assign', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          lead_id: leadId,
          salesperson_id: targetId,
          assignment_reason: reason.trim() || null,
        }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        message?: string;
        data?: { action?: string; pending_visit_review_count?: number };
      };
      if (!res.ok || !json.ok) {
        setFeedback({ tone: 'error', message: json.message ?? 'Assignment failed.' });
        return;
      }

      if (json.data?.action === 'noop') {
        setFeedback({ tone: 'info', message: 'Lead is already assigned to this staff member.' });
      } else {
        const reviewCount = json.data?.pending_visit_review_count ?? 0;
        const suffix =
          reviewCount > 0
            ? ` ${reviewCount} scheduled/ongoing site visit(s) still belong to the prior owner — review below.`
            : '';
        setFeedback({
          tone: 'success',
          message:
            (targetId ? 'Lead assignment updated.' : 'Lead unassigned.') + suffix,
        });
        setSelectedStaffId(targetId ?? '');
        setReason('');
      }
      router.refresh();
    } catch {
      setFeedback({ tone: 'error', message: 'Network error while updating assignment.' });
    } finally {
      setSaving(false);
    }
  }

  return (
    <SectionCard
      title="Lead Assignment"
      actions={
        activeAssignment ? (
          <Badge tone="navy" dot>
            Owner: {staffMap.get(activeAssignment.salesperson_id)?.full_name ?? 'Assigned Staff'}
          </Badge>
        ) : (
          <Badge tone="amber" dot>
            Unassigned
          </Badge>
        )
      }
      className="space-y-4"
    >

      {pendingVisitReviewCount > 0 && (
        <AlertBanner
          tone="warning"
          title="Site Visit Owner Review Needed"
          message={`${pendingVisitReviewCount} scheduled or ongoing site visit(s) on this lead are assigned to a previous owner. Visits are never silently transferred — review and reschedule or cancel explicitly.`}
        />
      )}

      {feedback && <AlertBanner tone={feedback.tone} message={feedback.message} />}

      {isManager && (
        <div className="space-y-3 rounded-lg border border-slate-200/80 bg-slate-50/70 p-3.5">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="assign-staff" className={ui.label}>
                Assign to Active Staff
              </label>
              <select
                id="assign-staff"
                value={selectedStaffId}
                onChange={(e) => setSelectedStaffId(e.target.value)}
                className={ui.input}
              >
                <option value="">— Select staff member —</option>
                {activeStaffOptions.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.full_name} ({s.role})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="assign-reason" className={ui.label}>
                Assignment Reason (optional)
              </label>
              <input
                id="assign-reason"
                type="text"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="e.g., Kozhikode specialist / coverage"
                className={ui.input}
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={saving || !selectedStaffId}
              onClick={() => submitAssignment(selectedStaffId)}
              className={ui.btnPrimary}
            >
              {saving ? 'Saving...' : activeAssignment ? 'Assign / Reassign' : 'Assign Lead'}
            </button>

            {activeAssignment?.salesperson_id !== currentStaffId && (
              <button
                type="button"
                disabled={saving}
                onClick={() => submitAssignment(currentStaffId)}
                className={`${ui.btnSecondary} gap-1.5`}
              >
                <UserCheck className="h-3.5 w-3.5" />
                Self-Attend Lead
              </button>
            )}

            {activeAssignment && (
              <button
                type="button"
                disabled={saving}
                onClick={() => submitAssignment(null)}
                className={`${ui.btnDangerOutline} gap-1`}
              >
                <AlertTriangle className="h-3.5 w-3.5" />
                Unassign
              </button>
            )}
          </div>
        </div>
      )}

      <div>
        <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500">
          Assignment History
        </h3>
        {assignmentHistory.length === 0 ? (
          <p className="text-xs text-slate-500">No assignments recorded yet.</p>
        ) : (
          <ul className="space-y-2 text-xs">
            {assignmentHistory.map((item) => {
              const person = staffMap.get(item.salesperson_id);
              return (
                <li
                  key={item.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-100 bg-slate-50 px-3 py-2"
                >
                  <div>
                    <span className="font-semibold text-slate-900">
                      {person ? person.full_name : 'Assigned Staff'}
                    </span>
                    {!item.unassigned_at && (
                      <span className="ml-2 rounded-md border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700">
                        ACTIVE
                      </span>
                    )}
                    <p className="mt-0.5 text-slate-600">
                      Assigned by {item.assigned_by ?? 'Manager'}
                      {item.assignment_reason ? ` • Reason: ${item.assignment_reason}` : ''}
                    </p>
                  </div>
                  <div className="text-right tabular-nums text-slate-500">
                    <p>Assigned: {formatIST(item.assigned_at)}</p>
                    {item.unassigned_at && <p>Closed: {formatIST(item.unassigned_at)}</p>}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </SectionCard>
  );
}
