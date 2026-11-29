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
 *
 * Approver changes (2026-11-29): for Leave, Mis-punch, Permission and OT the list
 * has the same boxes as the flow's own page — In / Out, From / To, Pay hours, the
 * leave type by day — and ✓ approves at once with what is in them.
 */

'use client';

import { Suspense, useEffect, useMemo, useState } from 'react';
import { ApprovalActions, DataTable, FormModal, SectionCard, StatusBadge, useToast, type Column, type FieldDef } from '@/components/ui';
import { formatMonthKey, monthKey, type FilterDef } from '@/hooks/useTableFilters';
import type { EmployeeDirectory } from '@/hooks/useEmployeeDirectory';
import { NO_EMP_ID } from '@/lib/employeeId';
import type { WaitingFlow, WaitingRow } from '@/lib/waitingManager';
import { useApprovalFilters } from './useApprovalFilters';
import { useDashboardScope } from './useDashboardScope';
import { ChangedNote, CreditDaysSelect, HoursMinutesBox, TimeBox, clock12, clockOf, daysText, hm, minutesBetween } from './EditCells';
import { useLeaveDayLines } from './LeaveDayLine';

const NO_MANAGER = 'No reporting manager set';
const managerLabel = (r: WaitingRow) => r.managerName ?? NO_MANAGER;
const fmtDate = (v: string | null) => (v ? new Date(v).toLocaleDateString('en-IN', { timeZone: 'UTC' }) : '—');
const fmtPeriod = (r: WaitingRow) => (r.toDate && r.toDate !== r.fromDate ? `${fmtDate(r.fromDate)} – ${fmtDate(r.toDate)}` : fmtDate(r.fromDate));
/** A trail value "YYYY-MM-DD HH:mm" → "HH:mm". */
const trailClock = (v: string | null | undefined) => (v ? v.slice(11, 16) : '');
const shown = (hhmm: string) => (hhmm ? clock12(hhmm) : 'blank');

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
const isClaim = (flow: SectionFlow, row: WaitingRow) => flow === 'OT' && row.key.startsWith('request-');
const decideUrl = (flow: SectionFlow, row: WaitingRow, action: 'approve' | 'reject') =>
  `${isClaim(flow, row) ? '/api/workforce/ot-request' : BASE[flow]}/${row.id}/${action}`;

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

/** Local values of the boxes, by row key. */
interface Typed { inTime?: string; outTime?: string; fromTime?: string; toTime?: string; pay?: number; days?: number }

