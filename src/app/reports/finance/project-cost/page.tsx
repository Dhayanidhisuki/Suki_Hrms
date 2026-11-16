/**
 * Reports > Finance > Project Cost — the KUN "Final Project Wise General
 * Costing" output. Three views matching the source workbook tabs:
 * employee-level allocation detail, department × project headcount, and
 * department × project cost (Production / FAI split). Allocation input lives
 * under Payroll > Project Allocations.
 */

'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import { MonthlyRunPeriod, DataTable, PageHeader, PreviewButton, SearchableSelect, SectionCard, StatusPillTabs, useToast, type Column, type StatusPillItem, ExportExcelButton, xlsxPreviewSource } from '@/components/ui';
import { exportMatch } from '@/lib/reportXlsx';
import { useReportExportOrder } from '@/components/ui/ReportColumnPicker';
import { inr } from '@/lib/payrollSummaryTypes';
import { useTableFilters, type FilterDef } from '@/hooks/useTableFilters';
import { EMP_ID_LABEL } from '@/lib/employeeId';

interface Run { id: number; year: number; month: number; status: string }
type View = 'employee' | 'headcount' | 'cost';

interface EmployeeViewRow {
  id: number; employeeCode: string; employeeName: string; department: string;
  project: string; category: string; percentage: number; gross: number; cost: number;
}
interface HeadcountRow { id: number; department: string; project: string; prodHeadcount: number; faiHeadcount: number; totalHeadcount: number }
interface CostRow { id: number; department: string; project: string; prodCost: number; faiCost: number; totalCost: number }
type Row = EmployeeViewRow | HeadcountRow | CostRow;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const VIEW_TABS: StatusPillItem<View>[] = [
  { value: 'cost', label: 'Cost by Project' },
  { value: 'headcount', label: 'Headcount by Project' },
  { value: 'employee', label: 'Employee Detail' },
];

