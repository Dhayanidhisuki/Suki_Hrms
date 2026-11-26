/**
 * Permission Approval — two independent queues on one page, matching the
 * two-stage workflow the API implements: "Pending My Approval (Reporting
 * Manager)" is hierarchy-gated (scope=manager — only requests where the
 * logged-in employee is the requester's own reportingManagerId), and
 * "Pending HR Approval" is RBAC-gated (workforce.permission.approve —
 * scope=hr). A 403 on either fetch hides that section rather than erroring
 * the page, so a manager-only login sees just their own queue.
 *
 * On HR approval the API flags whether this pushes the employee over their
 * monthly free-hours allowance — surfaced here as a warning, not a block.
 */

'use client';

import { Suspense, useState, useEffect, useCallback } from 'react';
import { useSearchParams } from 'next/navigation';
import { useStatusTabs } from '@/hooks/useStatusTabs';
import { formatMonthKey, monthKey, type FilterDef } from '@/hooks/useTableFilters';
import type { EmployeeDirectory } from '@/hooks/useEmployeeDirectory';
import { useApprovalFilters } from '@/components/approvals/useApprovalFilters';
import { WaitingManagerSection } from '@/components/approvals/WaitingManager';
import { empId } from '@/lib/employeeId';
import { Alert, ApprovalActions, DataTable, ConfirmDialog, FormModal, PageHeader, SectionCard, StatusBadge, StatusFilterTabs, statusTone, Button, useToast, type BadgeTone, type Column, type FieldDef } from '@/components/ui';
import { approveEach, BulkApproveButton, BulkReviewDialog, UsageCell, useBulkSelection, type BulkReviewItem, type QuotaUsage } from '@/components/approvals/QuotaUsage';

interface PermissionRow {
  id: number;
  status?: string;
  date: string;
  fromTime: string;
  toTime: string;
  hours: number;
  reason: string | null;
  employee: { oldEmployeeCode: string | null; firstName: string; lastName: string };
  /** The month's free permission hours used (manager / HR queues). */
  usage?: QuotaUsage | null;
}

const permName = (r: PermissionRow) => r.employee.oldEmployeeCode ? `${r.employee.oldEmployeeCode} — ${r.employee.firstName} ${r.employee.lastName}` : `${r.employee.firstName} ${r.employee.lastName}`;

interface FilteredEmployee {
  id: number;
  employeeCode: string;
  oldEmployeeCode?: string | null;
  firstName: string;
  lastName: string;
}

const rejectFields: FieldDef[] = [{ name: 'rejectionReason', label: 'Rejection Reason', type: 'textarea', required: true }];

// Department / Designation / Employee Type come from the employee directory;
// Month comes from the request itself.
const permissionOrg = (dir: EmployeeDirectory, r: PermissionRow) => r.employee.oldEmployeeCode ? dir.byCode.get(r.employee.oldEmployeeCode) : undefined;
const PERMISSION_FILTERS: FilterDef<PermissionRow>[] = [
  { key: 'month', label: 'Months', get: (r) => monthKey(r.date), format: formatMonthKey, sort: 'desc' },
];

const histTone = (status: string | null | undefined): BadgeTone =>
  status === 'pending_hr' ? 'info' : status === 'cancelled' ? 'neutral' : statusTone(status);

function formatWallClockTime(iso: string): string {
  const d = new Date(iso);
  const hour = d.getUTCHours();
  const minute = d.getUTCMinutes();
  const period = hour >= 12 ? 'PM' : 'AM';
  const hour12 = hour % 12 === 0 ? 12 : hour % 12;
  return `${hour12}:${String(minute).padStart(2, '0')} ${period}`;
}

// Hours are stored as decimal hours (0.5 = 30 min); show them as h/min so
// "0.50" isn't misread as 50 minutes.
function formatDuration(hours: number | string): string {
  const total = Math.round(Number(hours) * 60);
  if (!Number.isFinite(total)) return '—';
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (h === 0) return `${m} min`;
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
}

