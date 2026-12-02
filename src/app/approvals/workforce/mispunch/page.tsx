/**
 * Mispunch Approval — two independent queues on one page, since the
 * workflow has two stages with different authorization: "Pending My
 * Approval (Reporting Manager)" is hierarchy-gated (only shows requests
 * where the logged-in employee is the requester's own reportingManagerId —
 * scope=manager on the API), and "Pending HR Approval" is RBAC-gated
 * (workforce.mispunch.approve — scope=hr). The HR section's fetch 403ing is
 * expected for a manager-only login and simply hides that section rather
 * than erroring the page.
 *
 * Approver changes (2026-11-29): each row shows what the device recorded and
 * In / Out boxes holding what the employee asked; any approver may change them
 * and ✓ approves at once with what is in the boxes. "Was 7:12 PM · changed by …"
 * keeps the trail.
 */

'use client';

import { Suspense, useState, useEffect, useCallback } from 'react';
import { useSearchParams } from 'next/navigation';
import { useStatusTabs } from '@/hooks/useStatusTabs';
import { formatMonthKey, monthKey, type FilterDef } from '@/hooks/useTableFilters';
import type { EmployeeDirectory } from '@/hooks/useEmployeeDirectory';
import { useApprovalFilters } from '@/components/approvals/useApprovalFilters';
import { WaitingManagerSection } from '@/components/approvals/WaitingManager';
import { ApprovalActions, Button, DataTable, FormModal, PageHeader, SectionCard, StatusBadge, StatusFilterTabs, statusTone, useToast, type BadgeTone, type Column, type FieldDef } from '@/components/ui';
import { BulkReviewDialog, UsageCell, type BulkReviewItem, type QuotaUsage } from '@/components/approvals/QuotaUsage';
import { ChangedNote, TimeBox, clock12, clockOf, hm, minutesBetween } from '@/components/approvals/EditCells';
import { RevokeButton, HistoryScopeSwitch, type HistoryScope } from '@/components/approvals/RevokeButton';
import type { RequestEdits } from '@/lib/approvalEdits';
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
  /** What the device recorded that day, and approver changes so far (src/lib/approvalRows.ts). */
  deviceInTime?: string | null;
  deviceOutTime?: string | null;
  edits?: RequestEdits;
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
  revoked: 'Revoked',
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

/** A trail value "YYYY-MM-DD HH:mm" → "HH:mm". */
const trailClock = (v: string | null | undefined) => (v ? v.slice(11, 16) : '');
const shownClock = (hhmm: string) => (hhmm ? clock12(hhmm) : 'blank');

