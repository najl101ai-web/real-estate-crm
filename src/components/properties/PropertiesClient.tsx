'use client';

import React, { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Edit2, Plus, Search, X } from 'lucide-react';
import { PROPERTY_STATUSES, PROPERTY_TYPES } from '@/lib/constants';
import { performCrmMutation, useCrmRuntime } from '@/lib/crm-runtime';
import { formatINR, formatIST } from '@/lib/format';
import type { PropertyRow } from '@/types/database';
import { PropertyStatusBadge } from '@/components/ui/Badge';
import { AlertBanner, EmptyState } from '@/components/ui/Feedback';
import { PageHeader } from '@/components/ui/PageHeader';
import { ui } from '@/components/ui/Styles';

export function PropertiesClient({
  isManager,
  properties,
}: {
  isManager: boolean;
  properties: PropertyRow[];
}) {
  const router = useRouter();
  const runtime = useCrmRuntime();
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [typeFilter, setTypeFilter] = useState('all');

  // Create / Edit modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<PropertyRow | null>(null);
  const [propertyName, setPropertyName] = useState('');
  const [propertyType, setPropertyType] = useState('Villa');
  const [location, setLocation] = useState('');
  const [price, setPrice] = useState('');
  const [bedrooms, setBedrooms] = useState('');
  const [description, setDescription] = useState('');
  const [features, setFeatures] = useState('');
  const [availabilityStatus, setAvailabilityStatus] = useState('available');
  const [saving, setSaving] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);

  const types = useMemo(
    () => [...new Set(properties.map((p) => p.property_type))].sort(),
    [properties],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return properties.filter((p) => {
      if (statusFilter !== 'all' && p.availability_status !== statusFilter) return false;
      if (typeFilter !== 'all' && p.property_type !== typeFilter) return false;
      if (q) {
        const hay = [p.property_name, p.property_type, p.location, p.description, p.features]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [properties, search, statusFilter, typeFilter]);

  function openCreate() {
    setEditing(null);
    setPropertyName('');
    setPropertyType('Villa');
    setLocation('');
    setPrice('');
    setBedrooms('');
    setDescription('');
    setFeatures('');
    setAvailabilityStatus('available');
    setModalError(null);
    setModalOpen(true);
  }

  function openEdit(prop: PropertyRow) {
    setEditing(prop);
    setPropertyName(prop.property_name);
    setPropertyType(prop.property_type);
    setLocation(prop.location);
    setPrice(String(prop.price));
    setBedrooms(prop.bedrooms !== null ? String(prop.bedrooms) : '');
    setDescription(prop.description ?? '');
    setFeatures(prop.features ?? '');
    setAvailabilityStatus(prop.availability_status);
    setModalError(null);
    setModalOpen(true);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setModalError(null);

    try {
      const result = await performCrmMutation(
        runtime,
        '/api/rpc/properties',
        editing ? 'PATCH' : 'POST',
        {
          ...(editing ? { property_id: editing.id } : {}),
          property_name: propertyName,
          property_type: propertyType,
          location,
          price: Number(price),
          bedrooms: bedrooms.trim() === '' ? null : Number(bedrooms),
          description: description.trim() || null,
          features: features.trim() || null,
          availability_status: availabilityStatus,
        },
      );
      if (!result.ok) {
        setModalError(result.message ?? 'Could not save property.');
        return;
      }
      setModalOpen(false);
      if (!runtime.isDemo) {
        router.refresh();
      }
    } catch {
      setModalError('Network error saving property.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Properties Inventory"
        description="Portfolio listings in INR. Hard deletes are disabled; update availability status instead."
        actions={
          isManager ? (
            <button
              type="button"
              onClick={openCreate}
              className={`${ui.btnPrimary} gap-1.5`}
            >
              <Plus className="h-4 w-4" />
              Add Property
            </button>
          ) : null
        }
      />

      {/* Filters */}
      <div className="grid gap-3 rounded-xl border border-slate-200/80 bg-white p-4 shadow-xs sm:grid-cols-3">
        <div className="relative">
          <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
          <input
            type="search"
            aria-label="Search properties"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name, location, features..."
            className={`${ui.input} pl-9`}
          />
        </div>

        <select
          aria-label="Filter by availability"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className={ui.input}
        >
          <option value="all">All Availability Statuses</option>
          {PROPERTY_STATUSES.map((s) => (
            <option key={s.value} value={s.value}>
              {s.label}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by property type"
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value)}
          className={ui.input}
        >
          <option value="all">All Property Types</option>
          {types.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          title="No matching properties"
          description="Adjust filters or add a new synthetic property listing."
        />
      ) : (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {filtered.map((prop) => (
            <article
              key={prop.id}
              className={`${ui.card} flex flex-col justify-between transition-colors hover:border-slate-300`}
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <h2 className="text-base font-semibold tracking-tight text-slate-900">
                    {prop.property_name}
                  </h2>
                  <PropertyStatusBadge status={prop.availability_status} />
                </div>
                <p className="mt-1 text-xs font-medium text-slate-500">
                  {prop.property_type}
                  {prop.bedrooms !== null ? ` • ${prop.bedrooms} BHK` : ''} • {prop.location}
                </p>
                <p className="mt-2.5 text-lg font-semibold tabular-nums tracking-tight text-slate-900">
                  {formatINR(prop.price)}
                </p>
                {prop.description && (
                  <p className="mt-2 text-xs leading-5 text-slate-600">{prop.description}</p>
                )}
                {prop.features && (
                  <p className="mt-2 text-[11px] text-slate-500">Features: {prop.features}</p>
                )}
              </div>

              <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3 text-[11px] text-slate-400">
                <span className="tabular-nums">Updated {formatIST(prop.updated_at)}</span>
                {isManager && (
                  <button
                    type="button"
                    onClick={() => openEdit(prop)}
                    className="inline-flex items-center gap-1 font-semibold text-blue-700 hover:text-blue-800 hover:underline"
                  >
                    <Edit2 className="h-3 w-3" /> Edit
                  </button>
                )}
              </div>
            </article>
          ))}
        </div>
      )}

      {/* Create / Edit Modal */}
      {modalOpen && isManager && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-[1px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="prop-modal-title"
        >
          <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3.5">
              <h2 id="prop-modal-title" className="text-base font-semibold tracking-tight text-slate-900">
                {editing ? 'Edit Property' : 'Add Property'}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700"
                aria-label="Close modal"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSave} className="mt-4 space-y-3.5">
              {modalError && <AlertBanner tone="error" message={modalError} />}

              <div>
                <label htmlFor="prop-name" className={ui.label}>
                  Property Name *
                </label>
                <input
                  id="prop-name"
                  type="text"
                  required
                  value={propertyName}
                  onChange={(e) => setPropertyName(e.target.value)}
                  className={ui.input}
                />
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="prop-type" className={ui.label}>
                    Property Type *
                  </label>
                  <select
                    id="prop-type"
                    value={propertyType}
                    onChange={(e) => setPropertyType(e.target.value)}
                    className={ui.input}
                  >
                    {PROPERTY_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="prop-loc" className={ui.label}>
                    Location *
                  </label>
                  <input
                    id="prop-loc"
                    type="text"
                    required
                    value={location}
                    onChange={(e) => setLocation(e.target.value)}
                    className={ui.input}
                  />
                </div>

                <div>
                  <label htmlFor="prop-price" className={ui.label}>
                    Price (INR) *
                  </label>
                  <input
                    id="prop-price"
                    type="number"
                    required
                    min={1}
                    value={price}
                    onChange={(e) => setPrice(e.target.value)}
                    className={ui.input}
                  />
                </div>

                <div>
                  <label htmlFor="prop-beds" className={ui.label}>
                    Bedrooms (optional)
                  </label>
                  <input
                    id="prop-beds"
                    type="number"
                    min={0}
                    max={50}
                    value={bedrooms}
                    onChange={(e) => setBedrooms(e.target.value)}
                    className={ui.input}
                  />
                </div>
              </div>

              <div>
                <label htmlFor="prop-status" className={ui.label}>
                  Availability Status
                </label>
                <select
                  id="prop-status"
                  value={availabilityStatus}
                  onChange={(e) => setAvailabilityStatus(e.target.value)}
                  className={ui.input}
                >
                  {PROPERTY_STATUSES.map((s) => (
                    <option key={s.value} value={s.value}>
                      {s.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="prop-desc" className={ui.label}>
                  Description
                </label>
                <textarea
                  id="prop-desc"
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className={ui.input}
                />
              </div>

              <div>
                <label htmlFor="prop-feat" className={ui.label}>
                  Features
                </label>
                <input
                  id="prop-feat"
                  type="text"
                  value={features}
                  onChange={(e) => setFeatures(e.target.value)}
                  placeholder="Parking, garden, solar..."
                  className={ui.input}
                />
              </div>

              <div className="flex justify-end gap-2 border-t border-slate-200 pt-3.5">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className={ui.btnSecondary}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className={ui.btnPrimary}
                >
                  {saving ? 'Saving...' : editing ? 'Save Changes' : 'Create Property'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
