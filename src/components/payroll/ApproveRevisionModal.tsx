'use client';

import { useEffect, useState } from 'react';
import { Alert, Button, DataTable, OverlayModal, type Column } from '@/components/ui';
import { PlannedMonthSelect, plannedMonthLabel, type PlannedMonth } from './PlannedMonthSelect';

export interface RevisionToApprove {
  id: number;
  employeeLabel: string;
  currentGross: string | number;
  revisedGross: string | number;
  effectiveFrom: string;
}

interface EstimateMonth {
  year: number;
  month: number;
  oldGross: number;
  revisedGross: number;
  grossDifference: number;
  pfArrear: number;
  esiArrear: number;
  netArrear: number;
  runStatus: string;
}
interface Estimate {
  months: EstimateMonth[];
  netArrearTotal: number;
  plannedArrear: PlannedMonth | null;
}

const rupees = (v: string | number) => `₹${Number(v).toLocaleString('en-IN')}`;

const COLUMNS: Column<EstimateMonth & { id: number }>[] = [
  { key: 'month', label: 'Month', render: (m) => `${plannedMonthLabel(m)}${m.runStatus === 'CALCULATED' ? ' *' : ''}` },
  { key: 'oldGross', label: 'Paid', numeric: true },
  { key: 'revisedGross', label: 'Revised', numeric: true },
  { key: 'pfArrear', label: 'PF', numeric: true },
  { key: 'esiArrear', label: 'ESI', numeric: true },
  { key: 'netArrear', label: 'Net Arrear', numeric: true, className: 'font-medium' },
];

/**
 * Approve a salary revision: shows the arrear it will generate and lets the
 * approver choose the payroll month it is paid in.
 */
export function ApproveRevisionModal({
  revision,
  onClose,
  onApprove,
}: {
  revision: RevisionToApprove | null;
  onClose: () => void;
  /** undefined = there is no arrear to plan. */
  onApprove: (id: number, plannedArrear: PlannedMonth | null | undefined) => Promise<void>;
}) {
  const [estimate, setEstimate] = useState<Estimate | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [planned, setPlanned] = useState<PlannedMonth | null>(null);
  const [saving, setSaving] = useState(false);
  const id = revision?.id ?? null;

  useEffect(() => {
    if (id === null) return;
    let stale = false;
    void (async () => {
      setEstimate(null);
      setFailed(null);
      setPlanned(null);
      try {
        const res = await fetch(`/api/payroll/revisions/${id}/arrear-estimate`);
        const json = await res.json().catch(() => null);
        if (stale) return;
        if (!res.ok) throw new Error(json?.error ?? 'Could not work out the arrear');
        setEstimate(json);
        setPlanned(json.plannedArrear ?? null);
      } catch (err) {
        if (!stale) setFailed(err instanceof Error ? err.message : 'Could not work out the arrear');
      }
    })();
    return () => { stale = true; };
  }, [id]);

  const hasArrear = (estimate?.months.length ?? 0) > 0;
  const openMonths = estimate?.months.filter((m) => m.runStatus === 'CALCULATED') ?? [];

  return (
    <OverlayModal
      open={revision !== null}
      title="Approve Salary Revision"
      onClose={onClose}
      size="lg"
      footer={
        <div className="flex w-full justify-end gap-2">
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant="success"
            loading={saving}
            disabled={saving || (!estimate && !failed)}
            onClick={async () => {
              if (!revision) return;
              setSaving(true);
              try {
                await onApprove(revision.id, hasArrear ? planned : undefined);
              } finally {
                setSaving(false);
              }
            }}
          >
            Approve
          </Button>
        </div>
      }
    >
      {revision && (
        <div className="flex flex-col gap-4 pb-4">
          <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
            <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>{revision.employeeLabel}</span>
            {' — gross '}{rupees(revision.currentGross)} → {rupees(revision.revisedGross)}, effective{' '}
            {new Date(revision.effectiveFrom).toLocaleDateString('en-IN', { timeZone: 'UTC' })}.
          </p>

          {failed ? (
            <Alert tone="warning">{failed}. The arrear will be calculated after approval.</Alert>
          ) : !estimate ? (
            <p className="text-sm" style={{ color: 'var(--text-muted)' }}>Working out the arrear…</p>
          ) : !hasArrear ? (
            <p className="text-sm" style={{ color: 'var(--text-muted)' }}>No arrear — payroll has not been run for any month from the effective date.</p>
          ) : (
            <>
              <DataTable columns={COLUMNS} data={estimate.months.map((m) => ({ ...m, id: m.year * 12 + m.month }))} />
              <p className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>Estimated net arrear: {rupees(estimate.netArrearTotal)}</p>
              {openMonths.length > 0 && (
                <Alert tone="warning">
                  * {openMonths.map(plannedMonthLabel).join(', ')} payroll is still open. If it is recalculated it pays the new salary, so recalculate the arrear before applying it.
                </Alert>
              )}
              <div className="flex max-w-xs flex-col gap-1.5">
                <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>Pay the arrear in</label>
                <PlannedMonthSelect value={planned} onChange={setPlanned} />
              </div>
            </>
          )}
        </div>
      )}
    </OverlayModal>
  );
}
