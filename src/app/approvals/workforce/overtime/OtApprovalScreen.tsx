/**
 * OT / Comp-Off approval screen (shared by Approvals › Overtime and › Comp-Off)
 * — two queues: "Pending My Approval" and "Pending HR Approval".
 * Who approves, and in what order, comes only from Masters > Approval Chain
 * (no flow set = OT waits).
 *
 * Approver changes (2026-11-29): every row shows From, To and Total worked,
 * and a Pay box in hours + minutes that ANY approver may change; ✓ approves the
 * row at once with what is in the box. A comp-off day (an employee not eligible
 * for OT, working a weekly off / holiday) has a days box instead. Before the
 * last step a change is a proposal the next approver starts from; the trail
 * shows "Was 2h 30m · changed by …". How a day is settled is the server's rule
 * (OT eligibility, weekly off / holiday) — shown, not chosen.
 *
 * Bulk: tick rows, change any box, then Approve selected — a review window
 * lists every ticked row with the same boxes before anything is saved.
 */

'use client';

import { Suspense, useState, useEffect, useCallback, useMemo } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useStatusTabs } from '@/hooks/useStatusTabs';
import { formatMonthKey, monthKey, type FilterDef } from '@/hooks/useTableFilters';
import type { EmployeeDirectory } from '@/hooks/useEmployeeDirectory';
import { useApprovalFilters } from '@/components/approvals/useApprovalFilters';
import { WaitingManagerSection } from '@/components/approvals/WaitingManager';
import { DashboardScopeBanner, useDashboardScope } from '@/components/approvals/useDashboardScope';
import OtConversionApprovals from '@/components/approvals/OtConversionApprovals';
import OtClaimApprovals from '@/components/approvals/OtClaimApprovals';
import { ChangedNote, CreditDaysSelect, HoursMinutesBox, daysText, hm } from '@/components/approvals/EditCells';
import { RevokeButton, HistoryScopeSwitch, type HistoryScope } from '@/components/approvals/RevokeButton';
import { ApprovalActions, DataTable, FormModal, PageHeader, Alert, StatusBadge, StatusFilterTabs, statusTone, SectionCard, Button, Checkbox, KPICard, KPIGrid, OverlayModal, useToast, type BadgeTone, type Column, type FieldDef } from '@/components/ui';
import type { RequestEdits } from '@/lib/approvalEdits';
import { empId } from '@/lib/employeeId';

interface OtRow {
  id: number;
  otApprovalStatus?: string | null;
  otMinutesApproved?: number | null;
  otSettlementType?: string | null;
  date: string;
  otMinutesCalculated: number;
  /** OT Pay minutes — raw OT after the OT plan's threshold / slab / cap. */
  otPayableMinutes?: number;
  /** The most OT Pay that may be approved — the OT worked (or the daily cap for a late check-out). */
  otMaxPayMinutes?: number;
  /** Wall-clock punch-out (UTC fields) and the day's shift end "HH:mm" — OT runs from shift end to punch-out. */
  outTime?: string | null;
  inTime?: string | null;
  /** 'late-checkout:worked' when the employee checked out on the web the next day and said they worked late (src/lib/lateCheckout.ts). */
  outSourceRef?: string | null;
  workingMinutes?: number;
  isWeeklyOffWorked?: boolean;
  isHolidayWorked?: boolean;
  /** Weekly-off / holiday work by an employee who is not OT-eligible: no overtime to pay, settled as Comp-Off only. */
  compOffOnly?: boolean;
  /** Approving ends the flow. */
  finalStage?: boolean;
  shiftMaster?: { endTime: string } | null;
  employee: { employeeCode: string; oldEmployeeCode?: string | null; firstName: string; lastName: string };
  /** Approver changes so far, and what the boxes start from (src/lib/approvalRows.ts). */
  edits?: RequestEdits;
  payMinutesNow?: number;
  policyCreditDays?: number | null;
  creditDaysNow?: number | null;
}

const rejectFields: FieldDef[] = [{ name: 'rejectionReason', label: 'Rejection Reason', type: 'textarea', required: true }];

// Department / Designation / Employee Type come from the employee directory;
// Month comes from the OT day. The settlement (Paid OT / Comp-Off) is only
// recorded once decided, so it is a history-only filter.
const otOrg = (dir: EmployeeDirectory, r: OtRow) => dir.byCode.get(r.employee.employeeCode);
const OT_MONTH_FILTER: FilterDef<OtRow> = { key: 'month', label: 'Months', get: (r) => monthKey(r.date), format: formatMonthKey, sort: 'desc' };
const OT_FILTERS: FilterDef<OtRow>[] = [OT_MONTH_FILTER];
const OT_HISTORY_FILTERS: FilterDef<OtRow>[] = [
  OT_MONTH_FILTER,
  { key: 'settlement', label: 'Settlements', get: (r) => r.otSettlementType, format: (v) => (v === 'COMP_OFF' ? 'Comp-Off' : v === 'OT' ? 'Paid Overtime' : v) },
];

