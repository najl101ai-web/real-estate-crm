'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Ban } from 'lucide-react';
import { LEAD_STATUSES } from '@/lib/constants';
import { humanizeCode } from '@/lib/format';
import { AlertBanner } from '@/components/ui/Feedback';
import { LeadStatusBadge } from '@/components/ui/Badge';
import { SectionCard } from '@/components/ui/Card';
import { ui } from '@/components/ui/Styles';

export function LeadStatusPanel({
  leadId,
  initialStatus,
  initialDoNotContact,
  canEdit,
}: {
  leadId: string;
  initialStatus: string;
  initialDoNotContact: boolean;
  canEdit: boolean;
}) {
  const router = useRouter();
  const [status, setStatus] = useState(initialStatus);
  const [doNotContact, setDoNotContact] = useState(initialDoNotContact);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: 'success' | 'error'; message: string } | null>(
    null,
  );

  const isKnownStatus = LEAD_STATUSES.some((s) => s.value === status);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setFeedback(null);

    try {
      const res = await fetch('/api/rpc/leads/status', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          lead_id: leadId,
          status: isKnownStatus ? status : undefined,
          do_not_contact: doNotContact,
        }),
      });
      const json = (await res.json()) as { ok?: boolean; message?: string };
      if (!res.ok || !json.ok) {
        setFeedback({ tone: 'error', message: json.message ?? 'Could not update lead status.' });
        return;
      }
      setFeedback({ tone: 'success', message: 'Lead status and opt-out settings saved.' });
      router.refresh();
    } catch {
      setFeedback({ tone: 'error', message: 'Network error updating lead status.' });
    } finally {
      setSaving(false);
    }
  }

  return (
    <SectionCard
      title="Lead Status & Opt-Out"
      actions={
        <div className="flex items-center gap-2">
          <LeadStatusBadge status={initialStatus} />
          {initialDoNotContact && (
            <span className="inline-flex items-center gap-1 rounded-md border border-rose-200 bg-rose-50 px-2 py-0.5 text-[11px] font-medium text-rose-700">
              <Ban className="h-3 w-3" /> Do Not Contact
            </span>
          )}
        </div>
      }
      className="space-y-4"
    >

      {initialDoNotContact && (
        <AlertBanner
          tone="warning"
          title="Do Not Contact Active"
          message="Outreach reminders and new follow-up / site visit scheduling are stopped for this lead. Historical notes remain visible."
        />
      )}

      {feedback && <AlertBanner tone={feedback.tone} message={feedback.message} />}

      {canEdit ? (
        <form onSubmit={handleSave} className="space-y-3">
          <div>
            <label htmlFor="lead-status-select" className={ui.label}>
              Pipeline Status
            </label>
            <select
              id="lead-status-select"
              value={status}
              onChange={(e) => setStatus(e.target.value)}
              className={ui.input}
            >
              {!isKnownStatus && (
                <option value={status}>{humanizeCode(status)} (Existing value)</option>
              )}
              {LEAD_STATUSES.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-slate-200/80 bg-slate-50/70 p-3 text-xs transition-colors hover:bg-slate-50">
            <input
              type="checkbox"
              checked={doNotContact}
              onChange={(e) => setDoNotContact(e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-600/20"
            />
            <span>
              <span className="font-semibold text-slate-900">Do Not Contact (Opt-out)</span>
              <span className="mt-0.5 block text-slate-500">
                Stops automated n8n outreach reminders and prevents scheduling new follow-ups or
                site visits. Never automatically reversed.
              </span>
            </span>
          </label>

          <button
            type="submit"
            disabled={saving}
            className={ui.btnPrimary}
          >
            {saving ? 'Saving...' : 'Update Status / Opt-Out'}
          </button>
        </form>
      ) : (
        <p className="text-xs text-slate-500">
          Only a manager or the current active owner can update status or opt-out flags.
        </p>
      )}
    </SectionCard>
  );
}
