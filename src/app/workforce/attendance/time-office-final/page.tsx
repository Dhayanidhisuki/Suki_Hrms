/**
 * Time Office Final — per-employee attendance grid for a month, showing
 * all Time Office metrics (days, OT, late, early, permission, comp-off).
 * HR reviews this before running payroll.
 */

'use client';

import { useState, useEffect, useCallback } from 'react';
import { DataTable, StatusBadge, PageHeader, SectionCard, KPICard, KPIGrid, SearchableSelect, useToast, periodStatusTone, type Column } from '@/components/ui';
import MasterGroupTabs from '@/components/masters/MasterGroupTabs';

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
  { key: 'employeeCode', label: 'Code', sortable: true, className: 'font-medium', stickyWidth: 90 },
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

export default function TimeOfficeFinalPage() {
  const toast = useToast();
  const [rows, setRows] = useState<TimeOfficeRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [year, setYear] = useState(new Date().getUTCFullYear());
  const [month, setMonth] = useState(new Date().getUTCMonth() + 1);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/workforce/attendance/time-office-final?year=${year}&month=${month}`);
      if (!res.ok) throw new Error('Failed to fetch');
      const json = await res.json();
      setRows(json.data ?? []);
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

  // Freeze/reopen can target a single employee, so status is not always
  // uniform across the period — this breaks it down instead of repeating one
  // word per row down the whole Status column.
  const statusCounts = rows.reduce<Record<string, number>>((acc, r) => {
    acc[r.summaryStatus] = (acc[r.summaryStatus] ?? 0) + 1;
    return acc;
  }, {});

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
              type="number"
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

      {/* Period status breakdown — replaces repeating the status word down every row */}
      {!loading && rows.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>Period status:</span>
          {Object.entries(statusCounts).map(([status, count]) => (
            <StatusBadge key={status} tone={periodStatusTone(status)} size="sm">
              {count} {status}
            </StatusBadge>
          ))}
        </div>
      )}

      {/* Grid */}
      <SectionCard title="Employees" count={loading ? undefined : rows.length} flush>
        <DataTable
          variant="card"
          data={rows}
          loading={loading}
          columns={columns}
          emptyMessage="No attendance data for this period"
          zebra
        />
      </SectionCard>
    </div>
  );
}
