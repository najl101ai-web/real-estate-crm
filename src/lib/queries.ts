import type { SupabaseClient } from '@supabase/supabase-js';
import { SAFE_STAFF_COLUMNS } from '@/lib/auth';
import type {
  CustomerRow,
  LeadActivityRow,
  LeadAssignmentRow,
  LeadRow,
  NotificationFailureRow,
  PropertyRow,
  SafeStaffMember,
  SiteVisitRow,
  StaffActivityRow,
} from '@/types/database';

export async function fetchScopedLeadsBundle(supabase: SupabaseClient) {
  const [leadsRes, customersRes, assignmentsRes, activitiesRes, staffRes] = await Promise.all([
    supabase.from('leads').select('*').order('created_at', { ascending: false }),
    supabase.from('customers').select('*'),
    supabase.from('lead_assignments').select('*').order('assigned_at', { ascending: false }),
    supabase.from('lead_activities').select('*').order('created_at', { ascending: false }),
    supabase.from('salespersons').select(SAFE_STAFF_COLUMNS).order('full_name', { ascending: true }),
  ]);

  if (leadsRes.error) throw new Error(leadsRes.error.message);
  if (customersRes.error) throw new Error(customersRes.error.message);
  if (assignmentsRes.error) throw new Error(assignmentsRes.error.message);
  if (activitiesRes.error) throw new Error(activitiesRes.error.message);
  if (staffRes.error) throw new Error(staffRes.error.message);

  return {
    leads: (leadsRes.data ?? []) as LeadRow[],
    customers: (customersRes.data ?? []) as CustomerRow[],
    assignments: (assignmentsRes.data ?? []) as LeadAssignmentRow[],
    activities: (activitiesRes.data ?? []) as LeadActivityRow[],
    staff: (staffRes.data ?? []) as SafeStaffMember[],
    serverNowMs: Date.now(),
  };
}

export async function fetchOverviewBundle(supabase: SupabaseClient, isManager: boolean) {
  const [base, visitsRes, staffActivitiesRes, failuresRes] = await Promise.all([
    fetchScopedLeadsBundle(supabase),
    supabase.from('site_visits').select('*').order('scheduled_at', { ascending: true }),
    supabase.from('staff_activities').select('*').order('started_at', { ascending: false }),
    isManager
      ? supabase
          .from('notification_failures')
          .select('*')
          .is('resolved_at', null)
          .order('failed_at', { ascending: false })
      : Promise.resolve({ data: [], error: null }),
  ]);

  if (visitsRes.error) throw new Error(visitsRes.error.message);
  if (staffActivitiesRes.error) throw new Error(staffActivitiesRes.error.message);
  if (failuresRes.error) throw new Error(failuresRes.error.message);

  return {
    ...base,
    visits: (visitsRes.data ?? []) as SiteVisitRow[],
    staffActivities: (staffActivitiesRes.data ?? []) as StaffActivityRow[],
    unresolvedFailures: (failuresRes.data ?? []) as NotificationFailureRow[],
    serverNowMs: Date.now(),
  };
}

export async function fetchProperties(supabase: SupabaseClient) {
  const { data, error } = await supabase
    .from('properties')
    .select('*')
    .order('created_at', { ascending: false });

  if (error) throw new Error(error.message);
  return (data ?? []) as PropertyRow[];
}

export async function fetchLeadDetailBundle(supabase: SupabaseClient, leadId: string) {
  const { data: leadData, error: leadErr } = await supabase
    .from('leads')
    .select('*')
    .eq('id', leadId)
    .maybeSingle();

  if (leadErr || !leadData) {
    return null;
  }

  const lead = leadData as LeadRow;

  const [customerRes, assignmentsRes, activitiesRes, visitsRes, propertiesRes, staffRes] =
    await Promise.all([
      supabase.from('customers').select('*').eq('id', lead.customer_id).maybeSingle(),
      supabase
        .from('lead_assignments')
        .select('*')
        .eq('lead_id', lead.id)
        .order('assigned_at', { ascending: false }),
      supabase
        .from('lead_activities')
        .select('*')
        .eq('lead_id', lead.id)
        .order('created_at', { ascending: false }),
      supabase
        .from('site_visits')
        .select('*')
        .eq('lead_id', lead.id)
        .order('scheduled_at', { ascending: true }),
      supabase.from('properties').select('*').order('created_at', { ascending: false }),
      supabase.from('salespersons').select(SAFE_STAFF_COLUMNS).order('full_name', { ascending: true }),
    ]);

  const timelineErrors = [activitiesRes.error?.message, visitsRes.error?.message].filter(
    Boolean,
  );

  return {
    lead,
    customer: (customerRes.data ?? null) as CustomerRow | null,
    assignments: (assignmentsRes.data ?? []) as LeadAssignmentRow[],
    activities: (activitiesRes.data ?? []) as LeadActivityRow[],
    visits: (visitsRes.data ?? []) as SiteVisitRow[],
    properties: (propertiesRes.data ?? []) as PropertyRow[],
    staff: (staffRes.data ?? []) as SafeStaffMember[],
    timelineLoadError: timelineErrors.length > 0 ? timelineErrors.join(' ') : null,
    serverNowMs: Date.now(),
  };
}
