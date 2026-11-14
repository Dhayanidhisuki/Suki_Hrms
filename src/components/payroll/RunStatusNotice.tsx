'use client';

/**
 * Warning shown on payroll / statutory / finance reports when the month's
 * payroll run is not final yet (DRAFT, CALCULATED, VALIDATED, SUBMITTED).
 * Those runs can still be recalculated, so a report, payment file or return
 * built from them must not be treated as what was paid. Renders nothing for
 * APPROVED / LOCKED / POSTED runs.
 */
import { Alert } from '@/components/ui';

const FINAL = ['APPROVED', 'LOCKED', 'POSTED'];

export function isFinalRunStatus(status: string | null | undefined): boolean {
  return !!status && FINAL.includes(status.toUpperCase());
}

export default function RunStatusNotice({ status, className }: { status: string | null | undefined; className?: string }) {
  if (!status || isFinalRunStatus(status)) return null;
  return (
    <div className={className ?? 'mb-3'}>
      <Alert tone="warning">
        This month&apos;s payroll is <strong>{status.toUpperCase()}</strong> — not approved yet. The figures can still change
        on recalculation; do not pay, file or post from this report until the run is approved.
      </Alert>
    </div>
  );
}
