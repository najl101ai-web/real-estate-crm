import { TERMINAL_LEAD_STATUSES } from '@/lib/constants';
import { toISTDateString } from '@/lib/format';
import type {
  LeadActivityRow,
  LeadRow,
  PropertyRow,
  SafeStaffMember,
  SiteVisitRow,
  StaffActivityRow,
} from '@/types/database';

const VALID_CONTACT_METHODS = new Set(['phone', 'whatsapp', 'email', 'in_person']);

export function isTerminalLead(lead: Pick<LeadRow, 'status'>): boolean {
  return TERMINAL_LEAD_STATUSES.has(String(lead.status ?? '').toLowerCase());
}

export function canScheduleOutreach(lead: Pick<LeadRow, 'status' | 'do_not_contact'>): boolean {
  return !lead.do_not_contact && !isTerminalLead(lead);
}

/**
 * Matches `04_operations_monitor.json` contract:
 * Pending contact = no completed valid contact attempt by any staff, including manager.
 * Repeat enquiries never count as contact. `no_answer` counts as an attempt.
 */
export function isValidContactAttempt(activity: LeadActivityRow): boolean {
  if (!activity.salesperson_id) return false;
  if (activity.activity_type === 'repeat_enquiry') return false;
  if (activity.activity_status !== 'completed') return false;
  if (!activity.contact_method || !VALID_CONTACT_METHODS.has(activity.contact_method)) {
    return false;
  }
  const outcome = (activity.outcome ?? '').trim().toLowerCase();
  if (!outcome || outcome === 'repeat_enquiry') return false;
  return true;
}

export function hasValidFirstContact(activities: LeadActivityRow[]): boolean {
  return activities.some(isValidContactAttempt);
}

export function hasSuccessfulConversation(activities: LeadActivityRow[]): boolean {
  return activities.some(
    (a) => isValidContactAttempt(a) && (a.outcome ?? '').trim().toLowerCase() !== 'no_answer',
  );
}

export function isVisitNeedingReview(
  visit: Pick<SiteVisitRow, 'status' | 'salesperson_id'>,
  currentOwnerId: string | null | undefined,
): boolean {
  if (!['scheduled', 'ongoing', 'rescheduled'].includes(visit.status)) return false;
  if (!currentOwnerId) return true;
  return visit.salesperson_id !== currentOwnerId;
}

/**
 * Matches `crm_update_site_visit`: non-managers may only update a visit if they
 * are BOTH the current lead owner and the salesperson assigned to the visit.
 */
export function canActorMutateSiteVisit(
  visit: Pick<SiteVisitRow, 'status' | 'salesperson_id'>,
  currentOwnerId: string | null | undefined,
  actorStaffId: string,
  isManager: boolean,
): boolean {
  if (['completed', 'cancelled'].includes(visit.status)) return false;
  if (isManager) return true;
  return Boolean(currentOwnerId) && currentOwnerId === actorStaffId && visit.salesperson_id === actorStaffId;
}

export interface PropertyMatchOptions {
  ignoreType?: boolean;
  ignoreLocation?: boolean;
  ignoreBudget?: boolean;
}

export interface PropertyMatchResult {
  matches: PropertyRow[];
  appliedFilters: string[];
}

/**
 * Matches available properties for a lead: case-insensitive type/location and
 * budget bounds if present. Explains active filters and allows manual widening.
 */
