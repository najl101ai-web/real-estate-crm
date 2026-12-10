'use client';

import React from 'react';
import { AlertBanner } from '@/components/ui/Feedback';
import { ui } from '@/components/ui/Styles';

export default function CrmError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="mx-auto max-w-xl space-y-4 py-12">
      <AlertBanner
        tone="error"
        title="Unable to load CRM view"
        message="An error occurred while reading scoped data. Try refreshing or check your connection."
      />
      <button type="button" onClick={() => reset()} className={ui.btnPrimary}>
        Retry
      </button>
    </div>
  );
}
