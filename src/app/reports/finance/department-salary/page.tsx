/**
 * Reports > Finance > Department-wise Salary Details (KUN
 * "11_DEPARTMENTWISE-VALUEWISE") — the salary band break-up: employee count
 * per department per gross-salary band.
 */

'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import { MonthlyRunPeriod, DataTable, PageHeader, PreviewButton, SearchableSelect, SectionCard, Spinner, useToast, type Column, ExportExcelButton, xlsxPreviewSource } from '@/components/ui';
import { useReportExportOrder } from '@/components/ui/ReportColumnPicker';

interface Run { id: number; year: number; month: number; status: string }

interface BandRow {
  id: number;
  department: string;
  bands: number[];
  total: number;
}

export default function DepartmentSalaryBandsPage() {
  const toast = useToast();
  const [runs, setRuns] = useState<Run[]>([]);
  const [runId, setRunId] = useState<number | ''>('');
  const [bandLabels, setBandLabels] = useState<string[]>([]);
  const [rows, setRows] = useState<BandRow[]>([]);
  const [totals, setTotals] = useState<number[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    fetch('/api/payroll/runs')
      .then(async (r) => {
        if (!r.ok) throw new Error('Failed to load runs');
        return r.json();
      })
      .then((j) => setRuns((j.data ?? j).filter((r: Run) => ['CALCULATED', 'APPROVED', 'LOCKED', 'POSTED'].includes(r.status))))
      .catch(() => toast.error('Failed to load payroll runs'));
  }, [toast]);

  const load = useCallback(async (id: number) => {
    setLoading(true);
    try {
      const res = await fetch(`/api/reports/payroll/salary-bands?runId=${id}`);
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error ?? 'Failed to load salary bands');
      setBandLabels(j.bands ?? []);
      setRows(j.rows ?? []);
      setTotals(j.totals ?? []);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load');
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    if (runId) void load(Number(runId));
  }, [runId, load]);

  const columns = useMemo<Column<BandRow>[]>(() => [
    { key: 'department', label: 'Department Wise', sortable: true, render: (r) => <span className="font-medium">{r.department}</span> },
    ...bandLabels.map((label, i) => ({
      key: `band${i}`,
      label: `${label}${i === bandLabels.length - 1 ? '' : 'k'}`,
      numeric: true,
      numericValue: (r: BandRow) => r.bands[i] ?? 0,
      render: (r: BandRow) => (r.bands[i] === 0 ? <span style={{ color: 'var(--text-muted)' }}>—</span> : r.bands[i]),
    })),
    { key: 'total', label: 'Total', numeric: true, numericValue: (r) => r.total, render: (r) => <span className="font-semibold">{r.total}</span> },
  ], [bandLabels]);

  // The CSV follows the table as the user arranged it (Columns menu / header drag).
  const arrangeExport = useReportExportOrder();
  const csvUrl = arrangeExport.url(`/api/reports/payroll/salary-bands?runId=${runId}&format=csv`);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Reports · Finance"
        title="Department-wise Salary Details"
        description="Salary break-up — employee count per department per gross-salary band (in thousands)."
        actions={
          <>
            <div className="w-56">
              <SearchableSelect
                options={runs.map((r) => ({ value: r.id, label: `${r.year}-${String(r.month).padStart(2, '0')} (${r.status})` }))}
                value={runId}
                onChange={(v) => setRunId(v === '' ? '' : Number(v))}
                placeholder="Select a run…"
              />
            </div>
            <MonthlyRunPeriod run={runs.find((r) => r.id === Number(runId))} />
            {runId && (
              <>
                <PreviewButton source={xlsxPreviewSource(csvUrl, { title: 'Department-wise Salary Details', fileName: `salary-bands-${runId}.xlsx` })} title="Department-wise Salary Details" fileName={`salary-bands-${runId}.xlsx`} />
                <ExportExcelButton source={csvUrl} title={'Department-wise Salary Details'} fileName={`salary-bands-${runId}.xlsx`} variant="primary" size="sm" />
              </>
            )}
          </>
        }
      />

      {runId && (
        <SectionCard title="Salary Band Matrix">
          {loading ? (
            <div className="flex justify-center py-10"><Spinner /></div>
          ) : (
            <>
              <DataTable zebra columns={columns} data={rows} emptyMessage="No payroll lines for this run." />
              {rows.length > 0 && (
                <div className="mt-3 flex flex-wrap justify-end gap-4 border-t pt-3 text-sm font-semibold" style={{ borderColor: 'var(--border-main)', color: 'var(--text-primary)' }}>
                  {bandLabels.map((b, i) => (
                    <span key={b}>{b}k: {totals[i]}</span>
                  ))}
                  <span>Total: {totals.reduce((s, c) => s + c, 0)}</span>
                </div>
              )}
            </>
          )}
        </SectionCard>
      )}
    </div>
  );
}
