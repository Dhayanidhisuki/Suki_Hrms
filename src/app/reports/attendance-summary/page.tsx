/**
 * Attendance Summary Report — company-level attendance totals for a
 * selected period, with per-employee breakdown.
 */

'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import { Button, DataTable, PageHeader, PreviewButton, SearchableSelect, SectionCard, StatusBadge, periodStatusTone, useToast, type Column } from '@/components/ui';
import {
  ReportBreakdownCard, ReportDonutCard, BREAKDOWN_GOOD, BREAKDOWN_WARN, BREAKDOWN_BAD,
  type BreakdownDimension, type BreakdownRow, type BreakdownSegment,
} from '@/components/ui/ReportBreakdown';
import Icon from '@/components/layout/NavIcons';
import { downloadUrl } from '@/lib/downloadUrl';
import { useTableFilters, type FilterDef } from '@/hooks/useTableFilters';
import { useEmployeeDirectory } from '@/hooks/useEmployeeDirectory';
import { empId, EMP_ID_LABEL } from '@/lib/employeeId';
import { usePersistedState } from '@/hooks/usePersistedState';

interface ReportData {
  period: { year: number; month: number; calendarDays?: number; daysElapsed?: number };
  headcount: number;
  totals: Record<string, number>;
  byDepartment: Array<{ department: string; count: number; lopDays: number; otMinutes: number; lateMinutes: number }>;
  employees: Array<{
    employeeCode: string; oldEmployeeCode?: string | null; name: string; totalWorkingDays: number; payableDays: number;
    lopDays: number; absentDays?: number; payableToDate?: number; otMinutes: number; lateMinutes: number; earlyOutMinutes: number; status: string;
  }>;
}

type EmployeeRow = ReportData['employees'][number];

const MONTH_OPTIONS = Array.from({ length: 12 }, (_, i) => i + 1).map((m) => ({
  value: m,
  label: new Date(2000, m - 1, 1).toLocaleString('default', { month: 'long' }),
}));

const ATTENDANCE_SEGMENTS: BreakdownSegment[] = [
  { key: 'payable', label: 'Payable', color: BREAKDOWN_GOOD },
  { key: 'absent', label: 'Absent', color: BREAKDOWN_WARN },
  { key: 'lop', label: 'LOP', color: BREAKDOWN_BAD },
];

/** Day totals carry half days (0.5) — show one decimal instead of rounding them away. */
const fmtNum = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(1));

const rowStyle = (i: number): React.CSSProperties => ({
  borderTop: '1px solid var(--border-main)',
  backgroundColor: i % 2 === 1 ? 'var(--bg-subtle)' : undefined,
});

