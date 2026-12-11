'use client';

import React, { useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { VISIT_OUTCOMES, VISIT_STATUSES } from '@/lib/constants';
import { performCrmMutation, useCrmRuntime } from '@/lib/crm-runtime';
import { canActorMutateSiteVisit, canScheduleOutreach, isVisitNeedingReview } from '@/lib/domain';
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
  CustomerRow,
  LeadAssignmentRow,
  LeadRow,
  PropertyRow,
  SafeStaffMember,
  SiteVisitRow,
} from '@/types/database';
import { Badge, VisitStatusBadge } from '@/components/ui/Badge';
import { AlertBanner, EmptyState } from '@/components/ui/Feedback';

export function VisitsClient({
  isManager,
  currentStaffId,
  visits,
  leads,
  customers,
  assignments,
  properties,
  staff,
  serverNowMs,
}: {
  isManager: boolean;
  currentStaffId: string;
  visits: SiteVisitRow[];
  leads: LeadRow[];
  customers: CustomerRow[];
  assignments: LeadAssignmentRow[];
  properties: PropertyRow[];
  staff: SafeStaffMember[];
  serverNowMs?: number;
}) {
  const router = useRouter();
  const runtime = useCrmRuntime();
  const [statusFilter, setStatusFilter] = useState('active');
  const [leadId, setLeadId] = useState('');
  const [propertyId, setPropertyId] = useState('');
  const [scheduledLocal, setScheduledLocal] = useState('');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);
  const [fieldErrors, setFieldErrors] = useState<SiteVisitFormFieldErrors>({});
  const [feedback, setFeedback] = useState<{ tone: 'success' | 'error'; message: string } | null>(
    null,
  );
  const [rescheduleMap, setRescheduleMap] = useState<Record<string, string>>({});
  const [rescheduleErrorMap, setRescheduleErrorMap] = useState<Record<string, string>>({});
  const [outcomeMap, setOutcomeMap] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);

  const leadMap = useMemo(() => new Map(leads.map((l) => [l.id, l])), [leads]);
  const customerMap = useMemo(() => new Map(customers.map((c) => [c.id, c])), [customers]);
  const propertyMap = useMemo(() => new Map(properties.map((p) => [p.id, p])), [properties]);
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

  const schedulableLeads = useMemo(
    () =>
      leads.filter(
        (l) =>
          canScheduleOutreach(l) &&
          (isManager || activeOwnerByLead.get(l.id) === currentStaffId),
      ),
    [leads, isManager, activeOwnerByLead, currentStaffId],
  );

  const availableProperties = useMemo(
    () => properties.filter((p) => p.availability_status === 'available'),
    [properties],
  );

  const availablePropertyIds = useMemo(
    () => new Set(availableProperties.map((p) => p.id)),
    [availableProperties],
  );
  const isSelectedPropertyAvailable = Boolean(
    propertyId && availablePropertyIds.has(propertyId),
  );
  const stalePropertySelected = Boolean(propertyId && !isSelectedPropertyAvailable);
  const effectivePropertyId = isSelectedPropertyAvailable ? propertyId : '';
  const effectiveLeadId = schedulableLeads.some((l) => l.id === leadId) ? leadId : '';

  const filteredVisits = useMemo(() => {
    return visits.filter((v) => {
      if (statusFilter === 'active') {
        return ['scheduled', 'ongoing', 'rescheduled'].includes(v.status);
      }
      if (statusFilter === 'review') {
        return isVisitNeedingReview(v, activeOwnerByLead.get(v.lead_id));
      }
      if (statusFilter !== 'all') {
        return v.status === statusFilter;
      }
      return true;
    });
  }, [visits, statusFilter, activeOwnerByLead]);

  async function handleSchedule(e: React.FormEvent) {
    e.preventDefault();
    if (submittingRef.current) return;

    setFeedback(null);

    if (stalePropertySelected) {
      setPropertyId('');
    }

    const validation = validateSiteVisitScheduleInput({
      leadId: effectiveLeadId,
      propertyId: effectivePropertyId,
      availablePropertyIds,
      scheduledLocal,
      notes,
      requireLeadSelection: true,
      stalePropertySelected,
      nowMs: Date.now(),
    });

    if (!validation.ok) {
      setFieldErrors(validation.errors);
      setFeedback({ tone: 'error', message: validation.summary });
      return;
    }

    setFieldErrors({});
    submittingRef.current = true;
    setSubmitting(true);

    try {
      const ownerId = activeOwnerByLead.get(effectiveLeadId);
      const body = {
        ...validation.payload,
        salesperson_id: isManager ? (ownerId ?? currentStaffId) : currentStaffId,
      };
      const result = runtime.isDemo
        ? await performCrmMutation(runtime, '/api/rpc/site-visits', 'POST', body)
        : await submitSiteVisitSchedule(body);

      if (!result.ok) {
        setFeedback({ tone: 'error', message: result.message ?? 'Could not schedule site visit.' });
        return;
      }

      setLeadId('');
      setPropertyId('');
      setScheduledLocal('');
      setNotes('');
      setFieldErrors({});
      setFeedback({ tone: 'success', message: result.message ?? 'Site visit scheduled.' });
      if (!runtime.isDemo) {
        router.refresh();
      }
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  }

  async function handleUpdate(
    visit: SiteVisitRow,
    payload: { status?: string; scheduled_at?: string; outcome?: string },
  ) {
    setBusyId(visit.id);
    setFeedback(null);
    try {
      const result = await performCrmMutation(runtime, '/api/rpc/site-visits', 'PATCH', {
        visit_id: visit.id,
        ...payload,
      });
      if (!result.ok) {
        setFeedback({ tone: 'error', message: result.message ?? 'Could not update site visit.' });
        return;
      }
      setFeedback({ tone: 'success', message: 'Site visit updated.' });
      if (!runtime.isDemo) {
        router.refresh();
      }
    } catch {
      setFeedback({ tone: 'error', message: 'Network error updating site visit.' });
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Site Visits</h1>
          <p className="mt-1 text-sm text-slate-600">
            Schedule and track property visits. Reassigned leads surface visits for review rather
            than transferring silently.
          </p>
        </div>

        <select
          aria-label="Filter site visits"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium"
        >
          <option value="active">Scheduled &amp; Ongoing</option>
          <option value="review">Needs Owner Review</option>
          <option value="all">All Visits</option>
          {VISIT_STATUSES.map((s) => (
            <option key={s.value} value={s.value}>
              {s.label}
            </option>
          ))}
        </select>
      </div>

      {feedback && <AlertBanner tone={feedback.tone} message={feedback.message} />}

      {/* Schedule Visit Form */}
      {schedulableLeads.length > 0 && availableProperties.length > 0 && (
        <form
          onSubmit={handleSchedule}
          noValidate
          className="rounded-xl border border-slate-200 bg-white p-5 space-y-3"
        >
          <h2 className="text-sm font-bold text-slate-900">Schedule New Site Visit</h2>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <select
                aria-required="true"
                aria-invalid={Boolean(fieldErrors.leadId)}
                aria-label="Select lead"
                value={effectiveLeadId}
                onChange={(e) => {
                  setLeadId(e.target.value);
                  setFieldErrors((prev) => ({ ...prev, leadId: undefined }));
                }}
                className={`w-full rounded-lg border px-3 py-2 text-xs ${
                  fieldErrors.leadId ? 'border-rose-400' : 'border-slate-300'
                }`}
              >
                <option value="">Select active lead...</option>
                {schedulableLeads.map((l) => {
                  const c = customerMap.get(l.customer_id);
                  return (
                    <option key={l.id} value={l.id}>
                      {c?.full_name ?? 'Customer'} ({l.preferred_location ?? 'Any'})
                    </option>
                  );
                })}
              </select>
              {fieldErrors.leadId && (
                <p role="alert" className="mt-1 text-[11px] font-medium text-rose-700">
                  {fieldErrors.leadId}
                </p>
              )}
            </div>

            <div>
              <select
                aria-required="true"
                aria-invalid={Boolean(fieldErrors.propertyId || stalePropertySelected)}
                aria-label="Select available property"
                value={effectivePropertyId}
                onChange={(e) => {
                  setPropertyId(e.target.value);
                  setFieldErrors((prev) => ({ ...prev, propertyId: undefined }));
                }}
                className={`w-full rounded-lg border px-3 py-2 text-xs ${
                  fieldErrors.propertyId || stalePropertySelected
                    ? 'border-rose-400'
                    : 'border-slate-300'
                }`}
              >
                <option value="">Select available property...</option>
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

            <div className="sm:col-span-2 lg:col-span-2">
              <IstDateTimePicker
                idPrefix="visits-page-schedule"
                dateLabel="Visit Date (IST) *"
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

            <div className="sm:col-span-2 lg:col-span-4">
              <input
                type="text"
                aria-invalid={Boolean(fieldErrors.notes)}
                aria-label="Visit notes"
                value={notes}
                onChange={(e) => {
                  setNotes(e.target.value);
                  setFieldErrors((prev) => ({ ...prev, notes: undefined }));
                }}
                placeholder="Optional notes..."
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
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
            disabled={submitting}
            className="inline-flex h-9 items-center justify-center rounded-lg bg-blue-600 px-4 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {submitting ? 'Scheduling...' : 'Schedule Site Visit'}
          </button>
        </form>
      )}

      {filteredVisits.length === 0 ? (
        <EmptyState
          title="No site visits match this filter"
          description="Schedule a visit above or from an individual lead detail page."
        />
      ) : (
        <div className="space-y-3">
          {filteredVisits.map((visit) => {
            const lead = leadMap.get(visit.lead_id);
            const customer = lead ? customerMap.get(lead.customer_id) : undefined;
            const prop = propertyMap.get(visit.property_id);
            const currentOwnerId = activeOwnerByLead.get(visit.lead_id);
            const isMutable = canActorMutateSiteVisit(
              visit,
              currentOwnerId,
              currentStaffId,
              isManager,
            );
            const canInitiateOrReschedule =
              Boolean(lead && canScheduleOutreach(lead)) &&
              prop?.availability_status === 'available';
            const needsReview = isVisitNeedingReview(visit, currentOwnerId);
            const rescheduleValue =
              rescheduleMap[visit.id] ?? toDatetimeLocalIST(visit.scheduled_at);
            const outcomeValue = outcomeMap[visit.id] ?? visit.outcome ?? 'interested';
            const assignee = staffMap.get(visit.salesperson_id);

            return (
              <div
                key={visit.id}
                className="rounded-xl border border-slate-200 bg-white p-4 space-y-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        href={runtime.href(`/leads/${visit.lead_id}`)}
                        className="text-sm font-semibold text-blue-700 hover:text-blue-800 hover:underline"
                      >
                        {customer?.full_name ?? 'Lead'}
                      </Link>
                      <span className="text-xs text-slate-400">•</span>
                      <span className="text-sm font-semibold text-slate-800">
                        {prop?.property_name ?? 'Property'}
                      </span>
                      <VisitStatusBadge status={visit.status} />
                      {needsReview && <Badge tone="amber">Owner Review Needed</Badge>}
                    </div>
                    <p className="mt-1 text-xs text-slate-600">
                      Scheduled (IST): {formatIST(visit.scheduled_at)} • Visit Staff:{' '}
                      {assignee?.full_name ?? 'Staff member'}
                    </p>
                    {visit.outcome && (
                      <p className="mt-1 text-xs font-medium text-emerald-800">
                        Outcome: {humanizeCode(visit.outcome)}
                      </p>
                    )}
                    {visit.notes && <p className="mt-1 text-xs text-slate-500">{visit.notes}</p>}
                  </div>
                </div>

                {needsReview && !isMutable && (
                  <p className="border-t border-slate-100 pt-2 text-xs font-medium text-amber-800">
                    Assigned to another salesperson — manager review required before changes.
                  </p>
                )}

                {isMutable && (
                  <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
                    {['scheduled', 'rescheduled'].includes(visit.status) && (
                      <div className="flex flex-wrap items-start gap-1.5">
                        <IstDateTimePicker
                          idPrefix={`visits-reschedule-${visit.id}`}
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
                          disabled={busyId === visit.id || !canInitiateOrReschedule}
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
                              setFeedback({ tone: 'error', message: checked.message });
                              return;
                            }
                            handleUpdate(visit, {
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
                        disabled={busyId === visit.id || !canInitiateOrReschedule}
                        title={
                          !canInitiateOrReschedule
                            ? 'Starting visit blocked: check Do Not Contact, lead status, and property availability'
                            : undefined
                        }
                        onClick={() => handleUpdate(visit, { status: 'ongoing' })}
                        className="rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-50"
                      >
                        Start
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
                        disabled={busyId === visit.id}
                        onClick={() =>
                          handleUpdate(visit, { status: 'completed', outcome: outcomeValue })
                        }
                        className="rounded-lg bg-emerald-700 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800"
                      >
                        Complete
                      </button>
                    </div>

                    <button
                      type="button"
                      disabled={busyId === visit.id}
                      onClick={() => handleUpdate(visit, { status: 'cancelled' })}
                      className="rounded-lg border border-rose-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-50"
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
