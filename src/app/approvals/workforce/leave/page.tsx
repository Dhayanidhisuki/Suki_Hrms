/**
 * Leave Approval — two-stage approval on one page:
 * 1. "Pending My Approval (Manager)" — shows requests for the logged-in
 *    manager's team members, hierarchy-gated via scope=manager.
 * 2. "Pending HR Approval" — requires workforce.leave.approve permission,
 *    scope=hr. For manager-only logins, this section 403s and is hidden.
 */

'use client';

import { Suspense, useState, useEffect, useCallback } from 'react';
import { useSearchParams } from 'next/navigation';
import { useStatusTabs } from '@/hooks/useStatusTabs';
import { formatMonthKey, monthKey, type FilterDef } from '@/hooks/useTableFilters';
import type { EmployeeDirectory } from '@/hooks/useEmployeeDirectory';
import { useApprovalFilters } from '@/components/approvals/useApprovalFilters';
import { WaitingManagerSection } from '@/components/approvals/WaitingManager';
import { DashboardScopeBanner, useDashboardScope } from '@/components/approvals/useDashboardScope';
import { workedOnColumns } from '@/lib/compOffLeave';
import { ApprovalActions, DataTable, ConfirmDialog, FormModal, PageHeader, SectionCard, StatusBadge, StatusFilterTabs, statusTone, useToast, type BadgeTone, type Column, type FieldDef } from '@/components/ui';

interface LeaveRow {
  id: number;
  fromDate: string;
  toDate: string;
  numberOfDays: string;
  isHalfDay: boolean;
  reason: string | null;
  status: string;
  employee: { id: number; oldEmployeeCode: string | null; firstName: string; lastName: string };
  leaveMaster: { code: string; name: string };
}

const rejectFields: FieldDef[] = [
  { name: 'rejectionReason', label: 'Rejection Reason', type: 'textarea', required: true },
];

// Department / Designation / Employee Type come from the employee directory;
// Leave Type and Month (of the leave's start date) come from the row.
const leaveOrg = (dir: EmployeeDirectory, r: LeaveRow) => dir.byId.get(r.employee.id);
const LEAVE_FILTERS: FilterDef<LeaveRow>[] = [
  { key: 'leaveType', label: 'Leave Types', get: (r) => r.leaveMaster.name },
  { key: 'month', label: 'Months', get: (r) => monthKey(r.fromDate), format: formatMonthKey, sort: 'desc' },
];

const histTone = (status: string | null | undefined): BadgeTone =>
  status === 'pending_hr' ? 'info' : status === 'cancelled' ? 'neutral' : statusTone(status);

