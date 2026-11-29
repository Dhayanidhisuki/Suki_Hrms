/**
 * OT Approval — two queues: "Pending My Approval" and "Pending HR Approval".
 * Who approves, and in what order, comes only from Masters > Approval Chain
 * (no flow set = OT waits). The last approver of the flow may change the OT
 * minutes, and is asked how to settle it when the day is a Sunday or a declared holiday
 * (HolidayMaster) — Paid OT or Comp-Off (BRD: "Either based on approval") —
 * the API silently forces "OT" for any other day regardless of what's
 * picked here.
 *
 * Bulk actions: select multiple rows, then Approve All or Reject All.
 * For rows the approver decides, the settlement type (OT / COMP_OFF) applies to all
 * Sunday/Holiday rows in the selection; weekday rows are always OT.
 *
 * UI pass (2026-09): section cards with counts, KPI strip, radio-card
 * settlement picker, theme-aware badges. Actions and payloads unchanged.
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
import { ApprovalActions, DataTable, ConfirmDialog, FormModal, PageHeader, Alert, StatusBadge, StatusFilterTabs, statusTone, SectionCard, Button, Checkbox, KPICard, KPIGrid, useToast, type BadgeTone, type Column, type FieldDef } from '@/components/ui';
import { empId } from '@/lib/employeeId';

interface OtRow {
  id: number;
  otApprovalStatus?: string | null;
  otMinutesApproved?: number | null;
  otSettlementType?: string | null;
  date: string;
  otMinutesCalculated: number;
  /** OT Pay minutes — raw OT after the OT plan's threshold / slab / cap. Approval works on this. */
  otPayableMinutes?: number;
  /** The most OT Pay that may be approved — the OT worked. The last approver edits OT Pay freely up to it. */
  otMaxPayMinutes?: number;
  /** Wall-clock punch-out (UTC fields) and the day's shift end "HH:mm" — OT runs from shift end to punch-out. */
  outTime?: string | null;
  inTime?: string | null;
  /** 'late-checkout:worked' when the employee checked out on the web the next day and said they worked late (src/lib/lateCheckout.ts). */
  outSourceRef?: string | null;
  workingMinutes?: number;
  /** Weekly-off / holiday work by an employee who is not OT-eligible: no overtime to pay, settled as Comp-Off only. */
  compOffOnly?: boolean;
  /** Approving ends the flow, so this approver may change the OT minutes. */
  finalStage?: boolean;
  shiftMaster?: { endTime: string } | null;
  employee: { employeeCode: string; oldEmployeeCode?: string | null; firstName: string; lastName: string };
}

const rejectFields: FieldDef[] = [{ name: 'rejectionReason', label: 'Rejection Reason', type: 'textarea', required: true }];

// Department / Designation / Employee Type come from the employee directory;
// Month comes from the OT day. The settlement choice (Paid OT / Comp-Off) is
// only recorded once HR has decided, so it is a history-only filter.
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

/** Shift end "HH:mm" / "HH.mm" → "6:30 PM" (when overtime starts). */
function otStartLabel(r: OtRow): string {
  // A comp-off day has no overtime window: show when the employee punched in.
  if (r.compOffOnly) return r.inTime ? wallClock12h(r.inTime) : '—';
  const m = /^(\d{1,2})[:.](\d{2})/.exec(r.shiftMaster?.endTime ?? '');
  return m ? format12h(Number(m[1]) * 60 + Number(m[2])) : '—';
}

/** A punch stored as a neutral wall-clock instant: read it with UTC fields. */
function wallClock12h(iso: string): string {
  const d = new Date(iso);
  return format12h(d.getUTCHours() * 60 + d.getUTCMinutes());
}

/** Punch-out stored as a neutral wall-clock instant: read it with UTC fields. */
function otEndLabel(r: OtRow): string {
  if (!r.outTime) return '—';
  // A check-out after midnight belongs to the OT day but falls on a later calendar date.
  const days = Math.round((Date.parse(r.outTime.slice(0, 10)) - Date.parse(r.date.slice(0, 10))) / 86_400_000);
  return days > 0 ? `${wallClock12h(r.outTime)} (+${days}d)` : wallClock12h(r.outTime);
}

