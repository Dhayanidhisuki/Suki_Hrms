/**
 * Payroll Run — select/create a year+month run, Calculate, review the
 * employee grid (gross/OT/PF/ESI/PT/TDS/net, HOLD rows flagged), Approve,
 * Lock. Standard DataTable list pattern, not a novel grid like Attendance's
 * monthly workbench.
 *
 * UI pass (2026-09): pipeline stepper for the run status, KPI totals strip,
 * grouped action toolbar and INR formatting. Actions/fields are unchanged.
 *
 * Pass 2 (2026-09): Auto Payroll button (Calculate + Approve; since 2026-11-17 it no longer marks PROCESSED — that is the "salary credited" step),
 * multi-select with bulk status change (OK / HOLD with comments), inline
 * editable money columns, delete employee from run, add individual employee,
 * summary dialog showing Completed / On Hold / Pending breakdown.
 *
 * Pay flow (2026-11-18): Monthly Attendance pushes verified employees here
 * (?year=&month=). Auto Payroll calculates + approves even with employees on
 * hold; "Process" sends the selected Pending employees to Reports as the next
 * batch (In Progress). Finance — or HR here — sets each one In Progress /
 * Payment Hold / Credited (same column as Reports). Credited employees can be
 * circulated: payslip in ESS + announcement + payslip mail. Statuses:
 * src/lib/payroll/payStage.ts.
 */

'use client';

import { useState, useEffect, useCallback, useMemo, useRef, type ReactNode } from 'react';
import Link from 'next/link';
import { DataTable, PageHeader, StatusBadge, SectionCard, Button, Checkbox, KPICard, KPIGrid, Stepper, ConfirmDialog, OverlayModal, SearchableSelect, Alert, StatusFilterTabs, PreviewButton, useToast, type Column } from '@/components/ui';
import { useStatusTabs } from '@/hooks/useStatusTabs';
import { useTableFilters, type FilterDef } from '@/hooks/useTableFilters';
import { useEmployeeDirectory } from '@/hooks/useEmployeeDirectory';
import { orgFilterDefs } from '@/components/payroll/orgFilterDefs';
import PayrollDetailDialog from '@/components/payroll/PayrollDetailDialog';
import { usePersistedState } from '@/hooks/usePersistedState';
import { PAY_STAGE_LABEL, PAY_STAGE_TONE, countStages, payStage, type BatchSummary, type PayStage } from '@/lib/payroll/payStage';
import { empId } from '@/lib/employeeId';

interface LineComponent {
  id: number;
  amount: string;
  isAdhoc: boolean;
  salaryComponent: { id: number; code: string; name: string; type: string };
}

/** Days not paid this month: total days − payable days (a held line with no attendance shows its stored LOP). */
function unpaidDays(r: PayrollLine): number {
  if (r.status === 'HOLD' && Number(r.payableDays) === 0) return r.lopDays;
  return Math.max(0, Math.round((r.totalWorkingDays - Number(r.payableDays)) * 100) / 100);
}

interface PayrollLine {
  id: number;
  employeeId: number;
  totalWorkingDays: number;
  payableDays: string;
  lopDays: number;
  grossEarnings: string;
  otAmount: string;
  pfEmployee: string;
  esiEmployee: string;
  professionalTax: string;
  tds: string;
  otherEarningsTotal: string;
  otherDeductionsTotal: string;
  lomAmount: string;
  lwfAmount: string;
  healthInsurance: string;
  licAmount: string;
  netSalary: string;
  status: string;
  holdReason: string | null;
  holdByUserId: number | null;
  batchId: number | null;
  batch: { batchNo: number } | null;
  payStatus: string | null;
  payHoldReason: string | null;
  creditedAt: string | null;
  paymentRef: string | null;
  circulatedAt: string | null;
  payslipMailedAt: string | null;
  payslipMailError: string | null;
  employee: { id: number; oldEmployeeCode: string | null; employeeCode?: string; firstName: string; lastName: string };
  components: LineComponent[];
}

type RunStatus = 'DRAFT' | 'CALCULATED' | 'VALIDATED' | 'SUBMITTED' | 'APPROVED' | 'LOCKED' | 'POSTED';

interface PayrollRun {
  id: number;
  year: number;
  month: number;
  status: RunStatus;
  lines: PayrollLine[];
  batches: BatchSummary[];
  /** Active employees left out of the run because they have no current salary. */
  missingSalary?: { id: number; employeeCode: string; oldEmployeeCode: string | null; firstName: string; lastName: string }[];
}

interface RunSummary {
  id: number;
  year: number;
  month: number;
  status: string;
}

const now = new Date();

const PIPELINE: RunStatus[] = ['DRAFT', 'CALCULATED', 'VALIDATED', 'SUBMITTED', 'APPROVED', 'LOCKED', 'POSTED'];
const OPTIONAL_STAGES: RunStatus[] = ['VALIDATED', 'SUBMITTED', 'POSTED'];
const STAGE_LABEL: Record<RunStatus, string> = {
  DRAFT: 'Draft',
  CALCULATED: 'Calculated',
  VALIDATED: 'Validated',
  SUBMITTED: 'Submitted',
  APPROVED: 'Approved',
  LOCKED: 'Locked',
  POSTED: 'Posted',
};

function statusBadgeTone(status: RunStatus) {
  if (status === 'DRAFT') return 'neutral' as const;
  if (status === 'CALCULATED' || status === 'VALIDATED' || status === 'SUBMITTED') return 'warning' as const;
  if (status === 'APPROVED') return 'info' as const;
  return 'success' as const;
}

const inr = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });
const fmt = (v: string | number | null | undefined) => inr.format(Number(v ?? 0));
const monthName = (m: number) => new Date(2000, m - 1, 1).toLocaleString('default', { month: 'long' });

// ── Inline editable money cell ──────────────────────────────────────
// One status per employee, the same as Reports shows (src/lib/payroll/payStage.ts).
const LINE_STATUSES: PayStage[] = ['PENDING', 'HOLD', 'IN_PROGRESS', 'PAY_HOLD', 'CREDITED'];
const LINE_LABELS = { pending: 'Pending', hold: 'On Hold', in_progress: 'In Progress', pay_hold: 'Payment Hold', credited: 'Credited' };
const LINE_TONES = { pending: 'default', hold: 'danger', in_progress: 'warning', pay_hold: 'danger', credited: 'success' } as const;
const getLineStatus = (l: PayrollLine) => payStage(l);
const PAYABLE_RUN: RunStatus[] = ['APPROVED', 'LOCKED', 'POSTED'];
const HOLD_REASON_DEF: FilterDef<PayrollLine> = { key: 'holdReason', label: 'Hold Reasons', width: 'w-52', get: (l) => (l.status === 'HOLD' ? l.holdReason : null) };

