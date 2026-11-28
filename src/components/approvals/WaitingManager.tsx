/**
 * Admin-only view of requests still waiting for a Reporting Manager, shared by
 * the approval pages (GET /api/approvals/waiting-manager). Admin may approve or
 * reject on the manager's behalf; the flow's own routes check it again and refuse
 * anyone's own request.
 *
 *   <WaitingManagerSection flow="LEAVE" />  — its own list, for pages whose queues
 *       only show what is waiting for the viewer. Renders nothing for non-admins
 *       (the API answers 403).
 *   useWaitingManagers + <WaitingManagerNote> — just the manager's name, for pages
 *       that already list every request.
 */

'use client';

import { Suspense, useEffect, useMemo, useState } from 'react';
import { ApprovalActions, ConfirmDialog, DataTable, FormModal, SectionCard, StatusBadge, useToast, type Column, type FieldDef } from '@/components/ui';
import { formatMonthKey, monthKey, type FilterDef } from '@/hooks/useTableFilters';
import type { EmployeeDirectory } from '@/hooks/useEmployeeDirectory';
import { NO_EMP_ID } from '@/lib/employeeId';
import type { WaitingFlow, WaitingRow } from '@/lib/waitingManager';
import { useApprovalFilters } from './useApprovalFilters';
import { useDashboardScope } from './useDashboardScope';

const NO_MANAGER = 'No reporting manager set';
const managerLabel = (r: WaitingRow) => r.managerName ?? NO_MANAGER;
const fmtDate = (v: string | null) => (v ? new Date(v).toLocaleDateString('en-IN', { timeZone: 'UTC' }) : '—');
const fmtPeriod = (r: WaitingRow) => (r.toDate && r.toDate !== r.fromDate ? `${fmtDate(r.fromDate)} – ${fmtDate(r.toDate)}` : fmtDate(r.fromDate));

/** null = not an admin, or the list could not be loaded: show nothing. */
async function fetchWaiting(flow: WaitingFlow, includeOwn: boolean): Promise<WaitingRow[] | null> {
  const res = await fetch(`/api/approvals/waiting-manager?flow=${flow}${includeOwn ? '&own=1' : ''}`).catch(() => null);
  if (!res || !res.ok) return null;
  const json: { data?: WaitingRow[] } = await res.json().catch(() => ({}));
  return json.data ?? [];
}

const waitingOrg = (dir: EmployeeDirectory, r: WaitingRow) => (r.employeeId != null ? dir.byId.get(r.employeeId) : undefined);
const WAITING_FILTERS: FilterDef<WaitingRow>[] = [
  { key: 'reportingManager', label: 'Reporting Managers', get: managerLabel },
  { key: 'month', label: 'Months', get: (r) => monthKey(r.fromDate), format: formatMonthKey, sort: 'desc' },
];

/** Name of the manager a request waits for, with a warning badge when nobody can act. */
function ManagerCell({ row }: { row: WaitingRow }) {
  if (!row.managerName) return <StatusBadge tone="danger">{NO_MANAGER}</StatusBadge>;
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <span className="font-medium">{row.managerName}</span>
      {row.managerInactive && <StatusBadge tone="danger">Inactive</StatusBadge>}
    </span>
  );
}

/** The flows shown as their own section, and the routes that decide one request. */
const BASE = {
  LEAVE: '/api/workforce/leave/applications',
  MISPUNCH: '/api/workforce/mispunch',
  ON_DUTY: '/api/workforce/on-duty',
  WFH: '/api/workforce/wfh',
  PERMISSION: '/api/workforce/permission',
  OT: '/api/workforce/attendance/ot',
  SHIFT_CHANGE: '/api/workforce/shift-change-request',
  EMP_TRANSFER: '/api/platform/workflow/requests',
  EMP_PROMOTION: '/api/platform/workflow/requests',
  EMP_DESIGNATION_CHANGE: '/api/platform/workflow/requests',
} satisfies Partial<Record<WaitingFlow, string>>;
type SectionFlow = keyof typeof BASE;

// OT lists attendance days and the claims employees raised themselves ('request-<id>').
const decideUrl = (flow: SectionFlow, row: WaitingRow, action: 'approve' | 'reject') =>
  `${flow === 'OT' && row.key.startsWith('request-') ? '/api/workforce/ot-request' : BASE[flow]}/${row.id}/${action}`;

const REJECT_FIELDS: FieldDef[] = [{ name: 'reason', label: 'Rejection Reason', type: 'textarea', required: true }];