/** Checked out on the web the next day, saying they worked late — no real punch-out behind this OT. */
const isLateCheckout = (r: OtRow) => r.outSourceRef?.startsWith('late-checkout') ?? false;

/** What stops the OT minutes: the daily cap (late check-out) or the OT worked. */
const limitName = (r: OtRow) => (isLateCheckout(r) && (r.otMaxPayMinutes ?? r.otMinutesCalculated) < r.otMinutesCalculated ? 'daily cap' : 'OT worked');

/** The server's error message, or the fallback when a failed response has no JSON body (e.g. an unhandled 500). */
async function apiError(res: Response, fallback: string): Promise<string> {
  const body = await res.json().catch(() => null);
  return body?.error ?? `${fallback} (${res.status})`;
}

function formatHoursMinutes(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${h}h ${String(m).padStart(2, '0')}m`;
}

function isSundayOrHoliday(iso: string, holidaySet: Set<string>): boolean {
  return new Date(iso).getUTCDay() === 0 || holidaySet.has(iso.slice(0, 10));
}

/** This company's declared holidays and yearly leave days, for the same Sunday-or-Holiday Comp-Off choice the API enforces server-side. */
function useHolidaySet(): Set<string> {
  const [holidaySet, setHolidaySet] = useState<Set<string>>(new Set());
  useEffect(() => {
    // Declared Holidays + Yearly Leave Calendar (the server checks both), this year and last.
    const year = new Date().getUTCFullYear();
    Promise.all([year - 1, year].map((y) => fetch(`/api/workforce/my-holidays?year=${y}`).then((r) => (r.ok ? r.json() : { holidays: [], yearlyLeave: [] }))))
      .then((results: { holidays: { date: string }[]; yearlyLeave: { date: string }[] }[]) =>
        setHolidaySet(new Set(results.flatMap((r) => [...(r.holidays ?? []), ...(r.yearlyLeave ?? [])]).map((h) => h.date.slice(0, 10))))
      )
      .catch(() => {});
  }, []);
  return holidaySet;
}

function useOtQueue(scope: 'manager' | 'hr' | 'actioned') {
  const [records, setRecords] = useState<OtRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [visible, setVisible] = useState(true);
  // Set when no approval flow is configured for Overtime; `waiting` is the company-wide count.
  const [noFlow, setNoFlow] = useState<{ waiting?: number } | null>(null);
  const toast = useToast();

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/workforce/attendance/ot?scope=${scope}`);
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
  }, [scope, toast]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  // Opened from the dashboard's Pending Approvals dialog: only its selection.
  const scoped = useDashboardScope(records, otOrg);
  return { records: scoped, loading, visible, noFlow, refetch: fetchData };
}

/** Two-option radio card for OT vs Comp-Off — same values the API expects. */
function SettlementPicker({ value, onChange, compact }: { value: 'OT' | 'COMP_OFF'; onChange: (v: 'OT' | 'COMP_OFF') => void; compact?: boolean }) {
  const opts: { v: 'OT' | 'COMP_OFF'; label: string; hint: string }[] = [
    { v: 'OT', label: 'Paid Overtime', hint: 'Minutes billed in payroll' },
    { v: 'COMP_OFF', label: 'Comp-Off', hint: '1 compensatory leave day' },
  ];
  return (
    <div className={`grid gap-2 ${compact ? 'grid-cols-2' : 'grid-cols-1 sm:grid-cols-2'}`} role="radiogroup">
      {opts.map((o) => {
        const active = o.v === value;
        return (
          <button
            key={o.v}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(o.v)}
            className={`flex flex-col items-start rounded-lg border text-left transition ${compact ? 'px-2.5 py-1.5' : 'px-3 py-2.5'}`}
            style={{
              borderColor: active ? 'var(--primary)' : 'var(--border-main)',
              backgroundColor: active ? 'var(--primary-light)' : 'var(--bg-card)',
              boxShadow: active ? '0 0 0 1px var(--primary) inset' : 'none',
            }}
          >
            <span className={`font-medium ${compact ? 'text-xs' : 'text-sm'}`} style={{ color: active ? 'var(--primary)' : 'var(--text-primary)' }}>{o.label}</span>
            {!compact && <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>{o.hint}</span>}
          </button>
        );
      })}
    </div>
  );
}

