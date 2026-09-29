/**
 * Reports > Business > Bonus — accounting-year bonus register over the
 * BonusRecord rows the bonus batch calculation produced
 * (GET /api/bonus/records?acYear=, payroll.bonus.view).
 */

'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import { Button, DataTable, PageHeader, SearchableSelect, SectionCard, Spinner, StatusBadge, statusTone, useToast, type Column } from '@/components/ui';
import { exportCsv } from '@/lib/downloadUrl';
import { inr } from '@/lib/payrollSummaryTypes';

interface BonusRow {
  id: number;
  employee: { oldEmployeeCode: string | null; firstName: string; lastName: string };
  acYear: number;
  currentGross: number;
  currentBasic: number;
  bonusAmount: number;
  eligibilityStatus: string;
  eligibilityReason: string | null;
  calculationType: string;
  status: string;
}

const CURRENT_YEAR = new Date().getUTCFullYear();

export default function BonusReportPage() {
  const toast = useToast();
  const [acYear, setAcYear] = useState(CURRENT_YEAR);
  const [rows, setRows] = useState<BonusRow[]>([]);
  const [loading, setLoading] = useState(false);

  const yearOptions = useMemo(
    () => Array.from({ length: 5 }, (_, i) => ({ label: `${CURRENT_YEAR - i}`, value: CURRENT_YEAR - i })),
    []
  );

  const load = useCallback(async (year: number) => {
    setLoading(true);
    try {
      const res = await fetch(`/api/bonus/records?acYear=${year}`);
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error ?? 'Failed to load bonus records');
      setRows(j.data ?? []);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load bonus records');
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    void load(acYear);
  }, [acYear, load]);

  const columns: Column<BonusRow>[] = useMemo(() => [
    { key: 'code', label: 'Code', render: (r) => <span className="font-mono text-xs">{r.employee.oldEmployeeCode ?? '—'}</span> },
    { key: 'employee', label: 'Employee', render: (r) => `${r.employee.firstName} ${r.employee.lastName}`.trim() },
    { key: 'gross', label: 'Gross', numeric: true, numericValue: (r) => r.currentGross, render: (r) => inr(r.currentGross) },
    { key: 'basic', label: 'Basic', numeric: true, numericValue: (r) => r.currentBasic, render: (r) => inr(r.currentBasic) },
    { key: 'bonusAmount', label: 'Bonus', numeric: true, numericValue: (r) => r.bonusAmount, render: (r) => inr(r.bonusAmount) },
    { key: 'eligibilityStatus', label: 'Eligibility', render: (r) => r.eligibilityStatus.replace(/_/g, ' '), warn: (r) => r.eligibilityStatus !== 'ELIGIBLE' },
    { key: 'calculationType', label: 'Basis', render: (r) => r.calculationType.replace(/_/g, ' ') },
    { key: 'status', label: 'Status', render: (r) => <StatusBadge tone={statusTone(r.status.toLowerCase())}>{r.status}</StatusBadge> },
  ], []);

  const total = useMemo(() => rows.reduce((s, r) => s + (r.eligibilityStatus === 'ELIGIBLE' ? r.bonusAmount : 0), 0), [rows]);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Reports · Business"
        title="Bonus Report"
        description="Accounting-year bonus register — eligibility, basis and amount per employee."
      />

      <SectionCard title="Accounting Year" actions={
          <Button variant="primary" size="sm" onClick={() => exportCsv(`bonus_ay${acYear}`, ['Code', 'Employee', 'Gross', 'Basic', 'Bonus', 'Eligibility', 'Basis', 'Status'], rows.map((r) => [r.employee.oldEmployeeCode ?? '', `${r.employee.firstName} ${r.employee.lastName}`.trim(), r.currentGross, r.currentBasic, r.bonusAmount, r.eligibilityStatus, r.calculationType, r.status]))}>
            Export CSV
          </Button>
        }>
        <div className="w-48">
          <div className="mb-1 text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>Accounting Year</div>
          <SearchableSelect options={yearOptions} value={acYear} onChange={(v) => setAcYear(Number(v))} />
        </div>
      </SectionCard>

      <SectionCard title={`Bonus — AY ${acYear}`}>
        {loading ? (
          <div className="flex justify-center py-10"><Spinner /></div>
        ) : (
          <>
            <DataTable columns={columns} data={rows} emptyMessage="No bonus records for this accounting year — run the bonus batch under Payroll > Processing > Bonus." />
            {rows.length > 0 && (
              <div className="mt-3 flex justify-end gap-6 border-t pt-3 text-sm font-semibold" style={{ borderColor: 'var(--border-main)', color: 'var(--text-primary)' }}>
                <span>Eligible bonus total: {inr(total)}</span>
              </div>
            )}
          </>
        )}
      </SectionCard>
    </div>
  );
}