const histTone = (status: string | null | undefined): BadgeTone =>
  status === 'pending_hr' ? 'info' : status === 'cancelled' ? 'neutral' : statusTone(status);

function format12h(totalMinutes: number): string {
  const hour = Math.floor(totalMinutes / 60) % 24;
  const minute = totalMinutes % 60;
  return `${hour % 12 === 0 ? 12 : hour % 12}:${String(minute).padStart(2, '0')} ${hour >= 12 ? 'PM' : 'AM'}`;
}

/** A punch stored as a neutral wall-clock instant: read it with UTC fields. */
function wallClock12h(iso: string): string {
  const d = new Date(iso);
  return format12h(d.getUTCHours() * 60 + d.getUTCMinutes());
}

/** When the OT starts: the shift end; on a comp-off day (no overtime window) the punch-in. */
function otFrom(r: OtRow): { time: string; note: string } {
  if (r.compOffOnly) return { time: r.inTime ? wallClock12h(r.inTime) : '—', note: 'punch in' };
  const m = /^(\d{1,2})[:.](\d{2})/.exec(r.shiftMaster?.endTime ?? '');
  return { time: m ? format12h(Number(m[1]) * 60 + Number(m[2])) : '—', note: 'shift end' };
}

/** When the OT ends: the punch-out (a check-out after midnight shows "+1d"). */
function otTo(r: OtRow): string {
  if (!r.outTime) return '—';
  const days = Math.round((Date.parse(r.outTime.slice(0, 10)) - Date.parse(r.date.slice(0, 10))) / 86_400_000);
  return days > 0 ? `${wallClock12h(r.outTime)} (+${days}d)` : wallClock12h(r.outTime);
}

/** Checked out on the web the next day, saying they worked late — no real punch-out behind this OT. */
const isLateCheckout = (r: OtRow) => r.outSourceRef?.startsWith('late-checkout') ?? false;

/** Total worked: the OT worked; on a comp-off day the whole day's work. */
const totalWorked = (r: OtRow) => (r.compOffOnly ? (r.workingMinutes ?? 0) : r.otMinutesCalculated);
const maxPay = (r: OtRow) => r.otMaxPayMinutes ?? r.otMinutesCalculated;
const planPay = (r: OtRow) => r.otPayableMinutes ?? r.otMinutesCalculated;

/** The server's error message, or the fallback when a failed response has no JSON body (e.g. an unhandled 500). */
async function apiError(res: Response, fallback: string): Promise<string> {
  const body = await res.json().catch(() => null);
  return body?.error ?? `${fallback} (${res.status})`;
}

/**
 * Which days a screen shows (2026-12-04, Suki): 'ot' = real overtime
 * (Approvals › Overtime); 'compoff' = weekly-off / holiday work of staff who
 * are not OT-eligible, settled only as comp-off (Approvals › Comp-Off).
 */
export type OtKind = 'ot' | 'compoff';

