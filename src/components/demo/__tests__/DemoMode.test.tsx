// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import LoginPage from '@/app/login/page';
import DemoCustomersPage from '@/app/demo/customers/page';
import DemoLeadDetailPage from '@/app/demo/leads/[id]/page';
import DemoOverviewPage from '@/app/demo/page';
import { DemoShellLayout } from '@/components/demo/DemoShellLayout';
import { DEMO_STORAGE_KEY } from '@/lib/demo-store';

const pushMock = vi.fn();
const refreshMock = vi.fn();
let mockedPathname = '/demo';
let mockedParams: { id?: string } = { id: '40000000-0000-4000-8000-000000000001' };

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: pushMock,
    replace: vi.fn(),
    refresh: refreshMock,
  }),
  usePathname: () => mockedPathname,
  useSearchParams: () => new URLSearchParams(),
  useParams: () => mockedParams,
}));

const FIXED_NOW_MS = Date.parse('2026-12-11T05:30:00.000Z');

describe('Public Portfolio Demo Mode UI & isolation', () => {
  beforeEach(() => {
    window.localStorage.clear();
    pushMock.mockReset();
    refreshMock.mockReset();
    mockedPathname = '/demo';
    mockedParams = { id: '40000000-0000-4000-8000-000000000001' };
    vi.restoreAllMocks();
    vi.spyOn(Date, 'now').mockReturnValue(FIXED_NOW_MS);
  });

  afterEach(() => {
    cleanup();
  });

  it('renders an Explore Demo button linking to /demo on the login page', () => {
    render(<LoginPage />);

    expect(screen.getByRole('button', { name: /Sign in/i })).toBeTruthy();
    const demoLink = screen.getByRole('link', { name: /Explore Demo/i });
    expect(demoLink.getAttribute('href')).toBe('/demo');
  });

  it('displays the demo banner, keeps all navigation inside /demo, and performs zero network calls on local mutations', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');

    render(
      <DemoShellLayout initialNowMs={FIXED_NOW_MS}>
        <DemoOverviewPage />
      </DemoShellLayout>,
    );

    // Banner clearly communicates disabled AI and background automations
    expect(screen.getByText(/Public Portfolio Demo Mode/i)).toBeTruthy();
    expect(
      screen.getByText(/Live AI processing, background n8n automations, email, and Telegram/i),
    ).toBeTruthy();

    // Nav links resolve under /demo
    expect(screen.getByRole('link', { name: 'Overview' }).getAttribute('href')).toBe('/demo');
    expect(screen.getByRole('link', { name: 'Leads' }).getAttribute('href')).toBe('/demo/leads');
    expect(screen.getByRole('link', { name: 'Customers' }).getAttribute('href')).toBe(
      '/demo/customers',
    );
    expect(screen.getByRole('link', { name: 'Team' }).getAttribute('href')).toBe('/demo/team');
    expect(screen.getByRole('link', { name: 'Properties' }).getAttribute('href')).toBe(
      '/demo/properties',
    );
    expect(screen.getByRole('link', { name: 'Visits' }).getAttribute('href')).toBe('/demo/visits');
    expect(screen.getByRole('link', { name: 'Follow-ups' }).getAttribute('href')).toBe(
      '/demo/followups',
    );
    expect(screen.getByRole('link', { name: 'Activity' }).getAttribute('href')).toBe(
      '/demo/activity',
    );

    // Exit Demo navigates to /login without hitting /api/auth/logout
    fireEvent.click(screen.getByRole('button', { name: /Exit Demo/i }));
    expect(pushMock).toHaveBeenCalledWith('/login');

    // Update availability locally -> saved in localStorage without fetch()
    const availabilitySelect = screen.getByLabelText(/My Availability/i) as HTMLSelectElement;
    fireEvent.change(availabilitySelect, { target: { value: 'on_break' } });

    await waitFor(() => {
      expect(availabilitySelect.value).toBe('on_break');
    });
    const stored = JSON.parse(window.localStorage.getItem(DEMO_STORAGE_KEY) ?? '{}');
    expect(stored.dataset.staff[0].availability_status).toBe('on_break');

    // Reset Demo Data restores initial snapshot
    fireEvent.click(screen.getByRole('button', { name: /Reset Demo Data/i }));
    await waitFor(() => {
      expect(
        screen.getByText(/Demo data restored to its initial synthetic snapshot/i),
      ).toBeTruthy();
      expect((screen.getByLabelText(/My Availability/i) as HTMLSelectElement).value).toBe(
        'available',
      );
    });

    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('disables live AI analysis on lead detail, supports local mutations, and scopes role views', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    mockedPathname = '/demo/leads/40000000-0000-4000-8000-000000000001';

    render(
      <DemoShellLayout initialNowMs={FIXED_NOW_MS}>
        <DemoLeadDetailPage />
      </DemoShellLayout>,
    );

    // Customer & matching properties render
    expect(screen.getByRole('heading', { name: 'Ananya Krishnan' })).toBeTruthy();
    expect(screen.getByText(/Matching Available Properties \(1\)/i)).toBeTruthy();
    expect(screen.getAllByText(/Malabar Crest Villa/i).length).toBeGreaterThanOrEqual(1);

    // AI analysis button is disabled in demo mode
    const aiButton = screen.getByRole('button', { name: /AI Disabled in Demo/i }) as HTMLButtonElement;
    expect(aiButton.disabled).toBe(true);

    // Record a manual interaction locally
    fireEvent.change(screen.getByLabelText(/Interaction Notes/i), {
      target: { value: 'Local browser demo call log' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Save Interaction/i }));

    await waitFor(() => {
      expect(screen.getByText(/Interaction saved to browser-local demo state/i)).toBeTruthy();
      expect(screen.getByText('Local browser demo call log')).toBeTruthy();
    });

    // Switch to Salesperson View -> unassigned lead is hidden by RLS-equivalent scope
    fireEvent.click(screen.getByRole('button', { name: /Salesperson View/i }));
    await waitFor(() => {
      expect(screen.getByText(/Demo lead not found in current scope/i)).toBeTruthy();
      expect(screen.queryByRole('link', { name: 'Customers' })).toBeNull();
      expect(screen.queryByRole('link', { name: 'Team' })).toBeNull();
    });

    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('shows manager-only role guard on /demo/customers when viewing as Salesperson', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    mockedPathname = '/demo/customers';

    render(
      <DemoShellLayout initialNowMs={FIXED_NOW_MS}>
        <DemoCustomersPage />
      </DemoShellLayout>,
    );

    // Initially visible in Manager view
    expect(screen.getByRole('heading', { name: 'Customers' })).toBeTruthy();

    // Switch to Salesperson view -> blocked with switch-back control
    fireEvent.click(screen.getByRole('button', { name: /Salesperson View/i }));
    await waitFor(() => {
      expect(screen.getByText(/Manager Role Required/i)).toBeTruthy();
    });

    // Switch back via guard button
    fireEvent.click(screen.getByRole('button', { name: /Switch to Demo Manager View/i }));
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Customers' })).toBeTruthy();
    });

    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
