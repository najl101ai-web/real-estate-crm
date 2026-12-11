'use client';

import React, {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  useSyncExternalStore,
} from 'react';
import { CrmRuntimeContext, resolveCrmHref, type CrmRuntimeContextValue } from '@/lib/crm-runtime';
import { createInitialDemoDataset, type DemoDataset } from '@/lib/demo-data';
import {
  DEMO_STORAGE_KEY,
  applyDemoMutation,
  clearPersistedDemoState,
  getDemoActor,
  getScopedDemoDataset,
  loadPersistedDemoState,
  savePersistedDemoState,
  type DemoMutationResponse,
  type PersistedDemoState,
} from '@/lib/demo-store';
import type { SafeStaffMember, StaffRole } from '@/types/database';

export interface DemoContextValue {
  activeRole: StaffRole;
  currentStaff: SafeStaffMember;
  rawDataset: DemoDataset;
  scopedDataset: DemoDataset;
  nowMs: number;
  resetCount: number;
  resetNotice: string | null;
  switchRole: (role: StaffRole) => void;
  resetDemo: () => void;
  dismissResetNotice: () => void;
}

const DemoContext = createContext<DemoContextValue | null>(null);

export function useDemo(): DemoContextValue {
  const ctx = useContext(DemoContext);
  if (!ctx) {
    throw new Error('useDemo must be used within DemoProvider');
  }
  return ctx;
}

const listeners = new Set<() => void>();
let cachedClientRaw: string | null | undefined;
let cachedClientInitialNowMs: number | undefined;
let cachedClientSnapshot: PersistedDemoState | undefined;

let cachedServerNowMs: number | undefined;
let cachedServerSnapshot: PersistedDemoState | undefined;

function emitDemoStoreChange() {
  for (const listener of listeners) {
    listener();
  }
}

function subscribeDemoStore(listener: () => void): () => void {
  listeners.add(listener);
  if (typeof window === 'undefined') {
    return () => {
      listeners.delete(listener);
    };
  }
  const onStorage = (e: StorageEvent) => {
    if (e.key === null || e.key === DEMO_STORAGE_KEY) {
      cachedClientRaw = undefined;
      listener();
    }
  };
  window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', onStorage);
  };
}

function getDemoClientSnapshot(initialNowMs: number): PersistedDemoState {
  const raw = typeof window !== 'undefined' ? window.localStorage.getItem(DEMO_STORAGE_KEY) : null;
  if (
    cachedClientSnapshot &&
    cachedClientRaw === raw &&
    cachedClientInitialNowMs === initialNowMs
  ) {
    return cachedClientSnapshot;
  }
  const loaded = loadPersistedDemoState(initialNowMs);
  cachedClientRaw = raw;
  cachedClientInitialNowMs = initialNowMs;
  cachedClientSnapshot = loaded;
  return loaded;
}

function getDemoServerSnapshot(initialNowMs: number): PersistedDemoState {
  if (cachedServerSnapshot && cachedServerNowMs === initialNowMs) {
    return cachedServerSnapshot;
  }
  cachedServerNowMs = initialNowMs;
  cachedServerSnapshot = {
    version: 1,
    activeRole: 'manager',
    dataset: createInitialDemoDataset(initialNowMs),
  };
  return cachedServerSnapshot;
}

function writeDemoStoreState(next: PersistedDemoState, initialNowMs: number): void {
  savePersistedDemoState(next);
  cachedClientRaw =
    typeof window !== 'undefined' ? window.localStorage.getItem(DEMO_STORAGE_KEY) : null;
  cachedClientInitialNowMs = initialNowMs;
  cachedClientSnapshot = next;
  emitDemoStoreChange();
}

export function DemoProvider({
  initialNowMs,
  children,
}: {
  initialNowMs: number;
  children: React.ReactNode;
}) {
  const state = useSyncExternalStore(
    subscribeDemoStore,
    () => getDemoClientSnapshot(initialNowMs),
    () => getDemoServerSnapshot(initialNowMs),
  );
  const [nowMs, setNowMs] = useState<number>(initialNowMs);
  const [resetCount, setResetCount] = useState(0);
  const [resetNotice, setResetNotice] = useState<string | null>(null);

  const currentStaff = useMemo(
    () => getDemoActor(state.dataset, state.activeRole),
    [state.dataset, state.activeRole],
  );

  const scopedDataset = useMemo(
    () => getScopedDemoDataset(state.dataset, currentStaff),
    [state.dataset, currentStaff],
  );

  const switchRole = useCallback(
    (role: StaffRole) => {
      const current = getDemoClientSnapshot(initialNowMs);
      writeDemoStoreState({ ...current, activeRole: role }, initialNowMs);
      setResetNotice(null);
    },
    [initialNowMs],
  );

  const resetDemo = useCallback(() => {
    const freshNow = Date.now();
    const current = getDemoClientSnapshot(initialNowMs);
    clearPersistedDemoState();
    const freshDataset = createInitialDemoDataset(freshNow);
    writeDemoStoreState(
      {
        version: 1,
        activeRole: current.activeRole,
        dataset: freshDataset,
      },
      initialNowMs,
    );
    setNowMs(freshNow);
    setResetCount((c) => c + 1);
    setResetNotice('Demo data restored to its initial synthetic snapshot.');
  }, [initialNowMs]);

  const dismissResetNotice = useCallback(() => {
    setResetNotice(null);
  }, []);

  const demoMutate = useCallback(
    async (endpoint: string, method: string, payload: unknown): Promise<DemoMutationResponse> => {
      const mutationNow = Date.now();
      const current = getDemoClientSnapshot(initialNowMs);
      const actor = getDemoActor(current.dataset, current.activeRole);
      const { nextDataset, result } = applyDemoMutation(
        current.dataset,
        actor,
        endpoint,
        method,
        payload,
        mutationNow,
      );

      if (nextDataset !== current.dataset) {
        writeDemoStoreState({ ...current, dataset: nextDataset }, initialNowMs);
        setNowMs(mutationNow);
      }

      return result;
    },
    [initialNowMs],
  );

  const runtimeValue = useMemo<CrmRuntimeContextValue>(
    () => ({
      isDemo: true,
      basePath: '/demo',
      href: (path: string) => resolveCrmHref('/demo', path),
      demoMutate,
    }),
    [demoMutate],
  );

  const demoValue = useMemo<DemoContextValue>(
    () => ({
      activeRole: state.activeRole,
      currentStaff,
      rawDataset: state.dataset,
      scopedDataset,
      nowMs,
      resetCount,
      resetNotice,
      switchRole,
      resetDemo,
      dismissResetNotice,
    }),
    [
      state.activeRole,
      currentStaff,
      state.dataset,
      scopedDataset,
      nowMs,
      resetCount,
      resetNotice,
      switchRole,
      resetDemo,
      dismissResetNotice,
    ],
  );

  return (
    <DemoContext.Provider value={demoValue}>
      <CrmRuntimeContext.Provider value={runtimeValue}>{children}</CrmRuntimeContext.Provider>
    </DemoContext.Provider>
  );
}
