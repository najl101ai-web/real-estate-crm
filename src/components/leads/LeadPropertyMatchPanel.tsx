'use client';

import React, { useMemo, useState } from 'react';
import { Building2, MapPin } from 'lucide-react';
import { matchPropertiesForLead } from '@/lib/domain';
import { formatINR } from '@/lib/format';
import type { LeadRow, PropertyRow } from '@/types/database';
import { PropertyStatusBadge } from '@/components/ui/Badge';
import { EmptyState } from '@/components/ui/Feedback';

export function LeadPropertyMatchPanel({
  lead,
  properties,
  canScheduleVisit,
  onSelectProperty,
}: {
  lead: LeadRow;
  properties: PropertyRow[];
  canScheduleVisit: boolean;
  onSelectProperty?: (propertyId: string) => void;
}) {
  const [ignoreType, setIgnoreType] = useState(false);
  const [ignoreLocation, setIgnoreLocation] = useState(false);
  const [ignoreBudget, setIgnoreBudget] = useState(false);

  const { matches, appliedFilters } = useMemo(
    () =>
      matchPropertiesForLead(properties, lead, {
        ignoreType,
        ignoreLocation,
        ignoreBudget,
      }),
    [properties, lead, ignoreType, ignoreLocation, ignoreBudget],
  );

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Building2 className="h-4 w-4 text-blue-600" />
          <h2 className="text-base font-semibold text-slate-900">
            Matching Available Properties ({matches.length})
          </h2>
        </div>
        <span className="text-[11px] text-slate-500">
          Live inventory check required before confirming availability
        </span>
      </div>

      {/* Filter explanation & manual widening controls */}
      <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-2.5">
        <p className="text-xs text-slate-700">
          <span className="font-semibold">Active filters:</span> {appliedFilters.join(' • ')}
        </p>
        <div className="flex flex-wrap gap-4 text-xs text-slate-700">
          <label className="inline-flex items-center gap-1.5">
            <input
              type="checkbox"
              checked={ignoreType}
              onChange={(e) => setIgnoreType(e.target.checked)}
              className="rounded border-slate-300"
            />
            Widen property type
          </label>
          <label className="inline-flex items-center gap-1.5">
            <input
              type="checkbox"
              checked={ignoreLocation}
              onChange={(e) => setIgnoreLocation(e.target.checked)}
              className="rounded border-slate-300"
            />
            Widen location
          </label>
          <label className="inline-flex items-center gap-1.5">
            <input
              type="checkbox"
              checked={ignoreBudget}
              onChange={(e) => setIgnoreBudget(e.target.checked)}
              className="rounded border-slate-300"
            />
            Widen budget bounds
          </label>
        </div>
      </div>

      {matches.length === 0 ? (
        <EmptyState
          title="No available properties match current criteria"
          description="Use the widening toggles above to review alternative available listings."
        />
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {matches.map((prop) => (
            <div
              key={prop.id}
              className="flex flex-col justify-between rounded-lg border border-slate-200 p-3.5"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <p className="text-sm font-semibold text-slate-900">{prop.property_name}</p>
                  <PropertyStatusBadge status={prop.availability_status} />
                </div>
                <p className="mt-1 text-xs text-slate-600">
                  {prop.property_type}
                  {prop.bedrooms !== null ? ` • ${prop.bedrooms} BHK` : ''} • {prop.location}
                </p>
                <p className="mt-1.5 text-sm font-semibold tabular-nums text-slate-900">{formatINR(prop.price)}</p>
                {prop.description && (
                  <p className="mt-1 line-clamp-2 text-xs text-slate-500">{prop.description}</p>
                )}
              </div>

              {canScheduleVisit && onSelectProperty && (
                <button
                  type="button"
                  onClick={() => onSelectProperty(prop.id)}
                  className="mt-3 inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                >
                  <MapPin className="h-3.5 w-3.5" />
                  Select for Site Visit
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