export default function AttendanceSummaryReportPage() {
  const [year, setYear] = usePersistedState('year', new Date().getFullYear());
  const [month, setMonth] = usePersistedState('month', new Date().getMonth() + 1);
  const [data, setData] = useState<ReportData | null>(null);
  const [loading, setLoading] = useState(true);
  const toast = useToast();

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/reports/attendance-summary?late=afterGrace&year=${year}&month=${month}`);
      if (!res.ok) { const j = await res.json().catch(() => ({})); throw new Error(j.error ?? 'Failed'); }
      setData(await res.json());
    } catch (err) { toast.error(err instanceof Error ? err.message : 'Error'); }
    finally { setLoading(false); }
  }, [year, month, toast]);

  useEffect(() => { fetchData(); }, [fetchData]);

  // Per Employee table: rows carry only the employee code, so org dimensions
  // come from the employee directory; status and the minute flags from the row.
  const directory = useEmployeeDirectory();
  const filterDefs = useMemo<FilterDef<EmployeeRow>[]>(() => {
    const org = (r: EmployeeRow) => directory.byCode.get(r.employeeCode);
    return [
      ...(directory.byCode.size > 0
        ? ([
            { key: 'department', label: 'Departments', get: (r) => org(r)?.department },
            { key: 'designation', label: 'Designations', get: (r) => org(r)?.designation },
            { key: 'employeeType', label: 'Employee Types', get: (r) => org(r)?.employeeType },
          ] as FilterDef<EmployeeRow>[])
        : []),
      { key: 'status', label: 'Statuses', get: (r) => r.status },
      {
        key: 'exceptions',
        label: 'Exceptions',
        options: [
          { value: 'late', label: 'Late', test: (r) => r.lateMinutes > 0 },
          { value: 'early', label: 'Early Out', test: (r) => r.earlyOutMinutes > 0 },
          { value: 'ot', label: 'OT', test: (r) => r.otMinutes > 0 },
          { value: 'lop', label: 'LOP', test: (r) => r.lopDays > 0 },
        ],
      },
    ];
  }, [directory]);
  const tableFilters = useTableFilters(data?.employees ?? [], filterDefs);
  const handleExport = () => { downloadUrl(`/api/reports/attendance-summary?late=afterGrace&year=${year}&month=${month}&format=csv`); };

  const deptChartData = useMemo(
    () => (data?.byDepartment ?? []).map((d) => ({ name: d.department, value: d.count })),
    [data]
  );
  const unitChartData = useMemo(() => {
    const m = new Map<string, number>();
    for (const e of data?.employees ?? []) {
      const u = directory.byCode.get(e.employeeCode)?.unit || 'Unassigned';
      m.set(u, (m.get(u) ?? 0) + 1);
    }
    return directory.byCode.size > 0 ? [...m.entries()].map(([name, value]) => ({ name, value })) : [];
  }, [data, directory]);
  // Days per group, split Payable / Absent / LOP. Org dimensions resolve through the employee directory.
  const attendanceDimensions = useMemo<BreakdownDimension[]>(() => {
    const emps = data?.employees ?? [];
    const rowsFor = (groupOf: (e: EmployeeRow) => string | null | undefined) => {
      const map = new Map<string, BreakdownRow>();
      for (const e of emps) {
        const label = (groupOf(e) ?? '').trim() || 'Unassigned';
        const row = map.get(label) ?? { label, total: 0, parts: { payable: 0, absent: 0, lop: 0 } };
        const payable = e.payableToDate ?? e.payableDays ?? 0;
        const absent = e.absentDays ?? 0;
        const lop = e.lopDays ?? 0;
        row.parts.payable += payable;
        row.parts.absent += absent;
        row.parts.lop += lop;
        row.total += payable + absent + lop;
        map.set(label, row);
      }
      return [...map.values()].sort((a, b) => b.total - a.total);
    };
    const org = (e: EmployeeRow) => directory.byCode.get(e.employeeCode);
    const dims: BreakdownDimension[] = [];
    if (directory.byCode.size > 0) {
      dims.push(
        { key: 'department', label: 'Department', rows: rowsFor((e) => org(e)?.department) },
        { key: 'designation', label: 'Designation', rows: rowsFor((e) => org(e)?.designation) },
        { key: 'unit', label: 'Unit', rows: rowsFor((e) => org(e)?.unit) },
        { key: 'employeeType', label: 'Employee Type', rows: rowsFor((e) => org(e)?.employeeType) },
      );
    }
    return dims.length ? dims : [{ key: 'all', label: 'All', rows: rowsFor(() => 'All employees') }];
  }, [data, directory]);
  const compositionData = useMemo(() => {
    if (!data) return [];
    return [
      // Slices sum to person-days to date (payable to date + absent + LOP);
      // holiday-worked days already sit inside payable, so they are not a slice.
      { name: 'Payable Days (to date)', value: data.totals.payableToDate ?? data.totals.payableDays ?? 0, color: BREAKDOWN_GOOD },
      { name: 'Absent Days', value: data.totals.absentDays ?? 0, color: BREAKDOWN_WARN },
      { name: 'LOP Days', value: data.totals.lopDays ?? 0, color: BREAKDOWN_BAD },
    ];
  }, [data]);

  const deptColumns = useMemo<Column<ReportData['byDepartment'][number]>[]>(() => [
    { key: 'department', label: 'Department', sortable: true },
    { key: 'count', label: 'Count', numeric: true, numericValue: (d) => d.count, sortable: true },
    { key: 'lopDays', label: 'LOP Days', numeric: true, numericValue: (d) => d.lopDays, sortable: true, render: (d) => fmtNum(d.lopDays) },
    { key: 'otMinutes', label: 'OT Min', numeric: true, numericValue: (d) => d.otMinutes, sortable: true },
    { key: 'lateMinutes', label: 'Late Min', numeric: true, numericValue: (d) => d.lateMinutes, sortable: true },
  ], []);
  const employeeIndex = useMemo(() => new Map((data?.employees ?? []).map((e, i) => [e, i] as const)), [data]);
  const employeeColumns = useMemo<Column<EmployeeRow>[]>(() => [
    { key: 'employeeCode', label: EMP_ID_LABEL, sortable: true, render: (e) => empId(e) },
    { key: 'name', label: 'Name', sortable: true },
    { key: 'totalWorkingDays', label: 'WD', numeric: true, numericValue: (e) => e.totalWorkingDays, sortable: true },
    { key: 'payableDays', label: 'PD', numeric: true, numericValue: (e) => e.payableDays, sortable: true, render: (e) => fmtNum(e.payableDays) },
    { key: 'lopDays', label: 'LOP', numeric: true, numericValue: (e) => e.lopDays, sortable: true, render: (e) => <span style={{ color: 'var(--color-danger)' }}>{fmtNum(e.lopDays)}</span> },
    { key: 'otMinutes', label: 'OT', numeric: true, numericValue: (e) => e.otMinutes, sortable: true },
    { key: 'lateMinutes', label: 'Late', numeric: true, numericValue: (e) => e.lateMinutes, sortable: true },
    { key: 'status', label: 'Status', sortable: true, render: (e) => <StatusBadge tone={periodStatusTone(e.status)}>{e.status}</StatusBadge> },
  ], []);

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Reports"
        title="Attendance Summary Report"
        description="Company-level attendance totals for the selected period, with per-employee breakdown."
        actions={
          <>
            <div className="w-40">
              <SearchableSelect
                value={month}
                options={MONTH_OPTIONS}
                onChange={(v) => { if (v !== '') setMonth(Number(v)); }}
                placeholder="Month"
              />
            </div>
            <div className="w-24">
              <input type="number" step="any" value={year} onChange={(e) => setYear(Number(e.target.value))} className="form-control" aria-label="Year" />
            </div>
            <PreviewButton source={`/api/reports/attendance-summary?late=afterGrace&year=${year}&month=${month}&format=csv`} title={`Attendance Summary — ${month}/${year}`} fileName={`attendance-summary-${year}-${month}.csv`} />
            <Button variant="primary" size="sm" onClick={handleExport} leftIcon={<Icon name="export" size={14} />}>
              Export CSV
            </Button>
          </>
        }
      />
      {loading ? <div className="text-sm" style={{ color: 'var(--text-muted)' }}>Loading…</div> : data ? (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            <ReportDonutCard title="Days Composition" subtitle="Payable to date vs absent vs LOP person-days" data={compositionData} centerSubtext="person-days" />
            <ReportDonutCard title="Headcount by Department" subtitle="Employees with attendance records this period" data={deptChartData} centerSubtext="employees" />
            <ReportDonutCard title="Headcount by Unit" subtitle="Same employees, split by branch / unit" data={unitChartData} centerSubtext="employees" />
          </div>
          <ReportBreakdownCard
            title="Attendance by Type"
            subtitle="Person-days to date for each group, largest first"
            totalLabel="Days"
            segments={ATTENDANCE_SEGMENTS}
            dimensions={attendanceDimensions}
            footLabel="Payable %"
          />
          <SectionCard title="Totals" flush>
            <table className="w-full text-sm">
              <tbody>
                {Object.entries(data.totals).map(([key, val], i) => (
                  <tr key={key} style={rowStyle(i)}>
                    <td className="px-4 py-2 capitalize" style={{ color: 'var(--text-secondary)' }}>{key.replace(/([A-Z])/g, ' $1').trim()}</td>
                    <td className="px-4 py-2 text-right font-medium tabular-nums" style={{ color: 'var(--text-primary)' }}>{fmtNum(val)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </SectionCard>
          <SectionCard title="By Department" count={data.byDepartment.length} flush>
            <DataTable columns={deptColumns} data={data.byDepartment} rowKey={(d) => d.department} clientPaging zebra emptyMessage="No department data for this period." />
          </SectionCard>
          <SectionCard title="Per Employee" count={tableFilters.filtered.length} flush>
            <DataTable
              columns={employeeColumns}
              data={tableFilters.filtered}
              rowKey={(e) => employeeIndex.get(e) ?? 0}
              filters={tableFilters.controls}
              clientPaging
              zebra
              emptyMessage="No employees match the selected filters."
            />
          </SectionCard>
        </div>
      ) : null}
    </div>
  );
}
