/**
 * Mispunch Approval — two independent queues on one page, since the
 * workflow has two stages with different authorization: "Pending My
 * Approval (Reporting Manager)" is hierarchy-gated (only shows requests
 * where the logged-in employee is the requester's own reportingManagerId —
 * scope=manager on the API), and "Pending HR Approval" is RBAC-gated
 * (workforce.mispunch.approve — scope=hr). The HR section's fetch 403ing is
 * expected for a manager-only login and simply hides that section rather
 * than erroring the page.
 */

'use client';

import { Suspense, useState, useEffect, useCallback } from 'react';
import { useSearchParams } from 'next/navigation';
import { useStatusTabs } from '@/hooks/useStatusTabs';
import { formatMonthKey, monthKey, type FilterDef } from '@/hooks/useTableFilters';
import type { EmployeeDirectory } from '@/hooks/useEmployeeDirectory';
import { useApprovalFilters } from '@/components/approvals/useApprovalFilters';
import { WaitingManagerSection } from '@/components/approvals/WaitingManager';
import { ApprovalActions, Button, DataTable, ConfirmDialog, FormModal, PageHeader, SectionCard, StatusBadge, StatusFilterTabs, statusTone, useToast, type BadgeTone, type Column, type FieldDef } from '@/components/ui';
import { BulkReviewDialog, UsageCell, USAGE_COLUMN_LABEL, type BulkReviewItem, type QuotaUsage } from '@/components/approvals/QuotaUsage';
import { empId } from '@/lib/employeeId';

interface MispunchRow {
  id: number;
  date: string;
  requestedInTime: string | null;
  requestedOutTime: string | null;
  reason: string;
  status?: string;
  managerActionAt?: string | null;
  hrActionAt?: string | null;
  correctionType?: string | null;
  employeeId?: number;
  /** The employee's limit usage for that salary month (manager / HR queues). */
  usage?: { limit: number; approved: number; pending: number; rejected: number; rejectedCounted: boolean; left: number; period: string } | null;
  employee: { employeeCode: string; oldEmployeeCode?: string | null; firstName: string; lastName: string };
}

const TYPE_LABEL: Record<string, string> = { MISSING_PUNCH: 'Missing punch', WRONG_TIME: 'Wrong punch time' };

function quotaOf(r: MispunchRow): QuotaUsage | null {
  const u = r.usage;
  if (!u) return null;
  return { unit: u.left === 1 ? 'request' : 'requests', limit: u.limit, availed: u.approved + (u.rejectedCounted ? u.rejected : 0), pending: u.pending, left: u.left, period: u.period };
}

const shortDate = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

const STATUS_LABEL: Record<string, string> = {
  pending_manager: 'Pending Manager',
  pending_hr: 'Pending HR',
  approved: 'Approved',
  rejected: 'Rejected',
  cancelled: 'Cancelled',
};

const rejectFields: FieldDef[] = [{ name: 'rejectionReason', label: 'Rejection Reason', type: 'textarea', required: true }];

// Department / Designation / Employee Type come from the employee directory;
// Month comes from the request itself.
const mispunchOrg = (dir: EmployeeDirectory, r: MispunchRow) => dir.byCode.get(r.employee.employeeCode);
const MISPUNCH_FILTERS: FilterDef<MispunchRow>[] = [
  { key: 'month', label: 'Months', get: (r) => monthKey(r.date), format: formatMonthKey, sort: 'desc' },
];

const histTone = (status: string | null | undefined): BadgeTone =>
  status === 'pending_hr' ? 'info' : status === 'cancelled' ? 'neutral' : statusTone(status);

function formatWallClockTime(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  const hour = d.getUTCHours();
  const minute = d.getUTCMinutes();
  const period = hour >= 12 ? 'PM' : 'AM';
  const hour12 = hour % 12 === 0 ? 12 : hour % 12;
  return `${hour12}:${String(minute).padStart(2, '0')} ${period}`;
}

