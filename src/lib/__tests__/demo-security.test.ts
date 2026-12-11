import fs from 'node:fs';
import path from 'node:path';
import { NextRequest } from 'next/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DEMO_MANAGER_ID,
  DEMO_SALESPERSON_ID,
  createInitialDemoDataset,
} from '@/lib/demo-data';
import {
  applyDemoMutation,
  getDemoActor,
  getScopedDemoDataset,
} from '@/lib/demo-store';
import { updateSession } from '@/lib/supabase/middleware';

const FIXED_NOW_MS = Date.parse('2026-12-11T05:30:00.000Z');

function collectFiles(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === '__tests__') continue;
      files.push(...collectFiles(full));
    } else if (entry.isFile() && /\.(ts|tsx)$/.test(entry.name)) {
      files.push(full);
    }
  }
  return files;
}

describe('Demo Mode security, isolation, and static boundaries', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('allows /demo and /demo/* through middleware without redirecting or requiring auth', async () => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://example.supabase.co');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'anon-key-placeholder');

    const demoRootRes = await updateSession(new NextRequest('http://localhost:3000/demo'));
    expect(demoRootRes.status).toBe(200);
    expect(demoRootRes.headers.get('location')).toBeNull();

    const demoLeadRes = await updateSession(
      new NextRequest('http://localhost:3000/demo/leads/40000000-0000-4000-8000-000000000001'),
    );
    expect(demoLeadRes.status).toBe(200);
    expect(demoLeadRes.headers.get('location')).toBeNull();
  });

  it('keeps demo routes, components, and store strictly isolated from Supabase, env secrets, and live network calls', () => {
    const demoFiles = [
      ...collectFiles(path.resolve(process.cwd(), 'src/app/demo')),
      ...collectFiles(path.resolve(process.cwd(), 'src/components/demo')),
      path.resolve(process.cwd(), 'src/lib/demo-data.ts'),
      path.resolve(process.cwd(), 'src/lib/demo-store.ts'),
    ];

    expect(demoFiles.length).toBeGreaterThanOrEqual(13);

    for (const filePath of demoFiles) {
      const content = fs.readFileSync(filePath, 'utf8');
      expect(content).not.toMatch(/@\/lib\/supabase/);
      expect(content).not.toMatch(/@\/lib\/auth/);
      expect(content).not.toMatch(/@\/lib\/queries/);
      expect(content).not.toMatch(/process\.env/);
      expect(content).not.toMatch(/N8N_/);
      expect(content).not.toMatch(/SUPABASE_SERVICE_ROLE/);
      expect(content).not.toMatch(/\bfetch\s*\(/);
    }
  });

  it('uses exclusively synthetic data without auth_user_id or telegram_chat_id', () => {
    const dataset = createInitialDemoDataset(FIXED_NOW_MS);
    const serialized = JSON.stringify(dataset);

    expect(serialized).not.toContain('telegram_chat_id');
    expect(serialized).not.toContain('auth_user_id');
    for (const staff of dataset.staff) {
      expect(staff.email).toMatch(/@demo\.example$/);
    }
    for (const customer of dataset.customers) {
      if (customer.email) {
        expect(customer.email).toMatch(/@demo\.example$/);
      }
      expect(customer.phone).toMatch(/^\+91 90000 /);
    }
  });

  it('disables live AI analysis and enforces role-scoped authorization in browser-local demo mutations', () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const dataset = createInitialDemoDataset(FIXED_NOW_MS);
    const manager = getDemoActor(dataset, 'manager');
    const salesperson = getDemoActor(dataset, 'salesperson');

    // AI analysis must always be blocked in demo mode
    const aiAttempt = applyDemoMutation(
      dataset,
      manager,
      '/api/ai/analyze',
      'POST',
      { notes: 'Synthetic call notes' },
      FIXED_NOW_MS,
    );
    expect(aiAttempt.result.ok).toBe(false);
    expect(aiAttempt.result.status).toBe(403);
    expect(aiAttempt.result.message).toMatch(/disabled/i);

    // Salesperson cannot assign leads, submit intake, or create properties
    const unassignedLeadId = '40000000-0000-4000-8000-000000000001';
    const assignAttempt = applyDemoMutation(
      dataset,
      salesperson,
      '/api/rpc/assign',
      'POST',
      { lead_id: unassignedLeadId, salesperson_id: DEMO_SALESPERSON_ID, assignment_reason: null },
      FIXED_NOW_MS,
    );
    expect(assignAttempt.result.ok).toBe(false);
    expect(assignAttempt.result.status).toBe(403);

    const intakeAttempt = applyDemoMutation(
      dataset,
      salesperson,
      '/api/leads/intake',
      'POST',
      { full_name: 'Test Lead', phone: '+91 90000 99999' },
      FIXED_NOW_MS,
    );
    expect(intakeAttempt.result.ok).toBe(false);
    expect(intakeAttempt.result.status).toBe(403);

    const propAttempt = applyDemoMutation(
      dataset,
      salesperson,
      '/api/rpc/properties',
      'POST',
      {
        property_name: 'Blocked Villa',
        property_type: 'Villa',
        location: 'Kozhikode',
        price: 8500000,
        availability_status: 'available',
      },
      FIXED_NOW_MS,
    );
    expect(propAttempt.result.ok).toBe(false);
    expect(propAttempt.result.status).toBe(403);

    // Salesperson cannot mutate an unassigned lead or a lead assigned to someone else
    const otherLeadId = '40000000-0000-4000-8000-000000000003';
    const statusAttempt = applyDemoMutation(
      dataset,
      salesperson,
      '/api/rpc/leads/status',
      'PATCH',
      { lead_id: otherLeadId, status: 'won' },
      FIXED_NOW_MS,
    );
    expect(statusAttempt.result.ok).toBe(false);
    expect(statusAttempt.result.status).toBe(403);

    // Scoped dataset hides manager-only failures and other reps' unassigned leads
    const scoped = getScopedDemoDataset(dataset, salesperson);
    expect(scoped.notificationFailures).toEqual([]);
    expect(scoped.staff.map((s) => s.id)).toEqual([DEMO_SALESPERSON_ID]);
    expect(scoped.leads.some((l) => l.id === unassignedLeadId)).toBe(false);
    expect(scoped.leads.some((l) => l.id === otherLeadId)).toBe(false);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('supports full browser-local CRM mutations without touching network or mutating input dataset', () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const initial = createInitialDemoDataset(FIXED_NOW_MS);
    const manager = getDemoActor(initial, 'manager');
    const unassignedLeadId = '40000000-0000-4000-8000-000000000001';

    // 1. Manager assigns lead to salesperson
    const assigned = applyDemoMutation(
      initial,
      manager,
      '/api/rpc/assign',
      'POST',
      {
        lead_id: unassignedLeadId,
        salesperson_id: DEMO_SALESPERSON_ID,
        assignment_reason: 'Demo routing',
      },
      FIXED_NOW_MS,
    );
    expect(assigned.result.ok).toBe(true);
    expect(
      assigned.nextDataset.assignments.some(
        (a) => a.lead_id === unassignedLeadId && a.salesperson_id === DEMO_SALESPERSON_ID && !a.unassigned_at,
      ),
    ).toBe(true);
    // Original snapshot stays untouched
    expect(
      initial.assignments.some((a) => a.lead_id === unassignedLeadId && !a.unassigned_at),
    ).toBe(false);

    // 2. Manager records interaction with future follow-up
    const futureDueIso = new Date(FIXED_NOW_MS + 24 * 60 * 60 * 1000).toISOString();
    const interacted = applyDemoMutation(
      assigned.nextDataset,
      manager,
      '/api/rpc/interactions',
      'POST',
      {
        lead_id: unassignedLeadId,
        contact_method: 'phone',
        activity_type: 'interaction',
        activity_status: 'completed',
        outcome: 'connected',
        notes: 'Discussed Malabar Crest Villa specifications.',
        followup_status: 'pending',
        next_action: 'Send floor plan',
        next_action_due_at: futureDueIso,
      },
      FIXED_NOW_MS,
    );
    expect(interacted.result.ok).toBe(true);
    expect(interacted.nextDataset.activities.length).toBe(initial.activities.length + 1);

    // 3. Manager schedules a future site visit on available property
    const scheduledVisit = applyDemoMutation(
      interacted.nextDataset,
      manager,
      '/api/rpc/site-visits',
      'POST',
      {
        lead_id: unassignedLeadId,
        property_id: '20000000-0000-4000-8000-000000000001',
        scheduled_at: futureDueIso,
        salesperson_id: DEMO_SALESPERSON_ID,
        notes: 'Meet at main gate',
      },
      FIXED_NOW_MS,
    );
    expect(scheduledVisit.result.ok).toBe(true);
    expect(scheduledVisit.nextDataset.visits.length).toBe(initial.visits.length + 1);

    // 4. Manager creates synthetic lead locally via intake simulation
    const intake = applyDemoMutation(
      scheduledVisit.nextDataset,
      manager,
      '/api/leads/intake',
      'POST',
      {
        full_name: 'Synthetic Visitor Lead',
        phone: '+91 90000 55555',
        email: 'visitor@demo.example',
        property_type: 'Villa',
        preferred_location: 'Kozhikode',
        budget_min: 7000000,
        budget_max: 9500000,
        purchase_timeline: 'within_1_month',
        requirements_notes: 'Looking for gated villa',
      },
      FIXED_NOW_MS,
    );
    expect(intake.result.ok).toBe(true);
    expect(intake.nextDataset.leads.length).toBe(initial.leads.length + 1);
    expect(intake.nextDataset.customers.length).toBe(initial.customers.length + 1);
    expect(manager.id).toBe(DEMO_MANAGER_ID);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
