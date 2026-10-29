/**
 * Time Office Final — per-employee attendance grid for a month, showing
 * all Time Office metrics (days, OT, late, early, permission, comp-off).
 * HR reviews this before running payroll.
 */

'use client';

import { usePersistedState } from '@/hooks/usePersistedState';
import { useState, useEffect, useCallback, useMemo } from 'react';
import { DataTable, StatusBadge, StatusFilterTabs, PageHeader, SectionCard, KPICard, KPIGrid, SearchableSelect, useToast, periodStatusTone, type Column } from '@/components/ui';
import MasterGroupTabs from '@/components/masters/MasterGroupTabs';
import { useStatusTabs } from '@/hooks/useStatusTabs';
import { useTableFilters, type FilterDef } from '@/hooks/useTableFilters';
import { useEmployeeDirectory } from '@/hooks/useEmployeeDirectory';
import { empId, EMP_ID_LABEL } from '@/lib/employeeId';

/** Days short of `totalWorkingDays` before a Payable shortfall counts as a genuine exception rather than routine LOP. */
const PAYABLE_SHORTFALL_THRESHOLD = 3;

/** Whole numbers print bare; fractional day/hour counts keep one or two decimal places. */
function fmtNum(n: number, decimals: 1 | 2 = 2): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(decimals);
}

interface TimeOfficeRow {
  id: number;
  employeeId: number;
  employeeCode: string;
  oldEmployeeCode: string | null;
  /** Display Emp ID (biometric code, falling back to the Reference ID) — derived on load. */
  empId?: string;
  name: string;
  totalWorkingDays: number;
  payableDays: number;
  presentDays: number;
  absentDays: number;
  leaveDays: number;
  lopDays: number;
  otHours: number;
  otPayableHours: number;
  lomMinutes: number;
  lateMinutes: number;
  earlyOutMinutes: number;
  permissionHours: number;
  permissionExcessHours: number;
  compOffBalance: number;
  summaryStatus: string;
  weeklyOtCapHours: number | null;
  exceedsWeeklyCap: boolean;
  [key: string]: unknown;
}

const columns: Column<TimeOfficeRow>[] = [
  { key: 'empId', label: EMP_ID_LABEL, sortable: true, className: 'font-medium', stickyWidth: 90 },
  { key: 'name', label: 'Name', sortable: true, stickyWidth: 170 },
  {
    key: 'payableDays', label: 'Payable', sortable: true, numeric: true,
    render: (r) => fmtNum(r.payableDays, 1),
    numericValue: (r) => r.payableDays,
    // Not every shortfall is an exception — LOP happens routinely. Flag only
    // a gap wide enough that it's worth a second look before payroll.
    warn: (r) => r.totalWorkingDays - r.payableDays >= PAYABLE_SHORTFALL_THRESHOLD,
  },
  { key: 'lopDays', label: 'LOP', sortable: true, numeric: true, render: (r) => fmtNum(r.lopDays, 1), numericValue: (r) => r.lopDays },
  { key: 'otHours', label: 'OT Hrs (raw)', sortable: true, numeric: true, render: (r) => fmtNum(r.otHours), numericValue: (r) => r.otHours },
  { key: 'otPayableHours', label: 'OT Pay Hrs', sortable: true, numeric: true, render: (r) => fmtNum(r.otPayableHours), numericValue: (r) => r.otPayableHours },
  { key: 'lomMinutes', label: 'LOM (min)', sortable: true, numeric: true },
  {
    key: 'lateMinutes', label: 'Late (min)', sortable: true, numeric: true,
    warn: (r) => r.lateMinutes > 0,
  },
  {
    key: 'earlyOutMinutes', label: 'Early (min)', sortable: true, numeric: true,
    warn: (r) => r.earlyOutMinutes > 0,
  },
  { key: 'permissionHours', label: 'Perm (hrs)', sortable: true, numeric: true, render: (r) => fmtNum(r.permissionHours), numericValue: (r) => r.permissionHours },
  {
    key: 'permissionExcessHours', label: 'Perm Excess', sortable: true, numeric: true,
    render: (r) => fmtNum(r.permissionExcessHours),
    numericValue: (r) => r.permissionExcessHours,
    warn: (r) => r.permissionExcessHours > 0,
  },
  { key: 'compOffBalance', label: 'Comp-Off', sortable: true, numeric: true, render: (r) => fmtNum(r.compOffBalance), numericValue: (r) => r.compOffBalance },
  {
    key: 'summaryStatus', label: 'Status', sortable: true,
    render: (r) => <StatusBadge tone={periodStatusTone(r.summaryStatus)}>{r.summaryStatus}</StatusBadge>,
  },
];

// Period lifecycle. Freeze/reopen can target a single employee, so a month is not always one status.
const PERIOD_STATUSES = ['OPEN', 'FINALIZED', 'FROZEN', 'READY_FOR_PAYROLL'];
const PERIOD_TONES = { open: 'warning', finalized: 'default', frozen: 'success', ready_for_payroll: 'success' } as const;
const getPeriodStatus = (r: TimeOfficeRow) => r.summaryStatus;