interface Outcome { label: string; tone: 'success' | 'info' | 'danger' }
interface DecideBody { error?: string; status?: string; currentStatus?: string; data?: { status?: string; otApprovalStatus?: string }; otApprovalStatus?: string }

/** What an approval did, from whichever shape the flow's route answers with. */
function outcomeOf(body: DecideBody | null): Outcome {
  const status = [body?.otApprovalStatus, body?.data?.otApprovalStatus, body?.status, body?.currentStatus, body?.data?.status].find(Boolean)?.toLowerCase();
  if (status === 'approved') return { label: 'Approved', tone: 'success' };
  return { label: status === 'pending_hr' ? 'Pending HR' : 'Sent to next approver', tone: 'info' };
}

interface SectionProps {
  flow: SectionFlow;
  /** Column heading for what is being asked for, e.g. "Leave". */
  detailLabel?: string;
  /** Only this employee's requests (a page opened for one employee). */
  employeeId?: number | null;
  highlightKey?: string | number;
  /** Called with the number of requests once loaded (admin only). Pass a stable function. */
  onCount?: (count: number) => void;
}

function Section({ flow, detailLabel = 'Details', employeeId, highlightKey, onCount }: SectionProps) {
  const toast = useToast();
  const [rows, setRows] = useState<WaitingRow[] | null>(null);
  const [approveRow, setApproveRow] = useState<WaitingRow | null>(null);
  const [rejectRow, setRejectRow] = useState<WaitingRow | null>(null);
  const [busy, setBusy] = useState(false);
  // Decided rows stay in place showing their new status, like the other queues; they leave on the next load.
  const [done, setDone] = useState<Record<string, Outcome>>({});

  useEffect(() => {
    let alive = true;
    void fetchWaiting(flow, false).then((data) => {
      if (alive) setRows(data);
    });
    return () => {
      alive = false;
    };
  }, [flow]);

  const wanted = useMemo(() => (rows ?? []).filter((r) => !employeeId || r.employeeId === employeeId), [rows, employeeId]);
  const scoped = useDashboardScope(wanted, waitingOrg);
  const f = useApprovalFilters(scoped, waitingOrg, WAITING_FILTERS);
  useEffect(() => {
    if (rows !== null) onCount?.(scoped.length);
  }, [rows, scoped.length, onCount]);
  if (rows === null) return null;

  const decide = async (row: WaitingRow, action: 'approve' | 'reject', reason?: string, approvedMinutes?: number) => {
    setBusy(true);
    try {
      const res = await fetch(decideUrl(flow, row, action), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        // The workflow engine's field is `reason`, the other routes' is `rejectionReason`.
        body: JSON.stringify(reason !== undefined ? { reason, rejectionReason: reason } : approvedMinutes !== undefined ? { approvedMinutes } : {}),
      });
      const body: DecideBody | null = await res.json().catch(() => null);
      if (!res.ok) throw new Error(body?.error ?? `Could not ${action} (${res.status})`);
      setDone((prev) => ({ ...prev, [row.key]: action === 'reject' ? { label: 'Rejected', tone: 'danger' } : outcomeOf(body) }));
      toast.success(action === 'reject' ? 'Request rejected.' : 'Request approved.');
    } finally {
      setBusy(false);
    }
  };

  const columns: Column<WaitingRow>[] = [
    { key: 'employee', label: 'Employee', render: (r) => (r.employeeCode && r.employeeCode !== NO_EMP_ID ?`${r.employeeCode} — ${r.employeeName}` : r.employeeName) },
    { key: 'detail', label: detailLabel, render: (r) => r.detail || '—' },
    { key: 'fromDate', label: 'Date', render: fmtPeriod },
    { key: 'reason', label: 'Reason', render: (r) => r.reason || '—' },
    { key: 'requestedAt', label: 'Requested On', render: (r) => (r.requestedAt ? new Date(r.requestedAt).toLocaleDateString('en-IN') : '—') },
    { key: 'managerName', label: 'Waiting For', render: (r) => (done[r.key] ? <StatusBadge tone={done[r.key].tone}>{done[r.key].label}</StatusBadge> : <ManagerCell row={r} />) },
  ];

  return (
    <SectionCard
      title="Pending Reporting Manager Approval"
      description="Company-wide requests still waiting for the employee's reporting manager. As admin you can approve or reject on the manager's behalf."
      count={scoped.length}
      flush
    >
      {scoped.length > 0 && <div className="flex flex-wrap items-center gap-2 px-4 py-3">{f.controls}</div>}
      <DataTable
        variant="card"
        columns={columns}
        data={f.filtered}
        rowKey={(r) => r.key}
        emptyMessage={f.activeCount > 0 ? 'No requests match the filters.' : 'Nothing is waiting for a reporting manager.'}
        highlightKey={highlightKey}
        renderRowActions={(row) =>
          done[row.key] ? (
            <span className="text-xs" style={{ color: 'var(--text-muted)' }}>Done</span>
          ) : row.canAct ? (
            <ApprovalActions onApprove={() => setApproveRow(row)} onReject={() => setRejectRow(row)} approving={busy} rejecting={busy} />
          ) : null
        }
      />

      <ConfirmDialog
        isOpen={approveRow !== null && !approveRow.approveMinutes}
        title="Approve on the manager's behalf"
        message={
          approveRow
            ? `Approve ${approveRow.employeeName}'s request ${approveRow.managerName ? `instead of ${approveRow.managerName}` : '(no reporting manager is set)'}? It then goes to the next approver; if there is none, it is approved.`
            : ''
        }
        confirmLabel="Approve"
        tone="success"
        onConfirm={() => {
          const row = approveRow;
          setApproveRow(null);
          if (row) decide(row, 'approve').catch((err) => toast.error(err instanceof Error ? err.message : 'Approve failed'));
        }}
        onClose={() => setApproveRow(null)}
      />
      {/* The last approver of the OT flow may approve fewer minutes. */}
      <FormModal
        isOpen={Boolean(approveRow?.approveMinutes)}
        title="Approve on the manager's behalf"
        fields={[{ name: 'approvedMinutes', label: `OT minutes to approve (up to ${approveRow?.approveMinutes?.max ?? 0})`, type: 'number', required: true }]}
        initialValues={{ approvedMinutes: approveRow?.approveMinutes?.value ?? 0 }}
        submitLabel="Approve"
        onClose={() => setApproveRow(null)}
        onSubmit={async (values) => {
          const row = approveRow;
          if (!row?.approveMinutes) return;
          const minutes = Number(values.approvedMinutes);
          if (!Number.isInteger(minutes) || minutes < 0 || minutes > row.approveMinutes.max) {
            throw new Error(`Enter whole minutes from 0 to ${row.approveMinutes.max}.`);
          }
          await decide(row, 'approve', undefined, minutes);
          setApproveRow(null);
        }}
      />
      <FormModal
        isOpen={rejectRow !== null}
        title="Reject on the manager's behalf"
        fields={REJECT_FIELDS}
        initialValues={{}}
        submitLabel="Reject"
        onClose={() => setRejectRow(null)}
        onSubmit={async (values) => {
          if (rejectRow) await decide(rejectRow, 'reject', String(values.reason ?? ''));
        }}
      />
    </SectionCard>
  );
}