function EditableCell({
  line,
  field,
  canEdit,
  color,
  tooltip,
  onSave,
}: {
  line: PayrollLine;
  field: keyof PayrollLine;
  canEdit: boolean;
  color?: string;
  tooltip?: string;
  onSave: (lineId: number, field: string, value: number) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(String(line[field] ?? '0'));

  useEffect(() => { setValue(String(line[field] ?? '0')); }, [line[field]]);

  if (!canEdit) {
    return (
      <span className="tabular-nums" style={color ? { color } : undefined} title={tooltip}>
        {fmt(line[field] as string)}
      </span>
    );
  }

  if (editing) {
    return (
      <input
        type="number" step="any"
        autoFocus
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onBlur={() => {
          setEditing(false);
          const num = Number(value);
          if (!isNaN(num) && num !== Number(line[field])) {
            onSave(line.id, field, num);
          } else {
            setValue(String(line[field] ?? '0'));
          }
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
          if (e.key === 'Escape') {
            setValue(String(line[field] ?? '0'));
            setEditing(false);
          }
        }}
        className="w-24 rounded border px-2 py-1 text-sm tabular-nums focus:outline-none focus:ring-2"
        style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--primary)', color: 'var(--text-primary)' }}
      />
    );
  }

  return (
    <span
      className="tabular-nums cursor-text rounded px-1 hover:ring-1"
      style={color ? { color } : undefined}
      title={tooltip ?? 'Click to edit'}
      onClick={() => setEditing(true)}
    >
      {fmt(line[field] as string)}
    </span>
  );
}