export function matchPropertiesForLead(
  properties: PropertyRow[],
  lead: Pick<LeadRow, 'property_type' | 'preferred_location' | 'budget_min' | 'budget_max'>,
  options: PropertyMatchOptions = {},
): PropertyMatchResult {
  const appliedFilters: string[] = ['Availability: Available only'];

  const leadType = !options.ignoreType && lead.property_type ? lead.property_type.trim().toLowerCase() : null;
  const leadLoc =
    !options.ignoreLocation && lead.preferred_location
      ? lead.preferred_location.trim().toLowerCase()
      : null;

  const rawMin = !options.ignoreBudget && lead.budget_min !== null ? Number(lead.budget_min) : null;
  const rawMax = !options.ignoreBudget && lead.budget_max !== null ? Number(lead.budget_max) : null;
  const minBudget = rawMin !== null && Number.isFinite(rawMin) && rawMin > 0 ? rawMin : null;
  const maxBudget = rawMax !== null && Number.isFinite(rawMax) && rawMax > 0 ? rawMax : null;

  if (leadType && !['unknown', 'not_specified', 'not specified'].includes(leadType)) {
    appliedFilters.push(`Type contains "${lead.property_type?.trim()}"`);
  }
  if (leadLoc && !['unknown', 'not_specified', 'not specified'].includes(leadLoc)) {
    appliedFilters.push(`Location contains "${lead.preferred_location?.trim()}"`);
  }
  if (minBudget !== null) {
    appliedFilters.push(`Min price >= ₹${minBudget.toLocaleString('en-IN')}`);
  }
  if (maxBudget !== null) {
    appliedFilters.push(`Max price <= ₹${maxBudget.toLocaleString('en-IN')}`);
  }

  const matches = properties.filter((p) => {
    if (p.availability_status !== 'available') return false;

    if (leadType && !['unknown', 'not_specified', 'not specified'].includes(leadType)) {
      const propType = p.property_type.trim().toLowerCase();
      if (!propType.includes(leadType) && !leadType.includes(propType)) {
        return false;
      }
    }

    if (leadLoc && !['unknown', 'not_specified', 'not specified'].includes(leadLoc)) {
      const propLoc = p.location.trim().toLowerCase();
      if (!propLoc.includes(leadLoc) && !leadLoc.includes(propLoc)) {
        return false;
      }
    }

    const price = Number(p.price);
    if (minBudget !== null && price < minBudget) return false;
    if (maxBudget !== null && price > maxBudget) return false;

    return true;
  });

  return { matches, appliedFilters };
}

export interface StaffDailySummary {
  staffId: string;
  fullName: string;
  role: SafeStaffMember['role'];
  completedLeadActivities: number;
  completedGeneralActivities: number;
  completedSiteVisits: number;
  ongoingCount: number;
  totalRecordedCount: number;
}

/**
 * Computes recorded activity counts for a given Asia/Kolkata YYYY-MM-DD date,
 * matching `06_daily_activity_report.json`:
 * - Completed work uses `completed_at` (or `created_at` fallback for historical lead_activities)
 * - Ongoing work uses `started_at` (or active ongoing state)
 * - Excludes `repeat_enquiry`
 * - Separates `site_visits` from `lead_activities` to avoid double counting
 */
export function computeDailyStaffCounts(
  staff: SafeStaffMember[],
  leadActivities: LeadActivityRow[],
  staffActivities: StaffActivityRow[],
  siteVisits: SiteVisitRow[],
  istDate: string,
): StaffDailySummary[] {
  return staff.map((person) => {
    const completedLeadActivities = leadActivities.filter(
      (a) =>
        a.salesperson_id === person.id &&
        a.activity_type !== 'repeat_enquiry' &&
        a.activity_type !== 'site_visit' &&
        a.activity_status === 'completed' &&
        toISTDateString(a.completed_at ?? a.created_at) === istDate,
    ).length;

    const completedGeneralActivities = staffActivities.filter(
      (g) =>
        g.salesperson_id === person.id &&
        g.status === 'completed' &&
        toISTDateString(g.completed_at) === istDate,
    ).length;

    const completedSiteVisits = siteVisits.filter(
      (v) =>
        v.salesperson_id === person.id &&
        v.status === 'completed' &&
        toISTDateString(v.completed_at) === istDate,
    ).length;

    const ongoingCount =
      leadActivities.filter(
        (a) =>
          a.salesperson_id === person.id &&
          a.activity_status === 'ongoing' &&
          (!a.started_at || toISTDateString(a.started_at) === istDate),
      ).length +
      staffActivities.filter(
        (g) =>
          g.salesperson_id === person.id &&
          g.status === 'ongoing' &&
          toISTDateString(g.started_at) === istDate,
      ).length +
      siteVisits.filter(
        (v) =>
          v.salesperson_id === person.id &&
          v.status === 'ongoing' &&
          (!v.started_at || toISTDateString(v.started_at) === istDate),
      ).length;

    const totalRecordedCount =
      completedLeadActivities + completedGeneralActivities + completedSiteVisits + ongoingCount;

    return {
      staffId: person.id,
      fullName: person.full_name,
      role: person.role,
      completedLeadActivities,
      completedGeneralActivities,
      completedSiteVisits,
      ongoingCount,
      totalRecordedCount,
    };
  });
}
