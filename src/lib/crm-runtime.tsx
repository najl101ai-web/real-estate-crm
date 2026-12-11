'use client';

import { createContext, useContext } from 'react';
import type { DemoMutationResponse } from '@/lib/demo-store';

export interface CrmRuntimeContextValue {
  isDemo: boolean;
  basePath: string;
  href: (path: string) => string;
  demoMutate:
    | ((endpoint: string, method: string, payload: unknown) => Promise<DemoMutationResponse>)
    | null;
}

export function resolveCrmHref(basePath: string, path: string): string {
  if (!basePath) return path;
  if (path === '/') return basePath;
  if (path.startsWith('/?')) return `${basePath}${path.slice(1)}`;
  if (path === basePath || path.startsWith(`${basePath}/`)) return path;
  if (path.startsWith('/')) return `${basePath}${path}`;
  return path;
}

const DEFAULT_RUNTIME: CrmRuntimeContextValue = {
  isDemo: false,
  basePath: '',
  href: (path: string) => path,
  demoMutate: null,
};

export const CrmRuntimeContext = createContext<CrmRuntimeContextValue>(DEFAULT_RUNTIME);

export function useCrmRuntime(): CrmRuntimeContextValue {
  return useContext(CrmRuntimeContext);
}

export async function performCrmMutation<T = unknown>(
  runtime: CrmRuntimeContextValue,
  endpoint: string,
  method: 'POST' | 'PATCH',
  payload: unknown,
): Promise<{ ok: boolean; status: number; message?: string; data?: T }> {
  if (runtime.isDemo && runtime.demoMutate) {
    const res = await runtime.demoMutate(endpoint, method, payload);
    return {
      ok: res.ok,
      status: res.status,
      message: res.message,
      data: res.data as T | undefined,
    };
  }

  const res = await fetch(endpoint, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const json = (await res.json()) as { ok?: boolean; message?: string; data?: T };
  return {
    ok: res.ok && Boolean(json.ok),
    status: res.status,
    message: json.message,
    data: json.data,
  };
}