export default function PayrollSalaryPage() {
  const toast = useToast();
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [run, setRun] = useState<PayrollRun | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [search, setSearch] = usePersistedState('search', '');
  const [dialogLine, setDialogLine] = useState<{ runId: number; lineId: number } | null>(null);

  // Multi-select
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());

  // On-hold dialog
  const [holdDialogOpen, setHoldDialogOpen] = useState(false);
  const [holdReason, setHoldReason] = useState('');
  // 'hr' = hold before processing; 'pay' = payment hold inside a batch.
  const [holdMode, setHoldMode] = useState<'hr' | 'pay' | 'pending'>('hr');

  // Credited dialog
  const [creditOpen, setCreditOpen] = useState(false);
  const [paymentDate, setPaymentDate] = useState('');
  const [reference, setReference] = useState('');

  // Summary dialog
  const [summaryOpen, setSummaryOpen] = useState(false);
  const [confirm, setConfirm] = useState<{ title: string; message: ReactNode; confirmLabel: string; run: () => void } | null>(null);

  // Add employee dialog
  const [addOpen, setAddOpen] = useState(false);
  const [addEmployeeId, setAddEmployeeId] = useState('');
  const [availableEmployees, setAvailableEmployees] = useState<{ id: number; oldEmployeeCode: string | null; firstName: string; lastName: string }[]>([]);

  // Discards a stale response rather than letting it clobber a later one —
  // React dev-mode's StrictMode double-invoke otherwise fires two real
  // requests on mount. Same fetchSeqRef pattern as Daily Attendance.
  const fetchSeqRef = useRef(0);

  const fetchRun = useCallback(async () => {
    const seq = ++fetchSeqRef.current;
    setLoading(true);
    setError(null);
    try {
      const listRes = await fetch(`/api/payroll/runs?year=${year}&month=${month}`);
      const listJson = await listRes.json().catch(() => null);
      if (!listRes.ok) throw new Error(listJson?.error ?? 'Failed to fetch runs');
      const { data }: { data: RunSummary[] } = listJson;
      const match = data.find((r) => r.year === year && r.month === month);
      if (!match) {
        if (seq !== fetchSeqRef.current) return;
        setRun(null);
        return;
      }
      const runRes = await fetch(`/api/payroll/runs/${match.id}`);
      const runJson = await runRes.json().catch(() => null);
      if (!runRes.ok) throw new Error(runJson?.error ?? 'Failed to fetch run');
      if (seq !== fetchSeqRef.current) return;
      setRun(runJson);
    } catch (err) {
      if (seq !== fetchSeqRef.current) return;
      const message = err instanceof Error ? err.message : 'Unknown error';
      setError(message);
      toast.error(message);
    } finally {
      if (seq === fetchSeqRef.current) setLoading(false);
    }
  }, [year, month, toast]);

  // Opened from Monthly Attendance > Push to Salary Processing: ?year=&month=.
  useEffect(() => {
    const sp = new URLSearchParams(window.location.search);
    const y = Number(sp.get('year'));
    const m = Number(sp.get('month'));
    if (Number.isInteger(y) && y > 2000 && Number.isInteger(m) && m >= 1 && m <= 12) {
      void Promise.resolve().then(() => {
        setYear(y);
        setMonth(m);
      });
    }
  }, []);

  useEffect(() => {
    fetchRun();
  }, [fetchRun]);

  // Arrears planned for this month (or an earlier one) that nobody applied yet.
  const [plannedArrears, setPlannedArrears] = useState<{ count: number; total: number }>({ count: 0, total: 0 });
  useEffect(() => {
    let stale = false;
    fetch(`/api/payroll/arrears/planned?year=${year}&month=${month}`)
      .then((r) => (r.ok ? r.json() : { count: 0, total: 0 }))
      .then((json) => { if (!stale) setPlannedArrears(json); })
      .catch(() => {});
    return () => { stale = true; };
  }, [year, month, run]);
  const plannedArrearsNote = plannedArrears.count > 0
    ? ` ${plannedArrears.count} planned arrear(s) of ₹${plannedArrears.total.toLocaleString('en-IN')} are not applied yet and will not be paid in this run.`
    : '';

  const runAction = async (url: string, method: string, body?: Record<string, unknown>) => {
    setBusy(true);
    try {
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: body ? JSON.stringify(body) : undefined,
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? 'Action failed');
      toast.success(json.message ?? 'Done');
      await fetchRun();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setBusy(false);
    }
  };

  // ── Inline edit save ──────────────────────────────────────────────
  const handleInlineSave = async (lineId: number, field: string, value: number) => {
    if (!run) return;
    try {
      const res = await fetch(`/api/payroll/runs/${run.id}/lines/${lineId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ [field]: value }),
      });
      if (!res.ok) {
        const json = await res.json();
        throw new Error(json.error ?? 'Update failed');
      }
      // Update local state without full refetch for speed
      setRun((prev) => prev ? {
        ...prev,
        lines: prev.lines.map((l) => l.id === lineId ? { ...l, [field]: String(value) } : l),
      } : null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Update failed');
    }
  };

  // ── Auto Payroll ──────────────────────────────────────────────────
  const handleAutoPayroll = async () => {
    if (!run) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/payroll/runs/${run.id}/auto-payroll`, { method: 'POST' });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? 'Auto-payroll failed');
      toast.success(json.message ?? 'Auto-payroll complete');
      await fetchRun();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setBusy(false);
    }
  };

  // ── Pay flow: process → credit status → circulate ─────────────────
  const postJson = async (url: string, body: Record<string, unknown>, fallback: string) => {
    setBusy(true);
    try {
      const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? fallback);
      toast.success(json.message ?? 'Done');
      setSelectedIds(new Set());
      await fetchRun();
      return true;
    } catch (err) {
      toast.error(err instanceof Error ? err.message : fallback);
      return false;
    } finally {
      setBusy(false);
    }
  };
  const processLines = (lineIds: number[]) =>
    run && postJson(`/api/payroll/runs/${run.id}/batches`, { lineIds }, 'Could not process the employees');
  const setPay = (lineIds: number[], payStatus: 'IN_PROGRESS' | 'HOLD' | 'CREDITED', extra: Record<string, unknown> = {}) =>
    run && postJson(`/api/payroll/runs/${run.id}/lines/pay-status`, { lineIds, payStatus, from: 'salary-processing', ...extra }, 'Could not change the payment status');
  const circulateLines = (lineIds?: number[]) =>
    run && postJson(`/api/payroll/runs/${run.id}/circulate`, lineIds ? { lineIds } : {}, 'Could not circulate');

  // ── Delete line ────────────────────────────────────────────────────
  const handleDeleteLine = async (line: PayrollLine) => {
    if (!run) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/payroll/runs/${run.id}/lines/${line.id}`, { method: 'DELETE' });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? 'Delete failed');
      toast.success(json.message ?? 'Removed');
      await fetchRun();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setBusy(false);
    }
  };

  // ── Add employee ──────────────────────────────────────────────────
  const openAddDialog = async () => {
    if (!run) return;
    try {
      const res = await fetch('/api/employees?limit=5000&view=options');
      const json = await res.json();
      const allEmps: { id: number; oldEmployeeCode: string | null; firstName: string; lastName: string }[] = json.data ?? json ?? [];
      const inRun = new Set(run.lines.map((l) => l.employeeId));
      setAvailableEmployees(allEmps.filter((e) => !inRun.has(e.id)));
      setAddEmployeeId('');
      setAddOpen(true);
    } catch {
      toast.error('Failed to load employees');
    }
  };

  const handleAddEmployee = async () => {
    if (!run || !addEmployeeId) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/payroll/runs/${run.id}/lines`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ employeeId: Number(addEmployeeId) }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? 'Add failed');
      toast.success(json.message ?? 'Added');
      setAddOpen(false);
      await fetchRun();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setBusy(false);
    }
  };

  // ── Toggle selection ──────────────────────────────────────────────
  const toggleSelect = (id: number) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAll = () => {
    if (visibleSelected.length === filteredLines.length) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(filteredLines.map((l) => l.id)));
    }
  };

  const lines = useMemo(() => run?.lines ?? [], [run]);
  const totals = useMemo(() => {
    const sum = (k: keyof PayrollLine) => lines.reduce((acc, l) => acc + Number(l[k] ?? 0), 0);
    const c = countStages(lines);
    return {
      employees: lines.length,
      stages: c,
      hold: c.HOLD,
      processed: c.IN_PROGRESS + c.PAY_HOLD + c.CREDITED,
      pending: c.PENDING,
      toCirculate: lines.filter((l) => payStage(l) === 'CREDITED' && l.payStatus === 'CREDITED' && !l.circulatedAt).length,
      gross: sum('grossEarnings'),
      ot: sum('otAmount'),
      deductions: sum('pfEmployee') + sum('esiEmployee') + sum('professionalTax') + sum('tds') + sum('otherDeductionsTotal'),
      net: sum('netSalary'),
    };
  }, [lines]);

  const searchedLines = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return lines;
    return lines.filter((l) => `${l.employee.oldEmployeeCode ?? ''} ${l.employee.employeeCode ?? ''} ${l.employee.firstName} ${l.employee.lastName}`.toLowerCase().includes(q));
  }, [lines, search]);
  const tabs = useStatusTabs(searchedLines, getLineStatus, { statuses: LINE_STATUSES, labels: LINE_LABELS, tones: LINE_TONES });
  const dir = useEmployeeDirectory();
  const hasHoldReasons = useMemo(() => lines.some((l) => l.status === 'HOLD' && l.holdReason), [lines]);
  const filterDefs = useMemo(
    () => [...orgFilterDefs<PayrollLine>(dir, (l) => dir.byId.get(l.employeeId)), ...(hasHoldReasons ? [HOLD_REASON_DEF] : [])],
    [dir, hasHoldReasons],
  );
  const f = useTableFilters(tabs.filtered, filterDefs);
  const filteredLines = f.filtered;
  // Bulk actions act only on selected rows that are still visible (search, tab and dropdowns can hide selected rows).
  const visibleSelected = filteredLines.filter((l) => selectedIds.has(l.id)).map((l) => l.id);
  // What each bulk button acts on: the selected rows in the status it applies to.
  const selLines = filteredLines.filter((l) => selectedIds.has(l.id));
  const sel = {
    pending: selLines.filter((l) => payStage(l) === 'PENDING').map((l) => l.id),
    hold: selLines.filter((l) => payStage(l) === 'HOLD').map((l) => l.id),
    inBatch: selLines.filter((l) => l.payStatus === 'IN_PROGRESS' || l.payStatus === 'HOLD').map((l) => l.id),
    payHold: selLines.filter((l) => l.payStatus === 'HOLD').map((l) => l.id),
    notInProgress: selLines.filter((l) => (l.payStatus === 'HOLD' || l.payStatus === 'CREDITED') && !l.circulatedAt).map((l) => l.id),
    // In a batch and not paid yet: can be taken out of the batch, back to Pending.
    toPending: selLines.filter((l) => l.status === 'PROCESSED' && (l.payStatus === 'IN_PROGRESS' || l.payStatus === 'HOLD') && !l.circulatedAt).map((l) => l.id),
    toCirculate: selLines.filter((l) => l.payStatus === 'CREDITED' && !l.circulatedAt).map((l) => l.id),
  };

  const stepperSteps = useMemo(() => {
    if (!run) return [];
    const reachedIdx = PIPELINE.indexOf(run.status);
    return PIPELINE.filter((s, i) => !OPTIONAL_STAGES.includes(s) || i <= reachedIdx).map((s) => ({ key: s, label: STAGE_LABEL[s] }));
  }, [run]);
  const completedKeys = useMemo(() => {
    if (!run) return [];
    const reachedIdx = PIPELINE.indexOf(run.status);
    return PIPELINE.slice(0, reachedIdx);
  }, [run]);

  const canEdit = run && (run.status === 'DRAFT' || run.status === 'CALCULATED');
  const canAutoPayroll = run && run.status !== 'LOCKED' && run.status !== 'POSTED';
  const payable = !!run && PAYABLE_RUN.includes(run.status);
  const holdable = !!run && run.status !== 'LOCKED' && run.status !== 'POSTED';

  const totalDeductions = (r: PayrollLine) =>
    Number(r.pfEmployee) + Number(r.esiEmployee) + Number(r.professionalTax) + Number(r.tds) + Number(r.otherDeductionsTotal);

  const grossTooltip = (r: PayrollLine) => {
    const earnings = r.components.filter((c) => c.salaryComponent.type === 'earning');
    return earnings.map((c) => `${c.salaryComponent.name}: ${fmt(c.amount)}`).join(' + ');
  };

  const deductionTooltip = (r: PayrollLine) => {
    const parts: string[] = [];
    if (Number(r.pfEmployee) > 0) parts.push(`PF: ${fmt(r.pfEmployee)}`);
    if (Number(r.esiEmployee) > 0) parts.push(`ESI: ${fmt(r.esiEmployee)}`);
    if (Number(r.professionalTax) > 0) parts.push(`PT: ${fmt(r.professionalTax)}`);
    if (Number(r.tds) > 0) parts.push(`TDS: ${fmt(r.tds)}`);
    if (Number(r.lomAmount) > 0) parts.push(`LOM: ${fmt(r.lomAmount)}`);
    if (Number(r.lwfAmount) > 0) parts.push(`LWF: ${fmt(r.lwfAmount)}`);
    if (Number(r.healthInsurance) > 0) parts.push(`Health Insurance: ${fmt(r.healthInsurance)}`);
    if (Number(r.licAmount) > 0) parts.push(`LIC: ${fmt(r.licAmount)}`);
    const other = Number(r.otherDeductionsTotal) - Number(r.lomAmount) - Number(r.lwfAmount) - Number(r.healthInsurance) - Number(r.licAmount);
    if (other > 0) parts.push(`Other: ${fmt(other)}`);
    return parts.join(' + ') || 'No deductions';
  };

  const editableCell = (field: keyof PayrollLine, color?: string, tooltip?: (r: PayrollLine) => string) => {
    const Cell = (r: PayrollLine) => (
      <EditableCell line={r} field={field} canEdit={!!canEdit} color={color} tooltip={tooltip?.(r)} onSave={handleInlineSave} />
    );
    Cell.displayName = `EditableCell(${String(field)})`;
    return Cell;
  };

  const columns: Column<PayrollLine>[] = [
    {
      key: 'select',
      label: (
        <Checkbox
          checked={filteredLines.length > 0 && visibleSelected.length === filteredLines.length}
          onChange={toggleSelectAll}
          aria-label="Select all"
        />
      ) as unknown as string,
      render: (r) => (
        <Checkbox
          checked={selectedIds.has(r.id)}
          onChange={() => toggleSelect(r.id)}
          aria-label="Select row"
        />
      ),
      className: 'w-10',
    },
    {
      key: 'employee',
      label: 'Employee',
      render: (r) => (
        <div className="leading-tight">
          <div className="font-medium">{r.employee.firstName} {r.employee.lastName}</div>
          <div className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>{empId(r.employee)}</div>
        </div>
      ),
    },
    {
      key: 'payableDays',
      label: 'Payable Days',
      render: (r) => (
        <span className="tabular-nums">
          {r.payableDays}<span style={{ color: 'var(--text-secondary)' }}>/{r.totalWorkingDays}</span>
        </span>
      ),
    },
    {
      key: 'lopDays',
      label: 'LOP',
      // Every unpaid day the pay was cut for (LOP, absent, unpaid half day,
      // permission LOP) = total days − payable days. The stored lopDays is a
      // whole number of LOP-status days only, so a half-day absence showed 0
      // although 0.5 day's pay was cut.
      sortValue: unpaidDays,
      render: (r) => {
        const n = unpaidDays(r);
        return n > 0
          ? <span title={`${n} unpaid day${n === 1 ? '' : 's'} — Gross is already cut for ${n === 1 ? 'it' : 'them'}`}><StatusBadge tone="danger">{n}</StatusBadge></span>
          : <span style={{ color: 'var(--text-secondary)' }}>0</span>;
      },
    },
    { key: 'grossEarnings', label: 'Gross', className: 'text-right', render: editableCell('grossEarnings', 'var(--color-success)', grossTooltip) },
    { key: 'otAmount', label: 'OT', className: 'text-right', render: editableCell('otAmount', 'var(--color-success)') },
    { key: 'pfEmployee', label: 'PF', className: 'text-right', render: editableCell('pfEmployee', 'var(--color-warning)', deductionTooltip) },
    { key: 'esiEmployee', label: 'ESI', className: 'text-right', render: editableCell('esiEmployee', 'var(--color-warning)', deductionTooltip) },
    { key: 'professionalTax', label: 'PT', className: 'text-right', render: editableCell('professionalTax', 'var(--color-warning)', deductionTooltip) },
    { key: 'tds', label: 'TDS', className: 'text-right', render: editableCell('tds', 'var(--color-warning)', deductionTooltip) },
    {
      key: 'totalDeductions',
      label: 'Deductions',
      className: 'text-right',
      render: (r) => (
        <span className="tabular-nums font-medium" style={{ color: 'var(--color-warning)' }} title={deductionTooltip(r)}>
          -{fmt(totalDeductions(r))}
        </span>
      ),
    },
    {
      key: 'netSalary',
      label: 'Net Salary',
      className: 'text-right',
      render: (r) => <span className="font-semibold tabular-nums" style={{ color: 'var(--color-success)' }}>{fmt(r.netSalary)}</span>,
    },
    {
      key: 'status',
      label: 'Status',
      render: (r) => {
        const st = payStage(r);
        const tip =
          st === 'HOLD' ? r.holdReason ?? undefined
          : st === 'PAY_HOLD' ? r.payHoldReason ?? undefined
          : st === 'CREDITED' && r.creditedAt ? `Credited ${new Date(r.creditedAt).toLocaleDateString('en-GB')}${r.paymentRef ? ` · ref ${r.paymentRef}` : ''}`
          : undefined;
        const mail = r.circulatedAt
          ? r.payslipMailError ? `Mail failed: ${r.payslipMailError}` : r.payslipMailedAt ? 'Payslip mailed' : 'Payslip released in ESS'
          : null;
        return (
          <div className="flex flex-col items-start gap-0.5">
            <StatusBadge tone={PAY_STAGE_TONE[st]} dot title={tip}>{PAY_STAGE_LABEL[st]}</StatusBadge>
            {(r.batch || r.circulatedAt) && (
              <span className="text-[11px]" style={{ color: r.payslipMailError ? 'var(--color-danger)' : 'var(--text-secondary)' }} title={mail ?? undefined}>
                {r.batch ? `Batch ${r.batch.batchNo}` : ''}{r.batch && r.circulatedAt ? ' · ' : ''}{r.circulatedAt ? 'Circulated' : ''}
              </span>
            )}
          </div>
        );
      },
    },
    {
      key: 'payslip',
      label: 'Payslip',
      render: (r) => (
        <div className="flex items-center gap-2">
          <button
            onClick={() => setDialogLine({ runId: run?.id ?? 0, lineId: r.id })}
            className="text-xs font-medium hover:underline"
            style={{ color: 'var(--primary)' }}
          >
            View
          </button>
          <Link
            href={`/payroll/outputs/payslip?runId=${run?.id}&lineId=${r.id}`}
            target="_blank"
            className="text-xs font-medium hover:underline"
            style={{ color: 'var(--text-secondary)' }}
          >
            Print / PDF
          </Link>
          {run && (
            <PreviewButton
              variant="icon"
              label={r.status === 'PROCESSED' ? 'Preview payslip PDF' : 'The payslip PDF is ready once the line is processed'}
              source={`/api/reports/payroll/payslip?year=${run.year}&month=${run.month}&employeeId=${r.employeeId}&format=pdf`}
              disabled={r.status !== 'PROCESSED'}
              title={`Payslip — ${r.employee.firstName} ${r.employee.lastName} · ${run.month}/${run.year}`}
              fileName={`payslip-${r.employeeId}-${run.year}-${String(run.month).padStart(2, '0')}.pdf`}
            />
          )}
        </div>
      ),
    },
  ];

  const periodPicker = (
    <div className="inline-flex items-center overflow-hidden rounded-lg border" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}>
      <select
        value={month}
        onChange={(e) => setMonth(Number(e.target.value))}
        className="bg-transparent px-3 py-2 text-sm focus:outline-none"
        style={{ color: 'var(--text-primary)' }}
        aria-label="Month"
      >
        {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
          <option key={m} value={m}>{monthName(m)}</option>
        ))}
      </select>
      <span className="h-5 w-px" style={{ backgroundColor: 'var(--border-main)' }} aria-hidden />
      <input
        type="number" step="any"
        value={year}
        onChange={(e) => setYear(Number(e.target.value))}
        className="w-20 bg-transparent px-3 py-2 text-sm tabular-nums focus:outline-none"
        style={{ color: 'var(--text-primary)' }}
        aria-label="Year"
      />
    </div>
  );

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Payroll"
        title="Salary Processing"
        description="Create the month's run, calculate from attendance + salary structure, review each employee, then approve and lock."
        actions={
          <>
            {periodPicker}
            {run && <StatusBadge tone={statusBadgeTone(run.status)} size="sm" dot>{STAGE_LABEL[run.status] ?? run.status}</StatusBadge>}
          </>
        }
      />

      {run && canEdit && plannedArrears.count > 0 && (
        <Alert tone="warning">
          {plannedArrears.count} arrear(s) planned for {monthName(month)} {year} or earlier, ₹{plannedArrears.total.toLocaleString('en-IN')}, are not applied yet.{' '}
          <Link href="/payroll/processing/arrears" className="font-semibold underline">Open Arrears</Link>
        </Alert>
      )}

      {/* Pipeline + actions */}
      {run && (
        <SectionCard>
          <div className="flex flex-col gap-4">
            <div className="overflow-x-auto pb-1">
              <Stepper steps={stepperSteps} activeKey={run.status} completedKeys={completedKeys} />
            </div>
            <div className="flex flex-wrap items-center gap-2 border-t pt-3" style={{ borderColor: 'var(--border-main)' }}>
              <span className="mr-1 text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>Actions</span>
              {canEdit && (
                <Button variant="primary" size="sm" loading={busy} onClick={() => setConfirm({
                  title: 'Recalculate Payroll',
                  message: `Recompute all ${lines.length} employee lines for ${monthName(run.month)} ${run.year} from attendance and salary structures. Manually edited amounts will be overwritten.`,
                  confirmLabel: 'Recalculate',
                  run: () => runAction(`/api/payroll/runs/${run.id}/calculate`, 'POST'),
                })}>
                  Calculate
                </Button>
              )}
              {canEdit && (
                <Button size="sm" disabled={busy} onClick={() => setConfirm({
                  title: 'Apply Canteen & Petrol Rates',
                  message: `Add canteen and petrol to any payslip in the ${monthName(run.month)} ${run.year} run that doesn't have them yet. Payslips that already have them are not changed.`,
                  confirmLabel: 'Apply Rates',
                  run: () => runAction(`/api/payroll/runs/${run.id}/apply-benefit-rates`, 'POST'),
                })}>
                  Apply Canteen/Petrol
                </Button>
              )}
              {canEdit && (
                <Link href={`/payroll/processing/additions-deductions?runId=${run.id}`} className="inline-flex items-center rounded-lg border px-3 py-1.5 text-xs font-medium transition hover:brightness-95" style={{ borderColor: 'var(--border-main)', color: 'var(--text-primary)', backgroundColor: 'var(--bg-card)' }}>
                  Additions / Deductions
                </Link>
              )}
              {canEdit && (
                <Button size="sm" disabled={busy} onClick={() => setConfirm({
                  title: 'Remove LOM Deduction',
                  message: `Remove the LOM (Loss of Minutes) deduction for every employee in the ${monthName(run.month)} ${run.year} run and add it back to their net salary? This can't be undone from here.`,
                  confirmLabel: 'Remove LOM',
                  run: () => runAction(`/api/payroll/runs/${run.id}/lines/zero-lom`, 'POST'),
                })}>
                  Remove LOM (All)
                </Button>
              )}
              {canEdit && (
                <Link href={`/payroll/processing/salary/bulk-adhoc?runId=${run.id}`} className="inline-flex items-center rounded-lg border px-3 py-1.5 text-xs font-medium transition hover:brightness-95" style={{ borderColor: 'var(--border-main)', color: 'var(--text-primary)', backgroundColor: 'var(--bg-card)' }}>
                  Bulk Upload Benefits
                </Link>
              )}
              {canEdit && (
                <Button size="sm" variant="primary" onClick={openAddDialog}>+ Add Employee</Button>
              )}

              {/* Auto Payroll button */}
              {canAutoPayroll && (
                <>
                  <span className="mx-1 h-5 w-px" style={{ backgroundColor: 'var(--border-main)' }} aria-hidden />
                  <Button variant="success" size="sm" loading={busy} onClick={() => setConfirm({
                    title: 'Run Auto Payroll',
                    message: `Calculate every employee in the ${monthName(run.month)} ${run.year} run from attendance and approve it. Employees on hold stay held. Then select the employees to pay — or Process all pending — to send them to Reports as a batch.${run.status === 'DRAFT' || run.status === 'CALCULATED' ? plannedArrearsNote : ''}`,
                    confirmLabel: 'Run Auto Payroll',
                    run: handleAutoPayroll,
                  })}>
                    Auto Payroll
                  </Button>
                </>
              )}

              {/* Pay flow: process the rest, circulate the credited */}
              {payable && totals.pending > 0 && (
                <Button variant="primary" size="sm" disabled={busy} onClick={() => setConfirm({
                  title: 'Process all pending employees',
                  message: `Process all ${totals.pending} Pending employee(s) as the next batch and send them to Reports? They show In Progress until the salary is credited. Employees on hold are not included.`,
                  confirmLabel: `Process ${totals.pending}`,
                  run: () => void processLines(lines.filter((l) => l.status === 'OK').map((l) => l.id)),
                })}>
                  Process all pending ({totals.pending})
                </Button>
              )}
              {totals.toCirculate > 0 && (
                <Button variant="success" size="sm" disabled={busy} onClick={() => setConfirm({
                  title: 'Circulate payslips',
                  message: `Circulate to all ${totals.toCirculate} Credited employee(s)? Their payslip opens in the employee portal with an announcement, and — if mail is set up — each gets the payslip PDF by mail. Only Credited employees are included.`,
                  confirmLabel: `Circulate ${totals.toCirculate}`,
                  run: () => void circulateLines(),
                })}>
                  Circulate / Announce ({totals.toCirculate})
                </Button>
              )}
              {run.batches?.length > 0 && (
                <Link href={`/reports/payroll/overall?year=${run.year}&month=${run.month}`} className="inline-flex items-center rounded-lg border px-3 py-1.5 text-xs font-medium transition hover:brightness-95" style={{ borderColor: 'var(--border-main)', color: 'var(--text-primary)', backgroundColor: 'var(--bg-card)' }}>
                  View in Reports
                </Link>
              )}

              {/* Summary button */}
              <Button size="sm" onClick={() => setSummaryOpen(true)}>Summary</Button>

              {run.status === 'CALCULATED' && (
                <>
                  <span className="mx-1 h-5 w-px" style={{ backgroundColor: 'var(--border-main)' }} aria-hidden />
                  <Button variant="success" size="sm" disabled={busy} onClick={() => setConfirm({
                    title: 'Approve Payroll Run',
                    message: `Approve the ${monthName(run.month)} ${run.year} run? The pay figures are finalised — you can still lock the run afterwards.${plannedArrearsNote}`,
                    confirmLabel: 'Approve',
                    run: () => runAction(`/api/payroll/runs/${run.id}/approve`, 'POST'),
                  })}>
                    Approve
                  </Button>
                </>
              )}
              {run.status === 'APPROVED' && (
                <>
                  <span className="mx-1 h-5 w-px" style={{ backgroundColor: 'var(--border-main)' }} aria-hidden />
                  {/* Once a batch is sent to Reports the run cannot go back to Calculated. */}
                  {!(run.batches?.length > 0) && <Button size="sm" disabled={busy} onClick={() => setConfirm({
                    title: 'Reopen Payroll Run',
                    message: `Reopen the ${monthName(run.month)} ${run.year} run? This reverts it to Calculated so it can be recalculated and re-approved.`,
                    confirmLabel: 'Reopen',
                    run: () => runAction(`/api/payroll/runs/${run.id}/reopen`, 'POST'),
                  })}>
                    Reopen
                  </Button>}
                  <Button variant="danger" size="sm" disabled={busy} onClick={() => setConfirm({
                    title: 'Lock Payroll Run',
                    message: `Lock the ${monthName(run.month)} ${run.year} run? A locked run can't be edited — this is the point of no return before posting.`,
                    confirmLabel: 'Lock',
                    run: () => runAction(`/api/payroll/runs/${run.id}/lock`, 'POST'),
                  })}>
                    Lock
                  </Button>
                </>
              )}
              {(run.status === 'LOCKED' || run.status === 'POSTED') && (
                <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>This run is {STAGE_LABEL[run.status].toLowerCase()} — no further changes can be made.</span>
              )}
            </div>

            {/* Bulk actions for selected rows — each button acts on the selected employees it applies to */}
            {visibleSelected.length > 0 && run.status !== 'POSTED' && (
              <div className="flex flex-wrap items-center gap-2 border-t pt-3" style={{ borderColor: 'var(--border-main)' }}>
                <span className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                  {visibleSelected.length} selected:
                </span>
                {payable && sel.pending.length > 0 && (
                  <Button size="sm" variant="primary" disabled={busy} onClick={() => setConfirm({
                    title: 'Process and send to Reports',
                    message: `Process ${sel.pending.length} Pending employee(s) as the next batch? They go to Reports as In Progress until the salary is credited.`,
                    confirmLabel: `Process ${sel.pending.length}`,
                    run: () => void processLines(sel.pending),
                  })}>
                    Process ({sel.pending.length})
                  </Button>
                )}
                {holdable && sel.pending.length > 0 && (
                  <Button size="sm" variant="danger" disabled={busy} onClick={() => { setHoldMode('hr'); setHoldReason(''); setHoldDialogOpen(true); }}>
                    Put On Hold ({sel.pending.length})
                  </Button>
                )}
                {holdable && sel.hold.length > 0 && (
                  <Button size="sm" disabled={busy} onClick={() => setConfirm({
                    title: 'Release hold',
                    message: `Release ${sel.hold.length} held employee(s) back to Pending, ready to process?`,
                    confirmLabel: 'Release',
                    run: () => void postJson(`/api/payroll/runs/${run.id}/lines/bulk-status`, { lineIds: sel.hold, status: 'OK' }, 'Could not release the hold'),
                  })}>
                    Release Hold ({sel.hold.length})
                  </Button>
                )}
                {sel.inBatch.length > 0 && (
                  <Button size="sm" variant="success" disabled={busy} onClick={() => { setPaymentDate(''); setReference(''); setCreditOpen(true); }}>
                    Mark Credited ({sel.inBatch.length})
                  </Button>
                )}
                {sel.inBatch.length - sel.payHold.length > 0 && (
                  <Button size="sm" variant="danger" disabled={busy} onClick={() => { setHoldMode('pay'); setHoldReason(''); setHoldDialogOpen(true); }}>
                    Payment Hold ({sel.inBatch.length - sel.payHold.length})
                  </Button>
                )}
                {sel.notInProgress.length > 0 && (
                  <Button size="sm" disabled={busy} onClick={() => setConfirm({
                    title: 'Back to In Progress',
                    message: `Set ${sel.notInProgress.length} employee(s) back to In Progress (not credited yet)?`,
                    confirmLabel: 'Set In Progress',
                    run: () => void setPay(sel.notInProgress, 'IN_PROGRESS'),
                  })}>
                    Back to In Progress ({sel.notInProgress.length})
                  </Button>
                )}
                {run.status === 'APPROVED' && sel.toPending.length > 0 && (
                  <Button size="sm" disabled={busy} onClick={() => { setHoldMode('pending'); setHoldReason(''); setHoldDialogOpen(true); }}>
                    Move back to Pending ({sel.toPending.length})
                  </Button>
                )}
                {sel.toCirculate.length > 0 && (
                  <Button size="sm" variant="success" disabled={busy} onClick={() => setConfirm({
                    title: 'Circulate payslips',
                    message: `Circulate to ${sel.toCirculate.length} Credited employee(s)? Their payslip opens in the employee portal with an announcement, and — if mail is set up — each gets the payslip PDF by mail.`,
                    confirmLabel: `Circulate ${sel.toCirculate.length}`,
                    run: () => void circulateLines(sel.toCirculate),
                  })}>
                    Circulate ({sel.toCirculate.length})
                  </Button>
                )}
                <button
                  className="text-xs hover:underline"
                  style={{ color: 'var(--text-secondary)' }}
                  onClick={() => setSelectedIds(new Set())}
                >
                  Clear selection
                </button>
              </div>
            )}
          </div>
        </SectionCard>
      )}

      {/* Active employees the calculation skipped — no salary on file */}
      {run && run.missingSalary && run.missingSalary.length > 0 && (
        <Alert tone="warning">
          <p className="font-medium">
            {run.missingSalary.length} active employee{run.missingSalary.length === 1 ? ' is' : 's are'} not in this run — no salary on file
          </p>
          <p className="mt-0.5 text-xs" style={{ color: 'var(--text-secondary)' }}>
            Add their salary in Salary Details, then recalculate the run (reopen it first if it is already approved).
          </p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {run.missingSalary.map((e) => (
              <Link
                key={e.id}
                href={`/employees/${e.id}?tab=salary`}
                className="rounded-full px-2.5 py-0.5 text-xs font-medium transition hover:opacity-80"
                style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)', border: '1px solid var(--border)' }}
              >
                {`${e.firstName} ${e.lastName}`.trim()} · {e.oldEmployeeCode || e.employeeCode}
              </Link>
            ))}
          </div>
        </Alert>
      )}

      {/* KPI totals */}
      {run && lines.length > 0 && (
        <KPIGrid columns={4}>
          <KPICard label="Employees" value={totals.employees} subtitle={totals.hold > 0 ? `${totals.hold} on hold` : 'All clear'} tone={totals.hold > 0 ? 'warning' : 'success'} />
          <KPICard label="Total Gross" value={fmt(totals.gross)} subtitle={`OT ${fmt(totals.ot)}`} tone="info" />
          <KPICard label="Total Deductions" value={fmt(totals.deductions)} subtitle="PF + ESI + PT + TDS + other" tone="danger" />
          <KPICard label="Total Net Payable" value={fmt(totals.net)} tone="success" />
        </KPIGrid>
      )}

      {/* Batches sent to Reports */}
      {run && run.batches?.length > 0 && (
        <SectionCard title="Batches sent to Reports" description="Each Process makes one batch. Finance marks each employee Credited or On Hold in Reports; you can do the same here.">
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {run.batches.map((b) => (
              <div key={b.id} className="rounded-lg border p-3" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>Batch {b.batchNo}</span>
                  <StatusBadge tone={b.status === 'COMPLETED' ? 'success' : 'warning'} size="sm" dot>{b.status === 'COMPLETED' ? 'Completed' : 'In Progress'}</StatusBadge>
                </div>
                <div className="mt-1 text-xs" style={{ color: 'var(--text-secondary)' }}>
                  {new Date(b.createdAt).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })} · {b.employees} employee{b.employees === 1 ? '' : 's'} · {fmt(b.net)}
                </div>
                <div className="mt-2 flex flex-wrap gap-1.5 text-[11px]">
                  {b.counts.CREDITED > 0 && <StatusBadge tone="success" size="sm">{b.counts.CREDITED} credited</StatusBadge>}
                  {b.counts.IN_PROGRESS > 0 && <StatusBadge tone="warning" size="sm">{b.counts.IN_PROGRESS} in progress</StatusBadge>}
                  {b.counts.PAY_HOLD > 0 && <StatusBadge tone="danger" size="sm">{b.counts.PAY_HOLD} on hold</StatusBadge>}
                  {b.circulated > 0 && <StatusBadge tone="info" size="sm">{b.circulated} circulated</StatusBadge>}
                </div>
              </div>
            ))}
          </div>
        </SectionCard>
      )}

      {/* Employee grid */}
      {error ? (
        <Alert tone="danger">{error}</Alert>
      ) : !run && !loading ? (
        <SectionCard>
          <div className="flex flex-col items-center py-8 text-center">
            <p className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>
              No payroll run for {monthName(month)} {year} yet
            </p>
            <p className="mt-1 text-xs" style={{ color: 'var(--text-secondary)' }}>
              Create the run to start calculating salaries for this period.
            </p>
            <Button variant="primary" className="mt-4" loading={busy} onClick={() => runAction('/api/payroll/runs', 'POST', { year, month })}>
              Create Run
            </Button>
          </div>
        </SectionCard>
      ) : (
        <div>
        {lines.length > 0 && (
          // Bulk actions run on the selection, so switching tabs drops it rather than leaving hidden rows selected.
          <StatusFilterTabs tabs={{ ...tabs, setValue: (v) => { tabs.setValue(v); setSelectedIds(new Set()); } }} />
        )}
        <DataTable
          variant="card"
          columns={columns}
          data={filteredLines}
          loading={loading}
          searchValue={search}
          searchPlaceholder="Search employee…"
          onSearchChange={setSearch}
          onDelete={canEdit ? (line) => setConfirm({
            title: 'Remove Employee',
            message: `Remove ${line.employee.firstName} ${line.employee.lastName} (${line.employee.oldEmployeeCode ?? ''}) from this run? Their line and any manual edits will be deleted.`,
            confirmLabel: 'Remove',
            run: () => handleDeleteLine(line),
          }) : undefined}
          filters={
            lines.length > 0 ? (
              <>
                {f.controls}
                <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                  {filteredLines.length} of {lines.length} employees
                </span>
              </>
            ) : undefined
          }
          emptyMessage={tabs.value ? `No ${LINE_LABELS[tabs.value as keyof typeof LINE_LABELS] ?? tabs.value} employees.` : 'No employees calculated yet — click Calculate.'}
        />
        </div>
      )}

      {/* Salary detail dialog */}
      {dialogLine && (
        <PayrollDetailDialog
          runId={dialogLine.runId}
          lineId={dialogLine.lineId}
          onClose={() => setDialogLine(null)}
        />
      )}

      {/* On-hold comment dialog */}
      <OverlayModal
        open={holdDialogOpen}
        title={holdMode === 'pay' ? 'Payment Hold' : holdMode === 'pending' ? 'Move back to Pending' : 'Put On Hold'}
        subtitle={holdMode === 'pay'
          ? `${sel.inBatch.length - sel.payHold.length} employee(s) in a batch will show On Hold for that batch until credited. Enter a reason:`
          : holdMode === 'pending'
            ? `${sel.toPending.length} employee(s) will be taken out of their batch and removed from Reports, back to Pending. To correct their attendance afterwards, put them On Hold and reopen the month. Enter a reason:`
            : `${sel.pending.length} Pending employee(s) will be put on hold and left out of processing. Enter a reason:`}
        onClose={() => setHoldDialogOpen(false)}
        size="md"
        footer={
          <>
            <Button size="sm" onClick={() => setHoldDialogOpen(false)}>Cancel</Button>
            <Button size="sm" variant={holdMode === 'pending' ? 'primary' : 'danger'} disabled={!holdReason.trim() || busy} loading={busy} onClick={() => {
              if (holdMode === 'pay') void setPay(sel.inBatch.filter((id) => !sel.payHold.includes(id)), 'HOLD', { reason: holdReason });
              else if (holdMode === 'pending') void postJson(`/api/payroll/runs/${run?.id}/lines/move-to-pending`, { lineIds: sel.toPending, reason: holdReason }, 'Could not move back to Pending');
              else void postJson(`/api/payroll/runs/${run?.id}/lines/bulk-status`, { lineIds: sel.pending, status: 'HOLD', holdReason }, 'Could not put on hold');
              setHoldDialogOpen(false);
            }}>
              {holdMode === 'pending' ? 'Move to Pending' : 'Confirm Hold'}
            </Button>
          </>
        }
      >
        <textarea
          value={holdReason}
          onChange={(e) => setHoldReason(e.target.value)}
          placeholder="e.g. Attendance not finalized, salary discrepancy…"
          className="mb-4 w-full rounded-lg border px-3 py-2 text-sm focus:outline-none focus:ring-2"
          style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-main)', color: 'var(--text-primary)', minHeight: 80 }}
          autoFocus
        />
      </OverlayModal>

      {/* Mark credited dialog */}
      <OverlayModal
        open={creditOpen}
        title="Mark salary Credited"
        subtitle={`${sel.inBatch.length} employee(s) will show Credited here and in Reports.`}
        onClose={() => setCreditOpen(false)}
        size="md"
        footer={
          <>
            <Button size="sm" onClick={() => setCreditOpen(false)}>Cancel</Button>
            <Button size="sm" variant="success" disabled={busy} loading={busy} onClick={() => {
              void setPay(sel.inBatch, 'CREDITED', { ...(paymentDate ? { paymentDate } : {}), ...(reference.trim() ? { reference: reference.trim() } : {}) });
              setCreditOpen(false);
            }}>
              Mark Credited
            </Button>
          </>
        }
      >
        <div className="grid gap-3 pb-4 sm:grid-cols-2">
          <label className="block text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
            Payment date
            <input type="date" value={paymentDate} onChange={(e) => setPaymentDate(e.target.value)} className="mt-1 h-9 w-full rounded-md border px-3 text-sm font-normal" style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-main)', color: 'var(--text-primary)' }} />
          </label>
          <label className="block text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
            Bank reference (UTR)
            <input value={reference} maxLength={100} onChange={(e) => setReference(e.target.value)} placeholder="Optional" className="mt-1 h-9 w-full rounded-md border px-3 text-sm font-normal" style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-main)', color: 'var(--text-primary)' }} />
          </label>
        </div>
      </OverlayModal>

      {/* Summary dialog */}
      <OverlayModal
        open={summaryOpen && run !== null}
        title={run ? `Payroll Summary — ${monthName(run.month)} ${run.year}` : 'Payroll Summary'}
        onClose={() => setSummaryOpen(false)}
        size="lg"
      >
        {run && (
            <div className="space-y-4 pb-4">
              {/* Status counts */}
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                {LINE_STATUSES.map((st) => (
                  <div key={st} className="rounded-lg border p-4 text-center" style={{ borderColor: 'var(--border-main)' }}>
                    <div className="text-2xl font-bold" style={{ color: st === 'CREDITED' ? 'var(--color-success)' : st === 'HOLD' || st === 'PAY_HOLD' ? 'var(--color-danger)' : st === 'IN_PROGRESS' ? 'var(--color-warning)' : 'var(--text-primary)' }}>{totals.stages[st]}</div>
                    <div className="text-xs" style={{ color: 'var(--text-secondary)' }}>{PAY_STAGE_LABEL[st]}</div>
                  </div>
                ))}
              </div>

              {/* Processed list */}
              {lines.filter((l) => l.status === 'PROCESSED').length > 0 && (
                <div>
                  <h4 className="mb-2 text-sm font-medium" style={{ color: 'var(--color-success)' }}>Processed ({lines.filter((l) => l.status === 'PROCESSED').length})</h4>
                  <div className="space-y-1">
                    {lines.filter((l) => l.status === 'PROCESSED').map((l) => (
                      <div key={l.id} className="flex justify-between text-xs" style={{ color: 'var(--text-primary)' }}>
                        <span>{l.employee.firstName} {l.employee.lastName} ({l.employee.oldEmployeeCode ?? ''})</span>
                        <span className="tabular-nums">{fmt(l.netSalary)}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* On hold list */}
              {lines.filter((l) => l.status === 'HOLD').length > 0 && (
                <div>
                  <h4 className="mb-2 text-sm font-medium" style={{ color: 'var(--color-danger)' }}>On Hold ({lines.filter((l) => l.status === 'HOLD').length})</h4>
                  <div className="space-y-1">
                    {lines.filter((l) => l.status === 'HOLD').map((l) => (
                      <div key={l.id} className="flex justify-between text-xs" style={{ color: 'var(--text-primary)' }}>
                        <span>{l.employee.firstName} {l.employee.lastName} ({l.employee.oldEmployeeCode ?? ''})</span>
                        <span className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>{l.holdReason ?? 'No reason'}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Pending list */}
              {lines.filter((l) => l.status === 'OK').length > 0 && (
                <div>
                  <h4 className="mb-2 text-sm font-medium" style={{ color: 'var(--color-warning)' }}>Pending ({lines.filter((l) => l.status === 'OK').length})</h4>
                  <div className="space-y-1">
                    {lines.filter((l) => l.status === 'OK').map((l) => (
                      <div key={l.id} className="flex justify-between text-xs" style={{ color: 'var(--text-primary)' }}>
                        <span>{l.employee.firstName} {l.employee.lastName} ({l.employee.oldEmployeeCode ?? ''})</span>
                        <span className="tabular-nums">{fmt(l.netSalary)}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
        )}
      </OverlayModal>

      {/* Add employee dialog */}
      <OverlayModal
        open={addOpen}
        title="Add Employee to Run"
        onClose={() => setAddOpen(false)}
        size="md"
        footer={
          <>
            <Button size="sm" onClick={() => setAddOpen(false)}>Cancel</Button>
            {availableEmployees.length > 0 && (
              <Button size="sm" variant="primary" disabled={!addEmployeeId || busy} loading={busy} onClick={handleAddEmployee}>
                Add & Calculate
              </Button>
            )}
          </>
        }
      >
        <div className="pb-4">
          {availableEmployees.length === 0 ? (
            <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>All active employees are already in this run.</p>
          ) : (
            <SearchableSelect
              value={addEmployeeId}
              options={availableEmployees.map((e) => ({ value: e.id, label: `${e.firstName} ${e.lastName} (${e.oldEmployeeCode ?? ''})` }))}
              onChange={(v) => setAddEmployeeId(String(v))}
              placeholder="Select employee…"
            />
          )}
        </div>
      </OverlayModal>

      <ConfirmDialog
        isOpen={confirm !== null}
        title={confirm?.title ?? ''}
        message={confirm?.message ?? ''}
        confirmLabel={confirm?.confirmLabel ?? 'Confirm'}
        onConfirm={() => confirm?.run()}
        onClose={() => setConfirm(null)}
      />
    </div>
  );
}
