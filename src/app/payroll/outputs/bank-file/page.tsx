/**
 * Bank File Generation — select a payroll run and template, download the
 * bank transfer file. Shows who is left out for missing bank details.
 */

'use client';

import { Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { PageHeader } from '@/components/ui';
import BankFileGenerator from '@/components/payroll/BankFileGenerator';

export default function BankFilePage() {
  return (
    <Suspense fallback={<div className="text-sm" style={{ color: 'var(--text-secondary)' }}>Loading…</div>}>
      <BankFileContent />
    </Suspense>
  );
}

function BankFileContent() {
  const runId = Number(useSearchParams().get('runId')) || '';
  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Payroll"
        title="Bank File Generation"
        description={
          <>
            Generate a bank transfer file for an approved payroll run. Configure templates under{' '}
            <Link href="/masters/bank-file-templates" className="underline">Masters {'>'} Bank File Templates</Link>.
          </>
        }
      />
      <BankFileGenerator initialRunId={runId} />
    </div>
  );
}
