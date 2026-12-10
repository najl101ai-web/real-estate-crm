import React from 'react';
import { requireManagerContext, SAFE_STAFF_COLUMNS } from '@/lib/auth';
import type {
  LeadActivityRow,
  LeadAssignmentRow,
  SafeStaffMember,
  SiteVisitRow,
  StaffActivityRow,
} from '@/types/database';
import { TeamClient } from '@/components/team/TeamClient';

export const dynamic = 'force-dynamic';

export default async function TeamPage() {
  const { supabase } = await requireManagerContext();

  const [staffRes, assignmentsRes, leadActsRes, staffActsRes, visitsRes] = await Promise.all([
    supabase.from('salespersons').select(SAFE_STAFF_COLUMNS).order('full_name', { ascending: true }),
    supabase.from('lead_assignments').select('*'),
    supabase.from('lead_activities').select('*'),
    supabase.from('staff_activities').select('*'),
    supabase.from('site_visits').select('*'),
  ]);

  if (staffRes.error) throw new Error(staffRes.error.message);
  if (assignmentsRes.error) throw new Error(assignmentsRes.error.message);
  if (leadActsRes.error) throw new Error(leadActsRes.error.message);
  if (staffActsRes.error) throw new Error(staffActsRes.error.message);
  if (visitsRes.error) throw new Error(visitsRes.error.message);

  return (
    <TeamClient
      staff={(staffRes.data ?? []) as SafeStaffMember[]}
      assignments={(assignmentsRes.data ?? []) as LeadAssignmentRow[]}
      leadActivities={(leadActsRes.data ?? []) as LeadActivityRow[]}
      staffActivities={(staffActsRes.data ?? []) as StaffActivityRow[]}
      siteVisits={(visitsRes.data ?? []) as SiteVisitRow[]}
    />
  );
}
