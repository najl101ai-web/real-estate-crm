'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Clock, AlertTriangle } from 'lucide-react';
import { AVAILABILITY_STATUSES } from '@/lib/constants';
import { formatIST, isAvailabilityStale } from '@/lib/format';
import { AvailabilityBadge } from '@/components/ui/Badge';

export function AvailabilityControl({
  initialStatus,
  initialUpdatedAt,
  initialNowMs,
}: {
  initialStatus: string;
  initialUpdatedAt: string | null;
  initialNowMs?: number;
}) {
  const router = useRouter();
  const [status, setStatus] = useState(initialStatus);
  const [updatedAt, setUpdatedAt] = useState(initialUpdatedAt);
  const [nowMs, setNowMs] = useState<number>(() => initialNowMs ?? Date.now());
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const id = setInterval(() => {
      setNowMs(Date.now());
    }, 60_000);
    return () => clearInterval(id);
  }, []);

  const stale = isAvailabilityStale(updatedAt, nowMs);

  async function handleChange(nextStatus: string) {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch('/api/rpc/availability', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ availability_status: nextStatus }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        message?: string;
        data?: { availability_status?: string; availability_updated_at?: string };
      };
      if (!res.ok || !json.ok) {
        setError(json.message ?? 'Could not update availability');
        return;
      }
      const clientNow = Date.now();
      setNowMs(clientNow);
      setStatus(json.data?.availability_status ?? nextStatus);
      setUpdatedAt(json.data?.availability_updated_at ?? new Date(clientNow).toISOString());
      router.refresh();
    } catch {
      setError('Network error while updating availability');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:gap-3">
      <div className="flex items-center gap-2">
        <label htmlFor="own-availability" className="text-xs font-medium text-slate-600">
          My Availability
        </label>
        <select
          id="own-availability"
          value={status}
          disabled={saving}
          onChange={(e) => handleChange(e.target.value)}
          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-900 shadow-2xs transition focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15 disabled:opacity-60"
        >
          {AVAILABILITY_STATUSES.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
        <AvailabilityBadge status={status} />
      </div>

      <div className="flex items-center gap-2 text-xs text-slate-500">
        <span
          className="inline-flex items-center gap-1 tabular-nums"
          title="Last updated (Asia/Kolkata)"
        >
          <Clock className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
          {updatedAt ? `Updated ${formatIST(updatedAt)}` : 'Not updated yet'}
        </span>
        {stale && (
          <span
            className="inline-flex items-center gap-1 rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800"
            title="Availability status is older than 4 hours; please confirm your current status."
          >
            <AlertTriangle className="h-3 w-3" aria-hidden="true" />
            Stale (&gt;4h)
          </span>
        )}
      </div>

      {error && <p className="text-xs font-medium text-rose-600">{error}</p>}
    </div>
  );
}
