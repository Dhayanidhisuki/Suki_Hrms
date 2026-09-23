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
import { DataTable, ConfirmDialog, FormModal, Button, useToast, type Column, type FieldDef } from '@/components/ui';

interface PermissionRow {
  id: number;
  status?: string;
  date: string;
  fromTime: string;
  toTime: string;
  hours: number;
  reason: string | null;
  employee: { employeeCode: string; firstName: string; lastName: string };
}

interface FilteredEmployee {
  id: number;
  employeeCode: string;
  firstName: string;
  lastName: string;
}

const rejectFields: FieldDef[] = [{ name: 'rejectionReason', label: 'Rejection Reason', type: 'textarea', required: true }];

function formatWallClockTime(iso: string): string {
  const d = new Date(iso);
  const hour = d.getUTCHours();
  const minute = d.getUTCMinutes();
  const period = hour >= 12 ? 'PM' : 'AM';
  const hour12 = hour % 12 === 0 ? 12 : hour % 12;
  return `${hour12}:${String(minute).padStart(2, '0')} ${period}`;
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
  title, scope, description, employeeId, onResolvedEmployee,
}: {
  title: string;
  scope: 'manager' | 'hr';
  description: string;
  employeeId: number | null;
  onResolvedEmployee?: (e: FilteredEmployee | null) => void;
}) {
  const { records, loading, visible, filteredEmployee, refetch } = usePermissionQueue(scope, employeeId);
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

  if (!visible) return null;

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
      toast.warning(`Approved — this pushes the employee ${Number(data.excessHours).toFixed(2)}h over their monthly free allowance. Handle the excess as an LOP adjustment.`);
    }
    setActioned((prev) => ({ ...prev, [id]: data?.status ?? data?.data?.status ?? (scope === 'manager' ? 'pending_hr' : 'approved') }));
  };

  const columns: Column<PermissionRow>[] = [
    { key: 'employee', label: 'Employee', render: (r) => `${r.employee.employeeCode} — ${r.employee.firstName} ${r.employee.lastName}` },
    { key: 'date', label: 'Date', render: (r) => new Date(r.date).toLocaleDateString() },
    { key: 'from', label: 'From', render: (r) => formatWallClockTime(r.fromTime) },
    { key: 'to', label: 'To', render: (r) => formatWallClockTime(r.toTime) },
    { key: 'hours', label: 'Hours', render: (r) => Number(r.hours).toFixed(2) },
    { key: 'reason', label: 'Reason', render: (r) => r.reason ?? '—' },
  ];

  const outcomeColumn: Column<PermissionRow> = {
    key: 'outcome',
    label: 'Status',
    render: (r) => {
      const moved = actioned[r.id];
      if (!moved) return <span className="text-xs" style={{ color: 'var(--foreground-muted)' }}>Awaiting your review</span>;
      const tone = HIST_TONE[moved] ?? { bg: '#dcfce7', fg: '#166534' };
      return (
        <span className="rounded-full px-2 py-0.5 text-xs font-medium" style={{ backgroundColor: tone.bg, color: tone.fg }}>
          {HIST_LABEL[moved] ?? moved}
        </span>
      );
    },
  };

  return (
    <div className="space-y-2">
      <div>
        <h2 className="text-base font-semibold" style={{ color: 'var(--foreground)' }}>{title}</h2>
        <p className="text-sm" style={{ color: 'var(--foreground-muted)' }}>{description}</p>
      </div>

      <DataTable
        columns={[...columns, outcomeColumn]}
        data={records}
        loading={loading}
        emptyMessage="Nothing pending here."
        renderRowActions={(row) => actioned[row.id] ? (
          <span className="text-xs" style={{ color: 'var(--foreground-muted)' }}>Done</span>
        ) : (
          <>
            <button onClick={() => setApproveId(row.id)} className="mr-3 text-xs font-medium hover:underline" style={{ color: '#166534' }}>
              Approve
            </button>
            <button onClick={() => setRejectId(row.id)} className="text-xs font-medium hover:underline" style={{ color: '#991b1b' }}>
              Reject
            </button>
          </>
        )}
      />

      <ConfirmDialog
        title="Approve Permission"
        message={scope === 'manager' ? 'This sends the request on to HR for final approval. Continue?' : 'Approve this permission request?'}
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
    </div>
  );
}