function useOtQueue(scope: 'manager' | 'hr' | HistoryScope, kind: OtKind) {
  const [records, setRecords] = useState<OtRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [visible, setVisible] = useState(true);
  // Set when no approval flow is configured for Overtime; `waiting` is the company-wide count.
  const [noFlow, setNoFlow] = useState<{ waiting?: number } | null>(null);
  const toast = useToast();

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/workforce/attendance/ot?scope=${scope}&kind=${kind}`);
      if (res.status === 403) {
        setVisible(false);
        return;
      }
      if (!res.ok) throw new Error(await apiError(res, 'Failed to fetch'));
      const json: { data: OtRow[]; noFlow?: boolean; waiting?: number } = await res.json();
      setRecords(json.data);
      setNoFlow(json.noFlow ? { waiting: json.waiting } : null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setLoading(false);
    }
  }, [scope, kind, toast]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  // Opened from the dashboard's Pending Approvals dialog: only its selection.
  const scoped = useDashboardScope(records, otOrg);
  return { records: scoped, loading, visible, noFlow, refetch: fetchData };
}

/** A row's decision after this approver acted: stays in place until the next load. */
interface Outcome { label: string; tone: BadgeTone }

function outcomeOf(status: string | null | undefined): Outcome {
  return status === 'approved' ? { label: 'Approved', tone: 'success' } : { label: status === 'pending_hr' ? 'Sent to HR' : 'Sent to next approver', tone: 'info' };
}

/** The editable values of the rows, shared by the table and the review window. */
function useRowValues() {
  const [pay, setPay] = useState<Record<number, number>>({});
  const [days, setDays] = useState<Record<number, number>>({});
  const payOf = (r: OtRow) => pay[r.id] ?? r.payMinutesNow ?? planPay(r);
  const daysOf = (r: OtRow) => days[r.id] ?? r.creditDaysNow ?? r.policyCreditDays ?? 1;
  /** The value before any approver changed it. */
  const originalPay = (r: OtRow) => (r.edits?.payMinutes?.original != null ? Number(r.edits.payMinutes.original) : planPay(r));
  const originalDays = (r: OtRow) => (r.edits?.creditDays?.original != null ? Number(r.edits.creditDays.original) : (r.policyCreditDays ?? 1));
  return {
    payOf,
    daysOf,
    originalPay,
    originalDays,
    setPay: (id: number, v: number) => setPay((p) => ({ ...p, [id]: v })),
    setDays: (id: number, v: number) => setDays((p) => ({ ...p, [id]: v })),
    /** Typed here and not saved yet. */
    mine: (r: OtRow) => (r.compOffOnly ? days[r.id] !== undefined && days[r.id] !== (r.creditDaysNow ?? r.policyCreditDays) : pay[r.id] !== undefined && pay[r.id] !== r.payMinutesNow),
    resetAll: (rows: OtRow[]) => {
      setPay((p) => Object.fromEntries(Object.entries(p).filter(([k]) => !rows.some((r) => r.id === Number(k)))));
      setDays((p) => Object.fromEntries(Object.entries(p).filter(([k]) => !rows.some((r) => r.id === Number(k)))));
    },
    setAllPay: (rows: OtRow[], minutes: number) => setPay((p) => ({ ...p, ...Object.fromEntries(rows.filter((r) => !r.compOffOnly).map((r) => [r.id, Math.min(minutes, maxPay(r))])) })),
  };
}
type RowValues = ReturnType<typeof useRowValues>;

/** The Pay cell: hours + minutes (or comp-off days), amber when changed, with the trail. */
function PayCell({ r, v, disabled }: { r: OtRow; v: RowValues; disabled?: boolean }) {
  if (r.compOffOnly) {
    const value = v.daysOf(r);
    const orig = v.originalDays(r);
    const changed = value !== orig;
    return (
      <div>
        <div className="flex items-center gap-2">
          <CreditDaysSelect value={value} policy={r.policyCreditDays} changed={changed} disabled={disabled} onChange={(d) => v.setDays(r.id, d)} />
          <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>comp-off</span>
        </div>
        {changed && <ChangedNote was={daysText(orig)} edit={r.edits?.creditDays} mine={v.mine(r)} />}
      </div>
    );
  }
  const value = v.payOf(r);
  const orig = v.originalPay(r);
  const changed = value !== orig;
  return (
    <div>
      <HoursMinutesBox minutes={value} max={maxPay(r)} changed={changed} disabled={disabled} onChange={(m) => v.setPay(r.id, m)} label={`OT pay for ${empId(r.employee)}`} />
      {changed ? (
        <ChangedNote was={hm(orig)} edit={r.edits?.payMinutes} mine={v.mine(r)} />
      ) : planPay(r) < r.otMinutesCalculated ? (
        <div className="mt-0.5 text-[11px]" style={{ color: 'var(--text-muted)' }}>OT plan pays {hm(planPay(r))} of {hm(r.otMinutesCalculated)}</div>
      ) : null}
    </div>
  );
}

const SETTLE_TEXT = (r: OtRow) => (r.compOffOnly ? 'Comp-Off (not OT-eligible)' : 'Paid OT');

/** The body the approve routes take for a row. */
const approveBody = (r: OtRow, v: RowValues) => (r.compOffOnly ? { creditDays: v.daysOf(r) } : { approvedMinutes: v.payOf(r) });

function OtReviewDialog({
  rows,
  v,
  busy,
  onClose,
  onConfirm,
  kind,
}: {
  rows: OtRow[];
  v: RowValues;
  busy: boolean;
  onClose: () => void;
  onConfirm: (ids: number[]) => void;
  kind: OtKind;
}) {
  const compOff = kind === 'compoff';
  const [ticked, setTicked] = useState<Set<number>>(() => new Set(rows.map((r) => r.id)));
  const [allH, setAllH] = useState('');
  const [allM, setAllM] = useState('');
  const chosen = rows.filter((r) => ticked.has(r.id));
  const payTotal = chosen.filter((r) => !r.compOffOnly).reduce((s, r) => s + v.payOf(r), 0);
  const origTotal = chosen.filter((r) => !r.compOffOnly).reduce((s, r) => s + v.originalPay(r), 0);
  const dayTotal = chosen.filter((r) => r.compOffOnly).reduce((s, r) => s + v.daysOf(r), 0);
  const changedCount = chosen.filter((r) => (r.compOffOnly ? v.daysOf(r) !== v.originalDays(r) : v.payOf(r) !== v.originalPay(r))).length;
  const applyAll = () => {
    const total = (Number(allH) || 0) * 60 + (Number(allM) || 0);
    v.setAllPay(chosen, total);
  };
  return (
    <OverlayModal
      open
      onClose={() => !busy && onClose()}
      size="xl"
      title={compOff ? `Review ${rows.length} comp-off day${rows.length === 1 ? '' : 's'} before approving` : `Review ${rows.length} OT entr${rows.length === 1 ? 'y' : 'ies'} before approving`}
      subtitle={compOff ? "The comp-off days you chose in the rows are filled in. Change any here, or untick anyone you don't want to approve now." : "The hours you typed in the rows are filled in. Change any here, or untick anyone you don't want to approve now."}
      footer={
        <div className="flex w-full flex-wrap items-center justify-between gap-3">
          <span className="text-sm" style={{ color: 'var(--text-secondary)' }}>
            <b>{chosen.length} will be approved</b>
            {rows.length > chosen.length ? ` · ${rows.length - chosen.length} skipped` : ''}
            {payTotal > 0 || origTotal > 0 ? <> · Paid OT <b>{hm(payTotal)}</b>{payTotal !== origTotal ? <span style={{ color: 'var(--text-muted)' }}> (was {hm(origTotal)})</span> : null}</> : null}
            {dayTotal > 0 ? <> · Comp-Off <b>{daysText(dayTotal)}</b></> : null}
            {changedCount > 0 ? <span style={{ color: 'var(--color-warning-text)' }}> · {changedCount} changed</span> : null}
          </span>
          <div className="flex gap-2">
            <Button variant="secondary" onClick={onClose} disabled={busy}>Cancel</Button>
            <Button variant="success" disabled={chosen.length === 0 || busy} onClick={() => onConfirm(chosen.map((r) => r.id))}>
              {busy ? 'Approving…' : `Approve ${chosen.length}`}
            </Button>
          </div>
        </div>
      }
    >
      {!compOff && <div className="mb-3 flex flex-wrap items-center gap-2 rounded-lg px-3 py-2 text-sm" style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-secondary)' }}>
        Set every ticked row to
        <input type="number" min={0} value={allH} onChange={(e) => setAllH(e.target.value)} placeholder="0" aria-label="Hours for every ticked row" className="w-12 rounded-md border px-1.5 py-1 text-center text-sm tabular-nums" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }} />
        <span className="text-xs">h</span>
        <input type="number" min={0} max={59} value={allM} onChange={(e) => setAllM(e.target.value)} placeholder="00" aria-label="Minutes for every ticked row" className="w-12 rounded-md border px-1.5 py-1 text-center text-sm tabular-nums" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }} />
        <span className="text-xs">m</span>
        <Button size="sm" variant="secondary" onClick={applyAll} disabled={allH === '' && allM === ''}>Apply</Button>
        <span style={{ color: 'var(--border-main)' }}>|</span>
        <Button size="sm" variant="secondary" onClick={() => v.resetAll(rows)}>Reset all</Button>
        <span className="text-xs" style={{ color: 'var(--text-muted)' }}>A row can't go above its Total worked.</span>
      </div>}
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs" style={{ color: 'var(--text-muted)' }}>
              <th className="w-8 py-2" />
              <th className="py-2 pr-3 font-medium">Employee</th>
              <th className="py-2 pr-3 font-medium">Date</th>
              <th className="py-2 pr-3 font-medium">{compOff ? 'In' : 'From'}</th>
              <th className="py-2 pr-3 font-medium">{compOff ? 'Out' : 'To'}</th>
              <th className="py-2 pr-3 font-medium">Total worked</th>
              <th className="py-2 pr-3 font-medium">{compOff ? 'Comp-off days' : 'Pay hours'}</th>
              {!compOff && <th className="py-2 pr-3 font-medium">Settle as</th>}
              <th className="py-2 font-medium">After you approve</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="border-t align-top" style={{ borderColor: 'var(--border-main)', opacity: ticked.has(r.id) ? 1 : 0.5 }}>
                <td className="py-2">
                  <Checkbox
                    checked={ticked.has(r.id)}
                    onChange={() => setTicked((p) => { const n = new Set(p); if (n.has(r.id)) n.delete(r.id); else n.add(r.id); return n; })}
                    aria-label={`Approve ${empId(r.employee)}`}
                  />
                </td>
                <td className="py-2 pr-3"><div className="font-medium">{r.employee.firstName} {r.employee.lastName}</div><div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>{empId(r.employee)}</div></td>
                <td className="py-2 pr-3 tabular-nums">{new Date(r.date).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })}</td>
                <td className="py-2 pr-3 tabular-nums">{otFrom(r).time}</td>
                <td className="py-2 pr-3 tabular-nums">{otTo(r)}</td>
                <td className="py-2 pr-3 font-semibold tabular-nums">{hm(totalWorked(r))}</td>
                <td className="py-2 pr-3"><PayCell r={r} v={v} disabled={busy || !ticked.has(r.id)} /></td>
                {!compOff && <td className="py-2 pr-3 text-xs" style={{ color: 'var(--text-muted)' }}>{SETTLE_TEXT(r)}</td>}
                <td className="py-2">
                  {r.finalStage ? <StatusBadge tone="success">Final — approved now</StatusBadge> : <StatusBadge tone="info">Goes to next approver</StatusBadge>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-xs" style={{ color: 'var(--text-muted)' }}>
        {compOff
          ? 'Goes to next approver: they see your comp-off days, with the old value under it, and can change them again. Final: the days are credited to the comp-off balance now.'
          : 'Goes to next approver: they see your hours in the Pay box, with the old value under it, and can change them again. Final: saved to attendance and payroll now; the employee is told the approved hours.'}
      </p>
    </OverlayModal>
  );
}

function OtQueueSection({
  title,
  scope,
  description,
  onCount,
  onNoFlow,
  highlightKey,
  kind,
}: {
  title: string;
  scope: 'manager' | 'hr';
  description: string;
  onCount?: (scope: 'manager' | 'hr', count: number, minutes: number) => void;
  onNoFlow?: (info: { waiting?: number }) => void;
  highlightKey?: number;
  kind: OtKind;
}) {
  const { records, loading, visible, noFlow, refetch } = useOtQueue(scope, kind);
  const what = kind === 'compoff' ? 'comp-off days' : 'overtime';
  const toast = useToast();
  const v = useRowValues();
  const [done, setDone] = useState<Record<number, Outcome>>({});
  const [busyId, setBusyId] = useState<number | null>(null);
  const [rejectId, setRejectId] = useState<number | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [reviewOpen, setReviewOpen] = useState(false);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkRejectOpen, setBulkRejectOpen] = useState(false);
  const f = useApprovalFilters(records, otOrg, OT_FILTERS);

  useEffect(() => {
    if (!loading) onCount?.(scope, records.length, records.reduce((a, r) => a + (r.otPayableMinutes ?? r.otMinutesCalculated), 0));
  }, [records, loading, scope, onCount]);

  useEffect(() => {
    if (noFlow) onNoFlow?.(noFlow);
  }, [noFlow, onNoFlow]);

  if (!visible) return null;

  const open = f.filtered.filter((r) => !done[r.id]);
  const selected = open.filter((r) => selectedIds.has(r.id));
  const allSelected = open.length > 0 && selected.length === open.length;

  const approveOne = async (r: OtRow) => {
    setBusyId(r.id);
    try {
      const res = await fetch(`/api/workforce/attendance/ot/${r.id}/approve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(approveBody(r, v)),
      });
      if (!res.ok) {
        toast.error(await apiError(res, 'Approve failed'));
        return;
      }
      const body = await res.json().catch(() => null);
      const outcome = outcomeOf(body?.otApprovalStatus);
      setDone((p) => ({ ...p, [r.id]: outcome }));
      toast.success(`${r.employee.firstName}: ${outcome.label.toLowerCase()}${r.compOffOnly ? ` — ${daysText(v.daysOf(r))} comp-off` : ` — ${hm(v.payOf(r))}`}.`);
    } finally {
      setBusyId(null);
    }
  };

  const approveSelected = async (ids: number[]) => {
    const rows = records.filter((r) => ids.includes(r.id));
    setBulkBusy(true);
    try {
      const res = await fetch('/api/workforce/attendance/ot/bulk-approve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ids,
          approvedMinutes: Object.fromEntries(rows.filter((r) => !r.compOffOnly).map((r) => [String(r.id), v.payOf(r)])),
          creditDays: Object.fromEntries(rows.filter((r) => r.compOffOnly).map((r) => [String(r.id), v.daysOf(r)])),
        }),
      });
      if (!res.ok) {
        toast.error(await apiError(res, 'Bulk approve failed'));
        return;
      }
      const json: { approved: number; skipped: number; total: number; results: { id: number; status: string; message?: string }[] } = await res.json();
      const outcomes: Record<number, Outcome> = {};
      for (const x of json.results) {
        if (x.status !== 'ok') continue;
        const row = rows.find((r) => r.id === x.id);
        outcomes[x.id] = x.message?.startsWith('Forwarded') ? { label: 'Sent to next approver', tone: 'info' } : row?.finalStage === false ? { label: 'Sent to next approver', tone: 'info' } : { label: 'Approved', tone: 'success' };
      }
      setDone((p) => ({ ...p, ...outcomes }));
      setSelectedIds(new Set());
      setReviewOpen(false);
      const failed = json.results.filter((x) => x.status !== 'ok');
      if (json.approved) toast.success(`${json.approved} of ${json.total} approved.`);
      if (failed.length) toast.error(`${failed.length} not approved — ${failed.slice(0, 3).map((x) => x.message).join('; ')}`);
    } finally {
      setBulkBusy(false);
    }
  };

  const handleBulkReject = async (values: Record<string, string | number | boolean>) => {
    const ids = selected.map((r) => r.id);
    if (ids.length === 0) return;
    const res = await fetch('/api/workforce/attendance/ot/bulk-reject', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ids, rejectionReason: String(values.rejectionReason) }),
    });
    if (!res.ok) throw new Error(await apiError(res, 'Bulk reject failed'));
    const json = await res.json();
    toast.success(`Rejected ${json.rejected} of ${json.total} (${json.skipped} skipped)`);
    setSelectedIds(new Set());
    setBulkRejectOpen(false);
    refetch();
  };

  const toggle = (id: number) =>
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const columns: Column<OtRow>[] = [
    {
      key: '_select',
      label: '',
      className: 'w-10',
      render: (r) => (done[r.id] ? null : <Checkbox checked={selectedIds.has(r.id)} onChange={() => toggle(r.id)} aria-label={`Select ${empId(r.employee)}`} />),
    },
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
      render: (r) => {
        const d = new Date(r.date);
        return (
          <div className="leading-tight">
            <div className="tabular-nums">{d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' })}</div>
            <div className="flex items-center gap-1.5 text-[11px]" style={{ color: 'var(--text-muted)' }}>
              {d.toLocaleDateString('en-IN', { weekday: 'short', timeZone: 'UTC' })}
              {r.isHolidayWorked ? <StatusBadge tone="warning">Holiday</StatusBadge> : r.isWeeklyOffWorked || r.compOffOnly ? <StatusBadge tone="info">Weekly off</StatusBadge> : null}
            </div>
          </div>
        );
      },
    },
    {
      key: 'from',
      label: kind === 'compoff' ? 'In' : 'From',
      render: (r) => {
        const x = otFrom(r);
        return <div className="leading-tight tabular-nums">{x.time}<div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>{x.note}</div></div>;
      },
    },
    {
      key: 'to',
      label: kind === 'compoff' ? 'Out' : 'To',
      render: (r) => (
        <div className="leading-tight tabular-nums">
          {otTo(r)}
          <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>{kind !== 'compoff' && isLateCheckout(r) ? <StatusBadge tone="warning">Late checkout</StatusBadge> : 'punch out'}</div>
        </div>
      ),
    },
    { key: 'worked', label: 'Total worked', render: (r) => <span className="font-semibold tabular-nums">{hm(totalWorked(r))}</span> },
    {
      key: 'pay',
      label: kind === 'compoff' ? 'Comp-off days — change here' : 'Pay hours — change here',
      render: (r) =>
        done[r.id] ? (
          <span className="font-semibold tabular-nums">{r.compOffOnly ? daysText(v.daysOf(r)) : hm(v.payOf(r))}</span>
        ) : (
          <PayCell r={r} v={v} disabled={busyId === r.id} />
        ),
    },
    ...(kind === 'compoff' ? [] : [{ key: 'settle', label: 'Settle as', render: (r: OtRow) => <span className="text-xs" style={{ color: 'var(--text-muted)' }}>{SETTLE_TEXT(r)}</span> }]),
  ];

  return (
    <SectionCard
      title={title}
      description={description}
      count={loading ? undefined : records.length}
      flush
      actions={
        open.length > 0 ? (
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex cursor-pointer items-center gap-1.5 text-xs" style={{ color: 'var(--text-muted)' }}>
              <Checkbox checked={allSelected} onChange={() => setSelectedIds(allSelected ? new Set() : new Set(open.map((r) => r.id)))} />
              Select all
            </label>
            {selected.length > 0 && (
              <>
                <StatusBadge tone="accent">{selected.length} selected</StatusBadge>
                <Button variant="success" size="sm" onClick={() => setReviewOpen(true)}>Approve selected ({selected.length})</Button>
                <Button variant="danger" size="sm" onClick={() => setBulkRejectOpen(true)}>Reject selected</Button>
              </>
            )}
          </div>
        ) : undefined
      }
    >
      {!loading && records.length > 0 && <div className="flex flex-wrap items-center gap-2 px-4 py-3">{f.controls}</div>}
      <DataTable
        columns={columns}
        data={f.filtered}
        loading={loading}
        emptyMessage={f.activeCount > 0 ? `No ${what} match the filters.` : 'Nothing pending here.'}
        variant="card"
        highlightKey={highlightKey}
        renderRowActions={(row) =>
          done[row.id] ? (
            <StatusBadge tone={done[row.id].tone}>{done[row.id].label}</StatusBadge>
          ) : (
            <ApprovalActions onApprove={() => approveOne(row)} onReject={() => setRejectId(row.id)} approving={busyId === row.id} />
          )
        }
      />

      {reviewOpen && <OtReviewDialog rows={selected} v={v} busy={bulkBusy} onClose={() => setReviewOpen(false)} onConfirm={approveSelected} kind={kind} />}

      <FormModal
        title={kind === 'compoff' ? 'Reject Comp-Off Day' : 'Reject Overtime'}
        fields={rejectFields}
        initialValues={{}}
        isOpen={rejectId !== null}
        onClose={() => setRejectId(null)}
        onSubmit={async (values) => {
          const res = await fetch(`/api/workforce/attendance/ot/${rejectId}/reject`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ rejectionReason: values.rejectionReason }),
          });
          if (!res.ok) throw new Error(await apiError(res, 'Reject failed'));
          if (rejectId !== null) setDone((p) => ({ ...p, [rejectId]: { label: 'Rejected', tone: 'danger' } }));
        }}
        submitLabel="Reject"
      />

      <FormModal
        title={`Reject ${selected.length} ${kind === 'compoff' ? 'comp-off days' : 'OT entries'}`}
        fields={rejectFields}
        initialValues={{}}
        isOpen={bulkRejectOpen}
        onClose={() => setBulkRejectOpen(false)}
        onSubmit={handleBulkReject}
        submitLabel="Reject All"
      />
    </SectionCard>
  );
}

