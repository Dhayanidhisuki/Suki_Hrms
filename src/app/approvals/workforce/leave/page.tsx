/**
 * Leave Approval — two-stage approval on one page:
 * 1. "Pending My Approval (Manager)" — shows requests for the logged-in
 *    manager's team members, hierarchy-gated via scope=manager.
 * 2. "Pending HR Approval" — requires workforce.leave.approve permission,
 *    scope=hr. For manager-only logins, this section 403s and is hidden.
 *
 * Approver changes (2026-11-29): any approver may change the leave type — for
 * the whole leave or day by day ("Split by day": e.g. 3 days of CL become CL 1
 * + LOP 2) — on a line that opens under the row; the off days inside the leave
 * are pre-filled by the company's sandwich rule and can be changed too. ✓
 * approves at once with what is chosen. Before the last step the choice is a
 * proposal the next approver sees; the last step saves one leave per type.
 * Leave types show their short name (CL, LOP), never a Leave Master code.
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
import { ApprovalActions, DataTable, FormModal, PageHeader, SectionCard, StatusBadge, StatusFilterTabs, statusTone, useToast, type BadgeTone, type Column, type FieldDef } from '@/components/ui';
import { approveEach, BulkApproveButton, BulkReviewDialog, UsageCell, useBulkSelection, type BulkReviewItem, type QuotaUsage } from '@/components/approvals/QuotaUsage';
import { ChangedNote } from '@/components/approvals/EditCells';
import { partsOf, useLeaveDayLines } from '@/components/approvals/LeaveDayLine';
import { leaveLabel, leaveShortName } from '@/lib/leave/leaveNames';
import type { RequestEdits } from '@/lib/approvalEdits';
import { RevokeButton, useIsAdmin, HistoryScopeSwitch, type HistoryScope } from '@/components/approvals/RevokeButton';

const LEAVE_REVOKE_EFFECT = 'The leave days go back to what attendance shows and the balance (or comp-off) is refunded.';

interface LeaveRow {
  id: number;
  fromDate: string;
  toDate: string;
  numberOfDays: string;
  isHalfDay: boolean;
  reason: string | null;
  /** Leave Policy notes from when it was applied ("Late notice: …", "2 day(s) will be LOP …"), "|" separated. */
  policyFlags?: string | null;
  status: string;
  employee: { id: number; oldEmployeeCode: string | null; firstName: string; lastName: string };
  leaveMaster: { code: string; name: string };
  /** Balance for that leave type and year (manager / HR queues). */
  usage?: QuotaUsage | null;
  /** Approver changes so far; an earlier approver's day-by-day choice in words. */
  edits?: RequestEdits;
  proposalSummary?: string | null;
}

const empName = (r: LeaveRow) => r.employee.oldEmployeeCode ? `${r.employee.oldEmployeeCode} — ${r.employee.firstName} ${r.employee.lastName}` : `${r.employee.firstName} ${r.employee.lastName}`;
const range = (r: LeaveRow) =>
  `${new Date(r.fromDate).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })}${r.fromDate.slice(0, 10) !== r.toDate.slice(0, 10) ? `–${new Date(r.toDate).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })}` : ''}`;

const rejectFields: FieldDef[] = [
  { name: 'rejectionReason', label: 'Rejection Reason', type: 'textarea', required: true },
];

// Department / Designation / Employee Type come from the employee directory;
// Leave Type and Month (of the leave's start date) come from the row.
const leaveOrg = (dir: EmployeeDirectory, r: LeaveRow) => dir.byId.get(r.employee.id);
const LEAVE_FILTERS: FilterDef<LeaveRow>[] = [
  { key: 'leaveType', label: 'Leave Types', get: (r) => leaveLabel(r.leaveMaster) },
  { key: 'month', label: 'Months', get: (r) => monthKey(r.fromDate), format: formatMonthKey, sort: 'desc' },
];

const histTone = (status: string | null | undefined): BadgeTone =>
  status === 'pending_hr' ? 'info' : status === 'cancelled' ? 'neutral' : statusTone(status);

