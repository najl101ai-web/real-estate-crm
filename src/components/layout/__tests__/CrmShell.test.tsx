// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { CrmShell } from '@/components/layout/CrmShell';
import type { SafeStaffMember } from '@/types/database';

vi.mock('next/navigation', () => ({
  usePathname: () => '/leads',
  useRouter: () => ({
    push: vi.fn(),
    refresh: vi.fn(),
  }),
}));

const makeStaff = (role: 'manager' | 'salesperson'): SafeStaffMember => ({
  id: '11111111-1111-4111-8111-111111111111',
  full_name: role === 'manager' ? 'Demo Manager' : 'Demo Salesperson',
  email: `${role}@example.com`,
  phone: null,
  specialization: null,
  service_areas: 'Kozhikode',
  is_active: true,
  role,
  availability_status: 'available',
  availability_updated_at: '2026-12-05T07:00:00Z',
  created_at: '2026-12-01T00:00:00Z',
  updated_at: '2026-12-05T07:00:00Z',
});

describe('CrmShell sticky full-height sidebar layout', () => {
  afterEach(() => {
    cleanup();
  });

  it('pins desktop sidebar to full viewport height with independent nav scroll and anchored footer for manager', () => {
    const { container } = render(
      <CrmShell staff={makeStaff('manager')}>
        <div style={{ height: '3000px' }}>Long page content</div>
      </CrmShell>,
    );

    const aside = container.querySelector('aside');
    expect(aside).not.toBeNull();
    expect(aside?.className).toContain('lg:sticky');
    expect(aside?.className).toContain('lg:top-0');
    expect(aside?.className).toContain('lg:h-screen');
    expect(aside?.className).toContain('lg:self-start');

    const nav = aside?.querySelector('nav');
    expect(nav?.className).toContain('min-h-0');
    expect(nav?.className).toContain('flex-1');
    expect(nav?.className).toContain('overflow-y-auto');
    expect(nav?.className).toContain('overflow-x-hidden');

    const header = container.querySelector('header');
    expect(header?.className).toContain('sticky');
    expect(header?.className).toContain('top-0');

    expect(screen.getByText('Demo Manager')).toBeTruthy();
    expect(screen.getByRole('button', { name: /Sign out/i })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Notification failures' })).toBeTruthy();
  });

  it('preserves salesperson navigation and mobile drawer toggle behavior', () => {
    const { container } = render(
      <CrmShell staff={makeStaff('salesperson')}>
        <p>Short page</p>
      </CrmShell>,
    );

    expect(screen.getByRole('link', { name: 'My leads' })).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Notification failures' })).toBeNull();
    expect(container.querySelector('.fixed.inset-0.z-50')).toBeNull();

    // Open mobile drawer
    fireEvent.click(screen.getByRole('button', { name: /Open navigation menu/i }));
    const drawer = container.querySelector('.fixed.inset-0.z-50');
    expect(drawer).not.toBeNull();
    expect(drawer?.querySelector('.h-full.w-72')).not.toBeNull();
    expect(screen.getAllByRole('button', { name: /Close navigation menu/i })).toHaveLength(2);

    // Close with Escape
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(container.querySelector('.fixed.inset-0.z-50')).toBeNull();
    expect(screen.getAllByRole('button', { name: /Close navigation menu/i })).toHaveLength(1);
  });

  it('evaluates 4-hour availability staleness consistently using serverNowMs', () => {
    const staff = makeStaff('salesperson');
    // availability_updated_at is 2026-12-05T07:00:00Z; at 10:30:00Z (3.5h later) it is NOT stale
    const { rerender } = render(
      <CrmShell staff={staff} serverNowMs={Date.parse('2026-12-05T10:30:00Z')}>
        <p>Fresh availability</p>
      </CrmShell>,
    );
    expect(screen.queryByText(/Stale \(>4h\)/i)).toBeNull();

    // When serverNowMs is 11:05:00Z (4h05m later), initial render deterministically shows Stale (>4h)
    rerender(
      <CrmShell
        key="stale-check"
        staff={staff}
        serverNowMs={Date.parse('2026-12-05T11:05:00Z')}
      >
        <p>Stale availability</p>
      </CrmShell>,
    );
    expect(screen.getByText(/Stale \(>4h\)/i)).toBeTruthy();
  });
});
