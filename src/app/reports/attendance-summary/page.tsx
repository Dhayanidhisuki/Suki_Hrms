/**
 * Attendance Summary Report — company-level attendance totals for a
 * selected period, with per-employee breakdown.
 */

'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import { Button, PageHeader, SearchableSelect, SectionCard, StatusBadge, periodStatusTone, useToast } from '@/components/ui';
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

const Th = ({ children, right }: { children: React.ReactNode; right?: boolean }) => (
  <th className={`px-4 py-2.5 text-xs font-semibold ${right ? 'text-right' : 'text-left'}`} style={{ color: 'var(--text-secondary)' }}>{children}</th>
);
const Td = ({ children, right, muted, danger }: { children: React.ReactNode; right?: boolean; muted?: boolean; danger?: boolean }) => (
  <td
    className={`px-4 py-2 ${right ? 'text-right tabular-nums' : ''}`}
    style={{ color: danger ? 'var(--color-danger)' : muted ? 'var(--text-secondary)' : 'var(--text-primary)' }}
  >
    {children}
  </td>
);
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
      const res = await fetch(`/api/reports/attendance-summary?year=${year}&month=${month}`);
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
  const handleExport = () => { downloadUrl(`/api/reports/attendance-summary?year=${year}&month=${month}&format=csv`); };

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
            <table className="w-full text-sm">
              <thead>
                <tr style={{ backgroundColor: 'var(--bg-hover)' }}>
                  <Th>Department</Th><Th right>Count</Th><Th right>LOP Days</Th><Th right>OT Min</Th><Th right>Late Min</Th>
                </tr>
              </thead>
              <tbody>
                {data.byDepartment.map((d, i) => (
                  <tr key={d.department} style={rowStyle(i)}>
                    <Td>{d.department}</Td><Td right>{d.count}</Td><Td right>{fmtNum(d.lopDays)}</Td><Td right>{d.otMinutes}</Td><Td right>{d.lateMinutes}</Td>
                  </tr>
                ))}
              </tbody>
            </table>
          </SectionCard>
          <SectionCard title="Per Employee" count={tableFilters.filtered.length} flush>
            <div className="flex flex-wrap items-center gap-2 border-b px-4 py-3" style={{ borderColor: 'var(--border-main)' }}>
              {tableFilters.controls}
            </div>
            <div className="max-h-96 overflow-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr style={{ backgroundColor: 'var(--bg-hover)' }}>
                    <Th>{EMP_ID_LABEL}</Th><Th>Name</Th><Th right>WD</Th><Th right>PD</Th><Th right>LOP</Th><Th right>OT</Th><Th right>Late</Th><Th>Status</Th>
                  </tr>
                </thead>
                <tbody>
                  {tableFilters.filtered.map((e, i) => (
                    <tr key={i} style={rowStyle(i)}>
                      <Td>{empId(e)}</Td><Td>{e.name}</Td><Td right>{e.totalWorkingDays}</Td><Td right>{fmtNum(e.payableDays)}</Td>
                      <Td right danger>{fmtNum(e.lopDays)}</Td><Td right>{e.otMinutes}</Td><Td right>{e.lateMinutes}</Td>
                      <td className="px-4 py-2"><StatusBadge tone={periodStatusTone(e.status)}>{e.status}</StatusBadge></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </SectionCard>
        </div>
      ) : null}
    </div>
  );
}
