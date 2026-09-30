/**
 * Salary Processing Approval — approve payroll runs.
 * Statuses: DRAFT → CALCULATED → VALIDATED → SUBMITTED → APPROVED
 */

'use client';

import { useState, useEffect, useCallback } from 'react';
import { DataTable, ConfirmDialog, PageHeader, StatusBadge, useToast, type BadgeTone, type Column } from '@/components/ui';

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

const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export default function SalaryProcessingApprovalPage() {
  const [runs, setRuns] = useState<PayrollRun[]>([]);
  const [loading, setLoading] = useState(true);
  const toast = useToast();
  const [approveId, setApproveId] = useState<number | null>(null);
  const [approving, setApproving] = useState(false);

  const fetchRuns = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/payroll/runs');
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error ?? 'Failed to load payroll runs');
      }
      const json = await res.json();
      // Filter to runs that can be approved (CALCULATED, VALIDATED, SUBMITTED)
      const approvable = (json.data ?? []).filter((r: PayrollRun) =>
        ['CALCULATED', 'VALIDATED', 'SUBMITTED'].includes(r.status)
      );
      setRuns(approvable);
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

      <DataTable
        variant="card"
        columns={columns}
        data={runs}
        loading={loading}
        emptyMessage="No pending payroll runs for approval."
        renderRowActions={(row) => (
          <button
            onClick={() => setApproveId(row.id)}
            disabled={approving}
            className="text-xs font-medium hover:underline disabled:opacity-50"
            style={{ color: 'var(--color-success)' }}
          >
            Approve
          </button>
        )}
      />

      <ConfirmDialog
        title="Approve Payroll Run"
        message={`Approve payroll for ${runs.find((r) => r.id === approveId) ? monthNames[(runs.find((r) => r.id === approveId)?.month ?? 1) - 1] : ''} ${
          runs.find((r) => r.id === approveId)?.year
        }? This will process ${runs.find((r) => r.id === approveId)?._count.lines ?? 0} employees. Continue?`}
        confirmLabel="Approve"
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
