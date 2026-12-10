import type {
  ActivityStatus,
  AvailabilityStatus,
  LeadStatus,
  PropertyAvailabilityStatus,
  SiteVisitStatus,
} from '@/types/database';

export const AVAILABILITY_STATUSES: ReadonlyArray<{
  value: AvailabilityStatus;
  label: string;
  tone: 'emerald' | 'amber' | 'sky' | 'slate' | 'rose';
}> = [
  { value: 'available', label: 'Available', tone: 'emerald' },
  { value: 'with_customer', label: 'With Customer', tone: 'sky' },
  { value: 'at_site_visit', label: 'At Site Visit', tone: 'amber' },
  { value: 'on_break', label: 'On Break', tone: 'slate' },
  { value: 'unavailable', label: 'Unavailable', tone: 'rose' },
  { value: 'unknown', label: 'Unknown', tone: 'slate' },
];

export const AVAILABILITY_STALE_HOURS = 4;

export const LEAD_STATUSES: ReadonlyArray<{ value: LeadStatus; label: string }> = [
  { value: 'new', label: 'New' },
  { value: 'contact_attempted', label: 'Contact Attempted' },
  { value: 'discussion_in_progress', label: 'Discussion in Progress' },
  { value: 'awaiting_response', label: 'Awaiting Response' },
  { value: 'followup_scheduled', label: 'Follow-up Scheduled' },
  { value: 'site_visit_scheduled', label: 'Site Visit Scheduled' },
  { value: 'negotiation', label: 'Negotiation' },
  { value: 'won', label: 'Won' },
  { value: 'lost', label: 'Lost' },
  { value: 'dormant', label: 'Dormant' },
  { value: 'closed', label: 'Closed' },
];

export const TERMINAL_LEAD_STATUSES = new Set<string>(['won', 'lost', 'dormant', 'closed']);

export const PRIORITY_OPTIONS = [
  { value: 'high', label: 'High' },
  { value: 'medium', label: 'Medium' },
  { value: 'low', label: 'Low' },
  { value: 'unclassified', label: 'Unclassified' },
] as const;

export const TIMELINE_OPTIONS = [
  { value: 'within_1_month', label: 'Within 1 month (High / 100)' },
  { value: 'within_3_months', label: 'Within 3 months (Medium / 60)' },
  { value: 'within_6_months', label: 'Within 6 months (Low / 30)' },
  { value: 'more_than_6_months', label: 'More than 6 months (Low / 10)' },
  { value: 'not_specified', label: 'Not specified (Unclassified)' },
] as const;

export const CONTACT_METHODS = [
  { value: 'phone', label: 'Phone Call', isContact: true },
  { value: 'whatsapp', label: 'WhatsApp', isContact: true },
  { value: 'email', label: 'Email', isContact: true },
  { value: 'in_person', label: 'In Person', isContact: true },
  { value: 'non_contact', label: 'Non-Contact Work / Internal Note', isContact: false },
] as const;

export const LEAD_ACTIVITY_TYPES = [
  { value: 'interaction', label: 'Customer Interaction' },
  { value: 'preparation', label: 'Call / Visit Preparation' },
  { value: 'research', label: 'Property Matching Research' },
  { value: 'documentation', label: 'Documentation' },
  { value: 'internal_review', label: 'Internal Review' },
] as const;

export const ACTIVITY_STATUSES: ReadonlyArray<{ value: ActivityStatus; label: string }> = [
  { value: 'completed', label: 'Completed' },
  { value: 'ongoing', label: 'Ongoing' },
  { value: 'cancelled', label: 'Cancelled' },
];

export const CONTACT_OUTCOMES = [
  { value: 'connected', label: 'Connected — Spoke with customer' },
  { value: 'no_answer', label: 'No Answer (Attempt logged)' },
  { value: 'callback_requested', label: 'Callback Requested' },
  { value: 'voicemail', label: 'Voicemail / Message Left' },
  { value: 'qualified_discussion', label: 'Requirements Discussed' },
  { value: 'visit_interest', label: 'Interested in Site Visit' },
  { value: 'opt_out_requested', label: 'Customer Requested Opt-Out' },
  { value: 'wrong_number', label: 'Wrong / Unreachable Number' },
  { value: 'not_interested', label: 'Not Interested' },
] as const;

export const STAFF_ACTIVITY_TYPES = [
  { value: 'property_inspection', label: 'Property Inspection' },
  { value: 'admin', label: 'Administrative Work' },
  { value: 'training', label: 'Training / Briefing' },
  { value: 'meeting', label: 'Team Meeting' },
  { value: 'prospecting', label: 'Market Prospecting' },
  { value: 'other', label: 'Other General Work' },
] as const;

export const PROPERTY_STATUSES: ReadonlyArray<{
  value: PropertyAvailabilityStatus;
  label: string;
}> = [
  { value: 'available', label: 'Available' },
  { value: 'reserved', label: 'Reserved' },
  { value: 'sold', label: 'Sold' },
  { value: 'unavailable', label: 'Unavailable' },
];

export const PROPERTY_TYPES = [
  'Villa',
  'Apartment',
  'Residential Plot',
  'Commercial',
  'Independent House',
  'Penthouse',
] as const;

export const VISIT_STATUSES: ReadonlyArray<{ value: SiteVisitStatus; label: string }> = [
  { value: 'scheduled', label: 'Scheduled' },
  { value: 'ongoing', label: 'Ongoing' },
  { value: 'completed', label: 'Completed' },
  { value: 'cancelled', label: 'Cancelled' },
  { value: 'rescheduled', label: 'Rescheduled' },
];

export const VISIT_OUTCOMES = [
  { value: 'interested', label: 'Interested — Proceeding to review' },
  { value: 'shortlisted', label: 'Shortlisted Property' },
  { value: 'negotiation_requested', label: 'Requested Price / Terms Discussion' },
  { value: 'needs_alternatives', label: 'Needs Alternative Options' },
  { value: 'no_show', label: 'Customer No-Show' },
  { value: 'not_suitable', label: 'Property Not Suitable' },
] as const;
