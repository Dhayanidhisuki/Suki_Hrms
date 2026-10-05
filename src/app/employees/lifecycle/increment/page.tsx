/**
 * Employees > Lifecycle > Increment — read-only view over salary revision
 * requests (the increment workflow lives at Payroll > Processing > Salary
 * Revision; this page is the employee-lifecycle lens on the same data, with
 * a quick link to generate the increment letter once a request is approved).
 */

'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { DataTable, useToast, type Column } from '@/components/ui';
import { formatDateNumeric } from '@/lib/format-date';

interface RevisionRow {
  id: number;
  revisionType: string;
  currentGross: string;
  incrementPercent: string | null;
  incrementAmount: string | null;
  revisedGross: string;
  effectiveFrom: string;
  status: string;
  employee: { id: number; oldEmployeeCode: string | null; firstName: string; lastName: string };
}

const STATUS_OPTIONS = ['DRAFT', 'SUBMITTED', 'PENDING_MANAGER', 'PENDING_HR', 'APPROVED', 'REJECTED', 'HOLD', 'CANCELLED'];

const STATUS_COLOR: Record<string, string> = {
  DRAFT: 'var(--foreground-muted)',
  SUBMITTED: '#d98b1a',
  PENDING_MANAGER: '#d98b1a',
  PENDING_HR: '#d98b1a',
  APPROVED: 'var(--success)',
  REJECTED: 'var(--danger)',
  HOLD: '#d98b1a',
  CANCELLED: 'var(--foreground-muted)',
};

const money = (v: string | null) => (v == null ? '—' : Number(v).toLocaleString('en-IN', { maximumFractionDigits: 0 }));

export default function IncrementPage() {
  const toast = useToast();
  const [rows, setRows] = useState<RevisionRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState('');
  const [search, setSearch] = useState('');

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (status) params.set('status', status);
      const res = await fetch(`/api/payroll/revisions?${params}`);
      if (!res.ok) throw new Error('Failed to fetch salary revisions');
      setRows((await res.json()).data ?? []);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setLoading(false);
    }
  }, [status, toast]);

  // Same fetch-in-effect shape every list screen in this app uses.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void fetchData(); }, [fetchData]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((r) => {
      const hay = `${r.employee.oldEmployeeCode ?? ''} ${r.employee.firstName} ${r.employee.lastName}`.toLowerCase();
      return hay.includes(q);
    });
  }, [rows, search]);

  const columns: Column<RevisionRow>[] = [
    {
      key: 'employee',
      label: 'Employee',
      render: (r) => (
        <Link href={`/employees/${r.employee.id}`} className="font-medium underline underline-offset-2 hover:opacity-80" style={{ color: 'var(--accent)' }}>
          {r.employee.oldEmployeeCode ? `${r.employee.oldEmployeeCode} — ` : ''}{r.employee.firstName} {r.employee.lastName}
        </Link>
      ),
    },
    { key: 'revisionType', label: 'Type', render: (r) => r.revisionType.replace(/_/g, ' ') },
    { key: 'currentGross', label: 'Previous Gross', className: 'text-right', render: (r) => money(r.currentGross) },
    { key: 'revisedGross', label: 'Revised Gross', className: 'text-right font-medium', render: (r) => money(r.revisedGross) },
    { key: 'incrementPercent', label: 'Increment %', className: 'text-right', render: (r) => (r.incrementPercent == null ? '—' : `${Number(r.incrementPercent).toFixed(2)}%`) },
    { key: 'effectiveFrom', label: 'Effective From', render: (r) => formatDateNumeric(r.effectiveFrom) },
    {
      key: 'status',
      label: 'Status',
      render: (r) => (
        <span className="text-xs font-medium" style={{ color: STATUS_COLOR[r.status] ?? 'var(--foreground)' }}>
          {r.status.replace(/_/g, ' ')}
        </span>
      ),
    },
    {
      key: 'actions',
      label: 'Actions',
      render: (r) =>
        r.status === 'APPROVED' ? (
          <Link
            href={`/employees/letters/increment-letter?employeeId=${r.employee.id}`}
            className="rounded-md px-3 py-1 text-xs font-medium text-white transition hover:opacity-90"
            style={{ backgroundColor: 'var(--accent)' }}
          >
            Generate Letter
          </Link>
        ) : (
          <span className="text-xs" style={{ color: 'var(--foreground-muted)' }}>—</span>
        ),
    },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold" style={{ color: 'var(--foreground)' }}>Increment</h1>
          <p className="text-sm" style={{ color: 'var(--foreground-muted)' }}>
            Salary increment requests across the company, with a quick link to the increment letter once approved.
          </p>
        </div>
        <Link
          href="/payroll/processing/revision"
          className="inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium text-white transition hover:opacity-90"
          style={{ backgroundColor: 'var(--accent)' }}
        >
          + Add Salary Increment
        </Link>
      </div>

      <DataTable
        variant="card"
        columns={columns}
        data={filtered}
        loading={loading}
        searchValue={search}
        searchPlaceholder="Search by employee code or name..."
        onSearchChange={setSearch}
        filters={
          <label className="relative inline-flex min-w-[170px] items-center rounded-lg border text-sm" style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)' }}>
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value)}
              aria-label="Status"
              className="w-full cursor-pointer select-bare appearance-none bg-transparent py-2 pl-3 pr-8 focus:outline-none"
              style={{ color: status ? 'var(--foreground)' : 'var(--foreground-muted)' }}
            >
              <option value="">All statuses</option>
              {STATUS_OPTIONS.map((s) => (
                <option key={s} value={s}>{s.replace(/_/g, ' ')}</option>
              ))}
            </select>
          </label>
        }
        emptyMessage="No salary increment requests found."
      />
    </div>
  );
}
