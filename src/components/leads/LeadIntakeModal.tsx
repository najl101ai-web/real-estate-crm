'use client';

import React, { useState } from 'react';
import { X } from 'lucide-react';
import { PROPERTY_TYPES, TIMELINE_OPTIONS } from '@/lib/constants';
import { performCrmMutation, useCrmRuntime } from '@/lib/crm-runtime';
import { AlertBanner } from '@/components/ui/Feedback';

export function LeadIntakeModal({
  open,
  onClose,
  onSubmitted,
}: {
  open: boolean;
  onClose: () => void;
  onSubmitted: (message: string) => void;
}) {
  const runtime = useCrmRuntime();
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [leadSource, setLeadSource] = useState('Website');
  const [propertyType, setPropertyType] = useState('');
  const [preferredLocation, setPreferredLocation] = useState('');
  const [budgetMin, setBudgetMin] = useState('');
  const [budgetMax, setBudgetMax] = useState('');
  const [purchaseTimeline, setPurchaseTimeline] = useState('');
  const [requirementsNotes, setRequirementsNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);

    try {
      const result = await performCrmMutation(runtime, '/api/leads/intake', 'POST', {
        full_name: fullName,
        phone,
        email: email.trim() || null,
        lead_source: leadSource.trim() || null,
        property_type: propertyType.trim() || null,
        preferred_location: preferredLocation.trim() || null,
        budget_min: budgetMin.trim() ? Number(budgetMin) : null,
        budget_max: budgetMax.trim() ? Number(budgetMax) : null,
        purchase_timeline: purchaseTimeline.trim() || null,
        requirements_notes: requirementsNotes.trim() || null,
      });

      if (!result.ok) {
        setError(result.message ?? 'Lead intake submission failed.');
        return;
      }

      setFullName('');
      setPhone('');
      setEmail('');
      setPropertyType('');
      setPreferredLocation('');
      setBudgetMin('');
      setBudgetMax('');
      setPurchaseTimeline('');
      setRequirementsNotes('');
      onSubmitted(
        result.message ??
          'Submitted to intake workflow. Refresh leads shortly to confirm creation; check n8n if processing fails.',
      );
      onClose();
    } catch {
      setError('Network error submitting to intake workflow. Do not retry automatically; verify in n8n.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="lead-intake-title"
    >
      <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 pb-4">
          <div>
            <h2 id="lead-intake-title" className="text-base font-semibold tracking-tight text-slate-900">
              Submit New Lead Intake
            </h2>
            <p className="mt-1 text-xs leading-5 text-slate-500">
              {runtime.isDemo
                ? 'Demo Mode: Live n8n intake, email, and Telegram alerts are disabled. Submitting saves a synthetic lead directly to your browser-local state.'
                : 'Dispatches synthetic enquiry data to the n8n intake workflow for deduplication, qualification, and priority scoring.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700"
            aria-label="Close modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          {error && <AlertBanner tone="error" message={error} />}

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="intake-name" className="mb-1 block text-xs font-semibold text-slate-700">
                Full Name *
              </label>
              <input
                id="intake-name"
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Synthetic Customer"
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15"
              />
            </div>
            <div>
              <label htmlFor="intake-phone" className="mb-1 block text-xs font-semibold text-slate-700">
                Phone * (10-digit Indian or +E.164)
              </label>
              <input
                id="intake-phone"
                type="text"
                required
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+91 9876543210"
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15"
              />
            </div>

            <div>
              <label htmlFor="intake-email" className="mb-1 block text-xs font-semibold text-slate-700">
                Email (optional)
              </label>
              <input
                id="intake-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="demo@example.com"
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15"
              />
            </div>
            <div>
              <label htmlFor="intake-source" className="mb-1 block text-xs font-semibold text-slate-700">
                Lead Source
              </label>
              <input
                id="intake-source"
                type="text"
                value={leadSource}
                onChange={(e) => setLeadSource(e.target.value)}
                placeholder="Website / Referral / Portal"
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15"
              />
            </div>

            <div>
              <label htmlFor="intake-type" className="mb-1 block text-xs font-semibold text-slate-700">
                Property Type
              </label>
              <select
                id="intake-type"
                value={propertyType}
                onChange={(e) => setPropertyType(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15"
              >
                <option value="">Not specified</option>
                {PROPERTY_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="intake-location" className="mb-1 block text-xs font-semibold text-slate-700">
                Preferred Location
              </label>
              <input
                id="intake-location"
                type="text"
                value={preferredLocation}
                onChange={(e) => setPreferredLocation(e.target.value)}
                placeholder="Kozhikode / Malappuram"
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15"
              />
            </div>

            <div>
              <label htmlFor="intake-min" className="mb-1 block text-xs font-semibold text-slate-700">
                Budget Min (INR)
              </label>
              <input
                id="intake-min"
                type="number"
                min={1}
                value={budgetMin}
                onChange={(e) => setBudgetMin(e.target.value)}
                placeholder="4500000"
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15"
              />
            </div>

            <div>
              <label htmlFor="intake-max" className="mb-1 block text-xs font-semibold text-slate-700">
                Budget Max (INR)
              </label>
              <input
                id="intake-max"
                type="number"
                min={1}
                value={budgetMax}
                onChange={(e) => setBudgetMax(e.target.value)}
                placeholder="9500000"
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15"
              />
            </div>
          </div>

          <div>
            <label htmlFor="intake-timeline" className="mb-1 block text-xs font-semibold text-slate-700">
              Purchase Timeline
            </label>
            <select
              id="intake-timeline"
              value={purchaseTimeline}
              onChange={(e) => setPurchaseTimeline(e.target.value)}
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15"
            >
              <option value="">Not specified</option>
              {TIMELINE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="intake-notes" className="mb-1 block text-xs font-semibold text-slate-700">
              Requirements Notes (Synthetic only)
            </label>
            <textarea
              id="intake-notes"
              rows={3}
              value={requirementsNotes}
              onChange={(e) => setRequirementsNotes(e.target.value)}
              placeholder="3BHK villa with covered parking..."
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15"
            />
          </div>

          <div className="flex items-center justify-end gap-2.5 border-t border-slate-200 pt-4">
            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-9 items-center justify-center rounded-lg border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-700 shadow-xs transition-colors hover:bg-slate-50 hover:text-slate-900"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex h-9 items-center justify-center rounded-lg bg-blue-600 px-4 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {submitting
                ? runtime.isDemo
                  ? 'Adding synthetic lead...'
                  : 'Submitting to n8n...'
                : runtime.isDemo
                  ? 'Add Synthetic Demo Lead'
                  : 'Submit to Intake Workflow'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