const HIST_TONE: Record<string, { bg: string; fg: string }> = {
  pending_manager: { bg: '#fef9c3', fg: '#854d0e' },
  pending_hr: { bg: '#dbeafe', fg: '#1e40af' },
  approved: { bg: '#dcfce7', fg: '#166534' },
  rejected: { bg: '#fee2e2', fg: '#991b1b' },
};

const HIST_LABEL: Record<string, string> = {
  pending_manager: 'Pending Manager',
  pending_hr: 'Pending HR',
  approved: 'Approved',
  rejected: 'Rejected',
  cancelled: 'Cancelled',
};

/**
 * What this approver has already decided. A request leaves both pending
 * queues the moment it is actioned, so without this the approver has no
 * record of it — only the employee sees the outcome, on their own page.
 */
function PermissionHistorySection() {
  const { records, loading, visible } = usePermissionQueue('actioned', null);
  if (!visible) return null;

  const columns: Column<PermissionRow>[] = [
    { key: 'employee', label: 'Employee', render: (r) => `${r.employee.employeeCode} — ${r.employee.firstName} ${r.employee.lastName}` },
    { key: 'date', label: 'Date', render: (r) => new Date(r.date).toLocaleDateString() },
    { key: 'from', label: 'From', render: (r) => formatWallClockTime(r.fromTime) },
    { key: 'to', label: 'To', render: (r) => formatWallClockTime(r.toTime) },
    { key: 'hours', label: 'Hours', render: (r) => Number(r.hours).toFixed(2) },
    {
      key: 'status',
      label: 'Status',
      render: (r) => {
        const tone = HIST_TONE[r.status ?? ''] ?? { bg: '#f1f5f9', fg: '#475569' };
        return <span className="rounded-full px-2 py-0.5 text-xs font-medium" style={{ backgroundColor: tone.bg, color: tone.fg }}>{HIST_LABEL[r.status ?? ''] ?? r.status}</span>;
      },
    },
  ];

  return (
    <div className="space-y-2">
      <div>
        <h2 className="text-base font-semibold" style={{ color: 'var(--foreground)' }}>My Approval History</h2>
        <p className="text-sm" style={{ color: 'var(--foreground-muted)' }}>Permission requests you have already actioned. Read-only.</p>
      </div>
      <DataTable columns={columns} data={records} loading={loading} emptyMessage="You have not actioned any permission requests yet." />
    </div>
  );
}

function PermissionApprovalInner() {
  const searchParams = useSearchParams();
  const employeeIdParam = Number(searchParams.get('employeeId')) || null;
  const [viewingEmployeeId, setViewingEmployeeId] = useState<number | null>(employeeIdParam);
  // Whichever queue actually has (or would have) this employee's row reports
  // its name up — the two queues are independent scopes, so only one is
  // expected to resolve a given request at a time.
  const [managerResolved, setManagerResolved] = useState<FilteredEmployee | null>(null);
  const [hrResolved, setHrResolved] = useState<FilteredEmployee | null>(null);
  const resolvedEmployee = managerResolved ?? hrResolved;

  return (
    <div className="space-y-8">
      <h1 className="text-xl font-semibold" style={{ color: 'var(--foreground)' }}>
        Permission Approval
      </h1>

      {viewingEmployeeId && (
        <div className="flex items-center gap-2 rounded-lg border px-3 py-2 text-sm" style={{ borderColor: 'var(--info)', backgroundColor: 'var(--info-soft)' }}>
          {resolvedEmployee ? (
            <span style={{ color: 'var(--foreground)' }}>
              Viewing: <strong>{resolvedEmployee.employeeCode} — {resolvedEmployee.firstName} {resolvedEmployee.lastName}</strong>
            </span>
          ) : (
            <span style={{ color: 'var(--foreground-muted)' }}>
              Not authorized to filter to that employee, or nothing of theirs is pending — showing the normal queues below.
            </span>
          )}
          <Button variant="ghost" size="xs" onClick={() => setViewingEmployeeId(null)}>Clear filter</Button>
        </div>
      )}

      <PermissionQueueSection
        title="Pending My Approval (Reporting Manager)"
        scope="manager"
        description="Requests from your direct reports awaiting your review."
        employeeId={viewingEmployeeId}
        onResolvedEmployee={setManagerResolved}
      />

      <PermissionQueueSection
        title="Pending HR Approval"
        scope="hr"
        description="Manager-approved requests awaiting final HR sign-off."
        employeeId={viewingEmployeeId}
        onResolvedEmployee={setHrResolved}
      />

      <PermissionHistorySection />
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