const HIST_LABEL: Record<string, string> = {
  pending_manager: 'Pending Manager',
  pending_hr: 'Pending HR',
  approved: 'Approved',
  rejected: 'Rejected',
  revoked: 'Revoked',
};

const HIST_STATUSES = ['pending_hr', 'approved', 'rejected', 'revoked'];
const HIST_TONES = { pending_hr: 'default' } as const;
const getOtStatus = (r: OtRow) => r.otApprovalStatus;

/**
 * What this approver has already decided. A day leaves both pending queues
 * the moment it is actioned, so without this the approver has no record of
 * what they settled.
 */
function OtHistorySection({ highlightKey, kind }: { highlightKey?: number; kind: OtKind }) {
  // Admins can switch to every approved OT day in the company (to revoke one someone else approved).
  const [histScope, setHistScope] = useState<HistoryScope>('actioned');
  const { records, loading, visible, refetch } = useOtQueue(histScope, kind);
  const what = kind === 'compoff' ? 'comp-off days' : 'overtime';
  const allApproved = histScope === 'approved';
  const tabs = useStatusTabs(records, getOtStatus, { statuses: HIST_STATUSES, labels: HIST_LABEL, tones: HIST_TONES });
  const f = useApprovalFilters(tabs.filtered, otOrg, OT_HISTORY_FILTERS);
  if (!visible) return null;

  const columns: Column<OtRow>[] = [
    { key: 'employee', label: 'Employee', render: (r) => `${empId(r.employee)} — ${r.employee.firstName} ${r.employee.lastName}` },
    { key: 'date', label: 'Date', render: (r) => new Date(r.date).toLocaleDateString('en-IN', { timeZone: 'UTC', day: '2-digit', month: 'short', year: 'numeric' }) },
    {
      key: 'otMinutesCalculated',
      label: kind === 'compoff' ? 'Settled' : 'Pay',
      render: (r) => {
        const pay = r.otSettlementType === 'COMP_OFF' ? 'Comp-Off' : hm(r.otMinutesApproved ?? r.payMinutesNow ?? r.otPayableMinutes ?? r.otMinutesCalculated);
        const e = r.edits?.payMinutes;
        return (
          <div>
            <span className="font-semibold tabular-nums">{pay}</span>
            {e && e.original !== e.latest && <ChangedNote was={hm(Number(e.original))} edit={e} />}
          </div>
        );
      },
    },
    {
      key: 'otApprovalStatus',
      label: 'Status',
      render: (r) => <StatusBadge tone={histTone(r.otApprovalStatus)}>{HIST_LABEL[r.otApprovalStatus ?? ''] ?? r.otApprovalStatus}</StatusBadge>,
    },
  ];

  return (
    <SectionCard
      title={allApproved ? (kind === 'compoff' ? 'Approved Comp-Off Days (company)' : 'Approved Overtime (company)') : kind === 'compoff' ? 'Comp-Off Days — My Approval History' : 'My Approval History'}
      description={allApproved ? `Every approved or revoked ${kind === 'compoff' ? 'comp-off' : 'overtime'} day in the company, newest first. Admin only.` : `${kind === 'compoff' ? 'Comp-off days' : 'Overtime'} you have already actioned. An Admin can revoke an approved day.`}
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
        emptyMessage={f.activeCount > 0 ? `No ${what} match the filters.` : tabs.value ? `No ${(HIST_LABEL[tabs.value] ?? tabs.value).toLowerCase()} ${what}.` : allApproved ? `No approved ${what} in the company.` : `You have not actioned any ${what} yet.`}
        highlightKey={highlightKey}
        renderRowActions={(r) => (
          <RevokeButton
            status={r.otApprovalStatus ?? ''}
            endpoint={`/api/workforce/attendance/ot/${r.id}/revoke`}
            what="overtime"
            effect={
              r.otSettlementType === 'COMP_OFF'
                ? 'The comp-off credited for this day is taken back (refused if it is already used).'
                : 'The approved OT minutes are cleared, so payroll will not pay them.'
            }
            onDone={refetch}
          />
        )}
      />
    </SectionCard>
  );
}