function useLeaveQueue(scope: 'manager' | 'hr' | HistoryScope) {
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
  const [rejectId, setRejectId] = useState<number | null>(null);
  // Rows this approver has just actioned, and the status each moved to.
  // Refetching here would drop the row out of the queue the instant it was
  // approved — the decision would vanish under the cursor with no
  // confirmation. Keep it in place showing its new status; it leaves the
  // queue on the next load, and "My Approval History" holds it after that.
  const [actioned, setActioned] = useState<Record<number, string>>({});
  const [busyId, setBusyId] = useState<number | null>(null);
  const [approving, setApproving] = useState(false);
  const [rejecting, setRejecting] = useState(false);
  const [reviewOpen, setReviewOpen] = useState(false);
  // Split by day: the line under a row, and the approver's choices.
  const dl = useLeaveDayLines();
  const f = useApprovalFilters(records, leaveOrg, LEAVE_FILTERS);
  const bulk = useBulkSelection(f.filtered, (id) => !!actioned[id]);

  if (!visible) return null;

  const choiceOf = (r: LeaveRow) => dl.choiceOf(r.id);

  const approveOne = async (id: number): Promise<string | null> => {
    const dayTypes = dl.choiceOf(id);
    const res = await fetch(`/api/workforce/leave/applications/${id}/approve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(dayTypes ? { dayTypes } : {}),
    });
    const body = await res.json().catch(() => null);
    if (!res.ok) return body?.error ?? 'Approve failed';
    setActioned((prev) => ({ ...prev, [id]: body?.status ?? body?.data?.status ?? (scope === 'manager' ? 'pending_hr' : 'approved') }));
    if (dl.openId === id) dl.close();
    return null;
  };

  const handleApprove = async (r: LeaveRow) => {
    setBusyId(r.id);
    try {
      const err = await approveOne(r.id);
      if (err) toast.error(err);
      else toast.success(`${r.employee.firstName}'s leave approved${dl.choiceText(r.id) ? ` as ${dl.choiceText(r.id)}` : ''}.`);
    } finally {
      setBusyId(null);
    }
  };

  const handleBulkApprove = async (ids: number[]) => {
    setApproving(true);
    try {
      await approveEach(ids, approveOne, (id) => { const r = records.find((x) => x.id === id); return r ? empName(r) : `#${id}`; }, toast);
    } finally {
      setApproving(false);
      setReviewOpen(false);
      bulk.clear();
    }
  };

  const splitText = (r: LeaveRow) => dl.choiceText(r.id) ?? r.proposalSummary ?? null;

  const reviewItems: BulkReviewItem[] = bulk.selected.map((r) => ({
    id: r.id,
    employee: empName(r),
    detail: `${leaveShortName(r.leaveMaster)} · ${range(r)} · ${Number(r.numberOfDays)} day${Number(r.numberOfDays) === 1 ? '' : 's'}`,
    usage: r.usage ?? null,
    amount: Number(r.numberOfDays),
    changed: splitText(r) ? `Approved as ${splitText(r)}` : null,
  }));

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
      label: 'Leave type — change here',
      render: (r) => {
        const split = splitText(r);
        const mine = Boolean(choiceOf(r));
        return (
          <div className="min-w-[170px]">
            {split ? (
              <>
                <div className="text-sm font-semibold" style={{ color: 'var(--color-warning-text)' }}>{split}</div>
                <ChangedNote was={leaveLabel(r.leaveMaster)} edit={mine ? null : r.edits?.dayTypes} mine={mine} />
              </>
            ) : (
              <div className="text-sm font-medium">{leaveLabel(r.leaveMaster)}</div>
            )}
            {!actioned[r.id] && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  void dl.toggle(r.id);
                }}
                className="mt-1 text-[11px] font-semibold underline"
                style={{ color: 'var(--primary)' }}
              >
                {dl.loadingId === r.id ? 'Loading days…' : dl.openId === r.id ? 'Close' : 'Change type / split by day'}
              </button>
            )}
          </div>
        );
      },
    },
    ...workedOnColumns(records),
    { key: 'fromDate', label: 'From', render: (r) => new Date(r.fromDate).toLocaleDateString('en-IN', { timeZone: 'UTC' }) },
    { key: 'toDate', label: 'To', render: (r) => new Date(r.toDate).toLocaleDateString('en-IN', { timeZone: 'UTC' }) },
    {
      key: 'numberOfDays',
      label: 'Days',
      render: (r) => {
        const c = choiceOf(r);
        const n = c && dl.lines[r.id] ? partsOf(dl.lines[r.id], c).reduce((s, p) => s + p.days, 0) : Number(r.numberOfDays);
        const changed = n !== Number(r.numberOfDays);
        return (
          <span className="font-semibold tabular-nums" style={{ color: changed ? 'var(--color-warning-text)' : undefined }}>
            {n.toFixed(1)}{r.isHalfDay ? ' (H)' : ''}
            {changed && <span className="block text-[11px] font-normal">was {Number(r.numberOfDays).toFixed(1)}</span>}
          </span>
        );
      },
    },
    {
      key: 'reason',
      label: 'Reason',
      render: (r) => (
        <div className="space-y-1">
          <div>{r.reason || '—'}</div>
          {r.policyFlags?.split(' | ').filter(Boolean).map((f) => (
            <span key={f} className="mr-1 inline-block rounded-full px-2 py-0.5 text-[11px]" style={{ backgroundColor: 'var(--color-warning-bg)', color: 'var(--color-warning-text)' }}>
              {f}
            </span>
          ))}
        </div>
      ),
    },
    { key: 'usage', label: 'Balance', render: (r) => <UsageCell usage={r.usage} /> },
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
      {!loading && records.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 px-4 py-3">
          {f.controls}
          <BulkApproveButton count={bulk.selected.length} onClick={() => setReviewOpen(true)} />
        </div>
      )}
      <DataTable
        variant="card"
        columns={[...columns, outcomeColumn]}
        data={f.filtered}
        loading={loading}
        emptyMessage={f.activeCount > 0 ? 'No requests match the filters.' : 'Nothing pending here.'}
        highlightKey={highlightKey}
        {...bulk.tableProps}
        renderExpandedRow={(row) => dl.render(row.id)}
        renderRowActions={(row) => actioned[row.id] ? (
          <div className="flex items-center gap-2">
            <StatusBadge tone={histTone(actioned[row.id])}>{HIST_LABEL[actioned[row.id]] ?? actioned[row.id]}</StatusBadge>
            <RevokeButton
              status={actioned[row.id]}
              endpoint={`/api/workforce/leave/applications/${row.id}/revoke`}
              what="leave application"
              effect={LEAVE_REVOKE_EFFECT}
              onDone={() => setActioned((prev) => ({ ...prev, [row.id]: 'revoked' }))}
            />
          </div>
        ) : (
          <ApprovalActions
            onApprove={() => handleApprove(row)}
            onReject={() => setRejectId(row.id)}
            approving={busyId === row.id || approving}
            rejecting={rejecting}
          />
        )}
      />

      <BulkReviewDialog
        open={reviewOpen}
        items={reviewItems}
        busy={approving}
        onClose={() => !approving && setReviewOpen(false)}
        onConfirm={handleBulkApprove}
        title={scope === 'manager' ? 'Review before approving (goes to HR next)' : 'Review before approving'}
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
  revoked: 'Revoked',
};