export default function ProjectCostReportPage() {
  const toast = useToast();
  const [runs, setRuns] = useState<Run[]>([]);
  const [runId, setRunId] = useState<number | null>(null);
  const [view, setView] = useState<View>('cost');
  const [rows, setRows] = useState<Row[]>([]);
  const [grand, setGrand] = useState<{ prodCost: number; faiCost: number; totalCost: number } | null>(null);
  const [run, setRun] = useState<Run | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    fetch('/api/payroll/runs')
      .then((r) => (r.ok ? r.json() : { data: [] }))
      .then((j) => {
        const list: Run[] = (j.data ?? j ?? []).filter((r: Run) => ['CALCULATED', 'APPROVED', 'LOCKED', 'POSTED'].includes(r.status));
        setRuns(list);
        if (list.length) setRunId(list[0].id);
      })
      .catch(() => {});
  }, []);

  const load = useCallback(async (id: number, v: View) => {
    setLoading(true);
    try {
      const res = await fetch(`/api/reports/finance/project-cost?runId=${id}&view=${v}`);
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error ?? 'Failed to load report');
      setRows(j.rows ?? []);
      setGrand(j.grand ?? null);
      setRun(j.run ?? null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load report');
      setRows([]);
      setGrand(null);
      setRun(null);
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    if (runId) void Promise.resolve().then(() => load(runId, view));
  }, [runId, view, load]);

  // Department / project exist on every view; category only on the employee-level one.
  const filterDefs = useMemo<FilterDef<Row>[]>(() => [
    { key: 'department', label: 'Departments', get: (r) => (r as EmployeeViewRow).department },
    { key: 'project', label: 'Projects', get: (r) => (r as EmployeeViewRow).project },
    ...(view === 'employee'
      ? ([{ key: 'category', label: 'Categories', get: (r) => (r as EmployeeViewRow).category, format: (v) => (v === 'FAI' ? 'FAI' : 'Production') }] as FilterDef<Row>[])
      : []),
  ], [view]);
  const tableFilters = useTableFilters(rows, filterDefs);

  const employeeColumns = useMemo<Column<EmployeeViewRow>[]>(() => [
    { key: 'employeeCode', label: EMP_ID_LABEL, sortable: true, render: (r) => <span className="font-mono text-xs">{r.employeeCode}</span> },
    { key: 'employeeName', label: 'Employee' },
    { key: 'department', label: 'Department' },
    { key: 'project', label: 'Project' },
    { key: 'category', label: 'Category', render: (r) => (r.category === 'FAI' ? 'FAI' : 'Production') },
    { key: 'percentage', label: 'Share %', numeric: true, numericValue: (r) => r.percentage, render: (r) => `${r.percentage.toFixed(2)}%` },
    { key: 'gross', label: 'Gross', numeric: true, numericValue: (r) => r.gross, render: (r) => inr(r.gross) },
    { key: 'cost', label: 'Cost', numeric: true, numericValue: (r) => r.cost, render: (r) => inr(r.cost) },
  ], []);

  const headcountColumns = useMemo<Column<HeadcountRow>[]>(() => [
    { key: 'department', label: 'Department' },
    { key: 'project', label: 'Project' },
    { key: 'prodHeadcount', label: 'Production HC', numeric: true, numericValue: (r) => r.prodHeadcount, render: (r) => r.prodHeadcount.toFixed(2) },
    { key: 'faiHeadcount', label: 'FAI HC', numeric: true, numericValue: (r) => r.faiHeadcount, render: (r) => r.faiHeadcount.toFixed(2) },
    { key: 'totalHeadcount', label: 'Total HC', numeric: true, numericValue: (r) => r.totalHeadcount, render: (r) => r.totalHeadcount.toFixed(2) },
  ], []);

  const costColumns = useMemo<Column<CostRow>[]>(() => [
    { key: 'department', label: 'Department' },
    { key: 'project', label: 'Project' },
    { key: 'prodCost', label: 'Production Cost', numeric: true, numericValue: (r) => r.prodCost, render: (r) => inr(r.prodCost) },
    { key: 'faiCost', label: 'FAI Cost', numeric: true, numericValue: (r) => r.faiCost, render: (r) => inr(r.faiCost) },
    { key: 'totalCost', label: 'Total Cost', numeric: true, numericValue: (r) => r.totalCost, render: (r) => inr(r.totalCost) },
  ], []);

  // The CSV follows the table as the user arranged it (Columns menu / header drag).
  const arrangeExport = useReportExportOrder();
  const csvUrl = arrangeExport.url(`/api/reports/finance/project-cost?runId=${runId}&view=${view}&format=csv`);

  const runOptions = runs.map((r) => ({ label: `${MONTHS[r.month - 1]} ${r.year} · ${r.status}`, value: r.id }));

  return (
    <div className="space-y-4">
      <PageHeader
        title="Project Cost"
        description="Salary cost allocated to customer projects — the Project Wise General Costing sheet (Production / FAI split)."
      />
      <div className="flex flex-wrap items-center gap-3">
        <div className="w-72">
          <SearchableSelect options={runOptions} value={runId ?? undefined} onChange={(v) => setRunId(v === '' ? null : Number(v))} placeholder="Select payroll run" />
        </div>
        <MonthlyRunPeriod run={runs.find((r) => r.id === Number(runId))} />
        <StatusPillTabs items={VIEW_TABS} value={view} onChange={(v) => setView(v)} />
        <PreviewButton
          size="md"
          disabled={!runId}
          source={xlsxPreviewSource(csvUrl, { title: `Project Cost${run ? ` — ${MONTHS[run.month - 1]} ${run.year}` : ''}`, fileName: `project-cost-${view}-${runId}.xlsx` , filters: tableFilters.active, match: exportMatch(rows, tableFilters.filtered) })}
          title={`Project Cost${run ? ` — ${MONTHS[run.month - 1]} ${run.year}` : ''}`}
          fileName={`project-cost-${view}-${runId}.xlsx`}
        />
        <ExportExcelButton source={csvUrl} title={`Project Cost${run ? ` — ${MONTHS[run.month - 1]} ${run.year}` : ''}`} fileName={`project-cost-${view}-${runId}.xlsx`} variant="secondary" disabled={!runId} size="md" filters={tableFilters.active} match={exportMatch(rows, tableFilters.filtered)} />
      </div>

      <SectionCard title={run ? `${MONTHS[run.month - 1]} ${run.year}` : 'Project Cost'}>
        {view === 'cost' && grand && (
          <p className="mb-3 text-sm text-[var(--text-muted)]">
            Total — Production {inr(grand.prodCost)} · FAI {inr(grand.faiCost)} · All {inr(grand.totalCost)}
          </p>
        )}
        {view === 'employee' && (
          <DataTable<EmployeeViewRow> clientPaging zebra columns={employeeColumns} data={tableFilters.filtered as EmployeeViewRow[]} filters={tableFilters.controls} loading={loading} emptyMessage="No payable lines or allocations for this run" />
        )}
        {view === 'headcount' && (
          <DataTable<HeadcountRow> clientPaging zebra columns={headcountColumns} data={tableFilters.filtered as HeadcountRow[]} filters={tableFilters.controls} loading={loading} emptyMessage="No allocation data for this run" />
        )}
        {view === 'cost' && (
          <DataTable<CostRow> clientPaging zebra columns={costColumns} data={tableFilters.filtered as CostRow[]} filters={tableFilters.controls} loading={loading} emptyMessage="No allocation data for this run — set them up in Payroll → Project Allocations" />
        )}
      </SectionCard>
    </div>
  );
}
