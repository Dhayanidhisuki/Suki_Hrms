/**
 * Reports > Payroll > PT Slab Report (KUN "Professional Tax Slab Report") —
 * employees grouped by the professional-tax amount deducted, with expandable
 * member lists.
 */

'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import { MonthlyRunPeriod, Button, DataTable, KPICard, KPIGrid, PageHeader, PreviewButton, SearchableSelect, SectionCard, Spinner, useToast, type Column, ExportExcelButton, xlsxPreviewSource } from '@/components/ui';
import { inr } from '@/lib/payrollSummaryTypes';
import { EMP_ID_LABEL } from '@/lib/employeeId';
import RunStatusNotice from '@/components/payroll/RunStatusNotice';
import { useReportExportOrder } from '@/components/ui/ReportColumnPicker';

interface Run { id: number; year: number; month: number; status: string }

interface PtGroup {
  id: number;
  ptAmount: number;
  count: number;
  totalGross: number;
  employees: Array<{ code: string; name: string; gross: number }>;
}

export default function PtSlabPage() {
  const toast = useToast();
  const [runs, setRuns] = useState<Run[]>([]);
  const [runId, setRunId] = useState<number | ''>('');
  const [rows, setRows] = useState<PtGroup[]>([]);
  const [total, setTotal] = useState<{ count: number; ptCollected: number } | null>(null);
  const [expanded, setExpanded] = useState<number | null>(null);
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
      const res = await fetch(`/api/reports/payroll/pt-slab?runId=${id}`);
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error ?? 'Failed to load PT slab report');
      setRows(j.rows ?? []);
      setTotal(j.total ?? null);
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

  // The file follows the table as the user arranged it (Columns menu / header drag).
  const arrangeExport = useReportExportOrder();
  const csvUrl = arrangeExport.url(`/api/reports/payroll/pt-slab?runId=${runId}&format=csv`, { table: 'PT Slabs' });

  const columns = useMemo<Column<PtGroup>[]>(() => [
    { key: 'ptAmount', label: 'PT Deducted', sortable: true, render: (r) => <span className="font-semibold">{inr(r.ptAmount)}</span> },
    { key: 'count', label: 'No. of Employees', numeric: true, numericValue: (r) => r.count },
    { key: 'totalGross', label: 'Total Gross', numeric: true, numericValue: (r) => r.totalGross, render: (r) => inr(r.totalGross) },
    {
      key: 'action', label: '',
      render: (r) => (
        <Button size="xs" variant={expanded === r.id ? 'primary' : 'secondary'} onClick={() => setExpanded(expanded === r.id ? null : r.id)}>
          {expanded === r.id ? 'Hide' : 'View'} Employees
        </Button>
      ),
    },
  ], [expanded]);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Reports · Payroll"
        title="PT Slab Report"
        description="Employees grouped by the professional-tax amount deducted — the slab-level view of PT for the run."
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
                <PreviewButton source={xlsxPreviewSource(csvUrl, { title: 'PT Slab Report', fileName: `pt-slab-${runId}.xlsx` })} title="PT Slab Report" fileName={`pt-slab-${runId}.xlsx`} />
                <ExportExcelButton source={csvUrl} title={'PT Slab Report'} fileName={`pt-slab-${runId}.xlsx`} variant="primary" size="sm" />
              </>
            )}
          </>
        }
      />

      {runId && (
        <>
          {total && (
            <KPIGrid columns={2}>
              <KPICard label="Employees" value={total.count} tone="info" />
              <KPICard label="PT Collected" value={inr(total.ptCollected)} tone="accent" />
            </KPIGrid>
          )}

          <RunStatusNotice status={runs.find((r) => r.id === runId)?.status} />
          <SectionCard title="PT Slabs">
            {loading ? (
              <div className="flex justify-center py-10"><Spinner /></div>
            ) : (
              <DataTable zebra columns={columns} data={rows} emptyMessage="No PT deducted in this run." />
            )}
          </SectionCard>

          {expanded !== null && (
            <SectionCard title={`Employees with PT = ${inr(rows.find((r) => r.id === expanded)?.ptAmount ?? 0)}`}>
              <DataTable
                clientPaging
                zebra
                columns={[
                  { key: 'code', label: EMP_ID_LABEL, sortable: true, render: (e: { id: number; code: string }) => <span className="font-mono text-xs">{e.code}</span> },
                  { key: 'name', label: 'Employee' },
                  { key: 'gross', label: 'Gross', numeric: true, numericValue: (e: { id: number; gross: number }) => e.gross, render: (e: { id: number; gross: number }) => inr(e.gross) },
                ] as Column<{ id: number; code: string; name: string; gross: number }>[]}
                data={(rows.find((r) => r.id === expanded)?.employees ?? []).map((e, i) => ({ id: i, ...e }))}
                emptyMessage="No employees in this slab."
              />
            </SectionCard>
          )}
        </>
      )}
    </div>
  );
}
