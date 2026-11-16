'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import { PeriodBadge, DataTable, PageHeader, PreviewButton, SearchableSelect, SectionCard, Spinner, useToast, type Column, ExportExcelButton, xlsxPreviewSource } from '@/components/ui';
import { usePersistedState } from '@/hooks/usePersistedState';
import { useReportExportOrder } from '@/components/ui/ReportColumnPicker';

interface MonthRow {
  id: number;
  label: string;
  headcount: number;
  budget: number | null;
  actual: number;
  variance: number | null;
  variancePct: number | null;
}

const CURRENT_FY = (() => {
  const d = new Date();
  return d.getUTCMonth() >= 3 ? d.getUTCFullYear() : d.getUTCFullYear() - 1;
})();

const fmt = (n: number | null) => (n === null ? '—' : n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));

export default function BudgetReportPage() {
  const toast = useToast();
  const [fy, setFy] = usePersistedState('fy', CURRENT_FY);
  const [months, setMonths] = useState<MonthRow[]>([]);
  const [grand, setGrand] = useState<{ budget: number; actual: number; budgetedActual?: number; variance: number; variancePct: number | null } | null>(null);
  const [loading, setLoading] = useState(false);

  const fyOptions = useMemo(
    () => Array.from({ length: 6 }, (_, i) => ({ label: `FY ${CURRENT_FY - i}–${(CURRENT_FY - i + 1) % 100}`, value: CURRENT_FY - i })),
    []
  );

  const load = useCallback(async (year: number) => {
    setLoading(true);
    try {
      const res = await fetch(`/api/reports/business/budget?financialYear=${year}`);
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error ?? 'Failed to load report');
      setMonths(j.months ?? []);
      setGrand(j.grand ?? null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load report');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    const t = setTimeout(() => void load(fy), 0);
    return () => clearTimeout(t);
  }, [fy, load]);

  const columns: Column<MonthRow>[] = useMemo(() => [
    { key: 'label', label: 'Month' },
    { key: 'headcount', label: 'Headcount', numeric: true, numericValue: (r) => r.headcount },
    { key: 'budget', label: 'Budget', numeric: true, numericValue: (r) => r.budget ?? 0, render: (r) => fmt(r.budget) },
    { key: 'actual', label: 'Actual Cost', numeric: true, numericValue: (r) => r.actual, render: (r) => fmt(r.actual) },
    {
      key: 'variance', label: 'Variance', numeric: true, numericValue: (r) => r.variance ?? 0,
      render: (r) => (
        <span style={{ color: r.variance !== null && r.variance > 0 ? 'var(--color-danger-text)' : 'var(--text-primary)', fontWeight: r.variance !== null && r.variance > 0 ? 600 : 400 }}>
          {fmt(r.variance)}
        </span>
      ),
    },
    {
      key: 'variancePct', label: 'Variance %', numeric: true, numericValue: (r) => r.variancePct ?? 0,
      render: (r) => (
        <span style={{ color: r.variancePct !== null && r.variancePct > 0 ? 'var(--color-danger-text)' : 'var(--text-primary)' }}>
          {r.variancePct === null ? '—' : `${r.variancePct}%`}
        </span>
      ),
    },
  ], []);

  // Export follows the table as the user arranged it (Columns menu / header drag).
  const arrangeExport = useReportExportOrder();
  const exportHeaders = ['Month', 'Headcount', 'Budget', 'Actual Cost', 'Variance', 'Variance %'];
  const exportRows = () => months.map((m) => [m.label, m.headcount, m.budget ?? '', m.actual, m.variance ?? '', m.variancePct ?? '']);
  const exportFile = () => {
    const t = arrangeExport.table(exportHeaders, exportRows());
    return [t.headers, t.rows] as const;
  };

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Reports · Business"
        title="Budget Report"
        description="Company-level budget vs actual salary cost, month by month across the financial year."
        actions={<PeriodBadge kind="fy" />}
      />

      <SectionCard title="Financial Year" actions={
          <>
            <PreviewButton source={xlsxPreviewSource(exportFile, { title: `Budget vs Actual — FY ${fy}–${(fy + 1) % 100}`, fileName: `budget_report_fy${fy}.xlsx` })} disabled={!months.length} title={`Budget vs Actual — FY ${fy}–${(fy + 1) % 100}`} fileName={`budget_report_fy${fy}.xlsx`} />
            <ExportExcelButton source={exportFile} title={`Budget vs Actual — FY ${fy}–${(fy + 1) % 100}`} fileName={`budget_report_fy${fy}.xlsx`} variant="primary" size="sm" />
          </>
        }>
        <div className="w-48">
          <div className="mb-1 text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>Financial Year</div>
          <SearchableSelect options={fyOptions} value={fy} onChange={(v) => setFy(Number(v))} />
        </div>
      </SectionCard>

      <SectionCard title={`Budget vs Actual — FY ${fy}–${(fy + 1) % 100}`}>
        {loading ? (
          <div className="flex justify-center py-10"><Spinner /></div>
        ) : (
          <>
            <DataTable zebra columns={columns} data={months} emptyMessage="No budget or payroll data for this year." />
            {grand && (
              <div className="mt-3 flex flex-wrap justify-end gap-6 border-t pt-3 text-sm font-semibold" style={{ borderColor: 'var(--border-main)', color: 'var(--text-primary)' }}>
                <span>Actual (all months): {fmt(grand.actual)}</span>
                <span>Budget: {fmt(grand.budget)}</span>
                <span>Actual (budgeted months): {fmt(grand.budgetedActual ?? grand.actual)}</span>
                <span>Variance: {fmt(grand.variance)}</span>
                <span>Variance %: {grand.variancePct === null ? '—' : `${grand.variancePct}%`}</span>
              </div>
            )}
          </>
        )}
      </SectionCard>
    </div>
  );
}