function useMispunchQueue(scope: 'manager' | 'hr' | 'actioned') {
  const [records, setRecords] = useState<MispunchRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [visible, setVisible] = useState(true);
  const toast = useToast();

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/workforce/mispunch?scope=${scope}`);
      if (res.status === 403) {
        setVisible(false);
        return;
      }
      if (!res.ok) throw new Error((await res.json()).error ?? 'Failed to fetch');
      const json: { data: MispunchRow[] } = await res.json();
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

  return { records, loading, visible, refetch: fetchData };
}

function MispunchQueueSection({ title, scope, description, highlightKey }: { title: string; scope: 'manager' | 'hr'; description: string; highlightKey?: number }) {
  const { records, loading, visible } = useMispunchQueue(scope);
  const toast = useToast();
  const [approveId, setApproveId] = useState<number | null>(null);
  const [rejectId, setRejectId] = useState<number | null>(null);
  // Rows this approver has just actioned, and the status each moved to.
  // Refetching here would drop the row out of the queue the instant it was
  // approved — the decision would vanish under the cursor with no
  // confirmation. Keep it in place showing its new status; it leaves the
  // queue on the next load, and "My Approval History" holds it after that.
  const [actioned, setActioned] = useState<Record<number, string>>({});
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [reviewOpen, setReviewOpen] = useState(false);
  const [bulkBusy, setBulkBusy] = useState(false);
  const f = useApprovalFilters(records, mispunchOrg, MISPUNCH_FILTERS);

  if (!visible) return null;

  /** Approves one request; returns the error text on failure. */
  const approveOne = async (id: number): Promise<string | null> => {
    const res = await fetch(`/api/workforce/mispunch/${id}/approve`, { method: 'POST' });
    const body = await res.json().catch(() => null);
    if (!res.ok) return body?.error ?? 'Approve failed';
    setActioned((prev) => ({ ...prev, [id]: body?.status ?? body?.data?.status ?? (scope === 'manager' ? 'pending_hr' : 'approved') }));
    return null;
  };

  const handleApprove = async (id: number) => {
    const err = await approveOne(id);
    if (err) toast.error(err);
    else toast.success('Correction request approved.');
  };

  // One at a time through the same approve route as a single click, so
  // the approval chain and attendance update behave exactly the same.
  const handleBulkApprove = async (ids: number[]) => {
    setBulkBusy(true);
    let ok = 0;
    const failed: string[] = [];
    for (const id of ids) {
      const err = await approveOne(id);
      if (err) {
        const r = records.find((x) => x.id === id);
        failed.push(`${r ? empId(r.employee) : `#${id}`}: ${err}`);
      } else ok++;
    }
    setBulkBusy(false);
    setReviewOpen(false);
    setSelectedIds(new Set());
    if (ok) toast.success(`${ok} request${ok === 1 ? '' : 's'} approved.`);
    if (failed.length) toast.error(`${failed.length} not approved — ${failed.slice(0, 3).join('; ')}${failed.length > 3 ? '…' : ''}`);
  };

  const selectable = f.filtered.filter((r) => !actioned[r.id]);
  const visibleSelected = selectable.filter((r) => selectedIds.has(r.id));
  const reviewItems: BulkReviewItem[] = visibleSelected.map((r) => ({
    id: r.id,
    employee: `${empId(r.employee)} — ${r.employee.firstName} ${r.employee.lastName}`,
    detail: `${shortDate(r.date)} · ${TYPE_LABEL[r.correctionType ?? ''] ?? 'Correction'}`,
    usage: quotaOf(r),
    amount: 1,
  }));

  const columns: Column<MispunchRow>[] = [
    { key: 'employee', label: 'Employee', render: (r) => `${empId(r.employee)} — ${r.employee.firstName} ${r.employee.lastName}` },
    { key: 'date', label: 'Date', render: (r) => new Date(r.date).toLocaleDateString() },
    { key: 'correctionType', label: 'Type', render: (r) => TYPE_LABEL[r.correctionType ?? ''] ?? '—' },
    { key: 'requestedInTime', label: 'Requested In', render: (r) => formatWallClockTime(r.requestedInTime) },
    { key: 'requestedOutTime', label: 'Requested Out', render: (r) => formatWallClockTime(r.requestedOutTime) },
    { key: 'reason', label: 'Reason' },
    { key: 'usage', label: USAGE_COLUMN_LABEL, render: (r) => <UsageCell usage={quotaOf(r)} /> },
    {
      key: 'outcome',
      label: 'Status',
      render: (r) => {
        const moved = actioned[r.id];
        if (!moved) {
          return <span className="text-xs" style={{ color: 'var(--text-muted)' }}>Awaiting your review</span>;
        }
        return <StatusBadge tone={histTone(moved)}>{STATUS_LABEL[moved] ?? moved}</StatusBadge>;
      },
    },
  ];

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
          {visibleSelected.length > 0 && (
            <div className="ml-auto flex items-center gap-2">
              <span className="text-xs" style={{ color: 'var(--text-muted)' }}>{visibleSelected.length} selected</span>
              <Button variant="success" size="sm" onClick={() => setReviewOpen(true)}>Approve selected ({visibleSelected.length})</Button>
            </div>
          )}
        </div>
      )}
      <DataTable
        variant="card"
        columns={columns}
        data={f.filtered}
        loading={loading}
        emptyMessage={f.activeCount > 0 ? 'No requests match the filters.' : 'Nothing pending here.'}
        highlightKey={highlightKey}
        selectedKeys={selectedIds}
        onToggleRow={(row) => {
          if (actioned[row.id]) return;
          setSelectedIds((prev) => {
            const next = new Set(prev);
            if (next.has(row.id)) next.delete(row.id);
            else next.add(row.id);
            return next;
          });
        }}
        onToggleAll={(checked) => setSelectedIds(checked ? new Set(selectable.map((r) => r.id)) : new Set())}
        renderRowActions={(row) =>
          actioned[row.id] ? (
            <span className="text-xs" style={{ color: 'var(--text-muted)' }}>Done</span>
          ) : (
            <ApprovalActions onApprove={() => setApproveId(row.id)} onReject={() => setRejectId(row.id)} />
          )
        }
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
        title="Approve Mis-Punch Correction"
        message={(() => {
          const row = records.find((r) => r.id === approveId);
          const u = row ? quotaOf(row) : null;
          const base = scope === 'manager'
            ? 'This sends the request on to HR for final approval.'
            : "This will update the employee's attendance for that day with the requested in/out times.";
          if (!u || u.limit == null) return `${base} Continue?`;
          return (
            <div className="space-y-2">
              <p>{base}</p>
              <p>
                {row!.employee.firstName}&apos;s requests for {u.period}: <b>{u.availed}</b> approved, <b>{u.pending}</b> pending (this one included), limit <b>{u.limit}</b>
                {u.left != null && u.left < 0 ? <span style={{ color: 'var(--color-danger)' }}> — over the limit by {-u.left}.</span> : u.left === 0 ? ' — this uses the last one.' : ` — ${u.left} left.`}
              </p>
              <p>Continue?</p>
            </div>
          );
        })()}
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
        title="Reject Mis-Punch Correction"
        fields={rejectFields}
        initialValues={{}}
        isOpen={rejectId !== null}
        onClose={() => setRejectId(null)}
        onSubmit={async (values) => {
          const res = await fetch(`/api/workforce/mispunch/${rejectId}/reject`, {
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

const HIST_STATUSES = ['pending_hr', 'approved', 'rejected', 'cancelled'];
const HIST_TONES = { pending_hr: 'default', cancelled: 'neutral' } as const;
const getMispunchStatus = (r: MispunchRow) => r.status;

/**
 * What this approver has already decided. A request leaves the pending queues
 * the moment it is actioned, so without this the approver has no record of
 * what they did — only the employee can see the outcome, on their own page.
 */
function MispunchHistorySection({ highlightKey }: { highlightKey?: number }) {
  const { records, loading, visible } = useMispunchQueue('actioned');
  const tabs = useStatusTabs(records, getMispunchStatus, { statuses: HIST_STATUSES, labels: STATUS_LABEL, tones: HIST_TONES });
  const f = useApprovalFilters(tabs.filtered, mispunchOrg, MISPUNCH_FILTERS);
  if (!visible) return null;

  const columns: Column<MispunchRow>[] = [
    { key: 'employee', label: 'Employee', render: (r) => `${empId(r.employee)} — ${r.employee.firstName} ${r.employee.lastName}` },
    { key: 'date', label: 'Date', render: (r) => new Date(r.date).toLocaleDateString() },
    { key: 'requestedInTime', label: 'Requested In', render: (r) => formatWallClockTime(r.requestedInTime) },
    { key: 'requestedOutTime', label: 'Requested Out', render: (r) => formatWallClockTime(r.requestedOutTime) },
    {
      key: 'status',
      label: 'Status',
      render: (r) => <StatusBadge tone={histTone(r.status)}>{STATUS_LABEL[r.status ?? ''] ?? r.status}</StatusBadge>,
    },
    {
      key: 'actionedAt',
      label: 'My Action',
      render: (r) => {
        const at = r.hrActionAt ?? r.managerActionAt;
        return at ? new Date(at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : '—';
      },
    },
  ];

  return (
    <SectionCard
      title="My Approval History"
      description="Requests you have already actioned, newest first. Read-only."
      count={loading ? undefined : records.length}
      flush
    >
      <div className="flex flex-wrap items-center gap-2 px-4 pt-3 pb-3">
        <StatusFilterTabs tabs={tabs} className="" />
        {f.controls}
      </div>
      <DataTable variant="card" columns={columns} data={f.filtered} loading={loading} emptyMessage={f.activeCount > 0 ? 'No requests match the filters.' : tabs.value ? `No ${(STATUS_LABEL[tabs.value] ?? tabs.value).toLowerCase()} requests.` : 'You have not actioned any requests yet.'} highlightKey={highlightKey} />
    </SectionCard>
  );
}

function MispunchApprovalPageInner() {
  const searchParams = useSearchParams();
  const openId = Number(searchParams.get('open')) || undefined;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Approvals"
        title="Mispunch Approval"
        description="Missed-punch corrections are reviewed by the Reporting Manager first, then finalized by HR."
      />

      <MispunchQueueSection
        title="Pending My Approval (Reporting Manager)"
        scope="manager"
        description="Requests from your direct reports awaiting your review."
        highlightKey={openId}
      />

      <WaitingManagerSection flow="MISPUNCH" detailLabel="Requested Punch" highlightKey={openId} />

      <MispunchQueueSection
        title="Pending HR Approval"
        scope="hr"
        description="Requests already reviewed by the Reporting Manager, awaiting final HR approval. Approving here updates attendance."
        highlightKey={openId}
      />

      <MispunchHistorySection highlightKey={openId} />
    </div>
  );
}

export default function MispunchApprovalPage() {
  return (
    <Suspense fallback={null}>
      <MispunchApprovalPageInner />
    </Suspense>
  );
}
