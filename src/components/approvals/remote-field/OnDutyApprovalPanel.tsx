/**
 * On-Duty Approval — two independent queues on one page, since the
 * workflow has two stages with different authorization: "Pending My
 * Approval (Reporting Manager)" is hierarchy-gated (only shows requests
 * where the logged-in employee is the requester's own reportingManagerId —
 * scope=manager on the API), and "Pending HR Approval" is RBAC-gated
 * (workforce.on-duty.approve — scope=hr). The HR section's fetch 403ing is
 * expected for a manager-only login and simply hides that section rather
 * than erroring the page.
 */

'use client';

import { useState, useEffect, useCallback } from 'react';
import { useSearchParams } from 'next/navigation';
import { useStatusTabs } from '@/hooks/useStatusTabs';
import { formatMonthKey, monthKey, type FilterDef } from '@/hooks/useTableFilters';
import type { EmployeeDirectory } from '@/hooks/useEmployeeDirectory';
import { useApprovalFilters } from '@/components/approvals/useApprovalFilters';
import { WaitingManagerSection } from '@/components/approvals/WaitingManager';
import { ApprovalActions, DataTable, ConfirmDialog, FormModal, SectionCard, StatusBadge, StatusFilterTabs, statusTone, useToast, type BadgeTone, type Column, type FieldDef } from '@/components/ui';
import { empId } from '@/lib/employeeId';
import { liveOdState, liveOdTimeStyle, odHm } from '@/lib/liveOdDisplay';
import { FiledFrom, LiveOdProof } from '@/components/attendance/LiveOdProof';
import { RevokeButton, HistoryScopeSwitch, type HistoryScope } from '@/components/approvals/RevokeButton';

interface OnDutyRow {
  id: number;
  status?: string;
  fromDate: string;
  toDate: string;
  location: string;
  /** Masters > Sites entry; null = Others (any location on the OD days). */
  site?: { id: number; code: string; name: string } | null;
  purpose: string;
  customerProject: string | null;
  remarks: string | null;
  /** Live OD (durationType 'live'): IST wall-clock OD out / OD in; OD in null = still on. */
  durationType?: string | null;
  odOutAt?: string | null;
  odInAt?: string | null;
  /** Where the phone was: filed from (ordinary OD) or at OD out / OD in (live OD), and the verdict. */
  latitude?: number | null;
  longitude?: number | null;
  endLatitude?: number | null;
  endLongitude?: number | null;
  startGeo?: string | null;
  startDistanceM?: number | null;
  endGeo?: string | null;
  endDistanceM?: number | null;
  employee: { employeeCode: string; oldEmployeeCode?: string | null; firstName: string; lastName: string };
}

/** Live OD: the times instead of a To date — red while pending, green once approved. */
function LiveOdTimes({ r }: { r: OnDutyRow }) {
  const st = { ...liveOdTimeStyle(liveOdState(r.status ?? 'pending')), fontWeight: 600 };
  return (
    <span>
      OD <span style={st}>{odHm(r.odOutAt)}</span> – <span style={st}>{r.odInAt ? odHm(r.odInAt) : 'on OD'}</span>
    </span>
  );
}

const rejectFields: FieldDef[] = [{ name: 'rejectionReason', label: 'Rejection Reason', type: 'textarea', required: true }];

// Department / Designation / Employee Type come from the employee directory;
// Month comes from the request itself.
const onDutyOrg = (dir: EmployeeDirectory, r: OnDutyRow) => dir.byCode.get(r.employee.employeeCode);

/** A picked site shows its name; "Others" shows the typed place plus what approving it allows. */
const locationCell = (r: OnDutyRow) =>
  r.site ? (
    r.site.name
  ) : (
    <span>
      {r.location} <span style={{ color: 'var(--text-muted)' }}>(any location)</span>
    </span>
  );
/** Live OD: where the phone was at OD out / OD in. Ordinary OD: where the form was filed. */
const proofCell = (r: OnDutyRow) =>
  r.durationType === 'live' ? (
    <LiveOdProof p={{ place: r.site?.name ?? r.location, startGeo: r.startGeo, startDistanceM: r.startDistanceM, startLat: r.latitude, startLng: r.longitude, endGeo: r.endGeo, endDistanceM: r.endDistanceM, endLat: r.endLatitude, endLng: r.endLongitude, ended: r.odInAt != null }} />
  ) : (
    <FiledFrom lat={r.latitude} lng={r.longitude} />
  );