function useLeaveQueue(scope: 'manager' | 'hr' | 'actioned') {
  const [records, setRecords] = useState<LeaveRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [visible, setVisible] = useState(true);
  const toast = useToast();

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/workforce/leave/applications?queue=${scope}`);
      if (res.status === 403) {
        setVisible(false);
        return;
      }
      if (!res.ok) throw new Error((await res.json()).error ?? 'Failed to fetch');
      const json: { data: LeaveRow[] } = await res.json();
      setRecords(json.data);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setLoading(false);
    }
  }, [scope, toast]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  // Opened from the dashboard's Pending Approvals dialog: only its selection.
  const scoped = useDashboardScope(records, leaveOrg);
  return { records: scoped, loading, visible, refetch: fetchData };
}

function LeaveQueueSection({ title, scope, description, highlightKey }: { title: string; scope: 'manager' | 'hr'; description: string; highlightKey?: number }) {
  const { records, loading, visible, refetch } = useLeaveQueue(scope);
  const toast = useToast();
  const [approveId, setApproveId] = useState<number | null>(null);
  const [rejectId, setRejectId] = useState<number | null>(null);
  // Rows this approver has just actioned, and the status each moved to.
  // Refetching here would drop the row out of the queue the instant it was
  // approved — the decision would vanish under the cursor with no
  // confirmation. Keep it in place showing its new status; it leaves the
  // queue on the next load, and "My Approval History" holds it after that.
  const [actioned, setActioned] = useState<Record<number, string>>({});
  const [approving, setApproving] = useState(false);
  const [rejecting, setRejecting] = useState(false);
  const f = useApprovalFilters(records, leaveOrg, LEAVE_FILTERS);

  if (!visible) return null;

  const handleApprove = async (id: number) => {
    setApproving(true);
    try {
      const res = await fetch(`/api/workforce/leave/applications/${id}/approve`, { method: 'POST' });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        toast.error(body?.error ?? 'Approve failed');
        return;
      }
      setActioned((prev) => ({ ...prev, [id]: body?.status ?? body?.data?.status ?? (scope === 'manager' ? 'pending_hr' : 'approved') }));
      toast.success('Leave approved.');
    } finally {
      setApproving(false);
    }
  };

  const handleReject = async (id: number, values: Record<string, string | number | boolean>) => {
    setRejecting(true);
    try {
      const res = await fetch(`/api/workforce/leave/applications/${id}/reject`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rejectionReason: values.rejectionReason }),
      });
      if (!res.ok) {
        const err = await res.json();
        toast.error(err.error ?? 'Reject failed');
        return;
      }
      setRejectId(null);
      refetch();
      toast.success('Leave rejected.');
    } finally {
      setRejecting(false);
    }
  };

  const columns: Column<LeaveRow>[] = [
    {
      key: 'employee',
      label: 'Employee',
      render: (r) => r.employee.oldEmployeeCode ? `${r.employee.oldEmployeeCode} — ${r.employee.firstName} ${r.employee.lastName}` : `${r.employee.firstName} ${r.employee.lastName}`,
    },
    {
      key: 'leaveMaster',
      label: 'Leave Type',
      render: (r) => r.leaveMaster.name,
    },
    ...workedOnColumns(records),
    {
      key: 'fromDate',
      label: 'From',
      render: (r) => new Date(r.fromDate).toLocaleDateString('en-IN', { timeZone: 'UTC' }),
    },
    {
      key: 'toDate',
      label: 'To',
      render: (r) => new Date(r.toDate).toLocaleDateString('en-IN', { timeZone: 'UTC' }),
    },
    {
      key: 'numberOfDays',
      label: 'Days',
      render: (r) => `${Number(r.numberOfDays).toFixed(1)}${r.isHalfDay ? ' (H)' : ''}`,
    },
    {
      key: 'reason',
      label: 'Reason',
      render: (r) => r.reason || '—',
    },
  ];

  const outcomeColumn: Column<LeaveRow> = {
    key: 'outcome',
    label: 'Status',
    render: (r) => {
      const moved = actioned[r.id];
      if (!moved) return <span className="text-xs" style={{ color: 'var(--text-muted)' }}>Awaiting your review</span>;
      return <StatusBadge tone={histTone(moved)}>{HIST_LABEL[moved] ?? moved}</StatusBadge>;
    },
  };

  return (
    <SectionCard
      title={title}
      description={description}
      count={loading ? undefined : records.length}
      flush
    >
      {!loading && records.length > 0 && <div className="flex flex-wrap items-center gap-2 px-4 py-3">{f.controls}</div>}
      <DataTable
        variant="card"
        columns={[...columns, outcomeColumn]}
        data={f.filtered}
        loading={loading}
        emptyMessage={f.activeCount > 0 ? 'No requests match the filters.' : 'Nothing pending here.'}
        highlightKey={highlightKey}
        renderRowActions={(row) => actioned[row.id] ? (
          <span className="text-xs" style={{ color: 'var(--text-muted)' }}>Done</span>
        ) : (
          <ApprovalActions
            onApprove={() => setApproveId(row.id)}
            onReject={() => setRejectId(row.id)}
            approving={approving}
            rejecting={rejecting}
          />
        )}
      />

      <ConfirmDialog
        title="Approve Leave Application"
        message={
          scope === 'manager'
            ? 'This forwards the request to HR for final approval. Continue?'
            : "This will approve the leave and mark the requested dates as 'Leave' in attendance. Continue?"
        }
        confirmLabel="Approve"
        tone="success"
        isOpen={approveId !== null}
        onConfirm={() => {
          if (approveId) handleApprove(approveId);
          setApproveId(null);
        }}
        onClose={() => setApproveId(null)}
      />

      <FormModal
        title="Reject Leave Application"
        fields={rejectFields}
        initialValues={{}}
        isOpen={rejectId !== null}
        onClose={() => setRejectId(null)}
        onSubmit={async (values) => {
          if (rejectId) {
            await handleReject(rejectId, values);
          }
        }}
      />
    </SectionCard>
  );
}

const HIST_LABEL: Record<string, string> = {
  pending_manager: 'Pending Manager',
  pending_hr: 'Pending HR',
  approved: 'Approved',
  rejected: 'Rejected',
  cancelled: 'Cancelled',
};

const HIST_STATUSES = ['pending_hr', 'approved', 'rejected', 'cancelled'];
const HIST_TONES = { pending_hr: 'default', cancelled: 'neutral' } as const;
const getLeaveStatus = (r: LeaveRow) => r.status;

/**
 * What this approver has already decided. A request leaves both pending
 * queues the moment it is actioned, so without this the approver has no
 * record of it — only the employee sees the outcome, on their own page.
 */
function LeaveHistorySection({ highlightKey }: { highlightKey?: number }) {
  const { records, loading, visible } = useLeaveQueue('actioned');
  const tabs = useStatusTabs(records, getLeaveStatus, { statuses: HIST_STATUSES, labels: HIST_LABEL, tones: HIST_TONES });
  const f = useApprovalFilters(tabs.filtered, leaveOrg, LEAVE_FILTERS);
  if (!visible) return null;

  const columns: Column<LeaveRow>[] = [
    { key: 'employee', label: 'Employee', render: (r) => r.employee.oldEmployeeCode ? `${r.employee.oldEmployeeCode} — ${r.employee.firstName} ${r.employee.lastName}` : `${r.employee.firstName} ${r.employee.lastName}` },
    { key: 'leaveMaster', label: 'Leave Type', render: (r) => r.leaveMaster.name },
    ...workedOnColumns(records),
    { key: 'fromDate', label: 'From', render: (r) => new Date(r.fromDate).toLocaleDateString('en-IN', { timeZone: 'UTC' }) },
    { key: 'toDate', label: 'To', render: (r) => new Date(r.toDate).toLocaleDateString('en-IN', { timeZone: 'UTC' }) },
    { key: 'numberOfDays', label: 'Days', render: (r) => Number(r.numberOfDays).toFixed(1) },
    {
      key: 'status',
      label: 'Status',
      render: (r) => <StatusBadge tone={histTone(r.status)}>{HIST_LABEL[r.status ?? ''] ?? r.status}</StatusBadge>,
    },
  ];

  return (
    <SectionCard
      title="My Approval History"
      description="Leave requests you have already actioned. Read-only."
      count={loading ? undefined : records.length}
      flush
    >
      <div className="flex flex-wrap items-center gap-2 px-4 pt-3 pb-3">
        <StatusFilterTabs tabs={tabs} className="" />
        {f.controls}
      </div>
      <DataTable variant="card" columns={columns} data={f.filtered} loading={loading} emptyMessage={f.activeCount > 0 ? 'No requests match the filters.' : tabs.value ? `No ${(HIST_LABEL[tabs.value] ?? tabs.value).toLowerCase()} leave requests.` : 'You have not actioned any leave requests yet.'} highlightKey={highlightKey} />
    </SectionCard>
  );
}

function LeaveApprovalPageInner() {
  const searchParams = useSearchParams();
  const openId = Number(searchParams.get('open')) || undefined;

  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow="Approvals"
        title="Leave Approval"
        description="Two-stage approval: Manager review, then HR finalization."
      />

      <DashboardScopeBanner />

      <LeaveQueueSection
        title="Pending My Approval (Reporting Manager)"
        scope="manager"
        description="Leave requests from your team members awaiting your review."
        highlightKey={openId}
      />

      <WaitingManagerSection flow="LEAVE" detailLabel="Leave" highlightKey={openId} />

      <LeaveQueueSection
        title="Pending HR Approval"
        scope="hr"
        description="Manager-approved requests awaiting HR finalization. Approved requests will deduct leave balance and mark attendance."
        highlightKey={openId}
      />

      <LeaveHistorySection highlightKey={openId} />
    </div>
  );
}

export default function LeaveApprovalPage() {
  return (
    <Suspense fallback={null}>
      <LeaveApprovalPageInner />
    </Suspense>
  );
}
