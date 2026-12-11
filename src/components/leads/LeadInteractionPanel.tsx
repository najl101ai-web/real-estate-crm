'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Sparkles, Copy } from 'lucide-react';
import {
  ACTIVITY_STATUSES,
  CONTACT_METHODS,
  CONTACT_OUTCOMES,
  LEAD_ACTIVITY_TYPES,
} from '@/lib/constants';
import { performCrmMutation, useCrmRuntime } from '@/lib/crm-runtime';
import { formatIST, fromDatetimeLocalISTToUTC, humanizeCode } from '@/lib/format';
import type { AiAnalysisResult, LeadActivityRow } from '@/types/database';
import { AlertBanner } from '@/components/ui/Feedback';
import { Badge } from '@/components/ui/Badge';
import { SectionCard } from '@/components/ui/Card';
import { ui } from '@/components/ui/Styles';
import { IstDateTimePicker } from '@/components/visits/IstDateTimePicker';

export function LeadInteractionPanel({
  leadId,
  currentStaffId,
  canMutate,
  canScheduleOutreach,
  ownOngoingActivities,
  serverNowMs,
}: {
  leadId: string;
  currentStaffId: string;
  canMutate: boolean;
  canScheduleOutreach: boolean;
  ownOngoingActivities: LeadActivityRow[];
  serverNowMs?: number;
}) {
  const router = useRouter();
  const runtime = useCrmRuntime();

  // Manual interaction form state
  const [contactMethod, setContactMethod] = useState('phone');
  const [activityType, setActivityType] = useState('interaction');
  const [activityStatus, setActivityStatus] = useState<'completed' | 'ongoing' | 'cancelled'>(
    'completed',
  );
  const [outcome, setOutcome] = useState('connected');
  const [notes, setNotes] = useState('');
  const [confirmFollowup, setConfirmFollowup] = useState(false);
  const [nextAction, setNextAction] = useState('');
  const [nextDueLocal, setNextDueLocal] = useState('');
  const [followupNextActionError, setFollowupNextActionError] = useState<string | null>(null);
  const [followupDueError, setFollowupDueError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState<{
    tone: 'success' | 'error';
    message: string;
  } | null>(null);

  // Advisory AI state
  const [aiNotes, setAiNotes] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiResult, setAiResult] = useState<AiAnalysisResult | null>(null);
  const [aiMessage, setAiMessage] = useState<string | null>(null);

  // Ongoing activity inline editor
  const [updatingActivityId, setUpdatingActivityId] = useState<string | null>(null);
  const [ongoingOutcomeMap, setOngoingOutcomeMap] = useState<Record<string, string>>({});
  const [ongoingNotesMap, setOngoingNotesMap] = useState<Record<string, string>>({});

  const isContactChannel = ['phone', 'whatsapp', 'email', 'in_person'].includes(contactMethod);

  async function handleAnalyzeAi() {
    if (runtime.isDemo) {
      setAiMessage('Live AI processing is disabled in the public portfolio demo.');
      return;
    }

    const text = (aiNotes.trim() || notes.trim()).slice(0, 8000);
    if (!text) {
      setAiMessage('Enter synthetic notes first to run advisory AI analysis.');
      return;
    }

    setAiLoading(true);
    setAiMessage(null);
    setAiResult(null);

    try {
      const res = await fetch('/api/ai/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ notes: text, leadId }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        message?: string;
        analysis?: AiAnalysisResult;
      };
      if (!json.ok || !json.analysis) {
        setAiMessage(json.message ?? 'AI unavailable. Continue with manual notes and follow-up.');
        return;
      }
      setAiResult(json.analysis);
    } catch {
      setAiMessage('AI request failed. Continue with manual notes and follow-up.');
    } finally {
      setAiLoading(false);
    }
  }

  function applyAiSuggestion() {
    if (!aiResult) return;
    const summaryText = aiResult.summary ? `AI Summary: ${aiResult.summary}\n` : '';
    const reqText = aiResult.requirements.length
      ? `Requirements: ${aiResult.requirements.join('; ')}\n`
      : '';
    if (!notes.trim()) {
      setNotes(`${summaryText}${reqText}`.trim());
    }
    if (canScheduleOutreach) {
      setConfirmFollowup(true);
      setNextAction(aiResult.suggested_next_action);
    }
  }

  async function handleSaveInteraction(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setSaveMessage(null);
    setFollowupNextActionError(null);
    setFollowupDueError(null);

    let nextDueUTC: string | null = null;
    if (confirmFollowup) {
      let hasFollowupError = false;
      if (!nextAction.trim()) {
        setFollowupNextActionError('Please enter a next action when confirming a follow-up.');
        hasFollowupError = true;
      }

      nextDueUTC = fromDatetimeLocalISTToUTC(nextDueLocal);
      if (!nextDueUTC) {
        setFollowupDueError('Please select a valid follow-up date and time slot (IST).');
        hasFollowupError = true;
      } else if (Date.parse(nextDueUTC) <= Date.now()) {
        setFollowupDueError('Follow-up date and time must be in the future (IST).');
        hasFollowupError = true;
      }

      if (hasFollowupError) {
        setSaveMessage({
          tone: 'error',
          message: !nextAction.trim()
            ? 'Please enter a next action and select a future follow-up date and time (IST).'
            : !nextDueUTC
              ? 'Please select a valid follow-up date and time slot (IST).'
              : 'Follow-up date and time must be in the future (IST).',
        });
        setSaving(false);
        return;
      }
    }

    try {
      const result = await performCrmMutation(runtime, '/api/rpc/interactions', 'POST', {
        lead_id: leadId,
        contact_method: contactMethod,
        activity_type: activityType,
        activity_status: activityStatus,
        outcome: isContactChannel && activityStatus === 'completed' ? outcome : outcome || null,
        notes: notes.trim() || null,
        followup_status: confirmFollowup ? 'pending' : 'none',
        next_action: confirmFollowup ? nextAction.trim() : null,
        next_action_due_at: nextDueUTC,
      });

      if (!result.ok) {
        setSaveMessage({ tone: 'error', message: result.message ?? 'Could not save interaction.' });
        return;
      }

      setNotes('');
      setConfirmFollowup(false);
      setNextAction('');
      setNextDueLocal('');
      setSaveMessage({
        tone: 'success',
        message: runtime.isDemo
          ? 'Interaction saved to browser-local demo state.'
          : 'Interaction saved to database.',
      });
      if (!runtime.isDemo) {
        router.refresh();
      }
    } catch {
      setSaveMessage({ tone: 'error', message: 'Network error while saving interaction.' });
    } finally {
      setSaving(false);
    }
  }

  async function handleUpdateOngoing(
    activity: LeadActivityRow,
    targetStatus: 'completed' | 'cancelled',
  ) {
    setUpdatingActivityId(activity.id);
    setSaveMessage(null);
    const chosenOutcome =
      ongoingOutcomeMap[activity.id] ??
      activity.outcome ??
      (['phone', 'whatsapp', 'email', 'in_person'].includes(activity.contact_method ?? '')
        ? 'connected'
        : null);
    const updatedNotes = ongoingNotesMap[activity.id] ?? activity.notes;

    try {
      const result = await performCrmMutation(runtime, '/api/rpc/interactions', 'PATCH', {
        activity_id: activity.id,
        activity_status: targetStatus,
        outcome: targetStatus === 'completed' ? chosenOutcome : null,
        notes: updatedNotes ?? null,
      });
      if (!result.ok) {
        setSaveMessage({
          tone: 'error',
          message: result.message ?? 'Could not update ongoing activity.',
        });
        return;
      }
      setSaveMessage({ tone: 'success', message: `Ongoing activity marked ${targetStatus}.` });
      if (!runtime.isDemo) {
        router.refresh();
      }
    } catch {
      setSaveMessage({ tone: 'error', message: 'Network error updating activity.' });
    } finally {
      setUpdatingActivityId(null);
    }
  }

  return (
    <div className="space-y-5">
      {/* Own Ongoing Activities on this lead */}
      {ownOngoingActivities.length > 0 && (
        <section className="rounded-xl border border-amber-200/80 bg-amber-50/70 p-5 shadow-xs space-y-3">
          <h2 className="text-sm font-semibold text-amber-950">
            My Ongoing Activities on This Lead ({ownOngoingActivities.length})
          </h2>
          <p className="text-xs text-amber-900">
            Only you can update or complete your own ongoing activities.
          </p>
          <div className="space-y-3">
            {ownOngoingActivities
              .filter((a) => a.salesperson_id === currentStaffId)
              .map((act) => (
                <div key={act.id} className="rounded-lg border border-amber-200/80 bg-white p-3.5 shadow-xs space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-slate-900">
                      {humanizeCode(act.contact_method)} • {humanizeCode(act.activity_type)}
                    </span>
                    <span className="tabular-nums text-slate-500">Started: {formatIST(act.started_at)}</span>
                  </div>
                  <div className="grid gap-2 sm:grid-cols-2">
                    <select
                      aria-label="Outcome for ongoing activity"
                      value={ongoingOutcomeMap[act.id] ?? act.outcome ?? 'connected'}
                      onChange={(e) =>
                        setOngoingOutcomeMap((prev) => ({ ...prev, [act.id]: e.target.value }))
                      }
                      className={ui.inputCompact}
                    >
                      {CONTACT_OUTCOMES.map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                    <input
                      type="text"
                      aria-label="Notes for ongoing activity"
                      value={ongoingNotesMap[act.id] ?? act.notes ?? ''}
                      onChange={(e) =>
                        setOngoingNotesMap((prev) => ({ ...prev, [act.id]: e.target.value }))
                      }
                      placeholder="Update notes..."
                      className={ui.inputCompact}
                    />
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={updatingActivityId === act.id}
                      onClick={() => handleUpdateOngoing(act, 'completed')}
                      className={ui.btnSuccess}
                    >
                      Complete
                    </button>
                    <button
                      type="button"
                      disabled={updatingActivityId === act.id}
                      onClick={() => handleUpdateOngoing(act, 'cancelled')}
                      className="inline-flex h-8 items-center justify-center rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 shadow-xs transition-colors hover:bg-slate-50 disabled:opacity-50"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              ))}
          </div>
        </section>
      )}

      {/* AI Advisory Panel */}
      {canMutate && (
        <SectionCard
          title="AI Interaction Analysis (Advisory)"
          icon={<Sparkles className="h-4 w-4 text-blue-600" />}
          actions={
            <Badge tone={runtime.isDemo ? 'amber' : 'sky'}>
              {runtime.isDemo ? 'Disabled in Public Demo' : 'Advisory Only • No Auto-Save'}
            </Badge>
          }
          className="space-y-3"
        >
          {runtime.isDemo ? (
            <AlertBanner
              tone="info"
              title="Live AI Processing Disabled"
              message="Live n8n AI analysis requests are disabled in the public portfolio demo. Record manual interactions and follow-ups below using local browser state."
            />
          ) : (
            <p className="text-xs leading-5 text-slate-600">
              Enter <strong className="font-semibold text-slate-800">synthetic interaction notes only</strong>{' '}
              (do not include personal identifiers). AI suggestions never automatically change lead status or schedule outreach.
            </p>
          )}

          <textarea
            rows={3}
            value={aiNotes}
            disabled={runtime.isDemo}
            onChange={(e) => setAiNotes(e.target.value)}
            placeholder={
              runtime.isDemo
                ? 'Live AI note analysis is disabled in public demo mode.'
                : 'Paste synthetic call notes to extract requirements and suggested next action (or leave blank to analyze the interaction notes below)...'
            }
            className={ui.input}
          />

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={aiLoading || runtime.isDemo}
              onClick={handleAnalyzeAi}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50/60 px-3.5 text-xs font-semibold text-blue-700 shadow-xs transition-colors hover:bg-blue-50 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Sparkles className="h-3.5 w-3.5" />
              {runtime.isDemo
                ? 'AI Disabled in Demo'
                : aiLoading
                  ? 'Analyzing via n8n...'
                  : 'Analyze Notes'}
            </button>
          </div>

          {aiMessage && <AlertBanner tone="warning" message={aiMessage} />}

          {aiResult && (
            <div className="rounded-lg border border-sky-200/80 bg-sky-50/70 p-4 space-y-2.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-sky-950">AI Advisory Output</span>
                <div className="flex items-center gap-2">
                  {aiResult.human_review && <Badge tone="amber">Human Review Recommended</Badge>}
                  <button
                    type="button"
                    onClick={applyAiSuggestion}
                    className="inline-flex items-center gap-1 rounded-md bg-blue-600 px-2.5 py-1 text-[11px] font-semibold text-white shadow-xs transition-colors hover:bg-blue-700"
                  >
                    <Copy className="h-3 w-3" />
                    Copy to Manual Form
                  </button>
                </div>
              </div>
              <p className="text-slate-800">
                <strong>Summary:</strong> {aiResult.summary}
              </p>
              {aiResult.requirements.length > 0 && (
                <div>
                  <strong className="text-slate-800">Extracted Requirements:</strong>
                  <ul className="mt-1 list-disc pl-5 text-slate-700">
                    {aiResult.requirements.map((req, idx) => (
                      <li key={idx}>{req}</li>
                    ))}
                  </ul>
                </div>
              )}
              <p className="text-slate-800">
                <strong>Suggested Next Action:</strong> {aiResult.suggested_next_action}
              </p>
              {aiResult.requested_followup && (
                <p className="text-slate-700">
                  <strong>Quoted Follow-up Request:</strong> &ldquo;{aiResult.requested_followup}
                  &rdquo; (Select actual date/time manually below)
                </p>
              )}
            </div>
          )}
        </SectionCard>
      )}

      {/* Record Manual Interaction */}
      <section className="rounded-xl border border-slate-200/80 bg-white p-5 shadow-xs space-y-4">
        <h2 className="text-sm font-semibold text-slate-900">Record Lead Interaction</h2>

        {!canMutate ? (
          <p className="text-xs text-slate-500">
            Only a manager or the current active owner of this lead can record new interactions.
          </p>
        ) : (
          <form onSubmit={handleSaveInteraction} noValidate className="space-y-4">
            {saveMessage && <AlertBanner tone={saveMessage.tone} message={saveMessage.message} />}

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="int-method" className={ui.label}>
                  Contact Method
                </label>
                <select
                  id="int-method"
                  value={contactMethod}
                  onChange={(e) => setContactMethod(e.target.value)}
                  className={ui.input}
                >
                  {CONTACT_METHODS.map((m) => (
                    <option key={m.value} value={m.value}>
                      {m.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="int-type" className={ui.label}>
                  Activity Type
                </label>
                <select
                  id="int-type"
                  value={activityType}
                  onChange={(e) => setActivityType(e.target.value)}
                  className={ui.input}
                >
                  {LEAD_ACTIVITY_TYPES.map((t) => (
                    <option key={t.value} value={t.value}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="int-status" className="mb-1 block text-xs font-semibold text-slate-700">
                  Activity Status
                </label>
                <select
                  id="int-status"
                  value={activityStatus}
                  onChange={(e) =>
                    setActivityStatus(e.target.value as 'completed' | 'ongoing' | 'cancelled')
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                >
                  {ACTIVITY_STATUSES.map((s) => (
                    <option key={s.value} value={s.value}>
                      {s.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="int-outcome" className="mb-1 block text-xs font-semibold text-slate-700">
                  Outcome {isContactChannel && activityStatus === 'completed' ? '*' : '(optional)'}
                </label>
                <select
                  id="int-outcome"
                  value={outcome}
                  onChange={(e) => setOutcome(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                >
                  {(!isContactChannel || activityStatus !== 'completed') && (
                    <option value="">None / Pending</option>
                  )}
                  {CONTACT_OUTCOMES.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label htmlFor="int-notes" className="mb-1 block text-xs font-semibold text-slate-700">
                Interaction Notes
              </label>
              <textarea
                id="int-notes"
                rows={3}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Summary of call, customer feedback, or internal preparation notes..."
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15"
              />
            </div>

            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 space-y-3">
              <label className="flex items-center gap-2 text-xs font-semibold text-slate-800">
                <input
                  type="checkbox"
                  disabled={!canScheduleOutreach || activityStatus === 'cancelled'}
                  checked={confirmFollowup}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setConfirmFollowup(checked);
                    if (!checked) {
                      setFollowupNextActionError(null);
                      setFollowupDueError(null);
                    }
                  }}
                  className="h-4 w-4 rounded border-slate-300"
                />
                Confirm manual follow-up reminder
              </label>

              {!canScheduleOutreach && (
                <p className="text-[11px] text-amber-800">
                  Follow-up scheduling is disabled because Do Not Contact is active or lead status
                  is terminal.
                </p>
              )}

              {confirmFollowup && (
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label htmlFor="int-next-action" className="mb-1 block text-xs font-semibold text-slate-700">
                      Next Action *
                    </label>
                    <input
                      id="int-next-action"
                      type="text"
                      aria-required={confirmFollowup}
                      aria-invalid={Boolean(followupNextActionError)}
                      value={nextAction}
                      onChange={(e) => {
                        setNextAction(e.target.value);
                        setFollowupNextActionError(null);
                      }}
                      placeholder="Call to confirm site visit timing"
                      className={`w-full rounded-lg border bg-white px-3 py-2 text-xs ${
                        followupNextActionError ? 'border-rose-400 focus:border-rose-500' : 'border-slate-300'
                      }`}
                    />
                    {followupNextActionError && (
                      <p role="alert" className="mt-1 text-[11px] font-medium text-rose-700">
                        {followupNextActionError}
                      </p>
                    )}
                  </div>
                  <div>
                    <IstDateTimePicker
                      idPrefix="int-followup"
                      dateLabel="Follow-up Date (IST) *"
                      timeLabel="Follow-up Time Slot (IST) *"
                      value={nextDueLocal}
                      initialNowMs={serverNowMs}
                      error={followupDueError ?? undefined}
                      onChange={(nextVal) => {
                        setNextDueLocal(nextVal);
                        setFollowupDueError(null);
                      }}
                    />
                  </div>
                </div>
              )}
            </div>

            <button
              type="submit"
              disabled={saving}
              className="inline-flex h-9 items-center justify-center rounded-lg bg-blue-600 px-4 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {saving ? 'Saving interaction...' : 'Save Interaction'}
            </button>
          </form>
        )}
      </section>
    </div>
  );
}
