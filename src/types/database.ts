export type StaffRole = 'manager' | 'salesperson';

export type AvailabilityStatus =
  | 'unknown'
  | 'available'
  | 'with_customer'
  | 'at_site_visit'
  | 'on_break'
  | 'unavailable';

export type LeadStatus =
  | 'new'
  | 'contact_attempted'
  | 'discussion_in_progress'
  | 'awaiting_response'
  | 'followup_scheduled'
  | 'site_visit_scheduled'
  | 'negotiation'
  | 'won'
  | 'lost'
  | 'dormant'
  | 'closed';

export type LeadPriority = 'high' | 'medium' | 'low';

export type PropertyAvailabilityStatus = 'available' | 'reserved' | 'sold' | 'unavailable';

export type SiteVisitStatus = 'scheduled' | 'ongoing' | 'completed' | 'cancelled' | 'rescheduled';

export type ActivityStatus = 'ongoing' | 'completed' | 'cancelled';

export type FollowupStatus = 'none' | 'pending' | 'completed' | 'cancelled';

export interface CustomerRow {
  id: string;
  full_name: string;
  phone: string;
  email: string | null;
  created_at: string;
  updated_at: string;
}

export interface LeadRow {
  id: string;
  customer_id: string;
  lead_source: string | null;
  property_type: string | null;
  preferred_location: string | null;
  budget_min: number | null;
  budget_max: number | null;
  purchase_timeline: string | null;
  requirements_notes: string | null;
  status: string;
  qualification_status: string | null;
  priority: string | null;
  priority_score: number | null;
  created_at: string;
  updated_at: string;
  do_not_contact: boolean;
}

/**
 * Public-safe staff profile for client/UI consumption.
 * Intentionally omits telegram_chat_id and auth_user_id.
 */
export interface SafeStaffMember {
  id: string;
  full_name: string;
  email: string | null;
  phone: string | null;
  specialization: string | null;
  service_areas: string | null;
  is_active: boolean;
  role: StaffRole;
  availability_status: string;
  availability_updated_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface LeadAssignmentRow {
  id: string;
  lead_id: string;
  salesperson_id: string;
  assigned_by: string | null;
  assigned_at: string;
  unassigned_at: string | null;
  assignment_reason: string | null;
}

export interface LeadActivityRow {
  id: string;
  lead_id: string;
  salesperson_id: string | null;
  contact_method: string | null;
  outcome: string | null;
  notes: string | null;
  next_action: string | null;
  next_action_due_at: string | null;
  created_at: string;
  activity_type: string;
  activity_status: string;
  started_at: string | null;
  completed_at: string | null;
  followup_status: string;
}

export interface StaffActivityRow {
  id: string;
  salesperson_id: string;
  activity_type: string;
  description: string;
  status: string;
  started_at: string;
  completed_at: string | null;
  created_at: string;
}

export interface PropertyRow {
  id: string;
  property_name: string;
  property_type: string;
  location: string;
  price: number;
  bedrooms: number | null;
  description: string | null;
  features: string | null;
  availability_status: string;
  created_at: string;
  updated_at: string;
}

export interface SiteVisitRow {
  id: string;
  lead_id: string;
  property_id: string;
  salesperson_id: string;
  scheduled_at: string;
  status: string;
  started_at: string | null;
  completed_at: string | null;
  outcome: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface NotificationFailureRow {
  id: string;
  lead_id: string | null;
  channel: string;
  error_message: string;
  failed_at: string;
  resolved_at: string | null;
}

export interface AiAnalysisResult {
  summary: string;
  requirements: string[];
  suggested_next_action: string;
  requested_followup: string | null;
  human_review: boolean;
}