const ONDUTY_FILTERS: FilterDef<OnDutyRow>[] = [
  { key: 'month', label: 'Months', get: (r) => monthKey(r.fromDate), format: formatMonthKey, sort: 'desc' },
];

const histTone = (status: string | null | undefined): BadgeTone =>
  status === 'pending_hr' ? 'info' : status === 'cancelled' ? 'neutral' : statusTone(status);

function useOnDutyQueue(scope: 'manager' | 'hr' | HistoryScope) {
  const [records, setRecords] = useState<OnDutyRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [visible, setVisible] = useState(true);
  const toast = useToast();

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/workforce/on-duty?scope=${scope}`);
      if (res.status === 403) {
        setVisible(false);
        return;
      }
      if (!res.ok) throw new Error((await res.json()).error ?? 'Failed to fetch');
      const json: { data: OnDutyRow[] } = await res.json();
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

function OnDutyQueueSection({ title, scope, description, highlightKey }: { title: string; scope: 'manager' | 'hr'; description: string; highlightKey?: number }) {
  const { records, loading, visible } = useOnDutyQueue(scope);
  const toast = useToast();
  const [approveId, setApproveId] = useState<number | null>(null);
  const [rejectId, setRejectId] = useState<number | null>(null);
  // Rows this approver has just actioned, and the status each moved to.
  // Refetching here would drop the row out of the queue the instant it was
  // approved — the decision would vanish under the cursor with no
  // confirmation. Keep it in place showing its new status; it leaves the
  // queue on the next load, and "My Approval History" holds it after that.
  const [actioned, setActioned] = useState<Record<number, string>>({});
  const f = useApprovalFilters(records, onDutyOrg, ONDUTY_FILTERS);

  if (!visible) return null;

  const handleApprove = async (id: number) => {
    const res = await fetch(`/api/workforce/on-duty/${id}/approve`, { method: 'POST' });
    const body = await res.json().catch(() => null);
    if (!res.ok) {
      toast.error(body?.error ?? 'Approve failed');
      return;
    }
    setActioned((prev) => ({ ...prev, [id]: body?.status ?? body?.data?.status ?? (scope === 'manager' ? 'pending_hr' : 'approved') }));
    toast.success('On-duty request approved.');
  };

  const columns: Column<OnDutyRow>[] = [
    { key: 'employee', label: 'Employee', render: (r) => `${empId(r.employee)} — ${r.employee.firstName} ${r.employee.lastName}` },
    { key: 'fromDate', label: 'From', render: (r) => new Date(r.fromDate).toLocaleDateString('en-IN', { timeZone: 'UTC' }) },
    { key: 'toDate', label: 'To', render: (r) => (r.durationType === 'live' ? <LiveOdTimes r={r} /> : new Date(r.toDate).toLocaleDateString('en-IN', { timeZone: 'UTC' })) },
    { key: 'location', label: 'Location', render: (r) => locationCell(r) },
    { key: 'proof', label: 'Location proof', render: (r) => proofCell(r) },
    { key: 'purpose', label: 'Purpose' },
    { key: 'customerProject', label: 'Customer/Project', render: (r) => r.customerProject ?? '—' },
  ];

  const outcomeColumn: Column<OnDutyRow> = {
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
          <ApprovalActions onApprove={() => setApproveId(row.id)} onReject={() => setRejectId(row.id)} />
        )}
      />

      <ConfirmDialog
        title="Approve On-Duty Request"
        message={
          scope === 'manager'
            ? 'This sends the request on to HR for final approval. Continue?'
            : f.filtered.find((r) => r.id === approveId)?.durationType === 'live'
              ? "The OD out–in time will count as worked time in the employee's attendance. Continue?"
              : "This will mark the covered days as On-Duty (present) in the employee's attendance. Continue?"
        }
        confirmLabel="Approve"
        isOpen={approveId !== null}
        onConfirm={() => {
          if (approveId) handleApprove(approveId);
          setApproveId(null);
        }}
        onClose={() => setApproveId(null)}
      />

      <FormModal
        title="Reject On-Duty Request"
        fields={rejectFields}
        initialValues={{}}
        isOpen={rejectId !== null}
        onClose={() => setRejectId(null)}
        onSubmit={async (values) => {
          const res = await fetch(`/api/workforce/on-duty/${rejectId}/reject`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ rejectionReason: values.rejectionReason }),
          });
          if (!res.ok) {
            const err = await res.json();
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
  revoked: 'Revoked',
};

const HIST_STATUSES = ['pending_hr', 'approved', 'rejected', 'revoked'];
const HIST_TONES = { pending_hr: 'default' } as const;
const getOnDutyStatus = (r: OnDutyRow) => r.status;

/**
 * What this approver has already decided. A request leaves both pending
 * queues the moment it is actioned, so without this the approver has no
 * record of it — only the employee sees the outcome, on their own page.
 */
function OnDutyHistorySection({ highlightKey }: { highlightKey?: number }) {
  // Admins can switch to every approved request in the company (to revoke one someone else approved).
  const [histScope, setHistScope] = useState<HistoryScope>('actioned');
  const { records, loading, visible, refetch } = useOnDutyQueue(histScope);
  const allApproved = histScope === 'approved';
  const tabs = useStatusTabs(records, getOnDutyStatus, { statuses: HIST_STATUSES, labels: HIST_LABEL, tones: HIST_TONES });
  const f = useApprovalFilters(tabs.filtered, onDutyOrg, ONDUTY_FILTERS);
  if (!visible) return null;

  const columns: Column<OnDutyRow>[] = [
    { key: 'employee', label: 'Employee', render: (r) => `${empId(r.employee)} — ${r.employee.firstName} ${r.employee.lastName}` },
    { key: 'fromDate', label: 'From', render: (r) => new Date(r.fromDate).toLocaleDateString('en-IN', { timeZone: 'UTC' }) },
    { key: 'toDate', label: 'To', render: (r) => (r.durationType === 'live' ? <LiveOdTimes r={r} /> : new Date(r.toDate).toLocaleDateString('en-IN', { timeZone: 'UTC' })) },
    { key: 'location', label: 'Location', render: (r) => locationCell(r) },
    { key: 'proof', label: 'Location proof', render: (r) => proofCell(r) },
    {
      key: 'status',
      label: 'Status',
      render: (r) => <StatusBadge tone={histTone(r.status)}>{HIST_LABEL[r.status ?? ''] ?? r.status}</StatusBadge>,
    },
  ];

  return (
    <SectionCard
      title={allApproved ? 'Approved Requests (company)' : 'My Approval History'}
      description={allApproved ? 'Every approved or revoked On-Duty request in the company, newest first. Admin only.' : 'Requests you have already actioned. Read-only.'}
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
        emptyMessage={f.activeCount > 0 ? 'No requests match the filters.' : tabs.value ? `No ${(HIST_LABEL[tabs.value] ?? tabs.value).toLowerCase()} requests.` : allApproved ? 'No approved requests in the company.' : 'You have not actioned any requests yet.'}
        highlightKey={highlightKey}
        renderRowActions={(row) => (
          <RevokeButton
            status={row.status ?? ''}
            endpoint={`/api/workforce/on-duty/${row.id}/revoke`}
            what="On-Duty request"
            effect="Each day marked On-Duty by this approval goes back to what the punches show (Absent if none), and the site punch allowance for those dates ends."
            onDone={refetch}
          />
        )}
      />
    </SectionCard>
  );
}

export function OnDutyApprovalPanel() {
  const searchParams = useSearchParams();
  const openId = Number(searchParams.get('open')) || undefined;

  return (
    <div className="space-y-6">

      <OnDutyQueueSection
        title="Pending My Approval (Reporting Manager)"
        scope="manager"
        description="Requests from your direct reports awaiting your review."
        highlightKey={openId}
      />

      <WaitingManagerSection flow="ON_DUTY" detailLabel="Location" highlightKey={openId} />

      <OnDutyQueueSection
        title="Pending HR Approval"
        scope="hr"
        description="Requests already reviewed by the Reporting Manager, awaiting final HR approval. Approving here marks the covered days present in attendance."
        highlightKey={openId}
      />

      <OnDutyHistorySection highlightKey={openId} />
    </div>
  );
}
