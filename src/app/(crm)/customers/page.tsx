import React from 'react';
import { requireManagerContext } from '@/lib/auth';
import type { CustomerRow, LeadRow } from '@/types/database';
import { CustomersClient } from '@/components/customers/CustomersClient';

export const dynamic = 'force-dynamic';

export default async function CustomersPage() {
  const { supabase } = await requireManagerContext();

  const [customersRes, leadsRes] = await Promise.all([
    supabase.from('customers').select('*').order('created_at', { ascending: false }),
    supabase.from('leads').select('*').order('created_at', { ascending: false }),
  ]);

  if (customersRes.error) throw new Error(customersRes.error.message);
  if (leadsRes.error) throw new Error(leadsRes.error.message);

  return (
    <CustomersClient
      customers={(customersRes.data ?? []) as CustomerRow[]}
      leads={(leadsRes.data ?? []) as LeadRow[]}
    />
  );
}
