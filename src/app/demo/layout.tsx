import React from 'react';
import type { Metadata } from 'next';
import { DemoShellLayout } from '@/components/demo/DemoShellLayout';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Interactive Demo — Real Estate Sales Operations CRM',
  description:
    'Public portfolio demo mode running exclusively on synthetic, browser-local data with live AI and automations disabled.',
};

async function getRequestNowMs(): Promise<number> {
  return Date.now();
}

export default async function DemoLayout({ children }: { children: React.ReactNode }) {
  const initialNowMs = await getRequestNowMs();
  return <DemoShellLayout initialNowMs={initialNowMs}>{children}</DemoShellLayout>;
}