const HIST_STATUSES = ['pending_hr', 'approved', 'rejected', 'cancelled', 'revoked'];
const HIST_TONES = { pending_hr: 'default', cancelled: 'neutral' } as const;
const getLeaveStatus = (r: LeaveRow) => r.status;

/**
 * What this approver has already decided. A request leaves both pending
 * queues the moment it is actioned, so without this the approver has no
 * record of it — only the employee sees the outcome, on their own page.
 */
function LeaveHistorySection({ highlightKey }: { highlightKey?: number }) {
  // Admins can switch to every approved leave in the company (to revoke one someone else approved).
  const [histScope, setHistScope] = useState<HistoryScope>('actioned');
  const { records, loading, visible, refetch } = useLeaveQueue(histScope);
  const allApproved = histScope === 'approved';
  const tabs = useStatusTabs(records, getLeaveStatus, { statuses: HIST_STATUSES, labels: HIST_LABEL, tones: HIST_TONES });
  const f = useApprovalFilters(tabs.filtered, leaveOrg, LEAVE_FILTERS);
  // Admin Revoke on approved rows; no actions column at all for anyone else.
  const isAdmin = useIsAdmin();
  if (!visible) return null;

  const columns: Column<LeaveRow>[] = [
    { key: 'employee', label: 'Employee', render: (r) => r.employee.oldEmployeeCode ? `${r.employee.oldEmployeeCode} — ${r.employee.firstName} ${r.employee.lastName}` : `${r.employee.firstName} ${r.employee.lastName}` },
    { key: 'leaveMaster', label: 'Leave Type', render: (r) => leaveLabel(r.leaveMaster) },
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
      title={allApproved ? 'Approved Requests (company)' : 'My Approval History'}
      description={allApproved ? 'Every approved or revoked leave request in the company, newest first. Admin only.' : 'Leave requests you have already actioned. Read-only.'}
      count={loading ? undefined : records.length}
      flush
    >
      <div className="px-4 pt-3">
        <HistoryScopeSwitch value={histScope} onChange={setHistScope} />
      </div>
      <div className="flex flex-wrap items-center gap-2 px-4 pt-3 pb-3">
        <StatusFilterTabs tabs={tabs} className="" />
        {f.controls}
      </div>
      <DataTable
        variant="card"
        columns={columns}
        data={f.filtered}
        loading={loading}
        emptyMessage={f.activeCount > 0 ? 'No requests match the filters.' : tabs.value ? `No ${(HIST_LABEL[tabs.value] ?? tabs.value).toLowerCase()} leave requests.` : allApproved ? 'No approved leave requests in the company.' : 'You have not actioned any leave requests yet.'}
        highlightKey={highlightKey}
        renderRowActions={
          isAdmin
            ? (row) => (
                <RevokeButton
                  status={row.status}
                  endpoint={`/api/workforce/leave/applications/${row.id}/revoke`}
                  what="leave application"
                  effect={LEAVE_REVOKE_EFFECT}
                  onDone={refetch}
                />
              )
            : undefined
        }
      />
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
        description="Two-stage approval: Manager review, then HR finalization. Change the leave type — or split it day by day — under the row, then ✓."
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