function useMispunchQueue(scope: 'manager' | 'hr' | HistoryScope) {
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

/** In / Out the boxes start from: the request's values (already holding any earlier approver's change). */
const askedIn = (r: MispunchRow) => clockOf(r.requestedInTime);
const askedOut = (r: MispunchRow) => clockOf(r.requestedOutTime);
/** What the employee asked, before any approver changed it. */
const origIn = (r: MispunchRow) => (r.edits?.inTime ? trailClock(r.edits.inTime.original) : askedIn(r));
const origOut = (r: MispunchRow) => (r.edits?.outTime ? trailClock(r.edits.outTime.original) : askedOut(r));

function MispunchQueueSection({ title, scope, description, highlightKey }: { title: string; scope: 'manager' | 'hr'; description: string; highlightKey?: number }) {
  const { records, loading, visible } = useMispunchQueue(scope);
  const toast = useToast();
  const [rejectId, setRejectId] = useState<number | null>(null);
  // Rows this approver has just actioned, and the status each moved to. They
  // stay in place showing it until the next load; "My Approval History" holds
  // them after that.
  const [actioned, setActioned] = useState<Record<number, string>>({});
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [reviewOpen, setReviewOpen] = useState(false);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [times, setTimes] = useState<Record<number, { in?: string; out?: string }>>({});
  const f = useApprovalFilters(records, mispunchOrg, MISPUNCH_FILTERS);

  if (!visible) return null;

  const inOf = (r: MispunchRow) => times[r.id]?.in ?? askedIn(r);
  const outOf = (r: MispunchRow) => times[r.id]?.out ?? askedOut(r);
  const setTime = (id: number, side: 'in' | 'out', v: string) => setTimes((p) => ({ ...p, [id]: { ...p[id], [side]: v } }));
  const workedOf = (r: MispunchRow) => {
    const i = inOf(r) || clockOf(r.deviceInTime);
    const o = outOf(r) || clockOf(r.deviceOutTime);
    return i && o ? minutesBetween(i, o, Number(i.slice(0, 2)) >= 12) : null;
  };
  const changeText = (r: MispunchRow) => {
    const parts: string[] = [];
    if (inOf(r) !== origIn(r)) parts.push(`In ${shownClock(inOf(r))} (was ${shownClock(origIn(r))})`);
    if (outOf(r) !== origOut(r)) parts.push(`Out ${shownClock(outOf(r))} (was ${shownClock(origOut(r))})`);
    return parts.join(' · ') || null;
  };

  /** Approves one request with the times in its boxes; returns the error text on failure. */
  const approveOne = async (r: MispunchRow): Promise<string | null> => {
    const body: Record<string, string | null> = {};
    if (inOf(r) !== askedIn(r)) body.inTime = inOf(r) || null;
    if (outOf(r) !== askedOut(r)) body.outTime = outOf(r) || null;
    const res = await fetch(`/api/workforce/mispunch/${r.id}/approve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const json = await res.json().catch(() => null);
    if (!res.ok) return json?.error ?? 'Approve failed';
    setActioned((prev) => ({ ...prev, [r.id]: json?.status ?? json?.data?.status ?? (scope === 'manager' ? 'pending_hr' : 'approved') }));
    return null;
  };

  const handleApprove = async (r: MispunchRow) => {
    setBusyId(r.id);
    const err = await approveOne(r);
    setBusyId(null);
    if (err) toast.error(err);
    else toast.success(`${r.employee.firstName}: correction approved${changeText(r) ? ' with your times' : ''}.`);
  };

  // One at a time through the same approve route as a single click, so the
  // approval chain and attendance update behave exactly the same.
  const handleBulkApprove = async (ids: number[]) => {
    setBulkBusy(true);
    let ok = 0;
    const failed: string[] = [];
    for (const id of ids) {
      const r = records.find((x) => x.id === id);
      if (!r) continue;
      const err = await approveOne(r);
      if (err) failed.push(`${empId(r.employee)}: ${err}`);
      else ok++;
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
    detail: `${shortDate(r.date)} · In ${shownClock(inOf(r))} · Out ${shownClock(outOf(r))}`,
    usage: quotaOf(r),
    amount: 1,
    changed: changeText(r),
  }));

  const timeCell = (r: MispunchRow, side: 'in' | 'out') => {
    const value = side === 'in' ? inOf(r) : outOf(r);
    const orig = side === 'in' ? origIn(r) : origOut(r);
    const changed = value !== orig;
    if (actioned[r.id]) return <span className="tabular-nums">{shownClock(value)}</span>;
    const typedHere = times[r.id]?.[side] !== undefined && value !== (side === 'in' ? askedIn(r) : askedOut(r));
    return (
      <div>
        <TimeBox value={value} onChange={(v) => setTime(r.id, side, v)} changed={changed} disabled={busyId === r.id} label={`${side === 'in' ? 'In' : 'Out'} time for ${empId(r.employee)}`} />
        {changed && <ChangedNote was={shownClock(orig)} edit={side === 'in' ? r.edits?.inTime : r.edits?.outTime} mine={typedHere} />}
      </div>
    );
  };

  const columns: Column<MispunchRow>[] = [
    {
      key: 'employee',
      label: 'Employee',
      render: (r) => (
        <div className="leading-tight">
          <div className="font-medium">{r.employee.firstName} {r.employee.lastName}</div>
          <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>{empId(r.employee)}</div>
        </div>
      ),
    },
    {
      key: 'date',
      label: 'Date',
      render: (r) => (
        <div className="leading-tight">
          <div className="tabular-nums">{new Date(r.date).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' })}</div>
          <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>{TYPE_LABEL[r.correctionType ?? ''] ?? 'Correction'}</div>
        </div>
      ),
    },
    {
      key: 'device',
      label: 'Device recorded',
      render: (r) => (
        <div className="leading-tight tabular-nums text-xs" style={{ color: 'var(--text-secondary)' }}>
          <div>In {r.deviceInTime ? clock12(clockOf(r.deviceInTime)) : '—'}</div>
          <div>Out {r.deviceOutTime ? clock12(clockOf(r.deviceOutTime)) : '—'}</div>
        </div>
      ),
    },
    { key: 'requestedInTime', label: 'In — change here', render: (r) => timeCell(r, 'in') },
    { key: 'requestedOutTime', label: 'Out — change here', render: (r) => timeCell(r, 'out') },
    {
      key: 'worked',
      label: 'Worked',
      render: (r) => {
        const w = workedOf(r);
        return w == null ? <span style={{ color: 'var(--text-muted)' }}>—</span> : <span className="font-semibold tabular-nums">{hm(w)}</span>;
      },
    },
    { key: 'reason', label: 'Reason' },
    { key: 'usage', label: 'Mis-punch this month', render: (r) => <UsageCell usage={quotaOf(r)} /> },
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
            <StatusBadge tone={histTone(actioned[row.id])}>{STATUS_LABEL[actioned[row.id]] ?? actioned[row.id]}</StatusBadge>
          ) : (
            <ApprovalActions onApprove={() => handleApprove(row)} onReject={() => setRejectId(row.id)} approving={busyId === row.id} />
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

const HIST_STATUSES = ['pending_hr', 'approved', 'rejected', 'cancelled', 'revoked'];
const HIST_TONES = { pending_hr: 'default', cancelled: 'neutral' } as const;
const getMispunchStatus = (r: MispunchRow) => r.status;

/** A time with its trail: "6:30 PM" and "Was 7:12 PM · changed by …". */
function TimeWithTrail({ iso, edit }: { iso: string | null; edit?: RequestEdits[string] }) {
  return (
    <div>
      <span className="tabular-nums">{shownClock(clockOf(iso))}</span>
      {edit && edit.original !== edit.latest && <ChangedNote was={shownClock(trailClock(edit.original))} edit={edit} />}
    </div>
  );
}

/**
 * What this approver has already decided. A request leaves the pending queues
 * the moment it is actioned, so without this the approver has no record of
 * what they did — only the employee can see the outcome, on their own page.
 */
function MispunchHistorySection({ highlightKey }: { highlightKey?: number }) {
  // Admins can switch to every approved request in the company (to revoke one someone else approved).
  const [histScope, setHistScope] = useState<HistoryScope>('actioned');
  const { records, loading, visible, refetch } = useMispunchQueue(histScope);
  const allApproved = histScope === 'approved';
  const tabs = useStatusTabs(records, getMispunchStatus, { statuses: HIST_STATUSES, labels: STATUS_LABEL, tones: HIST_TONES });
  const f = useApprovalFilters(tabs.filtered, mispunchOrg, MISPUNCH_FILTERS);
  if (!visible) return null;

  const columns: Column<MispunchRow>[] = [
    { key: 'employee', label: 'Employee', render: (r) => `${empId(r.employee)} — ${r.employee.firstName} ${r.employee.lastName}` },
    { key: 'date', label: 'Date', render: (r) => new Date(r.date).toLocaleDateString('en-IN', { timeZone: 'UTC' }) },
    { key: 'requestedInTime', label: 'In', render: (r) => <TimeWithTrail iso={r.requestedInTime} edit={r.edits?.inTime} /> },
    { key: 'requestedOutTime', label: 'Out', render: (r) => <TimeWithTrail iso={r.requestedOutTime} edit={r.edits?.outTime} /> },
    {
      key: 'status',
      label: 'Status',
      render: (r) => <StatusBadge tone={histTone(r.status)}>{STATUS_LABEL[r.status ?? ''] ?? r.status}</StatusBadge>,
    },
    {
      key: 'actionedAt',
      label: allApproved ? 'Actioned' : 'My Action',
      render: (r) => {
        const at = r.hrActionAt ?? r.managerActionAt;
        return at ? new Date(at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : '—';
      },
    },
  ];

  return (
    <SectionCard
      title={allApproved ? 'Approved Requests (company)' : 'My Approval History'}
      description={allApproved ? 'Every approved or revoked mis-punch correction in the company, newest first. Admin only.' : 'Requests you have already actioned, newest first. Read-only.'}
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
        emptyMessage={f.activeCount > 0 ? 'No requests match the filters.' : tabs.value ? `No ${(STATUS_LABEL[tabs.value] ?? tabs.value).toLowerCase()} requests.` : allApproved ? 'No approved requests in the company.' : 'You have not actioned any requests yet.'}
        highlightKey={highlightKey}
        renderRowActions={(row) => (
          <RevokeButton
            status={row.status ?? ''}
            endpoint={`/api/workforce/mispunch/${row.id}/revoke`}
            what="mis-punch correction"
            effect="The day goes back to what the punches actually show (Missing Punch / Absent if none)."
            onDone={refetch}
          />
        )}
      />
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
        description="Missed-punch corrections are reviewed by the Reporting Manager first, then finalized by HR. Change the In / Out in the row if needed, then ✓."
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
