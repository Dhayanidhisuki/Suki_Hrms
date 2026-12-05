/**
 * Leave History — one employee's balances (per leave type, for a year) and
 * full application history (BRD §12).
 */

'use client';

import { usePersistedState } from '@/hooks/usePersistedState';
import { useState, useEffect, useCallback } from 'react';
import { useStatusTabs } from '@/hooks/useStatusTabs';
import { useTableFilters, formatMonthKey, monthKey, type FilterDef } from '@/hooks/useTableFilters';
import { DataTable, PageHeader, SectionCard, StatusBadge, StatusFilterTabs, leaveStatusTone, SearchableSelect, useToast, type Column } from '@/components/ui';
import { empId } from '@/lib/employeeId';

const num = (v: string) => Number(v);

interface EmployeeOption {
  id: number;
  employeeCode: string;
  oldEmployeeCode: string | null;
  firstName: string;
  lastName: string;
}
interface BalanceRow {
  id: number;
  openingBalance: string;
  accrued: string;
  availed: string;
  adjusted: string;
  closingBalance: string;
  carryForwardIn: string;
  leaveMaster: { code: string; name: string };
}
interface ApplicationRow {
  id: number;
  fromDate: string;
  toDate: string;
  numberOfDays: string;
  status: string;
  leaveMaster: { code: string; name: string };
}

const now = new Date();

// Two-stage chain, then the outcome; cancelled is a withdrawal, not a denial.
const LEAVE_STATUSES = ['pending_manager', 'pending_hr', 'approved', 'rejected', 'cancelled', 'revoked'];
const LEAVE_TONES = { cancelled: 'neutral' } as const;
const getApplicationStatus = (a: ApplicationRow) => a.status;

// One employee's year of applications: slice by leave type and by month (no month picker on this page).
// Department / designation would be a single value here, so they are not offered.
const APPLICATION_FILTERS: FilterDef<ApplicationRow>[] = [
  { key: 'leaveType', label: 'Leave Types', get: (a) => a.leaveMaster.name },
  { key: 'month', label: 'Months', get: (a) => monthKey(a.fromDate), format: formatMonthKey, sort: 'desc' },
];

export default function LeaveHistoryPage() {
  const toast = useToast();
  const [employees, setEmployees] = useState<EmployeeOption[]>([]);
  const [employeeId, setEmployeeId] = usePersistedState<number | null>('employee', null);
  const [year, setYear] = usePersistedState('year', now.getFullYear());
  const [balances, setBalances] = useState<BalanceRow[]>([]);
  const [applications, setApplications] = useState<ApplicationRow[]>([]);
  const [loading, setLoading] = useState(false);
  const tabs = useStatusTabs(applications, getApplicationStatus, { statuses: LEAVE_STATUSES, tones: LEAVE_TONES });
  const filters = useTableFilters(tabs.filtered, APPLICATION_FILTERS);

  useEffect(() => {
    fetch('/api/employees?limit=5000&view=options')
      .then((r) => r.json())
      .then((json: { data: EmployeeOption[] }) => {
        setEmployees(json.data ?? []);
        if (json.data?.length) setEmployeeId(json.data[0].id);
      })
      .catch(() => {});
  }, []);

  const fetchData = useCallback(async () => {
    if (!employeeId) return;
    setLoading(true);
    try {
      const res = await fetch(`/api/workforce/leave/history?employeeId=${employeeId}&year=${year}`);
      if (!res.ok) throw new Error('Failed to fetch');
      const json: { balances: BalanceRow[]; applications: ApplicationRow[] } = await res.json();
      setBalances(json.balances);
      setApplications(json.applications);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setLoading(false);
    }
  }, [employeeId, year, toast]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const balanceColumns: Column<BalanceRow>[] = [
    { key: 'leaveMaster', label: 'Leave Type', render: (r) => r.leaveMaster.name },
    { key: 'openingBalance', label: 'Opening', numeric: true, numericValue: (r) => num(r.openingBalance), render: (r) => r.openingBalance },
    { key: 'accrued', label: 'Accrued', numeric: true, numericValue: (r) => num(r.accrued), render: (r) => r.accrued },
    { key: 'availed', label: 'Availed', numeric: true, numericValue: (r) => num(r.availed), render: (r) => r.availed },
    { key: 'adjusted', label: 'Adjusted', numeric: true, numericValue: (r) => num(r.adjusted), render: (r) => r.adjusted },
    {
      key: 'closingBalance', label: 'Closing', numeric: true, numericValue: (r) => num(r.closingBalance),
      render: (r) => <span className="font-semibold">{r.closingBalance}</span>,
    },
  ];

  const applicationColumns: Column<ApplicationRow>[] = [
    { key: 'leaveMaster', label: 'Leave Type', render: (r) => r.leaveMaster.name },
    { key: 'fromDate', label: 'From', render: (r) => new Date(r.fromDate).toLocaleDateString() },
    { key: 'toDate', label: 'To', render: (r) => new Date(r.toDate).toLocaleDateString() },
    { key: 'numberOfDays', label: 'Days', numeric: true, numericValue: (r) => num(r.numberOfDays) },
    {
      key: 'status', label: 'Status',
      render: (r) => <StatusBadge tone={leaveStatusTone(r.status)} dot>{r.status}</StatusBadge>,
    },
  ];

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Leave"
        title="Leave History"
        actions={
          <div className="flex flex-wrap items-center gap-2 rounded-lg border p-1.5" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}>
            <div className="w-56">
              <SearchableSelect
                value={employeeId ?? ''}
                onChange={(v) => setEmployeeId(Number(v))}
                options={employees.map((e) => ({ label: `${empId(e)} — ${e.firstName} ${e.lastName}`, value: e.id }))}
              />
            </div>
            <input
              type="number" step="any"
              value={year}
              onChange={(e) => setYear(Number(e.target.value))}
              className="w-20 rounded-lg border px-3 py-1.5 text-sm"
              style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)', borderColor: 'var(--border-main)' }}
            />
          </div>
        }
      />

      <SectionCard title="Balances" flush>
        <DataTable variant="card" columns={balanceColumns} data={balances} loading={loading} zebra emptyMessage="No balance records for this year." />
      </SectionCard>

      <SectionCard title="Applications" count={loading ? undefined : applications.length} flush>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 pt-3">
          <StatusFilterTabs tabs={tabs} />
          <div className="flex flex-wrap items-center gap-2">{filters.controls}</div>
        </div>
        <DataTable variant="card" columns={applicationColumns} data={filters.filtered} loading={loading} zebra emptyMessage={filters.activeCount > 0 ? 'No leave applications match these filters.' : tabs.value ? `No ${tabs.value.replace(/_/g, ' ')} leave applications for this year.` : 'No leave applications for this year.'} />
      </SectionCard>
    </div>
  );
}
