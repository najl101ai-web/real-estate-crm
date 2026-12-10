import React from 'react';
import Link from 'next/link';
import { requireManagerContext } from '@/lib/auth';
import { formatIST, humanizeCode } from '@/lib/format';
import type { NotificationFailureRow } from '@/types/database';
import { Badge } from '@/components/ui/Badge';
import { EmptyState } from '@/components/ui/Feedback';
import { PageHeader } from '@/components/ui/PageHeader';
import { ui } from '@/components/ui/Styles';

export const dynamic = 'force-dynamic';

export default async function NotificationFailuresPage() {
  const { supabase } = await requireManagerContext();

  const { data, error } = await supabase
    .from('notification_failures')
    .select('*')
    .order('failed_at', { ascending: false });

  if (error) throw new Error(error.message);

  const failures = (data ?? []) as NotificationFailureRow[];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Notification Failures"
        description="Read-only log of Telegram and Gmail delivery errors recorded by n8n workflows."
      />

      {failures.length === 0 ? (
        <EmptyState
          title="No notification failures recorded"
          description="Telegram and Gmail delivery errors logged by n8n will appear here for manager review."
        />
      ) : (
        <div className={ui.tableWrap}>
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
              <thead className={ui.tableHead}>
                <tr>
                  <th className="px-4 py-3">Channel</th>
                  <th className="px-4 py-3">Error Message</th>
                  <th className="px-4 py-3">Lead</th>
                  <th className="px-4 py-3">Failed At (IST)</th>
                  <th className="px-4 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {failures.map((item) => (
                  <tr key={item.id} className={ui.tableRow}>
                    <td className="px-4 py-3 font-semibold text-slate-900">
                      <Badge tone="navy">{humanizeCode(item.channel)}</Badge>
                    </td>
                    <td className="px-4 py-3 text-slate-700">{item.error_message}</td>
                    <td className="px-4 py-3">
                      {item.lead_id ? (
                        <Link
                          href={`/leads/${item.lead_id}`}
                          className="font-medium text-blue-700 hover:text-blue-800 hover:underline"
                        >
                          View Lead
                        </Link>
                      ) : (
                        <span className="text-slate-400">System-wide</span>
                      )}
                    </td>
                    <td className="px-4 py-3 tabular-nums text-slate-500 whitespace-nowrap">
                      {formatIST(item.failed_at)}
                    </td>
                    <td className="px-4 py-3">
                      {item.resolved_at ? (
                        <Badge tone="emerald" dot>
                          Resolved ({formatIST(item.resolved_at)})
                        </Badge>
                      ) : (
                        <Badge tone="rose" dot>
                          Unresolved
                        </Badge>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