function OtQueueSection({
  title,
  scope,
  description,
  holidaySet,
  onCount,
  onNoFlow,
  highlightKey,
}: {
  title: string;
  scope: 'manager' | 'hr';
  description: string;
  holidaySet: Set<string>;
  onCount?: (scope: 'manager' | 'hr', count: number, minutes: number) => void;
  onNoFlow?: (info: { waiting?: number }) => void;
  highlightKey?: number;
}) {
  const { records, loading, visible, noFlow, refetch } = useOtQueue(scope);
  const toast = useToast();
  const [approveRow, setApproveRow] = useState<OtRow | null>(null);
  // OT Pay minutes the approver edited, by attendance id (last approver of the flow only).
  const [payEdits, setPayEdits] = useState<Record<number, string>>({});
  const payOf = (r: OtRow) => {
    const edited = payEdits[r.id];
    const base = r.otPayableMinutes ?? r.otMinutesCalculated;
    if (edited === undefined || edited === '') return base;
    const n = Number(edited);
    if (!Number.isFinite(n)) return base;
    // Free-form whole minutes, from 0 up to the OT worked — no slab on edits.
    const max = r.otMaxPayMinutes ?? r.otMinutesCalculated;
    return Math.max(0, Math.min(Math.round(n), max));
  };
  const [settlementType, setSettlementType] = useState<'OT' | 'COMP_OFF'>('OT');
  const [rejectId, setRejectId] = useState<number | null>(null);

  // Bulk selection state
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [bulkSettlementType, setBulkSettlementType] = useState<'OT' | 'COMP_OFF'>('OT');
  const [bulkApproveOpen, setBulkApproveOpen] = useState(false);
  const [bulkRejectOpen, setBulkRejectOpen] = useState(false);
  const f = useApprovalFilters(records, otOrg, OT_FILTERS);

  useEffect(() => {
    if (!loading) onCount?.(scope, records.length, records.reduce((a, r) => a + (r.otPayableMinutes ?? r.otMinutesCalculated), 0));
  }, [records, loading, scope, onCount]);

  useEffect(() => {
    if (noFlow) onNoFlow?.(noFlow);
  }, [noFlow, onNoFlow]);

  if (!visible) return null;

  const toggleSelect = (id: number) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  // Selection only counts rows that are still visible after filtering, so a
  // bulk action never touches a row the approver can't see.
  const visibleSelectedIds = f.filtered.filter((r) => selectedIds.has(r.id)).map((r) => r.id);
  const selectedCount = visibleSelectedIds.length;
  // Selected rows this approver finally decides; the rest only move to the next approver.
  const selectedFinal = f.filtered.filter((r) => selectedIds.has(r.id) && r.finalStage);
  const allSelected = f.filtered.length > 0 && selectedCount === f.filtered.length;
  const toggleSelectAll = () => {
    if (allSelected) setSelectedIds(new Set());
    else setSelectedIds(new Set(f.filtered.map((r) => r.id)));
  };

  const handleApprove = async () => {
    if (!approveRow) return;
    const res = await fetch(`/api/workforce/attendance/ot/${approveRow.id}/approve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: approveRow.finalStage ? JSON.stringify({ settlementType: approveRow.compOffOnly ? 'COMP_OFF' : settlementType, approvedMinutes: payOf(approveRow) }) : undefined,
    });
    if (!res.ok) {
      toast.error(await apiError(res, 'Approve failed'));
      return;
    }
    setApproveRow(null);
    refetch();
  };

  const handleBulkApprove = async () => {
    const ids = visibleSelectedIds;
    if (ids.length === 0) return;
    setBulkApproveOpen(false);
    try {
      const res = await fetch('/api/workforce/attendance/ot/bulk-approve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ids,
          settlementType: bulkSettlementType,
          ...(selectedFinal.length > 0
            ? { approvedMinutes: Object.fromEntries(selectedFinal.map((r) => [String(r.id), payOf(r)])) }
            : {}),
        }),
      });
      if (!res.ok) {
        toast.error(await apiError(res, 'Bulk approve failed'));
        return;
      }
      const json = await res.json();
      toast.success(`Approved ${json.approved} of ${json.total} (${json.skipped} skipped)`);
      setSelectedIds(new Set());
      refetch();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Bulk approve failed');
    }
  };

  const handleBulkReject = async (values: Record<string, string | number | boolean>) => {
    const ids = visibleSelectedIds;
    if (ids.length === 0) return;
    try {
      const res = await fetch('/api/workforce/attendance/ot/bulk-reject', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids, rejectionReason: String(values.rejectionReason) }),
      });
      if (!res.ok) {
        throw new Error(await apiError(res, 'Bulk reject failed'));
      }
      const json = await res.json();
      toast.success(`Rejected ${json.rejected} of ${json.total} (${json.skipped} skipped)`);
      setSelectedIds(new Set());
      setBulkRejectOpen(false);
      refetch();
    } catch (err) {
      throw err instanceof Error ? err : new Error('Bulk reject failed');
    }
  };

  const columns: Column<OtRow>[] = [
    {
      key: '_select',
      label: '',
      className: 'w-10',
      render: (r) => (
        <Checkbox
          checked={selectedIds.has(r.id)}
          onChange={() => toggleSelect(r.id)}
          aria-label={`Select ${empId(r.employee)}`}
        />
      ),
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
        const iso = r.date.slice(0, 10);
        const d = new Date(r.date);
        const isSunday = d.getUTCDay() === 0;
        const isHoliday = holidaySet.has(iso);
        return (
          <div className="flex items-center gap-2">
            <span className="tabular-nums">{d.toLocaleDateString(undefined, { day: '2-digit', month: 'short', year: 'numeric' })}</span>
            <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>{d.toLocaleDateString(undefined, { weekday: 'short' })}</span>
            {(isSunday || (r.compOffOnly && !isHoliday)) && <StatusBadge tone="info">Weekly Off</StatusBadge>}
            {isHoliday && <StatusBadge tone="warning">Holiday</StatusBadge>}
          </div>
        );
      },
    },
    {
      key: 'otStart',
      label: 'OT Start',
      render: (r) => <span className="tabular-nums" title={r.compOffOnly ? 'Punch-in — comp-off days have no overtime window' : 'Shift end — overtime starts here'}>{otStartLabel(r)}</span>,
    },
    {
      key: 'otEnd',
      label: 'OT End',
      render: (r) =>
        isLateCheckout(r) ? (
          <div className="flex flex-col leading-tight">
            <span className="tabular-nums" title="Web check-out the next day — no punch-out was recorded on the day">{otEndLabel(r)}</span>
            <StatusBadge tone="warning">Late checkout</StatusBadge>
          </div>
        ) : (
          <span className="tabular-nums" title="Punch-out">{otEndLabel(r)}</span>
        ),
    },
    {
      key: 'otPayableMinutes',
      label: 'OT Pay (min)',
      className: 'text-right',
      render: (r) =>
        r.compOffOnly ? (
          <div className="flex flex-col items-end leading-tight" title="Not eligible for overtime pay — worked a weekly off / holiday, so this is settled as one Comp-Off day">
            <StatusBadge tone="accent">Comp-Off</StatusBadge>
            <span className="mt-0.5 text-[11px] tabular-nums" style={{ color: 'var(--text-muted)' }}>{formatHoursMinutes(r.workingMinutes ?? 0)} worked</span>
          </div>
        ) : r.finalStage ? (
          <div className="flex items-center justify-end gap-2" title={`OT worked ${formatHoursMinutes(r.otMinutesCalculated)} · type any OT Pay minutes, up to ${r.otMaxPayMinutes ?? r.otMinutesCalculated} (${limitName(r)})`}>
            <input
              type="number"
              min={0}
              max={r.otMaxPayMinutes ?? r.otMinutesCalculated}
              step={1}
              value={payEdits[r.id] ?? String(r.otPayableMinutes ?? r.otMinutesCalculated)}
              onChange={(e) => setPayEdits((prev) => ({ ...prev, [r.id]: e.target.value }))}
              onClick={(e) => e.stopPropagation()}
              aria-label={`OT Pay minutes for ${empId(r.employee)}`}
              className="w-16 rounded-md border px-2 py-1 text-right text-sm font-semibold tabular-nums"
              style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }}
            />
            <span className="w-14 text-left text-[11px] tabular-nums" style={{ color: 'var(--text-muted)' }}>{formatHoursMinutes(payOf(r))}</span>
          </div>
        ) : (
          <span className="font-semibold tabular-nums" title={`Raw OT worked: ${formatHoursMinutes(r.otMinutesCalculated)}`}>
            {formatHoursMinutes(r.otPayableMinutes ?? r.otMinutesCalculated)}
          </span>
        ),
    },
  ];

  return (
    <SectionCard
      title={title}
      description={description}
      count={loading ? undefined : records.length}
      flush
      actions={
        records.length > 0 ? (
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex cursor-pointer items-center gap-1.5 text-xs" style={{ color: 'var(--text-muted)' }}>
              <Checkbox checked={allSelected} onChange={toggleSelectAll} />
              Select all
            </label>
            {selectedCount > 0 && (
              <>
                <StatusBadge tone="accent">{selectedCount} selected</StatusBadge>
                {selectedFinal.length > 0 && <SettlementPicker compact value={bulkSettlementType} onChange={setBulkSettlementType} />}
                <Button variant="success" size="sm" onClick={() => setBulkApproveOpen(true)}>Approve selected</Button>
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
        emptyMessage={f.activeCount > 0 ? 'No overtime matches the filters.' : 'Nothing pending here.'}
        variant="card"
        highlightKey={highlightKey}
        renderRowActions={(row) => (
          <ApprovalActions
            onApprove={() => {
              setApproveRow(row);
              setSettlementType('OT');
            }}
            onReject={() => setRejectId(row.id)}
          />
        )}
      />

      {/* Bulk approve confirmation */}
      <ConfirmDialog
        title={`Bulk Approve ${selectedCount} OT Entries`}
        message={
          selectedFinal.length === 0
            ? `Forward ${selectedCount} selected OT entries to the next approver?`
            : `Settle ${selectedFinal.length} selected OT entries as ${bulkSettlementType === 'OT' ? 'Paid Overtime' : 'Comp-Off'}? Sunday/Holiday rows will use this settlement; weekday rows are always OT. Rows marked Comp-Off (employees not eligible for overtime) are always settled as Comp-Off.${selectedCount > selectedFinal.length ? ` The other ${selectedCount - selectedFinal.length} go to their next approver.` : ''}`
        }
        confirmLabel="Approve All"
        tone="success"
        isOpen={bulkApproveOpen}
        onConfirm={handleBulkApprove}
        onClose={() => setBulkApproveOpen(false)}
      />

      {!approveRow?.finalStage ? (
        <ConfirmDialog
          title={approveRow?.compOffOnly ? 'Approve Comp-Off' : 'Approve Overtime'}
          message={
            approveRow?.compOffOnly
              ? `${approveRow.employee.firstName} ${approveRow.employee.lastName} worked ${formatHoursMinutes(approveRow.workingMinutes ?? 0)} on ${new Date(approveRow.date).toLocaleDateString(undefined, { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' })}, a weekly off / holiday. This sends it to the next approver; the last one settles it as one Comp-Off day — no overtime pay. Continue?`
              : 'This sends the OT to the next approver. Continue?'
          }
          confirmLabel="Approve"
          tone="success"
          isOpen={approveRow !== null}
          onConfirm={handleApprove}
          onClose={() => setApproveRow(null)}
        />
      ) : (
        approveRow !== null && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ backgroundColor: 'rgba(0,0,0,0.45)' }}>
            <div className="w-full max-w-md rounded-xl border p-5 space-y-4 shadow-xl" style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-main)' }}>
              <div>
                <h2 className="text-base font-semibold" style={{ color: 'var(--text-primary)' }}>Approve Overtime</h2>
                <p className="mt-1 text-sm" style={{ color: 'var(--text-muted)' }}>
                  {approveRow.employee.firstName} {approveRow.employee.lastName} ({empId(approveRow.employee)})
                </p>
              </div>

              <div className="grid grid-cols-2 gap-3 rounded-lg p-3" style={{ backgroundColor: 'var(--bg-subtle)' }}>
                <div>
                  <p className="text-[11px] uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>Date</p>
                  <p className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>{new Date(approveRow.date).toLocaleDateString(undefined, { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' })}</p>
                </div>
                <div>
                  <p className="text-[11px] uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>OT Start – End</p>
                  <p className="text-sm font-medium tabular-nums" style={{ color: 'var(--text-primary)' }}>{otStartLabel(approveRow)} – {otEndLabel(approveRow)}</p>
                </div>
                {approveRow.compOffOnly ? (
                  <div className="col-span-2">
                    <p className="text-[11px] uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>Worked</p>
                    <p className="text-sm font-medium tabular-nums" style={{ color: 'var(--text-primary)' }}>{formatHoursMinutes(approveRow.workingMinutes ?? 0)}</p>
                  </div>
                ) : (
                <div className="col-span-2">
                  <label className="text-[11px] uppercase tracking-wide" style={{ color: 'var(--text-muted)' }} htmlFor="ot-pay-edit">OT Pay (min) — editable, up to {approveRow.otMaxPayMinutes ?? approveRow.otMinutesCalculated} ({limitName(approveRow)})</label>
                  <div className="mt-1 flex items-center gap-2">
                    <input
                      id="ot-pay-edit"
                      type="number"
                      min={0}
                      max={approveRow.otMaxPayMinutes ?? approveRow.otMinutesCalculated}
                      step={1}
                      value={payEdits[approveRow.id] ?? String(approveRow.otPayableMinutes ?? approveRow.otMinutesCalculated)}
                      onChange={(e) => setPayEdits((prev) => ({ ...prev, [approveRow.id]: e.target.value }))}
                      className="w-24 rounded-md border px-2 py-1.5 text-right text-sm font-semibold tabular-nums"
                      style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }}
                    />
                    <span className="text-sm tabular-nums" style={{ color: 'var(--text-muted)' }}>= {formatHoursMinutes(payOf(approveRow))} goes to payroll</span>
                  </div>
                </div>
                )}
              </div>

              {approveRow.compOffOnly ? (
                <Alert tone="info">This employee is not eligible for overtime pay, so the weekly-off / holiday work is settled as one Comp-Off day credited to their leave balance.</Alert>
              ) : isSundayOrHoliday(approveRow.date, holidaySet) ? (
                <div className="flex flex-col gap-2">
                  <label className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
                    Settle this weekly-off / holiday work as
                  </label>
                  <SettlementPicker value={settlementType} onChange={setSettlementType} />
                </div>
              ) : (
                <Alert tone="info">Settled as Paid Overtime — only weekly-off / holiday work can be converted to Comp-Off.</Alert>
              )}

              <div className="flex justify-end gap-2 pt-1">
                <Button onClick={() => setApproveRow(null)}>Cancel</Button>
                <Button variant="primary" onClick={handleApprove}>Approve</Button>
              </div>
            </div>
          </div>
        )
      )}

      {/* Single reject */}
      <FormModal
        title="Reject Overtime"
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
          if (!res.ok) {
            throw new Error(await apiError(res, 'Reject failed'));
          }
          refetch();
        }}
        submitLabel="Reject"
      />

      {/* Bulk reject */}
      <FormModal
        title={`Bulk Reject ${selectedCount} OT Entries`}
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
};

