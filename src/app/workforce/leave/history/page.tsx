/**
 * Leave History — one employee's balances (per leave type, for a year) and
 * full application history (BRD §12).
 */

'use client';

import { useState, useEffect, useCallback } from 'react';
import { DataTable, PageHeader, SectionCard, StatusBadge, leaveStatusTone, useToast, type Column } from '@/components/ui';

const num = (v: string) => Number(v);

interface EmployeeOption {
  id: number;
  employeeCode: string;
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

export default function LeaveHistoryPage() {
  const toast = useToast();
  const [employees, setEmployees] = useState<EmployeeOption[]>([]);
  const [employeeId, setEmployeeId] = useState<number | null>(null);
  const [year, setYear] = useState(now.getFullYear());
  const [balances, setBalances] = useState<BalanceRow[]>([]);
  const [applications, setApplications] = useState<ApplicationRow[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    fetch('/api/employees?limit=200')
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
          <div className="flex flex-wrap items-center gap-2 rounded-lg border p-1.5" style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)' }}>
            <select
              value={employeeId ?? ''}
              onChange={(e) => setEmployeeId(Number(e.target.value))}
              className="rounded-lg border px-3 py-1.5 text-sm"
              style={{ backgroundColor: 'var(--surface)', color: 'var(--foreground)', borderColor: 'var(--border)' }}
            >
              {employees.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.employeeCode} — {e.firstName} {e.lastName}
                </option>
              ))}
            </select>
            <input
              type="number"
              value={year}
              onChange={(e) => setYear(Number(e.target.value))}
              className="w-20 rounded-lg border px-3 py-1.5 text-sm"
              style={{ backgroundColor: 'var(--surface)', color: 'var(--foreground)', borderColor: 'var(--border)' }}
            />
          </div>
        }
      />

      <SectionCard title="Balances" flush>
        <DataTable columns={balanceColumns} data={balances} loading={loading} zebra emptyMessage="No balance records for this year." />
      </SectionCard>

      <SectionCard title="Applications" count={loading ? undefined : applications.length} flush>
        <DataTable columns={applicationColumns} data={applications} loading={loading} zebra emptyMessage="No leave applications for this year." />
      </SectionCard>
    </div>
  );
}