function Section({ flow, detailLabel = 'Details', employeeId, highlightKey, onCount }: SectionProps) {
  const toast = useToast();
  const [rows, setRows] = useState<WaitingRow[] | null>(null);
  const [rejectRow, setRejectRow] = useState<WaitingRow | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  // Decided rows stay in place showing their new status, like the other queues; they leave on the next load.
  const [done, setDone] = useState<Record<string, Outcome>>({});
  const [typed, setTyped] = useState<Record<string, Typed>>({});
  const dl = useLeaveDayLines();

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

  const set = (key: string, patch: Typed) => setTyped((p) => ({ ...p, [key]: { ...p[key], ...patch } }));
  const t = (r: WaitingRow) => typed[r.key] ?? {};

  // Current box values: typed here, else the request's (which already hold earlier approvers' changes).
  const inOf = (r: WaitingRow) => t(r).inTime ?? clockOf(r.edit?.inTime);
  const outOf = (r: WaitingRow) => t(r).outTime ?? clockOf(r.edit?.outTime);
  const fromOf = (r: WaitingRow) => t(r).fromTime ?? clockOf(r.edit?.fromTime);
  const toOf = (r: WaitingRow) => t(r).toTime ?? clockOf(r.edit?.toTime);
  const payOf = (r: WaitingRow) => t(r).pay ?? r.edit?.payMinutes ?? 0;
  const daysOf = (r: WaitingRow) => t(r).days ?? r.edit?.creditDays ?? r.edit?.policyCreditDays ?? 1;

  /** What the approve route takes for this row: only what was changed here. */
  const approveBody = (r: WaitingRow): Record<string, unknown> => {
    const e = r.edit;
    if (!e) return {};
    switch (flow) {
      case 'MISPUNCH': {
        const b: Record<string, unknown> = {};
        if (inOf(r) !== clockOf(e.inTime)) b.inTime = inOf(r) || null;
        if (outOf(r) !== clockOf(e.outTime)) b.outTime = outOf(r) || null;
        return b;
      }
      case 'PERMISSION': {
        const b: Record<string, unknown> = {};
        if (fromOf(r) !== clockOf(e.fromTime)) b.fromTime = fromOf(r);
        if (toOf(r) !== clockOf(e.toTime)) b.toTime = toOf(r);
        return b;
      }
      case 'OT':
        return e.compOffOnly ? { creditDays: daysOf(r) } : { approvedMinutes: payOf(r) };
      case 'LEAVE': {
        const dayTypes = dl.choiceOf(r.id);
        return dayTypes ? { dayTypes } : {};
      }
      default:
        return {};
    }
  };

  const decide = async (row: WaitingRow, action: 'approve' | 'reject', reason?: string) => {
    setBusyKey(row.key);
    try {
      const res = await fetch(decideUrl(flow, row, action), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        // The workflow engine's field is `reason`, the other routes' is `rejectionReason`.
        body: JSON.stringify(reason !== undefined ? { reason, rejectionReason: reason } : approveBody(row)),
      });
      const body: DecideBody | null = await res.json().catch(() => null);
      if (!res.ok) throw new Error(body?.error ?? `Could not ${action} (${res.status})`);
      setDone((prev) => ({ ...prev, [row.key]: action === 'reject' ? { label: 'Rejected', tone: 'danger' } : outcomeOf(body) }));
      if (flow === 'LEAVE' && dl.openId === row.id) dl.close();
      toast.success(action === 'reject' ? 'Request rejected.' : `Approved${row.managerName ? ` for ${row.managerName}` : ''}.`);
    } finally {
      setBusyKey(null);
    }
  };

  const timeBox = (r: WaitingRow, value: string, orig: string, edit: Parameters<typeof ChangedNote>[0]['edit'], onChange: (v: string) => void, label: string, typedHere: boolean) => {
    if (done[r.key]) return <span className="tabular-nums">{shown(value)}</span>;
    const changed = value !== orig;
    return (
      <div>
        <TimeBox value={value} onChange={onChange} changed={changed} disabled={busyKey === r.key} label={label} />
        {changed && <ChangedNote was={shown(orig)} edit={edit} mine={typedHere} />}
      </div>
    );
  };

  /** The flow's own boxes, between Employee / Date and Reason. */
  const flowColumns = (): Column<WaitingRow>[] => {
    switch (flow) {
      case 'MISPUNCH':
        return [
          {
            key: 'device',
            label: 'Device recorded',
            render: (r) => (
              <div className="text-xs leading-tight tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                <div>In {r.edit?.deviceInTime ? clock12(clockOf(r.edit.deviceInTime)) : '—'}</div>
                <div>Out {r.edit?.deviceOutTime ? clock12(clockOf(r.edit.deviceOutTime)) : '—'}</div>
              </div>
            ),
          },
          {
            key: 'inTime',
            label: 'In — change here',
            render: (r) => {
              const orig = r.edit?.edits.inTime ? trailClock(r.edit.edits.inTime.original) : clockOf(r.edit?.inTime);
              return timeBox(r, inOf(r), orig, r.edit?.edits.inTime, (v) => set(r.key, { inTime: v }), 'In time', t(r).inTime !== undefined);
            },
          },
          {
            key: 'outTime',
            label: 'Out — change here',
            render: (r) => {
              const orig = r.edit?.edits.outTime ? trailClock(r.edit.edits.outTime.original) : clockOf(r.edit?.outTime);
              return timeBox(r, outOf(r), orig, r.edit?.edits.outTime, (v) => set(r.key, { outTime: v }), 'Out time', t(r).outTime !== undefined);
            },
          },
          {
            key: 'worked',
            label: 'Worked',
            render: (r) => {
              const i = inOf(r) || clockOf(r.edit?.deviceInTime);
              const o = outOf(r) || clockOf(r.edit?.deviceOutTime);
              const w = i && o ? minutesBetween(i, o, Number(i.slice(0, 2)) >= 12) : null;
              return w == null ? '—' : <span className="font-semibold tabular-nums">{hm(w)}</span>;
            },
          },
        ];
      case 'PERMISSION':
        return [
          {
            key: 'fromTime',
            label: 'From — change here',
            render: (r) => {
              const orig = r.edit?.edits.fromTime ? trailClock(r.edit.edits.fromTime.original) : clockOf(r.edit?.fromTime);
              return timeBox(r, fromOf(r), orig, r.edit?.edits.fromTime, (v) => set(r.key, { fromTime: v }), 'From time', t(r).fromTime !== undefined);
            },
          },
          {
            key: 'toTime',
            label: 'To — change here',
            render: (r) => {
              const orig = r.edit?.edits.toTime ? trailClock(r.edit.edits.toTime.original) : clockOf(r.edit?.toTime);
              return timeBox(r, toOf(r), orig, r.edit?.edits.toTime, (v) => set(r.key, { toTime: v }), 'To time', t(r).toTime !== undefined);
            },
          },
          {
            key: 'hours',
            label: 'Hours',
            render: (r) => {
              const m = minutesBetween(fromOf(r), toOf(r));
              return m == null ? <span style={{ color: 'var(--color-danger-text)' }}>To must be after From</span> : <span className="font-semibold tabular-nums">{hm(m)}</span>;
            },
          },
        ];
      case 'OT':
        return [
          {
            key: 'otFrom',
            label: 'From',
            render: (r) => (
              <div className="leading-tight tabular-nums">
                {r.edit?.otFrom ? clock12(clockOf(r.edit.otFrom)) : '—'}
                <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>{r.edit?.otFromNote ?? ''}</div>
              </div>
            ),
          },
          { key: 'otTo', label: 'To', render: (r) => <span className="tabular-nums">{r.edit?.otTo ? clock12(clockOf(r.edit.otTo)) : '—'}</span> },
          { key: 'worked', label: 'Total worked', render: (r) => <span className="font-semibold tabular-nums">{hm(r.edit?.totalWorkedMinutes ?? 0)}</span> },
          {
            key: 'pay',
            label: 'Pay hours — change here',
            render: (r) => {
              const e = r.edit;
              if (!e) return '—';
              if (e.compOffOnly) {
                const orig = e.edits.creditDays?.original != null ? Number(e.edits.creditDays.original) : (e.policyCreditDays ?? 1);
                if (done[r.key]) return <span className="font-semibold">{daysText(daysOf(r))}</span>;
                return (
                  <div>
                    <CreditDaysSelect value={daysOf(r)} policy={e.policyCreditDays} changed={daysOf(r) !== orig} disabled={busyKey === r.key} onChange={(d) => set(r.key, { days: d })} />
                    {daysOf(r) !== orig && <ChangedNote was={daysText(orig)} edit={e.edits.creditDays} mine={t(r).days !== undefined} />}
                  </div>
                );
              }
              const orig = e.edits.payMinutes?.original != null ? Number(e.edits.payMinutes.original) : (e.payMinutes ?? 0);
              if (done[r.key]) return <span className="font-semibold tabular-nums">{hm(payOf(r))}</span>;
              return (
                <div>
                  <HoursMinutesBox minutes={payOf(r)} max={e.maxPayMinutes} changed={payOf(r) !== orig} disabled={busyKey === r.key} onChange={(m) => set(r.key, { pay: m })} label="OT pay" />
                  {payOf(r) !== orig && <ChangedNote was={hm(orig)} edit={e.edits.payMinutes} mine={t(r).pay !== undefined} />}
                </div>
              );
            },
          },
        ];
      case 'LEAVE':
        return [
          {
            key: 'detail',
            label: 'Leave type — change here',
            render: (r) => {
              const mine = dl.choiceText(r.id);
              const split = mine ?? r.edit?.proposalSummary ?? null;
              return (
                <div className="min-w-[170px]">
                  {split ? (
                    <>
                      <div className="text-sm font-semibold" style={{ color: 'var(--color-warning-text)' }}>{split}</div>
                      <ChangedNote was={r.edit?.leaveLabel ?? r.detail ?? 'as applied'} edit={mine ? null : r.edit?.edits.dayTypes} mine={Boolean(mine)} />
                    </>
                  ) : (
                    <div className="text-sm">{r.detail || '—'}</div>
                  )}
                  {!done[r.key] && (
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
        ];
      default:
        return [{ key: 'detail', label: detailLabel, render: (r) => r.detail || '—' }];
    }
  };

  const columns: Column<WaitingRow>[] = [
    { key: 'employee', label: 'Employee', render: (r) => (r.employeeCode && r.employeeCode !== NO_EMP_ID ? `${r.employeeCode} — ${r.employeeName}` : r.employeeName) },
    { key: 'fromDate', label: 'Date', render: fmtPeriod },
    ...flowColumns(),
    { key: 'reason', label: 'Reason', render: (r) => r.reason || '—' },
    { key: 'requestedAt', label: 'Requested On', render: (r) => (r.requestedAt ? new Date(r.requestedAt).toLocaleDateString('en-IN') : '—') },
    { key: 'managerName', label: 'Waiting For', render: (r) => (done[r.key] ? <StatusBadge tone={done[r.key].tone}>{done[r.key].label}</StatusBadge> : <ManagerCell row={r} />) },
  ];

  return (
    <SectionCard
      title="Pending Reporting Manager Approval"
      description="Company-wide requests still waiting for the employee's reporting manager. As admin you can change the values and approve or reject on the manager's behalf; it then goes to the next approver, or is approved when there is none."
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
        renderExpandedRow={flow === 'LEAVE' ? (row) => dl.render(row.id) : undefined}
        renderRowActions={(row) =>
          done[row.key] ? (
            <span className="text-xs" style={{ color: 'var(--text-muted)' }}>Done</span>
          ) : row.canAct ? (
            <ApprovalActions
              onApprove={() => decide(row, 'approve').catch((err) => toast.error(err instanceof Error ? err.message : 'Approve failed'))}
              onReject={() => setRejectRow(row)}
              approving={busyKey === row.key}
              rejecting={busyKey === row.key}
            />
          ) : null
        }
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