const HIST_STATUSES = ['pending_hr', 'approved', 'rejected'];
const HIST_TONES = { pending_hr: 'default' } as const;
const getOtStatus = (r: OtRow) => r.otApprovalStatus;

/**
 * What this approver has already decided. A day leaves both pending queues
 * the moment it is actioned, so without this the approver has no record of
 * what they settled.
 */
function OtHistorySection({ highlightKey }: { highlightKey?: number }) {
  const { records, loading, visible } = useOtQueue('actioned');
  const tabs = useStatusTabs(records, getOtStatus, { statuses: HIST_STATUSES, labels: HIST_LABEL, tones: HIST_TONES });
  const f = useApprovalFilters(tabs.filtered, otOrg, OT_HISTORY_FILTERS);
  if (!visible) return null;

  const columns: Column<OtRow>[] = [
    { key: 'employee', label: 'Employee', render: (r) => `${empId(r.employee)} — ${r.employee.firstName} ${r.employee.lastName}` },
    { key: 'date', label: 'Date', render: (r) => new Date(r.date).toLocaleDateString('en-IN', { timeZone: 'UTC', day: '2-digit', month: 'short', year: 'numeric' }) },
    { key: 'otMinutesCalculated', label: 'OT Pay', render: (r) => (r.otSettlementType === 'COMP_OFF' ? 'Comp-Off day' : formatHoursMinutes(r.otMinutesApproved ?? r.otPayableMinutes ?? r.otMinutesCalculated)) },
    {
      key: 'otApprovalStatus',
      label: 'Status',
      render: (r) => <StatusBadge tone={histTone(r.otApprovalStatus)}>{HIST_LABEL[r.otApprovalStatus ?? ''] ?? r.otApprovalStatus}</StatusBadge>,
    },
  ];

  return (
    <SectionCard
      title="My Approval History"
      description="Overtime you have already actioned. Read-only."
      count={loading ? undefined : records.length}
      flush
    >
      <div className="flex flex-wrap items-center gap-2 px-4 pt-3 pb-3">
        <StatusFilterTabs tabs={tabs} className="" />
        {f.controls}
      </div>
      <DataTable variant="card" columns={columns} data={f.filtered} loading={loading} emptyMessage={f.activeCount > 0 ? 'No overtime matches the filters.' : tabs.value ? `No ${(HIST_LABEL[tabs.value] ?? tabs.value).toLowerCase()} overtime.` : 'You have not actioned any overtime yet.'} highlightKey={highlightKey} />
    </SectionCard>
  );
}

