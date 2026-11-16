/**
 * Reports > Finance > Comparison Statement (KUN "08_Comparision-statement") —
 * month-wise employee count, earned gross, net and incentive across the
 * financial year, each with the month-over-month difference.
 */

'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import { PeriodBadge, DataTable, PageHeader, PreviewButton, SearchableSelect, SectionCard, Spinner, useToast, type Column, ExportExcelButton, xlsxPreviewSource } from '@/components/ui';
import { useReportExportOrder } from '@/components/ui/ReportColumnPicker';
import { inr } from '@/lib/payrollSummaryTypes';
import { usePersistedState } from '@/hooks/usePersistedState';

interface StatementRow {
  id: number;
  label: string;
  employees: number | null;
  gross: number | null;
  net: number | null;
  incentive: number | null;
  diffEmployees: number | null;
  diffGross: number | null;
  diffNet: number | null;
  diffIncentive: number | null;
}

const CURRENT_FY = (() => {
  const d = new Date();
  return d.getUTCMonth() >= 3 ? d.getUTCFullYear() : d.getUTCFullYear() - 1;
})();

export default function ComparisonStatementPage() {
  const toast = useToast();
  const [fy, setFy] = usePersistedState('fy', CURRENT_FY);
  const [rows, setRows] = useState<StatementRow[]>([]);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async (year: number) => {
    setLoading(true);
    try {
      const res = await fetch(`/api/reports/payroll/comparison-statement?financialYear=${year}`);
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error ?? 'Failed to load statement');
      setRows(j.rows ?? []);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load');
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    void load(fy);
  }, [fy, load]);

  const diff = (v: number | null) =>
    v === null ? '—' : (
      <span style={{ color: v >= 0 ? 'var(--color-success-text)' : 'var(--color-danger-text)' }}>
        {v >= 0 ? '+' : ''}{typeof v === 'number' && Math.abs(v) >= 1000 ? inr(v) : v}
      </span>
    );

  const columns = useMemo<Column<StatementRow>[]>(() => [
    { key: 'label', label: 'Month', sortable: true },
    { key: 'employees', label: 'Employees', numeric: true, numericValue: (r) => r.employees ?? 0, render: (r) => r.employees ?? '—' },
    { key: 'gross', label: 'Er. Gross Salary', numeric: true, numericValue: (r) => r.gross ?? 0, render: (r) => (r.gross !== null ? inr(r.gross) : '—') },
    { key: 'net', label: 'Net Salary', numeric: true, numericValue: (r) => r.net ?? 0, render: (r) => (r.net !== null ? inr(r.net) : '—') },
    { key: 'incentive', label: 'Incentive', numeric: true, numericValue: (r) => r.incentive ?? 0, render: (r) => (r.incentive !== null ? inr(r.incentive) : '—') },
    { key: 'diffEmployees', label: 'Diff. Emp.', render: (r) => diff(r.diffEmployees) },
    { key: 'diffGross', label: 'Diff. Gross', render: (r) => r.diffGross === null ? '—' : diff(r.diffGross) },
    { key: 'diffNet', label: 'Diff. Net', render: (r) => r.diffNet === null ? '—' : diff(r.diffNet) },
    { key: 'diffIncentive', label: 'Diff. Incentive', render: (r) => r.diffIncentive === null ? '—' : diff(r.diffIncentive) },
  ], []);

  // The CSV follows the table as the user arranged it (Columns menu / header drag).
  const arrangeExport = useReportExportOrder();
  const csvUrl = arrangeExport.url(`/api/reports/payroll/comparison-statement?financialYear=${fy}&format=csv`);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Reports · Finance"
        title="Comparison Statement"
        description="Month-wise employee count, earned gross, net and incentive across the financial year, with month-over-month differences."
        actions={
          <>
            <PeriodBadge kind="fy" />
            <div className="w-48">
              <SearchableSelect
                options={[CURRENT_FY, CURRENT_FY - 1].map((y) => ({ label: `FY ${y}–${(y + 1) % 100}`, value: y }))}
                value={fy}
                onChange={(v) => setFy(Number(v))}
              />
            </div>
            <PreviewButton source={xlsxPreviewSource(csvUrl, { title: `Comparison Statement — FY ${fy}–${(fy + 1) % 100}`, fileName: `comparison-statement-${fy}.xlsx` })} title={`Comparison Statement — FY ${fy}–${(fy + 1) % 100}`} fileName={`comparison-statement-${fy}.xlsx`} />
            <ExportExcelButton source={csvUrl} title={`Comparison Statement — FY ${fy}–${(fy + 1) % 100}`} fileName={`comparison-statement-${fy}.xlsx`} variant="primary" size="sm" />
          </>
        }
      />

      <SectionCard title={`Comparison Statement — FY ${fy}–${(fy + 1) % 100}`}>
        {loading ? (
          <div className="flex justify-center py-10"><Spinner /></div>
        ) : (
          <DataTable zebra columns={columns} data={rows} emptyMessage="No payroll runs in this financial year." />
        )}
      </SectionCard>
    </div>
  );
}