/**
 * The approval screen for one kind of day. Approvals › Overtime shows 'ot';
 * Approvals › Comp-Off shows 'compoff' (weekly-off / holiday work of staff who
 * are not OT-eligible — settled only as comp-off, never paid as OT).
 */
function OtApprovalInner({ kind }: { kind: OtKind }) {
  const compOff = kind === 'compoff';
  // Either queue reports it; the HR one also carries how many days are waiting.
  const [noFlow, setNoFlow] = useState<{ waiting?: number } | null>(null);
  const onNoFlow = useCallback((info: { waiting?: number }) => {
    setNoFlow((prev) => ({ waiting: info.waiting ?? prev?.waiting }));
  }, []);
  const searchParams = useSearchParams();
  const openId = Number(searchParams.get('open')) || undefined;
  const [counts, setCounts] = useState<Record<'manager' | 'hr', { count: number; minutes: number }>>({
    manager: { count: 0, minutes: 0 },
    hr: { count: 0, minutes: 0 },
  });
  const onCount = useCallback((scope: 'manager' | 'hr', count: number, minutes: number) => {
    setCounts((prev) => (prev[scope].count === count && prev[scope].minutes === minutes ? prev : { ...prev, [scope]: { count, minutes } }));
  }, []);
  // Admin only: what still waits for other managers (null for everyone else).
  const [otherManagers, setOtherManagers] = useState<number | null>(null);
  const totalPending = useMemo(() => counts.manager.count + counts.hr.count, [counts]);
  const totalMinutes = useMemo(() => counts.manager.minutes + counts.hr.minutes, [counts]);
  const sub = (n: number, minutes: number) => (compOff ? `${n} day${n === 1 ? '' : 's'} worked` : hm(minutes));

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Time Office · Approvals"
        title={compOff ? 'Comp-Off Approval' : 'OT Approval'}
        description={
          compOff
            ? 'Weekly-off and holiday work. Check the punches, set the comp-off days if needed, then ✓ — the days are credited to the comp-off balance. Nothing here is paid as OT.'
            : "Check From, To and Total worked, change the Pay hours if needed, then ✓. Any approver in the flow can change the hours; the last one's decision goes to payroll."
        }
      />

      {noFlow && (
        <Alert tone="warning">
          No approval flow is set for Overtime, so {noFlow.waiting ? `${noFlow.waiting} day${noFlow.waiting === 1 ? ' is' : 's are'}` : 'these days are'} waiting{compOff ? ' (comp-off days use the Overtime flow)' : ''}. Nothing is approved until approvers are set in{' '}
          <Link href="/masters/approval-chain" className="font-semibold underline">Masters &gt; Approval Chain</Link>.
        </Alert>
      )}

      <DashboardScopeBanner />

      <KPIGrid columns={3}>
        <KPICard label="Awaiting Manager" value={counts.manager.count} subtitle={`${sub(counts.manager.count, counts.manager.minutes)}${otherManagers ? ` · ${otherManagers} with other managers` : ''}`} tone="warning" />
        <KPICard label="Awaiting HR" value={counts.hr.count} subtitle={sub(counts.hr.count, counts.hr.minutes)} tone="info" />
        {compOff ? (
          <KPICard label="Total Pending Comp-Off" value={totalPending} subtitle="days worked on weekly off / holiday" tone={totalPending > 0 ? 'danger' : 'success'} />
        ) : (
          <KPICard label="Total Pending OT" value={hm(totalMinutes)} subtitle={`${totalPending} entries`} tone={totalPending > 0 ? 'danger' : 'success'} />
        )}
      </KPIGrid>

      <OtQueueSection
        kind={kind}
        title={compOff ? 'Comp-Off Days — Pending My Approval' : 'Pending My Approval'}
        scope="manager"
        description={compOff ? 'Weekly-off / holiday work waiting for you in the approval flow.' : 'Overtime waiting for you in the approval flow.'}
        onCount={onCount}
        onNoFlow={onNoFlow}
        highlightKey={openId}
      />

      {!compOff && <WaitingManagerSection flow="OT" detailLabel="Overtime" highlightKey={openId} onCount={setOtherManagers} />}

      <OtQueueSection
        kind={kind}
        title={compOff ? 'Comp-Off Days — Pending HR Approval' : 'Pending HR Approval'}
        scope="hr"
        description={compOff ? 'Weekly-off / holiday work waiting at an HR step of the approval flow.' : 'Overtime waiting at an HR step of the approval flow.'}
        onCount={onCount}
        onNoFlow={onNoFlow}
        highlightKey={openId}
      />

      {!compOff && <OtClaimApprovals />}

      {!compOff && <OtConversionApprovals />}

      <OtHistorySection kind={kind} highlightKey={openId} />
    </div>
  );
}

export function OtApprovalScreen({ kind }: { kind: OtKind }) {
  // useSearchParams needs a Suspense boundary for static prerendering.
  return (
    <Suspense fallback={null}>
      <OtApprovalInner kind={kind} />
    </Suspense>
  );
}
