import React from 'react';
import { requireManagerContext } from '@/lib/auth';
import type { NotificationFailureRow } from '@/types/database';
import { NotificationFailuresView } from '@/components/notifications/NotificationFailuresView';

export const dynamic = 'force-dynamic';

export default async function NotificationFailuresPage() {
  const { supabase } = await requireManagerContext();

  const { data, error } = await supabase
    .from('notification_failures')
    .select('*')
    .order('failed_at', { ascending: false });

  if (error) throw new Error(error.message);

  const failures = (data ?? []) as NotificationFailureRow[];

  return <NotificationFailuresView failures={failures} />;
}
