/**
 * Employees > Lifecycle > Increment — read-only view over salary revision
 * requests (the increment workflow lives at Payroll > Processing > Salary
 * Revision; this page is the employee-lifecycle lens on the same data, with
 * a quick link to generate the increment letter once a request is approved).
 */

'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Plus } from 'lucide-react';
import { Button, DataTable, InlineSelect, PageHeader, StatusBadge, statusTone, useToast, type Column, type InlineSelectOption } from '@/components/ui';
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

const STATUS_FILTER_OPTIONS: readonly InlineSelectOption[] = [
  { value: '', label: 'All statuses' },
  ...STATUS_OPTIONS.map((s) => ({ value: s, label: s.replace(/_/g, ' ') })),
];

const money = (v: string | null) => (v == null ? '—' : Number(v).toLocaleString('en-IN', { maximumFractionDigits: 0 }));

export default function IncrementPage() {
  const toast = useToast();
  const router = useRouter();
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
        <Link href={`/employees/${r.employee.id}`} className="font-medium hover:underline" style={{ color: 'var(--primary)' }}>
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
        <StatusBadge tone={statusTone(r.status)} dot>
          {r.status.replace(/_/g, ' ')}
        </StatusBadge>
      ),
    },
    {
      key: 'actions',
      label: 'Actions',
      render: (r) =>
        r.status === 'APPROVED' ? (
          <Button size="xs" variant="secondary" onClick={() => router.push(`/employees/letters/increment-letter?employeeId=${r.employee.id}`)}>
            Generate Letter
          </Button>
        ) : (
          <span className="text-xs" style={{ color: 'var(--text-muted)' }}>—</span>
        ),
    },
  ];

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Employees · Lifecycle"
        title="Increment"
        description="Salary increment requests across the company, with a quick link to the increment letter once approved."
        actions={
          <Button variant="primary" leftIcon={<Plus size={16} />} onClick={() => router.push('/payroll/processing/revision')}>
            Add Salary Increment
          </Button>
        }
      />

      <DataTable
        variant="card"
        columns={columns}
        data={filtered}
        loading={loading}
        searchValue={search}
        searchPlaceholder="Search by employee code or name..."
        onSearchChange={setSearch}
        filters={
          <InlineSelect size="md" value={status} options={STATUS_FILTER_OPTIONS} onChange={setStatus} muted={!status} ariaLabel="Status" />
        }
        emptyMessage="No salary increment requests found."
      />
    </div>
  );
}
