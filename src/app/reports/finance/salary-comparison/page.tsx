/**
 * Reports > Finance > Salary Comparison (KUN "10_Salary-comparision") —
 * per-employee current vs previous month gross and incentive with the
 * difference and revised %. Joiners and leavers are flagged.
 */

'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import { PeriodFilter, DataTable, PageHeader, PreviewButton, SectionCard, Spinner, StatusBadge, useToast, type Column, ExportExcelButton, xlsxPreviewSource } from '@/components/ui';
import { exportMatch } from '@/lib/reportXlsx';
import { useReportExportOrder } from '@/components/ui/ReportColumnPicker';
import { inr } from '@/lib/payrollSummaryTypes';
import { useTableFilters, type FilterDef } from '@/hooks/useTableFilters';
import { EMP_ID_LABEL } from '@/lib/employeeId';
import { useEmployeeDirectory } from '@/hooks/useEmployeeDirectory';
import { usePersistedState } from '@/hooks/usePersistedState';
import { monthPeriod } from '@/lib/reportPeriod';

interface ComparisonRow {
  id: number;
  employeeCode: string;
  employeeName: string;
  department: string | null;
  designation: string | null;
  joinedThisMonth: boolean;
  leftThisMonth: boolean;
  prevGross: number;
  curGross: number;
  grossDiff: number;
  prevIncentive: number;
  curIncentive: number;
  incDiff: number;
  revisedPct: number | null;
}


export default function SalaryComparisonPage() {
  const toast = useToast();
  const [year, setYear] = usePersistedState('year', new Date().getFullYear());
  const [month, setMonth] = usePersistedState('month', new Date().getMonth() + 1);
  const [rows, setRows] = useState<ComparisonRow[]>([]);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/reports/payroll/salary-comparison?year=${year}&month=${month}`);
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error ?? 'Failed to load comparison');
      setRows(j.rows ?? []);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load');
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, [year, month, toast]);

  useEffect(() => {
    void load();
  }, [load]);

  // Department / designation come from the row; employee type from the employee directory.
  const directory = useEmployeeDirectory();
  const filterDefs = useMemo<FilterDef<ComparisonRow>[]>(() => [
    { key: 'department', label: 'Departments', get: (r) => r.department },
    { key: 'designation', label: 'Designations', get: (r) => r.designation },
    ...(directory.byCode.size > 0
      ? ([{ key: 'employeeType', label: 'Employee Types', get: (r) => directory.byCode.get(r.employeeCode)?.employeeType }] as FilterDef<ComparisonRow>[])
      : []),
    {
      key: 'change',
      label: 'Changes',
      options: [
        { value: 'joined', label: 'Joined', test: (r) => r.joinedThisMonth },
        { value: 'left', label: 'Left', test: (r) => r.leftThisMonth },
        { value: 'up', label: 'Gross increased', test: (r) => r.grossDiff > 0 },
        { value: 'down', label: 'Gross decreased', test: (r) => r.grossDiff < 0 },
      ],
    },
  ], [directory]);
  const tableFilters = useTableFilters(rows, filterDefs);

  const columns = useMemo<Column<ComparisonRow>[]>(() => [
    { key: 'employeeCode', label: EMP_ID_LABEL, render: (r) => <span className="font-mono text-xs">{r.employeeCode}</span>, sortable: true },
    { key: 'employeeName', label: 'Employee' },
    { key: 'department', label: 'Department', render: (r) => r.department ?? '—' },
    { key: 'prevGross', label: 'Gross (Prev)', numeric: true, numericValue: (r) => r.prevGross, render: (r) => inr(r.prevGross) },
    { key: 'curGross', label: 'Gross (Cur)', numeric: true, numericValue: (r) => r.curGross, render: (r) => inr(r.curGross) },
    { key: 'grossDiff', label: 'Gross Diff.', numeric: true, numericValue: (r) => r.grossDiff, render: (r) => <span style={{ color: r.grossDiff >= 0 ? 'var(--color-success-text)' : 'var(--color-danger-text)' }}>{r.grossDiff >= 0 ? '+' : ''}{inr(r.grossDiff)}</span> },
    { key: 'prevIncentive', label: 'Inc. (Prev)', numeric: true, numericValue: (r) => r.prevIncentive, render: (r) => inr(r.prevIncentive) },
    { key: 'curIncentive', label: 'Inc. (Cur)', numeric: true, numericValue: (r) => r.curIncentive, render: (r) => inr(r.curIncentive) },
    { key: 'incDiff', label: 'Inc. Diff.', numeric: true, numericValue: (r) => r.incDiff, render: (r) => <span style={{ color: r.incDiff >= 0 ? 'var(--color-success-text)' : 'var(--color-danger-text)' }}>{r.incDiff >= 0 ? '+' : ''}{inr(r.incDiff)}</span> },
    { key: 'revisedPct', label: 'Revised %', numeric: true, numericValue: (r) => r.revisedPct ?? 0, render: (r) => (r.revisedPct !== null ? `${r.revisedPct >= 0 ? '+' : ''}${r.revisedPct}%` : '—') },
    {
      key: 'remark', label: 'Remark',
      render: (r) => r.joinedThisMonth ? <StatusBadge tone="success">Joined</StatusBadge> : r.leftThisMonth ? <StatusBadge tone="danger">Left</StatusBadge> : (r.grossDiff !== 0 ? <StatusBadge tone="info">Changed</StatusBadge> : null),
    },
  ], []);

  // The CSV follows the table as the user arranged it (Columns menu / header drag).
  const arrangeExport = useReportExportOrder();
  const csvUrl = arrangeExport.url(`/api/reports/payroll/salary-comparison?year=${year}&month=${month}&format=csv`);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Reports · Finance"
        title="Salary Comparison"
        description="Per-employee salary comparison against the previous month — gross and incentive with differences and revised %."
        actions={
          <>
            <PeriodFilter value={monthPeriod(year, month)} onChange={(p) => { setYear(p.year); setMonth(p.month); }} modes={['month']} />
            <PreviewButton source={xlsxPreviewSource(csvUrl, { title: `Salary Comparison — ${month}/${year}`, fileName: `salary-comparison-${year}-${month}.xlsx` , filters: tableFilters.active, match: exportMatch(rows, tableFilters.filtered) })} title={`Salary Comparison — ${month}/${year}`} fileName={`salary-comparison-${year}-${month}.xlsx`} />
            <ExportExcelButton source={csvUrl} title={`Salary Comparison — ${month}/${year}`} fileName={`salary-comparison-${year}-${month}.xlsx`} variant="primary" size="sm" filters={tableFilters.active} match={exportMatch(rows, tableFilters.filtered)} />
          </>
        }
      />

      <SectionCard title={`Salary Comparison — ${month}/${year} vs previous month`}>
        {loading ? (
          <div className="flex justify-center py-10"><Spinner /></div>
        ) : (
          <DataTable clientPaging zebra columns={columns} data={tableFilters.filtered} filters={tableFilters.controls} emptyMessage="No payroll lines for this period." />
        )}
      </SectionCard>
    </div>
  );
}
