import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import type { SafeStaffMember } from '@/types/database';

export const SAFE_STAFF_COLUMNS =
  'id, full_name, email, phone, specialization, service_areas, is_active, role, availability_status, availability_updated_at, created_at, updated_at';

export interface StaffSessionContext {
  supabase: Awaited<ReturnType<typeof createClient>>;
  userId: string;
  staff: SafeStaffMember;
  serverNowMs: number;
}

/**
 * Resolves the authenticated user via `supabase.auth.getUser()` and maps them
 * to an active `salespersons` row using the user-scoped RLS client.
 * Never trusts browser-supplied role or staff IDs.
 */
export async function getStaffSession(): Promise<
  | { status: 'authenticated'; context: StaffSessionContext }
  | { status: 'unauthenticated' }
  | { status: 'unmapped_or_inactive' }
> {
  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return { status: 'unauthenticated' };
  }

  const { data: staffId, error: rpcError } = await supabase.rpc('crm_staff_id');
  if (rpcError || !staffId) {
    return { status: 'unmapped_or_inactive' };
  }

  const { data: staffRow, error: staffError } = await supabase
    .from('salespersons')
    .select(SAFE_STAFF_COLUMNS)
    .eq('id', staffId)
    .maybeSingle();

  if (staffError || !staffRow || !staffRow.is_active) {
    return { status: 'unmapped_or_inactive' };
  }

  return {
    status: 'authenticated',
    context: {
      supabase,
      userId: user.id,
      staff: staffRow as SafeStaffMember,
      serverNowMs: Date.now(),
    },
  };
}

export async function requireStaffContext(): Promise<StaffSessionContext> {
  const result = await getStaffSession();
  if (result.status === 'unauthenticated') {
    redirect('/login');
  }
  if (result.status === 'unmapped_or_inactive') {
    redirect('/login?error=account_unavailable');
  }
  return result.context;
}

export async function requireManagerContext(): Promise<StaffSessionContext> {
  const context = await requireStaffContext();
  if (context.staff.role !== 'manager') {
    redirect('/?error=manager_required');
  }
  return context;
}
