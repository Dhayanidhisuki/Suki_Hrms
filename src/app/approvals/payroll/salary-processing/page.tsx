/**
 * Salary Processing Approval — approve payroll runs.
 * Statuses: DRAFT → CALCULATED → VALIDATED → SUBMITTED → APPROVED → LOCKED → POSTED
 * Opens on Pending Approval (CALCULATED / VALIDATED / SUBMITTED) — the only runs that can be approved.
 */

'use client';

import { useState, useEffect, useCallback } from 'react';
import { DataTable, ConfirmDialog, PageHeader, StatusBadge, StatusFilterTabs, useToast, type BadgeTone, type Column } from '@/components/ui';
import { useStatusTabs } from '@/hooks/useStatusTabs';
import { useTableFilters, type FilterDef } from '@/hooks/useTableFilters';

interface PayrollRun {
  id: number;
  year: number;
  month: number;
  status: string;
  createdAt: string;
  approvedAt?: string;
  _count: { lines: number };
}

const STATUS_TONE: Record<string, BadgeTone> = {
  DRAFT: 'neutral',
  CALCULATED: 'info',
  VALIDATED: 'warning',
  SUBMITTED: 'warning',
  APPROVED: 'success',
  LOCKED: 'neutral',
  REJECTED: 'danger',
};

// The three pre-approval states share one tab; the rest map 1:1. Other statuses (e.g. DRAFT) are only under All.
const PENDING_APPROVAL = ['CALCULATED', 'VALIDATED', 'SUBMITTED'];
const RUN_TABS = ['pending_approval', 'approved', 'locked', 'posted'];
const RUN_TAB_LABELS = { pending_approval: 'Pending Approval' };
const RUN_TAB_TONES = { pending_approval: 'warning', approved: 'success', locked: 'neutral', posted: 'success' } as const;
const getRunTab = (r: PayrollRun) => (PENDING_APPROVAL.includes(r.status) ? 'pending_approval' : r.status);

const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// Runs are per pay period, not per employee — so Year and Month of the period are the useful slices.
const RUN_FILTERS: FilterDef<PayrollRun>[] = [
  { key: 'year', label: 'Years', get: (r) => r.year, sort: 'desc', width: 'w-32' },
  { key: 'month', label: 'Months', get: (r) => String(r.month).padStart(2, '0'), format: (v) => monthNames[Number(v) - 1] ?? v, width: 'w-36' },
];

export default function SalaryProcessingApprovalPage() {
  const [runs, setRuns] = useState<PayrollRun[]>([]);
  const [loading, setLoading] = useState(true);
  const toast = useToast();
  const [approveId, setApproveId] = useState<number | null>(null);
  const [approving, setApproving] = useState(false);

  const tabs = useStatusTabs(runs, getRunTab, { statuses: RUN_TABS, labels: RUN_TAB_LABELS, tones: RUN_TAB_TONES, initial: 'pending_approval', includeUnknown: false });
  const f = useTableFilters(tabs.filtered, RUN_FILTERS);

  const fetchRuns = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/payroll/runs');
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error ?? 'Failed to load payroll runs');
      }
      const json = await res.json();
      setRuns(json.data ?? []);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load payroll runs');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    fetchRuns();
  }, [fetchRuns]);

  const handleApprove = async (id: number) => {
    setApproving(true);
    try {
      const res = await fetch(`/api/payroll/runs/${id}/approve`, { method: 'POST' });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error ?? 'Approve failed');
      }
      fetchRuns();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to approve');
    } finally {
      setApproving(false);
    }
  };

  const columns: Column<PayrollRun>[] = [
    {
      key: 'period',
      label: 'Period',
      render: (r) => `${monthNames[r.month - 1]} ${r.year}`,
    },
    {
      key: 'status',
      label: 'Status',
      render: (r) => <StatusBadge tone={STATUS_TONE[r.status] ?? 'neutral'}>{r.status}</StatusBadge>,
    },
    {
      key: 'lines',
      label: 'Employees',
      render: (r) => r._count.lines,
    },
    {
      key: 'createdAt',
      label: 'Created',
      render: (r) => new Date(r.createdAt).toLocaleDateString('en-IN', { timeZone: 'UTC' }),
    },
    {
      key: 'approvedAt',
      label: 'Approved',
      render: (r) => (r.approvedAt ? new Date(r.approvedAt).toLocaleDateString('en-IN', { timeZone: 'UTC' }) : '—'),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Approvals"
        title="Salary Processing Approval"
        description="Review and approve payroll runs before final processing."
      />

      <div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <StatusFilterTabs tabs={tabs} className="" />
        {f.controls}
      </div>
      <DataTable
        variant="card"
        columns={columns}
        data={f.filtered}
        loading={loading}
        emptyMessage={f.activeCount > 0 ? 'No payroll runs match the filters.' : tabs.value ? `No ${RUN_TAB_LABELS[tabs.value as keyof typeof RUN_TAB_LABELS] ?? tabs.value} payroll runs.` : 'No payroll runs.'}
        renderRowActions={(row) => PENDING_APPROVAL.includes(row.status) ? (
          <button
            onClick={() => setApproveId(row.id)}
            disabled={approving}
            className="text-xs font-medium hover:underline disabled:opacity-50"
            style={{ color: 'var(--color-success)' }}
          >
            Approve
          </button>
        ) : null}
      />
      </div>

      <ConfirmDialog
        title="Approve Payroll Run"
        message={`Approve payroll for ${runs.find((r) => r.id === approveId) ? monthNames[(runs.find((r) => r.id === approveId)?.month ?? 1) - 1] : ''} ${
          runs.find((r) => r.id === approveId)?.year
        }? This will process ${runs.find((r) => r.id === approveId)?._count.lines ?? 0} employees. Continue?`}
        confirmLabel="Approve"
        tone="success"
        isOpen={approveId !== null}
        onConfirm={() => {
          if (approveId) handleApprove(approveId);
          setApproveId(null);
        }}
        onClose={() => setApproveId(null)}
      />
    </div>
  );
}
