import { NextRequest } from 'next/server';

/**
 * Verify that state-changing API requests originate from the same host/origin
 * to mitigate CSRF. Allows requests without an Origin header only when
 * Sec-Fetch-Site is 'same-origin' or 'none' (or in server-side test calls).
 */
export function isSameOriginRequest(request: NextRequest): boolean {
  const origin = request.headers.get('origin');
  const host = request.headers.get('x-forwarded-host') ?? request.headers.get('host');

  if (origin && host) {
    try {
      const originUrl = new URL(origin);
      return originUrl.host === host;
    } catch {
      return false;
    }
  }

  const fetchSite = request.headers.get('sec-fetch-site');
  if (fetchSite) {
    return fetchSite === 'same-origin' || fetchSite === 'none';
  }

  const referer = request.headers.get('referer');
  if (referer && host) {
    try {
      return new URL(referer).host === host;
    } catch {
      return false;
    }
  }

  return false;
}

const KNOWN_SAFE_ERROR_SNIPPETS = [
  'Authentication required',
  'Active CRM staff profile required',
  'Manager authorization required',
  'Only manager or current lead owner',
  'Only ongoing activities',
  'You may only update your own',
  'Invalid availability status',
  'Lead not found',
  'Target salesperson must be an active',
  'Outcome is required',
  'Cannot schedule outreach follow-up',
  'Follow-up date and time must be in the future',
  'Cannot schedule site visit',
  'Site visits can only be scheduled for available properties',
  'Manager may only assign visit',
  'Selected visit salesperson must be an active',
  'This site visit belongs to another salesperson',
  'Only pending follow-ups',
  'Completed or cancelled follow-up',
  'Only scheduled visits may be rescheduled',
  'Ongoing site visits cannot be moved back',
  'Cannot initiate or reschedule site visit',
  'Site visit date and time must be in the future',
  'Rescheduled site visit date and time must be in the future',
  'Completed or cancelled site visits',
  'Lead is no longer assigned to you',
  'Previous owners cannot',
  'Property not found',
  'Notes must contain',
];

/**
 * Returns a clean, user-safe error message without exposing internal SQL stack
 * traces, webhook secrets, or database configuration details.
 */
export function getSafeErrorMessage(error: unknown, fallback = 'Operation could not be completed'): string {
  const raw =
    error instanceof Error
      ? error.message
      : typeof error === 'object' && error !== null && 'message' in error
        ? String((error as { message: unknown }).message)
        : '';

  if (!raw) return fallback;

  const matched = KNOWN_SAFE_ERROR_SNIPPETS.find((snippet) => raw.includes(snippet));
  if (matched) {
    return raw.length <= 160 ? raw : matched;
  }

  return fallback;
}
