/**
 * Reports > Attendance > OT Justification Comparison (KUN format) — per-employee
 * day-grid of attendance codes with each day's approved OT hours, department
 * roll-up and totals: the justification sheet for overtime worked.
 */

'use client';

import { Suspense, useState, useEffect, useCallback, useMemo } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { PeriodFilter, DataTable, PageHeader, PreviewButton, SectionCard, Spinner, Tabs, useToast, type Column, ExportExcelButton, xlsxPreviewSource } from '@/components/ui';
import { exportMatch } from '@/lib/reportXlsx';
import OtComparisonTab from '@/components/reports/OtComparisonTab';
import { useTableFilters, type FilterDef } from '@/hooks/useTableFilters';
import { useEmployeeDirectory } from '@/hooks/useEmployeeDirectory';
import { EMP_ID_LABEL } from '@/lib/employeeId';
import { useReportExportOrder } from '@/components/ui/ReportColumnPicker';
import { useReportPeriod } from '@/hooks/useReportPeriod';

interface OtRow {
  id: number;
  employeeCode: string;
  employeeName: string;
  department: string | null;
  dayCells: Array<{ code: string | null; otHours: number | null }>;
  totalOtHours: number;
  presentDays: number;
  lopDays: number;
  weekOffDays: number;
  leaveDays: number;
}

interface DeptRow { id: number; department: string; employees: number; otHours: number }


/** One colour per attendance code, used in the grid cells and the legend. */
const CODE_STYLE: Record<string, { color: string; label: string }> = {
  P: { color: '#16a34a', label: 'Present' },
  HD: { color: '#0d9488', label: 'Half day' },
  OD: { color: '#2563eb', label: 'On duty (OOD)' },
  WO: { color: '#64748b', label: 'Weekly off' },
  H: { color: '#9333ea', label: 'Holiday' },
  LOP: { color: '#dc2626', label: 'Loss of pay' },
  A: { color: '#b91c1c', label: 'Absent' },
  MP: { color: '#d97706', label: 'Missing punch' },
  CL: { color: '#ea580c', label: 'Casual leave' },
  EL: { color: '#4f46e5', label: 'Earned leave' },
  CO: { color: '#0891b2', label: 'Comp-off' },
  L: { color: '#db2777', label: 'Other leave' },
  PM: { color: '#0284c7', label: 'Permission' },
};

function CodeChip({ code, ot, title }: { code: string; ot?: boolean; title?: string }) {
  const c = CODE_STYLE[code]?.color ?? '#64748b';
  return (
    <span
      title={title ?? CODE_STYLE[code]?.label ?? code}
      className="inline-flex min-w-[1.6rem] items-center justify-center rounded px-1 py-0.5 text-[10px] font-bold leading-none"
      style={{ backgroundColor: `${c}22`, color: c, outline: ot ? `1.5px solid ${c}` : undefined }}
    >
      {code}
      {ot ? '*' : ''}
    </span>
  );
}

export default function OtJustificationPage() {
  // useSearchParams needs a Suspense boundary during prerender.
  return (
    <Suspense fallback={null}>
      <OtJustificationInner />
    </Suspense>
  );
}

