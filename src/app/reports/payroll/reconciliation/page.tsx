/**
 * Reports > Payroll > Salary Reconciliation — month-over-month movement of
 * every pay head (KUN "Reconciliation Report" format): previous month (A),
 * additions from joined employees, deletions from leavers, increments and
 * changes, arriving at the current month (B).
 */

'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import { PeriodFilter, DataTable, KPICard, KPIGrid, PageHeader, PreviewButton, SectionCard, Spinner, useToast, type Column, ExportExcelButton, xlsxPreviewSource } from '@/components/ui';
import { inr } from '@/lib/payrollSummaryTypes';
import { usePersistedState } from '@/hooks/usePersistedState';
import { useReportExportOrder } from '@/components/ui/ReportColumnPicker';
import { monthPeriod } from '@/lib/reportPeriod';

interface MovementRow {
  id: number;
  component: string;
  type: string;
  prevTotal: number;
  additions: number;
  deletions: number;
  changes: number;
  currentTotal: number;
}

interface MovementData {
  period: { year: number; month: number };
  previous: { year: number; month: number } | null;
  headcount: { previous: number; joined: number; left: number; current: number };
  rows: MovementRow[];
  totals: { prevTotal: number; additions: number; deletions: number; changes: number; currentTotal: number };
}


export default function SalaryReconciliationPage() {
  const toast = useToast();
  const [year, setYear] = usePersistedState('year', new Date().getFullYear());
  const [month, setMonth] = usePersistedState('month', new Date().getMonth() + 1);
  const [data, setData] = useState<MovementData | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/reports/payroll/reconciliation-movement?year=${year}&month=${month}`);
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error ?? 'Failed to load reconciliation');
      setData(j);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load');
      setData(null);
    } finally {
      setLoading(false);
    }
  }, [year, month, toast]);

  useEffect(() => {
    void load();
  }, [load]);

  // The file follows the table as the user arranged it (Columns menu / header drag).
  const arrangeExport = useReportExportOrder();
  const csvUrl = arrangeExport.url(`/api/reports/payroll/reconciliation-movement?year=${year}&month=${month}&format=csv`, { table: 'Pay-head movement' });

  const columns = useMemo<Column<MovementRow>[]>(() => [
    { key: 'component', label: 'Pay Head', sortable: true },
    { key: 'type', label: 'Type', render: (r) => <span className="text-xs" style={{ color: 'var(--text-muted)' }}>{r.type.replace(/_/g, ' ')}</span> },
    { key: 'prevTotal', label: 'Prev Month (A)', numeric: true, numericValue: (r) => r.prevTotal, render: (r) => inr(r.prevTotal) },
    { key: 'additions', label: 'Additions (Joined)', numeric: true, numericValue: (r) => r.additions, render: (r) => <span style={{ color: 'var(--color-success-text)' }}>{inr(r.additions)}</span> },
    { key: 'deletions', label: 'Deletions (Left)', numeric: true, numericValue: (r) => r.deletions, render: (r) => <span style={{ color: 'var(--color-danger-text)' }}>-{inr(r.deletions)}</span> },
    { key: 'changes', label: 'Increments / Changes', numeric: true, numericValue: (r) => r.changes, render: (r) => <span style={{ color: r.changes >= 0 ? 'var(--color-success-text)' : 'var(--color-danger-text)' }}>{r.changes >= 0 ? '+' : ''}{inr(r.changes)}</span> },
    { key: 'currentTotal', label: 'Current Month (B)', numeric: true, numericValue: (r) => r.currentTotal, render: (r) => <span className="font-semibold">{inr(r.currentTotal)}</span> },
  ], []);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Reports · Payroll"
        title="Salary Reconciliation"
        description="Month-over-month movement of every pay head — previous month, additions from joiners, deletions from leavers, increments and changes, arriving at the current month."
        actions={
          <>
            <PeriodFilter value={monthPeriod(year, month)} onChange={(p) => { setYear(p.year); setMonth(p.month); }} modes={['month']} />
            <PreviewButton source={xlsxPreviewSource(csvUrl, { title: `Salary Reconciliation — ${month}/${year}`, fileName: `salary-reconciliation-${year}-${month}.xlsx` })} title={`Salary Reconciliation — ${month}/${year}`} fileName={`salary-reconciliation-${year}-${month}.xlsx`} />
            <ExportExcelButton source={csvUrl} title={`Salary Reconciliation — ${month}/${year}`} fileName={`salary-reconciliation-${year}-${month}.xlsx`} variant="primary" size="sm" />
          </>
        }
      />

      {loading ? (
        <div className="flex justify-center py-10"><Spinner /></div>
      ) : !data ? (
        <Alert404 />
      ) : (
        <>
          <KPIGrid columns={4}>
            <KPICard label={`Headcount — ${data.previous ? `${data.previous.month}/${data.previous.year}` : 'prev'}`} value={data.headcount.previous} tone="info" />
            <KPICard label="Joined" value={data.headcount.joined} tone="success" />
            <KPICard label="Left" value={data.headcount.left} tone="danger" />
            <KPICard label={`Headcount — ${data.period.month}/${data.period.year}`} value={data.headcount.current} tone="accent" />
          </KPIGrid>

          <SectionCard title={`Pay-head movement${data.previous ? ` — ${data.previous.month}/${data.previous.year} → ${data.period.month}/${data.period.year}` : ''}`}>
            <DataTable clientPaging zebra columns={columns} data={data.rows} emptyMessage="No payroll components for this period." />
            {data.rows.length > 0 && (
              <div className="mt-3 flex flex-wrap justify-end gap-6 border-t pt-3 text-sm font-semibold" style={{ borderColor: 'var(--border-main)', color: 'var(--text-primary)' }}>
                <span>(A) {inr(data.totals.prevTotal)}</span>
                <span style={{ color: 'var(--color-success-text)' }}>+{inr(data.totals.additions)}</span>
                <span style={{ color: 'var(--color-danger-text)' }}>−{inr(data.totals.deletions)}</span>
                <span>{data.totals.changes >= 0 ? '+' : ''}{inr(data.totals.changes)}</span>
                <span>(B) {inr(data.totals.currentTotal)}</span>
              </div>
            )}
          </SectionCard>
        </>
      )}
    </div>
  );
}

function Alert404() {
  return (
    <SectionCard title="Salary Reconciliation">
      <p className="py-8 text-center text-sm" style={{ color: 'var(--text-muted)' }}>
        Select a period with a processed payroll run — the report also needs the previous month run for comparison.
      </p>
    </SectionCard>
  );
}