export function WaitingManagerSection(props: SectionProps) {
  // useSearchParams (dashboard scope) needs a Suspense boundary on pages that have none.
  return (
    <Suspense fallback={null}>
      <Section {...props} />
    </Suspense>
  );
}

const NONE: ReadonlyMap<number, WaitingRow> = new Map();

/** Request id → who it waits for. Empty for non-admins. Reloads whenever the page's own rows do. */
export function useWaitingManagers(flow: WaitingFlow, pageRows: readonly unknown[]): ReadonlyMap<number, WaitingRow> {
  const [map, setMap] = useState<ReadonlyMap<number, WaitingRow>>(NONE);
  useEffect(() => {
    if (pageRows.length === 0) return;
    let alive = true;
    void fetchWaiting(flow, true).then((data) => {
      if (alive) setMap(data?.length ? new Map(data.map((r) => [r.id, r])) : NONE);
    });
    return () => {
      alive = false;
    };
  }, [flow, pageRows]);
  return map;
}

/** "Waiting for <manager>" under a row's status; nothing when the row isn't waiting for a manager. */
export function WaitingManagerNote({ row }: { row: WaitingRow | undefined }) {
  if (!row) return null;
  return (
    <div className="mt-0.5 text-[11px]" style={{ color: row.managerName && !row.managerInactive ? 'var(--text-muted)' : 'var(--color-danger)' }}>
      Waiting for {row.managerName ? `${row.managerName}${row.managerInactive ? ' (inactive)' : ''}` : 'reporting manager (none set)'}
    </div>
  );
}