function OvertimeApprovalInner() {
  // Either queue reports it; the HR one also carries how many days are waiting.
  const [noFlow, setNoFlow] = useState<{ waiting?: number } | null>(null);
  const onNoFlow = useCallback((info: { waiting?: number }) => {
    setNoFlow((prev) => ({ waiting: info.waiting ?? prev?.waiting }));
  }, []);
  const searchParams = useSearchParams();
  const openId = Number(searchParams.get('open')) || undefined;
  const holidaySet = useHolidaySet();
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

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Time Office · Approvals"
        title="OT Approval"
        description="Overtime is queued automatically once a day has eligible minutes. Weekly-off / holiday work by employees who are not eligible for overtime is queued too, as a Comp-Off day. Approvers follow Masters > Approval Chain; the last one may change the OT minutes."
      />

      {noFlow && (
        <Alert tone="warning">
          No approval flow is set for Overtime, so {noFlow.waiting ? `${noFlow.waiting} overtime day${noFlow.waiting === 1 ? ' is' : 's are'}` : 'overtime is'} waiting. Nothing is approved or paid until approvers are set in{' '}
          <Link href="/masters/approval-chain" className="font-semibold underline">Masters &gt; Approval Chain</Link>.
        </Alert>
      )}

      <DashboardScopeBanner />

      <KPIGrid columns={3}>
        <KPICard label="Awaiting Manager" value={counts.manager.count} subtitle={`${formatHoursMinutes(counts.manager.minutes)}${otherManagers ? ` · ${otherManagers} with other managers` : ''}`} tone="warning" />
        <KPICard label="Awaiting HR" value={counts.hr.count} subtitle={formatHoursMinutes(counts.hr.minutes)} tone="info" />
        <KPICard label="Total Pending OT" value={formatHoursMinutes(totalMinutes)} subtitle={`${totalPending} entries`} tone={totalPending > 0 ? 'danger' : 'success'} />
      </KPIGrid>

      <OtQueueSection
        title="Pending My Approval"
        scope="manager"
        description="Overtime waiting for you in the approval flow."
        holidaySet={holidaySet}
        onCount={onCount}
        onNoFlow={onNoFlow}
        highlightKey={openId}
      />

      <WaitingManagerSection flow="OT" detailLabel="Overtime" highlightKey={openId} onCount={setOtherManagers} />

      <OtQueueSection
        title="Pending HR Approval"
        scope="hr"
        description="Overtime waiting at an HR step of the approval flow."
        holidaySet={holidaySet}
        onCount={onCount}
        onNoFlow={onNoFlow}
        highlightKey={openId}
      />

      <OtClaimApprovals />

      <OtConversionApprovals />

      <OtHistorySection highlightKey={openId} />
    </div>
  );
}

export default function OvertimeApprovalPage() {
  // useSearchParams needs a Suspense boundary for static prerendering.
  return (
    <Suspense fallback={null}>
      <OvertimeApprovalInner />
    </Suspense>
  );
}
