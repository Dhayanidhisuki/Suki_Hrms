'use client';

/**
 * Security desk — the gate operator's whole world in one screen: scan a QR,
 * see the visitor, capture the live photo, check in or out. Expired QRs offer
 * a one-tap extension request to the original approver. No lists, no masters,
 * no settings — deliberately minimal.
 */

import { useState } from 'react';
import { PageHeader } from '@/components/ui';
import GateScanBox from '@/components/visitor/GateScanBox';
import { ScanLine } from 'lucide-react';

export default function SecurityDeskPage() {
  const [mode, setMode] = useState<'check-in' | 'check-out'>('check-in');

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <PageHeader
        eyebrow="Visitor"
        title="Security Desk"
        description="Scan the visitor's QR, verify, capture photo and check them in or out."
      />

      <div className="flex gap-2">
        {(['check-in', 'check-out'] as const).map((m) => (
          <button
            key={m}
            type="button"
            onClick={() => setMode(m)}
            className="flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition-colors"
            style={
              mode === m
                ? { backgroundColor: 'var(--primary)', color: '#fff' }
                : { backgroundColor: 'var(--bg-subtle)', color: 'var(--text-secondary)', border: '1px solid var(--border-main)' }
            }
          >
            <ScanLine className="h-4 w-4" />
            {m === 'check-in' ? 'Check In' : 'Check Out'}
          </button>
        ))}
      </div>

      <GateScanBox mode={mode} />
    </div>
  );
}