function usePermissionQueue(scope: 'manager' | 'hr' | 'actioned', employeeId: number | null) {
  const [records, setRecords] = useState<PermissionRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [visible, setVisible] = useState(true);
  const [filteredEmployee, setFilteredEmployee] = useState<FilteredEmployee | null>(null);
  const toast = useToast();

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const url = employeeId
        ? `/api/workforce/permission?scope=${scope}&employeeId=${employeeId}`
        : `/api/workforce/permission?scope=${scope}`;
      const res = await fetch(url);
      if (res.status === 403) {
        setVisible(false);
        return;
      }
      if (!res.ok) throw new Error((await res.json()).error ?? 'Failed to fetch');
      const json: { data: PermissionRow[]; filteredEmployee?: FilteredEmployee | null } = await res.json();
      setRecords(json.data);
      setFilteredEmployee(employeeId ? (json.filteredEmployee ?? null) : null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setLoading(false);
    }
  }, [scope, employeeId, toast]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  return { records, loading, visible, filteredEmployee, refetch: fetchData };
}

function PermissionQueueSection({
  title, scope, description, employeeId, onResolvedEmployee, highlightKey,
}: {
  title: string;
  scope: 'manager' | 'hr';
  description: string;
  employeeId: number | null;
  onResolvedEmployee?: (e: FilteredEmployee | null) => void;
  highlightKey?: number;
}) {
  const { records, loading, visible, filteredEmployee } = usePermissionQueue(scope, employeeId);
  const toast = useToast();

  useEffect(() => {
    onResolvedEmployee?.(filteredEmployee);
    // onResolvedEmployee is a fresh closure each render — depending only on
    // the value it reports avoids re-firing this on every parent render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filteredEmployee]);
  const [approveId, setApproveId] = useState<number | null>(null);
  const [rejectId, setRejectId] = useState<number | null>(null);
  // Rows this approver has just actioned, and the status each moved to.
  // Refetching here would drop the row out of the queue the instant it was
  // approved — the decision would vanish under the cursor with no
  // confirmation. Keep it in place showing its new status; it leaves the
  // queue on the next load, and "My Approval History" holds it after that.
  const [actioned, setActioned] = useState<Record<number, string>>({});
  const [reviewOpen, setReviewOpen] = useState(false);
  const [bulkBusy, setBulkBusy] = useState(false);
  const f = useApprovalFilters(records, permissionOrg, PERMISSION_FILTERS);
  const bulk = useBulkSelection(f.filtered, (id) => !!actioned[id]);

  if (!visible) return null;

  const approveOne = async (id: number): Promise<string | null> => {
    const res = await fetch(`/api/workforce/permission/${id}/approve`, { method: 'POST' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return data.error ?? 'Approve failed';
    setActioned((prev) => ({ ...prev, [id]: data?.status ?? data?.data?.status ?? (scope === 'manager' ? 'pending_hr' : 'approved') }));
    return null;
  };

  const handleBulkApprove = async (ids: number[]) => {
    setBulkBusy(true);
    try {
      await approveEach(ids, approveOne, (id) => { const r = records.find((x) => x.id === id); return r ? permName(r) : `#${id}`; }, toast);
    } finally {
      setBulkBusy(false);
      setReviewOpen(false);
      bulk.clear();
    }
  };

  const reviewItems: BulkReviewItem[] = bulk.selected.map((r) => ({
    id: r.id,
    employee: permName(r),
    detail: `${new Date(r.date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })} · ${formatDuration(r.hours)}`,
    usage: r.usage ?? null,
    amount: Number(r.hours),
  }));

  const handleApprove = async (id: number) => {
    const res = await fetch(`/api/workforce/permission/${id}/approve`, { method: 'POST' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      toast.error(data.error ?? 'Approve failed');
      return;
    }
    // Only the HR stage reports the allowance overshoot; the manager stage
    // just advances the request, so there is nothing to warn about there.
    if (data.exceedsAllowance) {
      toast.warning(`Approved — this pushes the employee ${formatDuration(data.excessHours)} over their monthly free allowance. Handle the excess as an LOP adjustment.`);
    } else {
      toast.success('Permission approved.');
    }
    setActioned((prev) => ({ ...prev, [id]: data?.status ?? data?.data?.status ?? (scope === 'manager' ? 'pending_hr' : 'approved') }));
  };

  const columns: Column<PermissionRow>[] = [
    { key: 'employee', label: 'Employee', render: (r) => r.employee.oldEmployeeCode ? `${r.employee.oldEmployeeCode} — ${r.employee.firstName} ${r.employee.lastName}` : `${r.employee.firstName} ${r.employee.lastName}` },
    { key: 'date', label: 'Date', render: (r) => new Date(r.date).toLocaleDateString() },
    { key: 'from', label: 'From', render: (r) => formatWallClockTime(r.fromTime) },
    { key: 'to', label: 'To', render: (r) => formatWallClockTime(r.toTime) },
    { key: 'hours', label: 'Hours', render: (r) => formatDuration(r.hours) },
    { key: 'reason', label: 'Reason', render: (r) => r.reason ?? '—' },
    { key: 'usage', label: 'Free hours · used · pending · left', render: (r) => <UsageCell usage={r.usage} /> },
  ];

  const outcomeColumn: Column<PermissionRow> = {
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
        highlightKey={highlightKey}
        emptyMessage={f.activeCount > 0 ? 'No requests match the filters.' : 'Nothing pending here.'}
        {...bulk.tableProps}
        renderRowActions={(row) => actioned[row.id] ? (
          <span className="text-xs" style={{ color: 'var(--text-muted)' }}>Done</span>
        ) : (
          <ApprovalActions onApprove={() => setApproveId(row.id)} onReject={() => setRejectId(row.id)} />
        )}
      />

      <BulkReviewDialog
        open={reviewOpen}
        items={reviewItems}
        busy={bulkBusy}
        onClose={() => !bulkBusy && setReviewOpen(false)}
        onConfirm={handleBulkApprove}
        title={scope === 'manager' ? 'Review before approving (goes to HR next)' : 'Review before approving'}
      />

      <ConfirmDialog
        title="Approve Permission"
        message={(() => {
          const base = scope === 'manager' ? 'This sends the request on to HR for final approval.' : 'Approve this permission request?';
          const row = records.find((r) => r.id === approveId);
          const u = row?.usage;
          if (!row || !u || u.limit == null) return scope === 'manager' ? `${base} Continue?` : base;
          return (
            <div className="space-y-2">
              <p>{base}</p>
              <p>
                {row.employee.firstName}&apos;s free hours for {u.period}: <b>{formatDuration(u.limit)}</b>, <b>{formatDuration(u.availed)}</b> used, <b>{formatDuration(u.pending)}</b> pending (this one included)
                {u.left != null && u.left < 0 ? <span style={{ color: 'var(--color-danger)' }}> — {formatDuration(-u.left)} over, which becomes LOP.</span> : ` — ${formatDuration(u.left ?? 0)} left after this.`}
              </p>
            </div>
          );
        })()}
        confirmLabel="Approve"
        isOpen={approveId !== null}
        onConfirm={() => {
          if (approveId) handleApprove(approveId);
          setApproveId(null);
        }}
        onClose={() => setApproveId(null)}
      />

      <FormModal
        title="Reject Permission"
        fields={rejectFields}
        initialValues={{}}
        isOpen={rejectId !== null}
        onClose={() => setRejectId(null)}
        onSubmit={async (values) => {
          const res = await fetch(`/api/workforce/permission/${rejectId}/reject`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ rejectionReason: values.rejectionReason }),
          });
          if (!res.ok) {
            const err = await res.json().catch(() => ({}));
            throw new Error(err.error ?? 'Reject failed');
          }
          if (rejectId !== null) setActioned((prev) => ({ ...prev, [rejectId]: 'rejected' }));
        }}
        submitLabel="Reject"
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

const HIST_STATUSES = ['pending_hr', 'approved', 'rejected'];
const HIST_TONES = { pending_hr: 'default' } as const;
const getPermissionStatus = (r: PermissionRow) => r.status;

/**
 * What this approver has already decided. A request leaves both pending
 * queues the moment it is actioned, so without this the approver has no
 * record of it — only the employee sees the outcome, on their own page.
 */
function PermissionHistorySection({ highlightKey }: { highlightKey?: number }) {
  const { records, loading, visible } = usePermissionQueue('actioned', null);
  const tabs = useStatusTabs(records, getPermissionStatus, { statuses: HIST_STATUSES, labels: HIST_LABEL, tones: HIST_TONES });
  const f = useApprovalFilters(tabs.filtered, permissionOrg, PERMISSION_FILTERS);
  if (!visible) return null;

  const columns: Column<PermissionRow>[] = [
    { key: 'employee', label: 'Employee', render: (r) => r.employee.oldEmployeeCode ? `${r.employee.oldEmployeeCode} — ${r.employee.firstName} ${r.employee.lastName}` : `${r.employee.firstName} ${r.employee.lastName}` },
    { key: 'date', label: 'Date', render: (r) => new Date(r.date).toLocaleDateString() },
    { key: 'from', label: 'From', render: (r) => formatWallClockTime(r.fromTime) },
    { key: 'to', label: 'To', render: (r) => formatWallClockTime(r.toTime) },
    { key: 'hours', label: 'Hours', render: (r) => formatDuration(r.hours) },
    {
      key: 'status',
      label: 'Status',
      render: (r) => <StatusBadge tone={histTone(r.status)}>{HIST_LABEL[r.status ?? ''] ?? r.status}</StatusBadge>,
    },
  ];

  return (
    <SectionCard
      title="My Approval History"
      description="Permission requests you have already actioned. Read-only."
      count={loading ? undefined : records.length}
      flush
    >
      <div className="flex flex-wrap items-center gap-2 px-4 pt-3 pb-3">
        <StatusFilterTabs tabs={tabs} className="" />
        {f.controls}
      </div>
      <DataTable variant="card" columns={columns} data={f.filtered} loading={loading} highlightKey={highlightKey} emptyMessage={f.activeCount > 0 ? 'No requests match the filters.' : tabs.value ? `No ${(HIST_LABEL[tabs.value] ?? tabs.value).toLowerCase()} permission requests.` : 'You have not actioned any permission requests yet.'} />
    </SectionCard>
  );
}

function PermissionApprovalInner() {
  const searchParams = useSearchParams();
  const employeeIdParam = Number(searchParams.get('employeeId')) || null;
  const openId = Number(searchParams.get('open')) || undefined;
  const [viewingEmployeeId, setViewingEmployeeId] = useState<number | null>(employeeIdParam);
  // Whichever queue actually has (or would have) this employee's row reports
  // its name up — the two queues are independent scopes, so only one is
  // expected to resolve a given request at a time.
  const [managerResolved, setManagerResolved] = useState<FilteredEmployee | null>(null);
  const [hrResolved, setHrResolved] = useState<FilteredEmployee | null>(null);
  const resolvedEmployee = managerResolved ?? hrResolved;

  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow="Approvals"
        title="Permission Approval"
        description="Permission requests move from Reporting Manager review to final HR sign-off."
      />

      {viewingEmployeeId && (
        <Alert tone="info">
          <div className="flex flex-wrap items-center gap-2">
            {resolvedEmployee ? (
              <span style={{ color: 'var(--text-primary)' }}>
                Viewing: <strong>{empId(resolvedEmployee)} — {resolvedEmployee.firstName} {resolvedEmployee.lastName}</strong>
              </span>
            ) : (
              <span style={{ color: 'var(--text-muted)' }}>
                Not authorized to filter to that employee, or nothing of theirs is pending — showing the normal queues below.
              </span>
            )}
            <Button variant="ghost" size="xs" onClick={() => setViewingEmployeeId(null)}>Clear filter</Button>
          </div>
        </Alert>
      )}

      <PermissionQueueSection
        title="Pending My Approval (Reporting Manager)"
        scope="manager"
        description="Requests from your direct reports awaiting your review."
        employeeId={viewingEmployeeId}
        onResolvedEmployee={setManagerResolved}
        highlightKey={openId}
      />

      <WaitingManagerSection flow="PERMISSION" detailLabel="Time" employeeId={viewingEmployeeId} highlightKey={openId} />

      <PermissionQueueSection
        title="Pending HR Approval"
        scope="hr"
        description="Manager-approved requests awaiting final HR sign-off."
        employeeId={viewingEmployeeId}
        onResolvedEmployee={setHrResolved}
        highlightKey={openId}
      />

      <PermissionHistorySection highlightKey={openId} />
    </div>
  );
}

export default function PermissionApprovalPage() {
  // useSearchParams needs a Suspense boundary for static prerendering.
  return (
    <Suspense fallback={null}>
      <PermissionApprovalInner />
    </Suspense>
  );
}
