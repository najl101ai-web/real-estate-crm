'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { Search } from 'lucide-react';
import { useCrmRuntime } from '@/lib/crm-runtime';
import { formatIST } from '@/lib/format';
import type { CustomerRow, LeadRow } from '@/types/database';
import { LeadStatusBadge, PriorityBadge } from '@/components/ui/Badge';
import { EmptyState } from '@/components/ui/Feedback';
import { PageHeader } from '@/components/ui/PageHeader';
import { ui } from '@/components/ui/Styles';

export function CustomersClient({
  customers,
  leads,
}: {
  customers: CustomerRow[];
  leads: LeadRow[];
}) {
  const runtime = useCrmRuntime();
  const [search, setSearch] = useState('');

  const leadsByCustomer = useMemo(() => {
    const map = new Map<string, LeadRow[]>();
    for (const l of leads) {
      const list = map.get(l.customer_id) ?? [];
      list.push(l);
      map.set(l.customer_id, list);
    }
    return map;
  }, [leads]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return customers;
    return customers.filter((c) =>
      [c.full_name, c.phone, c.email].filter(Boolean).join(' ').toLowerCase().includes(q),
    );
  }, [customers, search]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Customers"
        description="Manager directory of customer records and their linked leads."
        actions={
          <div className="relative w-full sm:w-72">
            <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
            <input
              type="search"
              aria-label="Search customers"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, phone, email..."
              className={`${ui.input} pl-9`}
            />
          </div>
        }
      />

      {filtered.length === 0 ? (
        <EmptyState
          title="No matching customers"
          description="Customers are created automatically when leads enter via n8n."
        />
      ) : (
        <div className={ui.tableWrap}>
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
              <thead className={ui.tableHead}>
                <tr>
                  <th className="px-4 py-3">Customer</th>
                  <th className="px-4 py-3">Contact</th>
                  <th className="px-4 py-3">Linked Leads</th>
                  <th className="px-4 py-3">Created (IST)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {filtered.map((customer) => {
                  const customerLeads = leadsByCustomer.get(customer.id) ?? [];
                  return (
                    <tr key={customer.id} className={ui.tableRow}>
                      <td className="px-4 py-3.5 align-top font-semibold text-slate-900">
                        {customer.full_name}
                      </td>
                      <td className="px-4 py-3.5 align-top tabular-nums text-slate-700">
                        <p>{customer.phone}</p>
                        <p className="text-slate-500">{customer.email ?? '—'}</p>
                      </td>
                      <td className="px-4 py-3.5 align-top">
                        {customerLeads.length === 0 ? (
                          <span className="text-slate-400">No leads</span>
                        ) : (
                          <div className="flex flex-col gap-1.5">
                            {customerLeads.map((l) => (
                              <Link
                                key={l.id}
                                href={runtime.href(`/leads/${l.id}`)}
                                className="inline-flex flex-wrap items-center gap-1.5 text-blue-700 hover:text-blue-800 hover:underline"
                              >
                                <span className="font-medium">
                                  {l.property_type ?? 'Enquiry'} ({l.preferred_location ?? 'Any'})
                                </span>
                                <PriorityBadge priority={l.priority} />
                                <LeadStatusBadge status={l.status} />
                              </Link>
                            ))}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3.5 align-top tabular-nums text-slate-500 whitespace-nowrap">
                        {formatIST(customer.created_at)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
