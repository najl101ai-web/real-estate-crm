'use client';

import React, { useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { CalendarClock, MapPin } from 'lucide-react';
import { VISIT_OUTCOMES } from '@/lib/constants';
import { performCrmMutation, useCrmRuntime } from '@/lib/crm-runtime';
import { canActorMutateSiteVisit, isVisitNeedingReview } from '@/lib/domain';
import {
  formatIST,
  humanizeCode,
  toDatetimeLocalIST,
} from '@/lib/format';
import {
  submitSiteVisitSchedule,
  validateSiteVisitRescheduleInput,
  validateSiteVisitScheduleInput,
  type SiteVisitFormFieldErrors,
} from '@/lib/site-visit-form';
import { IstDateTimePicker } from '@/components/visits/IstDateTimePicker';
import type {
  LeadActivityRow,
  PropertyRow,
  SafeStaffMember,
  SiteVisitRow,
} from '@/types/database';
import { AlertBanner, EmptyState } from '@/components/ui/Feedback';
import { Badge, VisitStatusBadge } from '@/components/ui/Badge';

export function LeadVisitsAndFollowups({
  leadId,
  isManager,
  currentStaffId,
  currentOwnerId,
  canMutate,
  canScheduleOutreach,
  pendingFollowups,
  visits,
  availableProperties,
  allProperties,
  staff,
  selectedPropertyId,
  onSelectPropertyId,
  serverNowMs,
}: {
  leadId: string;
  isManager: boolean;
  currentStaffId: string;
  currentOwnerId: string | null;
  canMutate: boolean;
  canScheduleOutreach: boolean;
  pendingFollowups: LeadActivityRow[];
  visits: SiteVisitRow[];
  availableProperties: PropertyRow[];
  allProperties: PropertyRow[];
  staff: SafeStaffMember[];
  selectedPropertyId: string;
  onSelectPropertyId: (id: string) => void;
  serverNowMs?: number;
}) {
  const router = useRouter();
  const runtime = useCrmRuntime();
  const propertyMap = new Map(allProperties.map((p) => [p.id, p]));
  const staffMap = new Map(staff.map((s) => [s.id, s]));

  // Follow-up action state
  const [followupBusyId, setFollowupBusyId] = useState<string | null>(null);
  const [followupMsg, setFollowupMsg] = useState<{
    tone: 'success' | 'error';
    message: string;
  } | null>(null);

  // Schedule visit form state
  const availablePropertyIds = useMemo(
    () => new Set(availableProperties.map((p) => p.id)),
    [availableProperties],
  );
  const isSelectedPropertyAvailable = Boolean(
    selectedPropertyId && availablePropertyIds.has(selectedPropertyId),
  );
  const stalePropertySelected = Boolean(selectedPropertyId && !isSelectedPropertyAvailable);
  const effectivePropertyId = isSelectedPropertyAvailable ? selectedPropertyId : '';

  const [scheduledLocal, setScheduledLocal] = useState('');
  const [visitSalespersonId, setVisitSalespersonId] = useState(
    currentOwnerId ?? currentStaffId,
  );
  const [visitNotes, setVisitNotes] = useState('');
  const [visitSubmitting, setVisitSubmitting] = useState(false);
  const submittingRef = useRef(false);
  const [fieldErrors, setFieldErrors] = useState<SiteVisitFormFieldErrors>({});
  const [visitMsg, setVisitMsg] = useState<{
    tone: 'success' | 'error';
    message: string;
  } | null>(null);

  // Inline visit reschedule / complete state
  const [rescheduleMap, setRescheduleMap] = useState<Record<string, string>>({});
  const [rescheduleErrorMap, setRescheduleErrorMap] = useState<Record<string, string>>({});
  const [outcomeMap, setOutcomeMap] = useState<Record<string, string>>({});
  const [visitBusyId, setVisitBusyId] = useState<string | null>(null);

  const managerVisitAssigneeOptions = staff.filter(
    (s) => s.is_active && (s.id === currentStaffId || s.id === currentOwnerId),
  );
  const effectiveVisitSalespersonId = managerVisitAssigneeOptions.some(
    (s) => s.id === visitSalespersonId,
  )
    ? visitSalespersonId
    : currentOwnerId && managerVisitAssigneeOptions.some((s) => s.id === currentOwnerId)
      ? currentOwnerId
      : currentStaffId;

  async function handleFollowupAction(
    activityId: string,
    targetStatus: 'completed' | 'cancelled',
  ) {
    setFollowupBusyId(activityId);
    setFollowupMsg(null);
    try {
      const result = await performCrmMutation(runtime, '/api/rpc/followups', 'PATCH', {
        activity_id: activityId,
        followup_status: targetStatus,
      });
      if (!result.ok) {
        setFollowupMsg({ tone: 'error', message: result.message ?? 'Follow-up update failed.' });
        return;
      }
      setFollowupMsg({
        tone: 'success',
        message: `Follow-up marked ${targetStatus}. Lead status remains manual.`,
      });
      if (!runtime.isDemo) {
        router.refresh();
      }
    } catch {
      setFollowupMsg({ tone: 'error', message: 'Network error updating follow-up.' });
    } finally {
      setFollowupBusyId(null);
    }
  }

  async function handleScheduleVisit(e: React.FormEvent) {
    e.preventDefault();
    if (submittingRef.current) return;

    setVisitMsg(null);

    if (stalePropertySelected) {
      onSelectPropertyId('');
    }

    const validation = validateSiteVisitScheduleInput({
      leadId,
      propertyId: effectivePropertyId,
      availablePropertyIds,
      scheduledLocal,
      notes: visitNotes,
      stalePropertySelected,
      nowMs: Date.now(),
    });

    if (!validation.ok) {
      setFieldErrors(validation.errors);
      setVisitMsg({ tone: 'error', message: validation.summary });
      return;
    }

    setFieldErrors({});
    submittingRef.current = true;
    setVisitSubmitting(true);

    try {
      const body = {
        ...validation.payload,
        salesperson_id: isManager ? effectiveVisitSalespersonId : currentStaffId,
      };
      const result = runtime.isDemo
        ? await performCrmMutation(runtime, '/api/rpc/site-visits', 'POST', body)
        : await submitSiteVisitSchedule(body);

      if (!result.ok) {
        setVisitMsg({ tone: 'error', message: result.message ?? 'Could not schedule site visit.' });
        return;
      }

      setScheduledLocal('');
      setVisitNotes('');
      setFieldErrors({});
      setVisitMsg({ tone: 'success', message: result.message ?? 'Site visit scheduled.' });
      if (!runtime.isDemo) {
        router.refresh();
      }
    } finally {
      submittingRef.current = false;
      setVisitSubmitting(false);
    }
  }

  async function handleVisitUpdate(
    visit: SiteVisitRow,
    payload: { status?: string; scheduled_at?: string; outcome?: string },
  ) {
    setVisitBusyId(visit.id);
    setVisitMsg(null);
    try {
      const result = await performCrmMutation(runtime, '/api/rpc/site-visits', 'PATCH', {
        visit_id: visit.id,
        ...payload,
      });
      if (!result.ok) {
        setVisitMsg({ tone: 'error', message: result.message ?? 'Could not update site visit.' });
        return;
      }
      setVisitMsg({ tone: 'success', message: 'Site visit updated.' });
      if (!runtime.isDemo) {
        router.refresh();
      }
    } catch {
      setVisitMsg({ tone: 'error', message: 'Network error updating site visit.' });
    } finally {
      setVisitBusyId(null);
    }
  }

  return (
    <div className="space-y-6">
      {/* Pending Follow-ups */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
        <div className="flex items-center gap-2">
          <CalendarClock className="h-4 w-4 text-blue-600" />
          <h2 className="text-base font-semibold text-slate-900">
            Pending Follow-ups ({pendingFollowups.length})
          </h2>
        </div>

        {followupMsg && <AlertBanner tone={followupMsg.tone} message={followupMsg.message} />}

        {pendingFollowups.length === 0 ? (
          <EmptyState
            title="No pending follow-ups"
            description="Confirm a follow-up manually when recording an interaction."
          />
        ) : (
          <div className="space-y-3">
            {pendingFollowups.map((item) => (
              <div
                key={item.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3.5"
              >
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-slate-900">{item.next_action}</p>
                  <p className="mt-0.5 text-xs text-slate-600">
                    Due (IST): {formatIST(item.next_action_due_at)}
                  </p>
                </div>
                {canMutate && (
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={followupBusyId === item.id}
                      onClick={() => handleFollowupAction(item.id, 'completed')}
                      className="rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
                    >
                      Complete
                    </button>
                    <button
                      type="button"
                      disabled={followupBusyId === item.id}
                      onClick={() => handleFollowupAction(item.id, 'cancelled')}
                      className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                    >
                      Cancel
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Site Visits */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
        <div className="flex items-center gap-2">
          <MapPin className="h-4 w-4 text-blue-600" />
          <h2 className="text-base font-semibold text-slate-900">
            Site Visits ({visits.length})
          </h2>
        </div>

        {visitMsg && <AlertBanner tone={visitMsg.tone} message={visitMsg.message} />}

        {canMutate && canScheduleOutreach && availableProperties.length > 0 && (
          <form
            onSubmit={handleScheduleVisit}
            noValidate
            className="rounded-lg border border-slate-200 bg-slate-50 p-4 space-y-3"
          >
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-600">
              Schedule New Site Visit
            </h3>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="visit-prop" className="mb-1 block text-xs font-semibold text-slate-700">
                  Available Property *
                </label>
                <select
                  id="visit-prop"
                  aria-required="true"
                  aria-invalid={Boolean(fieldErrors.propertyId || stalePropertySelected)}
                  value={effectivePropertyId}
                  onChange={(e) => {
                    onSelectPropertyId(e.target.value);
                    setFieldErrors((prev) => ({ ...prev, propertyId: undefined }));
                  }}
                  className={`w-full rounded-lg border bg-white px-3 py-2 text-xs ${
                    fieldErrors.propertyId || stalePropertySelected
                      ? 'border-rose-400 focus:border-rose-500'
                      : 'border-slate-300'
                  }`}
                >
                  <option value="">— Select an available property —</option>
                  {availableProperties.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.property_name} — {p.location}
                    </option>
                  ))}
                </select>
                {(fieldErrors.propertyId || stalePropertySelected) && (
                  <p role="alert" className="mt-1 text-[11px] font-medium text-rose-700">
                    {fieldErrors.propertyId ??
                      'The previously selected property is no longer available. Please select another available property.'}
                  </p>
                )}
              </div>

              <div className="sm:col-span-2">
                <IstDateTimePicker
                  idPrefix="visit-schedule"
                  dateLabel="Date (IST) *"
                  timeLabel="Time Slot (IST) *"
                  value={scheduledLocal}
                  initialNowMs={serverNowMs}
                  error={fieldErrors.scheduledLocal}
                  onChange={(nextVal) => {
                    setScheduledLocal(nextVal);
                    setFieldErrors((prev) => ({ ...prev, scheduledLocal: undefined }));
                  }}
                />
              </div>

              {isManager && (
                <div>
                  <label htmlFor="visit-staff" className="mb-1 block text-xs font-semibold text-slate-700">
                    Visit Conducted By
                  </label>
                  <select
                    id="visit-staff"
                    value={effectiveVisitSalespersonId}
                    onChange={(e) => setVisitSalespersonId(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                  >
                    {managerVisitAssigneeOptions.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.full_name} {s.id === currentOwnerId ? '(Lead Owner)' : '(Self)'}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className={isManager ? '' : 'sm:col-span-2'}>
                <label htmlFor="visit-notes" className="mb-1 block text-xs font-semibold text-slate-700">
                  Visit Notes (optional)
                </label>
                <input
                  id="visit-notes"
                  type="text"
                  aria-invalid={Boolean(fieldErrors.notes)}
                  value={visitNotes}
                  onChange={(e) => {
                    setVisitNotes(e.target.value);
                    setFieldErrors((prev) => ({ ...prev, notes: undefined }));
                  }}
                  placeholder="Gate access, preferences..."
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                />
                {fieldErrors.notes && (
                  <p role="alert" className="mt-1 text-[11px] font-medium text-rose-700">
                    {fieldErrors.notes}
                  </p>
                )}
              </div>
            </div>

            <button
              type="submit"
              disabled={visitSubmitting}
              className="inline-flex h-9 items-center justify-center rounded-lg bg-blue-600 px-4 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {visitSubmitting ? 'Scheduling...' : 'Schedule Site Visit'}
            </button>
          </form>
        )}

        {(!canScheduleOutreach || availableProperties.length === 0) && canMutate && (
          <p className="text-xs text-slate-500">
            {!canScheduleOutreach
              ? 'Site visits cannot be scheduled while Do Not Contact is active or lead status is terminal.'
              : stalePropertySelected
                ? 'The previously selected property is no longer available, and no other available properties exist in inventory.'
                : 'No available properties found in inventory to schedule a visit.'}
          </p>
        )}

        {visits.length === 0 ? (
          <EmptyState
            title="No site visits recorded"
            description="Scheduled, ongoing, completed, and cancelled visits for this lead appear here."
          />
        ) : (
          <div className="space-y-3">
            {visits.map((visit) => {
              const prop = propertyMap.get(visit.property_id);
              const assignee = staffMap.get(visit.salesperson_id);
              const needsReview = isVisitNeedingReview(visit, currentOwnerId);
              const isMutableVisit =
                canMutate &&
                canActorMutateSiteVisit(visit, currentOwnerId, currentStaffId, isManager);
              const canInitiateOrReschedule =
                canScheduleOutreach && prop?.availability_status === 'available';
              const rescheduleValue =
                rescheduleMap[visit.id] ?? toDatetimeLocalIST(visit.scheduled_at);
              const outcomeValue = outcomeMap[visit.id] ?? visit.outcome ?? 'interested';

              return (
                <div
                  key={visit.id}
                  className="rounded-lg border border-slate-200 p-4 space-y-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm font-semibold text-slate-900">
                          {prop?.property_name ?? 'Property'}
                        </p>
                        <VisitStatusBadge status={visit.status} />
                        {needsReview && (
                          <Badge tone="amber">Owner Review Needed (Prior Assignee)</Badge>
                        )}
                      </div>
                      <p className="mt-1 text-xs text-slate-600">
                        Scheduled: {formatIST(visit.scheduled_at)} • Assigned to:{' '}
                        {assignee?.full_name ?? 'Staff member'}
                      </p>
                      {visit.started_at && (
                        <p className="text-[11px] text-slate-500">
                          Started: {formatIST(visit.started_at)}
                          {visit.completed_at ? ` • Completed: ${formatIST(visit.completed_at)}` : ''}
                        </p>
                      )}
                      {visit.outcome && (
                        <p className="mt-1 text-xs font-medium text-emerald-800">
                          Outcome: {humanizeCode(visit.outcome)}
                        </p>
                      )}
                      {visit.notes && <p className="mt-1 text-xs text-slate-600">{visit.notes}</p>}
                    </div>
                  </div>

                  {needsReview && !isMutableVisit && (
                    <p className="border-t border-slate-100 pt-2 text-xs font-medium text-amber-800">
                      Assigned to a prior salesperson — manager review required before changes.
                    </p>
                  )}

                  {isMutableVisit && (
                    <div className="flex flex-wrap items-end gap-2 border-t border-slate-100 pt-3">
                      {['scheduled', 'rescheduled'].includes(visit.status) && (
                        <div className="flex flex-wrap items-start gap-1.5">
                          <IstDateTimePicker
                            idPrefix={`lead-reschedule-${visit.id}`}
                            dateLabel="Reschedule visit date (IST)"
                            timeLabel="Reschedule visit time slot (IST)"
                            compact
                            disabled={!canInitiateOrReschedule}
                            value={rescheduleValue}
                            initialNowMs={serverNowMs}
                            error={rescheduleErrorMap[visit.id]}
                            onChange={(nextVal) => {
                              setRescheduleMap((prev) => ({
                                ...prev,
                                [visit.id]: nextVal,
                              }));
                              setRescheduleErrorMap((prev) => {
                                const copy = { ...prev };
                                delete copy[visit.id];
                                return copy;
                              });
                            }}
                          />
                          <button
                            type="button"
                            disabled={visitBusyId === visit.id || !canInitiateOrReschedule}
                            title={
                              !canInitiateOrReschedule
                                ? 'Rescheduling blocked: check Do Not Contact, lead status, and property availability'
                                : undefined
                            }
                            onClick={() => {
                              const checked = validateSiteVisitRescheduleInput(
                                rescheduleValue,
                                Date.now(),
                              );
                              if (!checked.ok) {
                                setRescheduleErrorMap((prev) => ({
                                  ...prev,
                                  [visit.id]: checked.message,
                                }));
                                setVisitMsg({ tone: 'error', message: checked.message });
                                return;
                              }
                              handleVisitUpdate(visit, {
                                status: 'scheduled',
                                scheduled_at: checked.scheduled_at,
                              });
                            }}
                            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                          >
                            Reschedule
                          </button>
                        </div>
                      )}

                      {visit.status !== 'ongoing' && (
                        <button
                          type="button"
                          disabled={visitBusyId === visit.id || !canInitiateOrReschedule}
                          title={
                            !canInitiateOrReschedule
                              ? 'Starting visit blocked: check Do Not Contact, lead status, and property availability'
                              : undefined
                          }
                          onClick={() => handleVisitUpdate(visit, { status: 'ongoing' })}
                          className="rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-50"
                        >
                          Start Visit
                        </button>
                      )}

                      <div className="flex items-center gap-1.5">
                        <select
                          aria-label="Site visit outcome"
                          value={outcomeValue}
                          onChange={(e) =>
                            setOutcomeMap((prev) => ({ ...prev, [visit.id]: e.target.value }))
                          }
                          className="rounded-lg border border-slate-300 px-2 py-1 text-xs"
                        >
                          {VISIT_OUTCOMES.map((o) => (
                            <option key={o.value} value={o.value}>
                              {o.label}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          disabled={visitBusyId === visit.id}
                          onClick={() =>
                            handleVisitUpdate(visit, {
                              status: 'completed',
                              outcome: outcomeValue,
                            })
                          }
                          className="rounded-lg bg-emerald-700 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800"
                        >
                          Complete
                        </button>
                      </div>

                      <button
                        type="button"
                        disabled={visitBusyId === visit.id}
                        onClick={() => handleVisitUpdate(visit, { status: 'cancelled' })}
                        className="rounded-lg border border-rose-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-50"
                      >
                        Cancel Visit
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