const EXCEPTION_DEF: FilterDef<TimeOfficeRow> = {
  key: 'exceptions',
  label: 'Exceptions',
  options: [
    { value: 'late', label: 'Late', test: (r) => r.lateMinutes > 0 },
    { value: 'early', label: 'Early Out', test: (r) => r.earlyOutMinutes > 0 },
    { value: 'lom', label: 'LOM', test: (r) => r.lomMinutes > 0 },
    { value: 'ot', label: 'OT', test: (r) => r.otHours > 0 || r.otPayableHours > 0 },
    { value: 'perm-excess', label: 'Permission excess', test: (r) => r.permissionExcessHours > 0 },
    { value: 'ot-cap', label: 'Over weekly OT cap', test: (r) => r.exceedsWeeklyCap },
  ],
};

export default function TimeOfficeFinalPage() {
  const toast = useToast();
  const [rows, setRows] = useState<TimeOfficeRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [year, setYear] = usePersistedState('year', new Date().getUTCFullYear());
  const [month, setMonth] = usePersistedState('month', new Date().getUTCMonth() + 1);
  const tabs = useStatusTabs(rows, getPeriodStatus, { statuses: PERIOD_STATUSES, tones: PERIOD_TONES });

  // Rows carry only an employee id, so Department / Designation / Employee Type come from the directory.
  const directory = useEmployeeDirectory();
  const hasDirectory = directory.byId.size > 0;
  const filterDefs = useMemo<FilterDef<TimeOfficeRow>[]>(
    () => [
      ...(hasDirectory
        ? ([
            { key: 'department', label: 'Departments', get: (r) => directory.byId.get(r.employeeId)?.department },
            { key: 'designation', label: 'Designations', get: (r) => directory.byId.get(r.employeeId)?.designation },
            { key: 'employeeType', label: 'Employee Types', get: (r) => directory.byId.get(r.employeeId)?.employeeType },
            { key: 'unit', label: 'Units', get: (r) => directory.byId.get(r.employeeId)?.unit },
          ] as FilterDef<TimeOfficeRow>[])
        : []),
      EXCEPTION_DEF,
    ],
    [directory, hasDirectory],
  );
  const dropdowns = useTableFilters(tabs.filtered, filterDefs);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/workforce/attendance/time-office-final?year=${year}&month=${month}`);
      if (!res.ok) throw new Error('Failed to fetch');
      const json = await res.json();
      setRows(((json.data ?? []) as TimeOfficeRow[]).map((r) => ({ ...r, empId: empId(r) })));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setLoading(false);
    }
  }, [year, month, toast]);

  useEffect(() => { fetchData(); }, [fetchData]);

  const exceedsCapCount = rows.filter((r) => r.exceedsWeeklyCap).length;
  const openCount = rows.filter((r) => r.summaryStatus === 'OPEN').length;
  const totalLopDays = rows.reduce((sum, r) => sum + r.lopDays, 0);

  return (
    <div className="space-y-6">
      <MasterGroupTabs moduleLabel="Workforce" groupLabel="Attendance" />
      <PageHeader
        eyebrow="Attendance"
        title="Time Office Final"
        description="Per-employee attendance grid for the month. Review before payroll processing."
        actions={
          <div className="flex gap-2 items-end">
            <input
              type="number" step="any"
              value={year}
              onChange={(e) => setYear(parseInt(e.target.value))}
              aria-label="Year"
              className="w-24 rounded-lg border px-3 py-2 text-sm"
              style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }}
            />
            <div className="w-20">
              <SearchableSelect
                value={month}
                onChange={(v) => setMonth(Number(v))}
                options={Array.from({ length: 12 }, (_, i) => ({ label: String(i + 1), value: i + 1 }))}
              />
            </div>
          </div>
        }
      />

      {/* Summary cards */}
      <KPIGrid columns={4}>
        <KPICard label="Employees" value={rows.length} tone="info" />
        <KPICard label="Open Summaries" value={openCount} tone={openCount > 0 ? 'warning' : 'success'} />
        <KPICard label="Total LOP Days" value={totalLopDays} tone="info" />
        <KPICard label="Exceed Weekly OT Cap" value={exceedsCapCount} tone={exceedsCapCount > 0 ? 'danger' : 'success'} />
      </KPIGrid>

      {/* Grid */}
      <SectionCard title="Employees" count={loading ? undefined : rows.length} flush>
        {/* Period status filter — replaces repeating the status word down every row */}
        {!loading && (rows.length > 0 || tabs.value) && (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 pt-3">
            <StatusFilterTabs tabs={tabs} />
            <div className="flex flex-wrap items-center gap-2">{dropdowns.controls}</div>
          </div>
        )}
        <DataTable
          variant="card"
          data={dropdowns.filtered}
          loading={loading}
          columns={columns}
          emptyMessage={
            dropdowns.activeCount > 0
              ? 'No summaries match these filters'
              : tabs.value
                ? `No ${tabs.value.replace(/_/g, ' ')} summaries for this period`
                : 'No attendance data for this period'
          }
          zebra
        />
      </SectionCard>
    </div>
  );
}