function OtJustificationInner() {
  const toast = useToast();
  const arrangeExport = useReportExportOrder();
  // The tab lives in the URL (?tab=comparison) so "OT Comparison" can link straight to it.
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const tab: 'justification' | 'comparison' = searchParams.get('tab') === 'comparison' ? 'comparison' : 'justification';
  const { period, setPeriod, query: periodQs, label: periodText, fileTag: periodTag, isRange } = useReportPeriod();
  const [rows, setRows] = useState<OtRow[]>([]);
  const [deptSummary, setDeptSummary] = useState<DeptRow[]>([]);
  const [dayCount, setDayCount] = useState(0);
  // ISO date of each grid column (a month's days, or the week / day picked).
  const [dayDates, setDayDates] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/reports/attendance/ot-justification?${periodQs}`);
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error ?? 'Failed to load OT justification');
      setRows(j.rows ?? []);
      setDeptSummary(j.departmentSummary ?? []);
      setDayCount(j.dayCount ?? 0);
      setDayDates(Array.isArray(j.dayDates) ? j.dayDates : []);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load');
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, [periodQs, toast]);

  useEffect(() => {
    void load();
  }, [load]);

  // Department from the row; designation / employee type from the employee directory.
  const directory = useEmployeeDirectory();
  const filterDefs = useMemo<FilterDef<OtRow>[]>(() => [
    { key: 'department', label: 'Departments', get: (r) => r.department },
    ...(directory.byCode.size > 0
      ? ([
          { key: 'designation', label: 'Designations', get: (r) => directory.byCode.get(r.employeeCode)?.designation },
          { key: 'employeeType', label: 'Employee Types', get: (r) => directory.byCode.get(r.employeeCode)?.employeeType },
        ] as FilterDef<OtRow>[])
      : []),
    {
      key: 'ot',
      label: 'OT',
      options: [
        { value: 'worked', label: 'Worked OT', test: (r) => r.totalOtHours > 0 },
        { value: 'none', label: 'No OT', test: (r) => !(r.totalOtHours > 0) },
      ],
    },
  ], [directory]);
  const tableFilters = useTableFilters(rows, filterDefs);

  const columns = useMemo<Column<OtRow>[]>(() => [
    { key: 'employeeCode', label: EMP_ID_LABEL, sortable: true, render: (r) => <span className="font-mono text-xs">{r.employeeCode}</span> },
    { key: 'employeeName', label: 'Employee' },
    { key: 'department', label: 'Dept', render: (r) => r.department ?? '—' },
    ...Array.from({ length: dayCount }, (_, i) => ({
      key: `d${i + 1}`,
      // Day of the month; a week also shows the weekday so Mon–Sun reads at a glance.
      label: dayDates[i]
        ? isRange
          ? `${new Date(`${dayDates[i]}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', timeZone: 'UTC' })} ${Number(dayDates[i].slice(8, 10))}`
          : `${Number(dayDates[i].slice(8, 10))}`
        : `${i + 1}`,
      render: (r: OtRow) => {
        const cell = r.dayCells[i];
        if (!cell?.code) return <span style={{ color: 'var(--text-muted)' }}>·</span>;
        const name = CODE_STYLE[cell.code]?.label ?? cell.code;
        return <CodeChip code={cell.code} ot={!!cell.otHours} title={cell.otHours ? `${name} — ${cell.otHours.toFixed(1)} OT hrs` : name} />;
      },
    })),
    { key: 'totalOtHours', label: 'OT Hrs', numeric: true, numericValue: (r) => r.totalOtHours, render: (r) => <span className="font-semibold">{r.totalOtHours}</span> },
    { key: 'presentDays', label: 'P', numeric: true, numericValue: (r) => r.presentDays },
    { key: 'lopDays', label: 'LOP', numeric: true, numericValue: (r) => r.lopDays },
    { key: 'weekOffDays', label: 'WO/H', numeric: true, numericValue: (r) => r.weekOffDays },
    { key: 'leaveDays', label: 'Leave', numeric: true, numericValue: (r) => r.leaveDays },
  ], [dayCount, dayDates, isRange]);

  const deptColumns = useMemo<Column<DeptRow>[]>(() => [
    { key: 'department', label: 'Department', sortable: true },
    { key: 'employees', label: 'Employees', numeric: true, numericValue: (r) => r.employees },
    { key: 'otHours', label: 'OT Hours', numeric: true, numericValue: (r) => r.otHours, render: (r) => <span className="font-semibold">{r.otHours}</span> },
  ], []);

  // The file follows the table as the user arranged it (Columns menu / header drag).
  const csvUrl = arrangeExport.url(`/api/reports/attendance/ot-justification?${periodQs}&format=csv`);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Reports · Attendance"
        title="OT Justification Comparison"
        description="Day-wise attendance codes with approved OT hours per employee (* marks a day with OT) — the justification sheet for overtime worked."
        actions={
          <>
            <PeriodFilter value={period} onChange={setPeriod} />
            {tab === 'justification' && (
              <>
                <PreviewButton source={xlsxPreviewSource(csvUrl, { title: `OT Justification — ${periodText}`, fileName: `ot-justification-${periodTag}.xlsx` , filters: tableFilters.active, match: exportMatch(rows, tableFilters.filtered) })} title={`OT Justification — ${periodText}`} fileName={`ot-justification-${periodTag}.xlsx`} />
                <ExportExcelButton source={csvUrl} title={`OT Justification — ${periodText}`} fileName={`ot-justification-${periodTag}.xlsx`} variant="primary" size="sm" filters={tableFilters.active} match={exportMatch(rows, tableFilters.filtered)} />
              </>
            )}
          </>
        }
      />

      <Tabs
        tabs={[{ key: 'justification', label: 'OT Justification' }, { key: 'comparison', label: 'OT Comparison' }]}
        active={tab}
        onChange={(k) => router.replace(k === 'comparison' ? `${pathname}?tab=comparison` : pathname, { scroll: false })}
      />

      {tab === 'comparison' ? (
        <OtComparisonTab period={period} />
      ) : (
      <>
      <SectionCard title={`OT Justification — ${periodText}`}>
        <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
          {Object.entries(CODE_STYLE).map(([code, v]) => (
            <span key={code} className="inline-flex items-center gap-1.5">
              <CodeChip code={code} /> {v.label}
            </span>
          ))}
          <span className="inline-flex items-center gap-1.5"><CodeChip code="P" ot /> day with approved OT</span>
        </div>
        {loading ? (
          <div className="flex justify-center py-10"><Spinner /></div>
        ) : (
          <DataTable clientPaging zebra columns={columns} data={tableFilters.filtered} filters={tableFilters.controls} emptyMessage={isRange ? "No attendance data for this period." : "No attendance data for this month."} />
        )}
      </SectionCard>

      {deptSummary.length > 0 && (
        <SectionCard title="Department Consolidation">
          <DataTable zebra columns={deptColumns} data={deptSummary} />
        </SectionCard>
      )}
      </>
      )}
    </div>
  );
}
