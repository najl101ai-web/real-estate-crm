'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Ban, Plus, RefreshCw, Search } from 'lucide-react';
import { LEAD_STATUSES, PRIORITY_OPTIONS } from '@/lib/constants';
import { useCrmRuntime } from '@/lib/crm-runtime';
import { hasValidFirstContact, isTerminalLead } from '@/lib/domain';
import { formatBudgetRange, formatIST, humanizeCode } from '@/lib/format';
import type {
  CustomerRow,
  LeadActivityRow,
  LeadAssignmentRow,
  LeadRow,
  SafeStaffMember,
} from '@/types/database';
import { Badge, LeadStatusBadge, PriorityBadge } from '@/components/ui/Badge';
import { AlertBanner, EmptyState } from '@/components/ui/Feedback';
import { LeadIntakeModal } from '@/components/leads/LeadIntakeModal';

export function LeadsWorkspace({
  isManager,
  leads,
  customers,
  assignments,
  activities,
  staff,
  initialOwnerFilter = 'all',
}: {
  isManager: boolean;
  leads: LeadRow[];
  customers: CustomerRow[];
  assignments: LeadAssignmentRow[];
  activities: LeadActivityRow[];
  staff: SafeStaffMember[];
  initialOwnerFilter?: string;
}) {
  const router = useRouter();
  const runtime = useCrmRuntime();
  const [search, setSearch] = useState('');
  const [priorityFilter, setPriorityFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [ownerFilter, setOwnerFilter] = useState(initialOwnerFilter);
  const [locationFilter, setLocationFilter] = useState('all');
  const [intakeOpen, setIntakeOpen] = useState(false);
  const [intakeNotice, setIntakeNotice] = useState<string | null>(null);
  const [pollingSeconds, setPollingSeconds] = useState(0);
  const [refreshing, setRefreshing] = useState(false);

  const customerMap = useMemo(() => new Map(customers.map((c) => [c.id, c])), [customers]);
  const staffMap = useMemo(() => new Map(staff.map((s) => [s.id, s])), [staff]);

  const activeOwnerByLead = useMemo(() => {
    const map = new Map<string, LeadAssignmentRow>();
    for (const a of assignments) {
      if (!a.unassigned_at && !map.has(a.lead_id)) {
        map.set(a.lead_id, a);
      }
    }
    return map;
  }, [assignments]);

  const activitiesByLead = useMemo(() => {
    const map = new Map<string, LeadActivityRow[]>();
    for (const act of activities) {
      const list = map.get(act.lead_id) ?? [];
      list.push(act);
      map.set(act.lead_id, list);
    }
    return map;
  }, [activities]);

  const locations = useMemo(() => {
    const set = new Set<string>();
    for (const l of leads) {
      if (l.preferred_location && l.preferred_location.trim()) {
        set.add(l.preferred_location.trim());
      }
    }
    return [...set].sort((a, b) => a.localeCompare(b));
  }, [leads]);

  useEffect(() => {
    if (pollingSeconds <= 0) return;
    const interval = setInterval(() => {
      router.refresh();
      setPollingSeconds((prev) => Math.max(0, prev - 5));
    }, 5000);
    return () => clearInterval(interval);
  }, [pollingSeconds, router]);

  function handleRefresh() {
    setRefreshing(true);
    if (!runtime.isDemo) {
      router.refresh();
    }
    setTimeout(() => setRefreshing(false), 600);
  }

  const filteredLeads = useMemo(() => {
    const q = search.trim().toLowerCase();
    return leads.filter((lead) => {
      const customer = customerMap.get(lead.customer_id);
      const activeAssign = activeOwnerByLead.get(lead.id);
      const leadPriority = lead.priority ? lead.priority.toLowerCase() : 'unclassified';

      if (priorityFilter !== 'all' && leadPriority !== priorityFilter) return false;
      if (statusFilter !== 'all' && lead.status.toLowerCase() !== statusFilter) return false;
      if (locationFilter !== 'all' && (lead.preferred_location ?? '').trim() !== locationFilter) {
        return false;
      }

      if (isManager && ownerFilter !== 'all') {
        if (ownerFilter === 'unassigned') {
          if (activeAssign) return false;
        } else if (activeAssign?.salesperson_id !== ownerFilter) {
          return false;
        }
      }

      if (q) {
        const hay = [
          customer?.full_name,
          customer?.phone,
          customer?.email,
          lead.preferred_location,
          lead.property_type,
          lead.requirements_notes,
          lead.id,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }

      return true;
    });
  }, [
    leads,
    customerMap,
    activeOwnerByLead,
    priorityFilter,
    statusFilter,
    locationFilter,
    isManager,
    ownerFilter,
    search,
  ]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-slate-900 sm:text-2xl">
            {isManager ? 'Leads Pipeline' : 'My Assigned Leads'}
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Newest leads first. Priority and qualification are set by the intake workflow.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={handleRefresh}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-700 shadow-xs transition-colors hover:bg-slate-50 hover:text-slate-900"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            Refresh{pollingSeconds > 0 ? ` (Polling ${pollingSeconds}s)` : ''}
          </button>

          {isManager && (
            <button
              type="button"
              onClick={() => setIntakeOpen(true)}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-blue-700"
            >
              <Plus className="h-4 w-4" />
              New Lead Intake
            </button>
          )}
        </div>
      </div>

      {intakeNotice && (
        <AlertBanner
          tone="info"
          title={
            runtime.isDemo
              ? 'Synthetic lead added to browser-local demo state'
              : 'Lead submitted to n8n intake workflow (not yet directly saved)'
          }
          message={
            runtime.isDemo
              ? intakeNotice
              : `${intakeNotice} Use Refresh to verify once workflow execution completes.`
          }
        />
      )}

      {/* Search & Filters */}
      <div className="grid gap-3 rounded-xl border border-slate-200/80 bg-white p-4 shadow-xs sm:grid-cols-2 lg:grid-cols-5">
        <div className="relative sm:col-span-2 lg:col-span-1">
          <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
          <input
            type="search"
            aria-label="Search leads"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name, phone, notes..."
            className="h-9 w-full rounded-lg border border-slate-200 bg-white py-2 pr-3 pl-9 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15"
          />
        </div>

        <select
          aria-label="Filter by priority"
          value={priorityFilter}
          onChange={(e) => setPriorityFilter(e.target.value)}
          className="h-9 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15"
        >
          <option value="all">All Priorities</option>
          {PRIORITY_OPTIONS.map((p) => (
            <option key={p.value} value={p.value}>
              {p.label}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by status"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="h-9 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15"
        >
          <option value="all">All Statuses</option>
          {LEAD_STATUSES.map((s) => (
            <option key={s.value} value={s.value}>
              {s.label}
            </option>
          ))}
        </select>

        {isManager && (
          <select
            aria-label="Filter by owner"
            value={ownerFilter}
            onChange={(e) => setOwnerFilter(e.target.value)}
            className="h-9 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15"
          >
            <option value="all">All Owners</option>
            <option value="unassigned">Unassigned Only</option>
            {staff
              .filter((s) => s.is_active)
              .map((s) => (
                <option key={s.id} value={s.id}>
                  {s.full_name} ({s.role})
                </option>
              ))}
          </select>
        )}

        <select
          aria-label="Filter by location"
          value={locationFilter}
          onChange={(e) => setLocationFilter(e.target.value)}
          className="h-9 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15"
        >
          <option value="all">All Locations</option>
          {locations.map((loc) => (
            <option key={loc} value={loc}>
              {loc}
            </option>
          ))}
        </select>
      </div>

      {/* Results Table / Cards */}
      {filteredLeads.length === 0 ? (
        <EmptyState
          title="No matching leads found"
          description="Try clearing search filters or submitting a new lead via the intake workflow."
        />
      ) : (
        <div className="overflow-hidden rounded-xl border border-slate-200/80 bg-white shadow-xs">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
              <thead className="bg-slate-50/80 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-4 py-3">Customer &amp; Enquiry</th>
                  <th className="px-4 py-3">Requirements &amp; Budget</th>
                  <th className="px-4 py-3">Priority &amp; Status</th>
                  <th className="px-4 py-3">Owner</th>
                  <th className="px-4 py-3">Created (IST)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredLeads.map((lead) => {
                  const customer = customerMap.get(lead.customer_id);
                  const activeAssign = activeOwnerByLead.get(lead.id);
                  const owner = activeAssign ? staffMap.get(activeAssign.salesperson_id) : null;
                  const leadActs = activitiesByLead.get(lead.id) ?? [];
                  const pendingContact =
                    !lead.do_not_contact && !isTerminalLead(lead) && !hasValidFirstContact(leadActs);

                  return (
                    <tr key={lead.id} className="hover:bg-slate-50/80">
                      <td className="px-4 py-3.5 align-top">
                        <Link
                          href={runtime.href(`/leads/${lead.id}`)}
                          className="font-semibold text-blue-700 hover:text-blue-800 hover:underline"
                        >
                          {customer?.full_name ?? 'Customer'}
                        </Link>
                        <p className="text-xs text-slate-500">{customer?.phone ?? '—'}</p>
                        <div className="mt-1 flex flex-wrap gap-1.5">
                          {lead.do_not_contact && (
                            <Badge tone="rose">
                              <Ban className="h-3 w-3" /> Do Not Contact
                            </Badge>
                          )}
                          {pendingContact && <Badge tone="amber">Pending First Contact</Badge>}
                        </div>
                      </td>

                      <td className="px-4 py-3.5 align-top text-xs text-slate-700">
                        <p className="font-medium text-slate-900">
                          {lead.property_type ?? 'Unspecified type'} •{' '}
                          {lead.preferred_location ?? 'Unspecified location'}
                        </p>
                        <p className="mt-0.5 text-slate-600">
                          Budget: {formatBudgetRange(lead.budget_min, lead.budget_max)}
                        </p>
                        <p className="mt-0.5 text-slate-500">
                          Timeline: {humanizeCode(lead.purchase_timeline, 'Not specified')}
                        </p>
                      </td>

                      <td className="px-4 py-3.5 align-top">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <PriorityBadge priority={lead.priority} />
                          {lead.priority_score !== null && (
                            <span className="text-xs font-medium text-slate-600">
                              Score: {lead.priority_score}
                            </span>
                          )}
                        </div>
                        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                          <LeadStatusBadge status={lead.status} />
                          <Badge tone={lead.qualification_status === 'qualified' ? 'emerald' : 'slate'}>
                            {humanizeCode(lead.qualification_status, 'Pending')}
                          </Badge>
                        </div>
                      </td>

                      <td className="px-4 py-3.5 align-top text-xs">
                        {activeAssign ? (
                          <span className="font-medium text-slate-800">
                            {owner ? owner.full_name : 'Assigned'}
                          </span>
                        ) : (
                          <Badge tone="amber">Unassigned</Badge>
                        )}
                      </td>

                      <td className="px-4 py-3.5 align-top text-xs text-slate-500 whitespace-nowrap">
                        {formatIST(lead.created_at)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {isManager && (
        <LeadIntakeModal
          open={intakeOpen}
          onClose={() => setIntakeOpen(false)}
          onSubmitted={(msg) => {
            setIntakeNotice(msg);
            if (!runtime.isDemo) {
              setPollingSeconds(30);
              router.refresh();
            }
          }}
        />
      )}
    </div>
  );
}
