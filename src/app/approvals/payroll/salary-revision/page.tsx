/**
 * Salary Revision Approval — approve salary revision requests.
 * Statuses: DRAFT → SUBMITTED → APPROVED (also PENDING_MANAGER / PENDING_HR, REJECTED, HOLD, CANCELLED)
 * Opens on the Pending tab; Approve/Reject are offered on SUBMITTED rows only.
 */

'use client';

import { useState, useEffect, useCallback } from 'react';
import { ApprovalActions, DataTable, ConfirmDialog, FormModal, PageHeader, StatusBadge, StatusFilterTabs, statusTone, useToast, type Column, type FieldDef } from '@/components/ui';
import { useStatusTabs } from '@/hooks/useStatusTabs';
import { formatMonthKey, monthKey, type FilterDef } from '@/hooks/useTableFilters';
import type { EmployeeDirectory } from '@/hooks/useEmployeeDirectory';
import { useApprovalFilters } from '@/components/approvals/useApprovalFilters';

interface SalaryRevision {
  id: number;
  // The list API returns id / oldEmployeeCode / revisionType / effectiveFrom; the filters read those.
  employee: { id?: number; employeeCode: string; oldEmployeeCode?: string | null; firstName: string; lastName: string };
  revisionType?: string;
  effectiveFrom?: string;
  currentGross: string;
  incrementAmount: string;
  incrementPercent: string;
  revisedGross: string;
  status: string;
  effectiveDate: string;
  createdAt: string;
}

// Pending = every state still waiting on a decision. Draft/Cancelled are only under All.
const PENDING_STATUSES = ['SUBMITTED', 'PENDING_MANAGER', 'PENDING_HR'];
const REVISION_TABS = ['pending', 'hold', 'approved', 'rejected'];
const REVISION_TAB_TONES = { pending: 'warning', hold: 'warning', approved: 'success', rejected: 'danger' } as const;
const getRevisionTab = (r: SalaryRevision) => (PENDING_STATUSES.includes(r.status) ? 'pending' : r.status);
// Lifecycle gap: /api/payroll/revisions/[id]/approve only accepts PENDING_MANAGER / PENDING_HR (409 for
// SUBMITTED), yet this page has always offered actions on SUBMITTED. Eligibility is kept exactly as it was
// (SUBMITTED only) — the PENDING_* rows are visible on the Pending tab but read-only here.
const canDecide = (r: SalaryRevision) => r.status === 'SUBMITTED';

// Department / Designation / Employee Type come from the employee directory;
// Revision Type and Month (of the effective date) come from the row.
const revisionOrg = (dir: EmployeeDirectory, r: SalaryRevision) => {
  if (r.employee.id) return dir.byId.get(r.employee.id);
  const code = r.employee.oldEmployeeCode ?? r.employee.employeeCode;
  return code ? dir.byCode.get(code) : undefined;
};
const REVISION_FILTERS: FilterDef<SalaryRevision>[] = [
  { key: 'revisionType', label: 'Revision Types', get: (r) => r.revisionType, format: (v) => v.replace(/_/g, ' ').toLowerCase().replace(/^\w|\s\w/g, (c) => c.toUpperCase()) },
  { key: 'month', label: 'Months', get: (r) => monthKey(r.effectiveFrom ?? r.effectiveDate), format: formatMonthKey, sort: 'desc' },
];

const rejectFields: FieldDef[] = [{ name: 'reason', label: 'Rejection Reason', type: 'textarea', required: true }];

export default function SalaryRevisionApprovalPage() {
  const [revisions, setRevisions] = useState<SalaryRevision[]>([]);
  const [loading, setLoading] = useState(true);
  const toast = useToast();
  const [approveId, setApproveId] = useState<number | null>(null);
  const [rejectId, setRejectId] = useState<number | null>(null);
  const [approving, setApproving] = useState(false);
  const [rejecting, setRejecting] = useState(false);

  const tabs = useStatusTabs(revisions, getRevisionTab, { statuses: REVISION_TABS, tones: REVISION_TAB_TONES, initial: 'pending', includeUnknown: false });
  const f = useApprovalFilters(tabs.filtered, revisionOrg, REVISION_FILTERS);

  const fetchRevisions = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/payroll/revisions');
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error ?? 'Failed to load salary revisions');
      }
      const json = await res.json();
      setRevisions(json.data ?? []);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load salary revisions');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    fetchRevisions();
  }, [fetchRevisions]);

  const handleApprove = async (id: number) => {
    setApproving(true);
    try {
      const res = await fetch(`/api/payroll/revisions/${id}/approve`, { method: 'POST' });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error ?? 'Approve failed');
      }
      fetchRevisions();
      toast.success('Salary revision approved.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to approve');
    } finally {
      setApproving(false);
    }
  };

  const handleReject = async (id: number, values: Record<string, string | number | boolean>) => {
    setRejecting(true);
    try {
      const res = await fetch(`/api/payroll/revisions/${id}/reject`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: values.reason }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error ?? 'Reject failed');
      }
      setRejectId(null);
      fetchRevisions();
      toast.success('Salary revision rejected.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to reject');
    } finally {
      setRejecting(false);
    }
  };

  const columns: Column<SalaryRevision>[] = [
    {
      key: 'employee',
      label: 'Employee',
      render: (r) => `${r.employee.employeeCode} — ${r.employee.firstName} ${r.employee.lastName}`,
    },
    {
      key: 'currentGross',
      label: 'Current Gross',
      render: (r) => `₹${Number(r.currentGross).toLocaleString('en-IN')}`,
    },
    {
      key: 'increment',
      label: 'Increment',
      render: (r) => `₹${Number(r.incrementAmount).toLocaleString('en-IN')} (${Number(r.incrementPercent).toFixed(2)}%)`,
    },
    {
      key: 'revisedGross',
      label: 'Revised Gross',
      render: (r) => `₹${Number(r.revisedGross).toLocaleString('en-IN')}`,
    },
    {
      key: 'effectiveDate',
      label: 'Effective',
      render: (r) => new Date(r.effectiveDate).toLocaleDateString('en-IN', { timeZone: 'UTC' }),
    },
    {
      key: 'status',
      label: 'Status',
      render: (r) => <StatusBadge tone={r.status === 'DRAFT' || r.status === 'CANCELLED' ? 'neutral' : statusTone(r.status)}>{r.status.replace(/_/g, ' ')}</StatusBadge>,
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Approvals"
        title="Salary Revision Approval"
        description="Review and approve salary revision requests from HR."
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
        emptyMessage={f.activeCount > 0 ? 'No salary revision requests match the filters.' : tabs.value ? `No ${tabs.value} salary revision requests.` : 'No salary revision requests.'}
        renderRowActions={(row) => canDecide(row) ? (
          <ApprovalActions
            onApprove={() => setApproveId(row.id)}
            onReject={() => setRejectId(row.id)}
            approving={approving}
            rejecting={rejecting}
          />
        ) : null}
      />
      </div>

      <ConfirmDialog
        title="Approve Salary Revision"
        message="Approve this salary revision request? The new gross will be effective from the specified date."
        confirmLabel="Approve"
        isOpen={approveId !== null}
        onConfirm={() => {
          if (approveId) handleApprove(approveId);
          setApproveId(null);
        }}
        onClose={() => setApproveId(null)}
      />

      <FormModal
        title="Reject Salary Revision"
        fields={rejectFields}
        initialValues={{}}
        isOpen={rejectId !== null}
        onClose={() => setRejectId(null)}
        onSubmit={async (values) => {
          if (rejectId) await handleReject(rejectId, values);
        }}
      />
    </div>
  );
}
