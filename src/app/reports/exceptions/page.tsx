/**
 * Exception Report — employees on HOLD, with negative net, zero gross,
 * or other payroll validation issues.
 */

'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import { MonthlyAmountsNote, PeriodFilter, DataTable, EmptyState, KPICard, KPIGrid, PageHeader, PreviewButton, SectionCard, StatusBadge, useToast, type Column, ExportExcelButton, xlsxPreviewSource } from '@/components/ui';
import { exportMatch } from '@/lib/reportXlsx';
import { ReportChartCard, ReportDonutChart } from '@/components/ui/ReportCharts';
import { ReportRankedList } from '@/components/ui/ReportRanked';
import { useTableFilters, type FilterDef } from '@/hooks/useTableFilters';
import { useEmployeeDirectory } from '@/hooks/useEmployeeDirectory';
import { empId, EMP_ID_LABEL } from '@/lib/employeeId';
import { useReportExportOrder } from '@/components/ui/ReportColumnPicker';
import { useReportPeriod } from '@/hooks/useReportPeriod';

interface ReportData {
  period: { year: number; month: number };
  runStatus: string | null;
  totalLines: number;
  totalExceptions: number;
  errorCount: number;
  warningCount: number;
  exceptions: Array<{
    employeeCode: string; oldEmployeeCode?: string | null; name: string; exceptionType: string; details: string; severity: string;
  }>;
}

type ExceptionRow = ReportData['exceptions'][number];


export default function ExceptionReportPage() {
  const { period, setPeriod, query: periodQs, label: periodText, fileTag: periodTag, isRange } = useReportPeriod();
  const [data, setData] = useState<ReportData | null>(null);
  const [loading, setLoading] = useState(true);
  const toast = useToast();

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/reports/exceptions?${periodQs}`);
      if (!res.ok) { const j = await res.json().catch(() => ({})); throw new Error(j.error ?? 'Failed'); }
      setData(await res.json());
    } catch (err) { toast.error(err instanceof Error ? err.message : 'Error'); }
    finally { setLoading(false); }
  }, [periodQs, toast]);

  useEffect(() => { fetchData(); }, [fetchData]);
  // The file follows the table as the user arranged it (Columns menu / header drag).
  const arrangeExport = useReportExportOrder();
  const csvUrl = arrangeExport.url(`/api/reports/exceptions?${periodQs}&format=csv`);

  // Exception type / severity from the row; org dimensions from the employee directory.
  const directory = useEmployeeDirectory();
  const filterDefs = useMemo<FilterDef<ExceptionRow>[]>(() => {
    const org = (r: ExceptionRow) => directory.byCode.get(r.employeeCode);
    return [
      { key: 'type', label: 'Exception Types', get: (r) => r.exceptionType },
      { key: 'severity', label: 'Severities', get: (r) => r.severity },
      ...(directory.byCode.size > 0
        ? ([
            { key: 'department', label: 'Departments', get: (r) => org(r)?.department },
            { key: 'designation', label: 'Designations', get: (r) => org(r)?.designation },
            { key: 'employeeType', label: 'Employee Types', get: (r) => org(r)?.employeeType },
          ] as FilterDef<ExceptionRow>[])
        : []),
    ];
  }, [directory]);
  const tableFilters = useTableFilters(data?.exceptions ?? [], filterDefs);

  const rowIndex = useMemo(() => new Map((data?.exceptions ?? []).map((e, i) => [e, i] as const)), [data]);
  const columns = useMemo<Column<ExceptionRow>[]>(() => [
    { key: 'employeeCode', label: EMP_ID_LABEL, sortable: true, sortValue: (e) => empId(e) || null, render: (e) => empId(e) },
    { key: 'name', label: 'Name' },
    { key: 'exceptionType', label: 'Type', render: (e) => <span className="font-medium">{e.exceptionType}</span> },
    { key: 'details', label: 'Details', render: (e) => <span style={{ color: 'var(--text-secondary)' }}>{e.details}</span> },
    { key: 'severity', label: 'Severity', render: (e) => <StatusBadge tone={e.severity === 'ERROR' ? 'danger' : 'warning'}>{e.severity}</StatusBadge> },
  ], []);

  const byTypeData = useMemo(() => {
    const counts = new Map<string, number>();
    for (const e of data?.exceptions ?? []) counts.set(e.exceptionType, (counts.get(e.exceptionType) ?? 0) + 1);
    return Array.from(counts.entries()).map(([name, count]) => ({ name, count }));
  }, [data]);
  const severityData = useMemo(
    () => (data ? [{ name: 'Errors', value: data.errorCount }, { name: 'Warnings', value: data.warningCount }] : []),
    [data]
  );

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Reports"
        title="Exception Report"
        description="Payroll issues (HOLD, negative net, zero gross, high deductions) and the attendance issues that decide pay — pending leave, missing punches, paid days that differ from attendance, and people with no payroll line."
        actions={
          <>
            <PeriodFilter value={period} onChange={setPeriod} />
            <PreviewButton source={xlsxPreviewSource(csvUrl, { title: `Exception Report — ${periodText}`, fileName: `exceptions-${periodTag}.xlsx` , filters: tableFilters.active, match: exportMatch(data?.exceptions ?? [], tableFilters.filtered) })} title={`Exception Report — ${periodText}`} fileName={`exceptions-${periodTag}.xlsx`} />
            <ExportExcelButton source={csvUrl} title={`Exception Report — ${periodText}`} fileName={`exceptions-${periodTag}.xlsx`} variant="primary" size="sm" filters={tableFilters.active} match={exportMatch(data?.exceptions ?? [], tableFilters.filtered)} />
          </>
        }
      />
      {loading ? <div className="text-sm" style={{ color: 'var(--text-muted)' }}>Loading…</div> : data ? (
        <div className="space-y-4">
          {isRange && <MonthlyAmountsNote what="Payroll-line checks (hold, negative net, zero gross, high deductions, paid-days mismatch)" />}
          <KPIGrid columns={4}>
            <KPICard label={isRange ? 'Payroll Lines (Month)' : 'Total Lines'} value={data.totalLines} tone="info" />
            <KPICard label="Exceptions" value={data.totalExceptions} tone="accent" />
            <KPICard label="Errors" value={data.errorCount} tone="danger" />
            <KPICard label="Warnings" value={data.warningCount} tone="warning" />
          </KPIGrid>
          {data.exceptions.length > 0 && (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <ReportChartCard title="Exceptions by Type">
                <ReportRankedList data={byTypeData} labelKey="name" valueKey="count" unit="exception" />
              </ReportChartCard>
              <ReportChartCard title="Errors vs Warnings">
                <ReportDonutChart data={severityData} centerSubtext="total" />
              </ReportChartCard>
            </div>
          )}
          <SectionCard title="Exceptions" count={tableFilters.filtered.length} flush={data.exceptions.length > 0}>
            {data.exceptions.length > 0 ? (
              <DataTable
                columns={columns}
                data={tableFilters.filtered}
                rowKey={(e) => rowIndex.get(e) ?? 0}
                filters={tableFilters.controls}
                clientPaging
                zebra
                emptyMessage="No exceptions match the selected filters."
              />
            ) : (
              <EmptyState title="No exceptions found." compact />
            )}
          </SectionCard>
        </div>
      ) : null}
    </div>
  );
}
