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

interface LineComponent {
  id: number;
  amount: string;
  isAdhoc: boolean;
  salaryComponent: { id: number; code: string; name: string; type: string };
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
// PayrollLine.status: OK (calculated, not yet processed — shown as "Pending"), HOLD, PROCESSED.
const LINE_STATUSES = ['OK', 'HOLD', 'PROCESSED'];
const LINE_LABELS = { ok: 'Pending', hold: 'On Hold', processed: 'Processed' };
const LINE_TONES = { ok: 'default', processed: 'success' } as const;
const getLineStatus = (l: PayrollLine) => l.status;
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
      const listRes = await fetch('/api/payroll/runs');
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

  useEffect(() => {
    fetchRun();
  }, [fetchRun]);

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

  // ── Bulk status change ─────────────────────────────────────────────
  const handleBulkStatus = async (status: 'OK' | 'HOLD' | 'PROCESSED', reason?: string) => {
    if (!run || visibleSelected.length === 0) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/payroll/runs/${run.id}/lines/bulk-status`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ lineIds: visibleSelected, status, holdReason: reason }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? 'Bulk update failed');
      toast.success(json.message ?? 'Updated');
      setSelectedIds(new Set());
      await fetchRun();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setBusy(false);
    }
  };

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
      const res = await fetch('/api/employees?limit=500');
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
    return {
      employees: lines.length,
      hold: lines.filter((l) => l.status === 'HOLD').length,
      processed: lines.filter((l) => l.status === 'PROCESSED').length,
      pending: lines.filter((l) => l.status === 'OK').length,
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
          <div className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>{r.employee.oldEmployeeCode?.trim() || r.employee.employeeCode || ''}</div>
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
      render: (r) => (r.lopDays > 0 ? <StatusBadge tone="danger">{r.lopDays}</StatusBadge> : <span style={{ color: 'var(--text-secondary)' }}>0</span>),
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
        if (r.status === 'HOLD') return <StatusBadge tone="danger" dot title={r.holdReason ?? undefined}>HOLD</StatusBadge>;
        if (r.status === 'PROCESSED') return <StatusBadge tone="success" dot>PROCESSED</StatusBadge>;
        return <StatusBadge tone="info" dot>Pending</StatusBadge>;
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
                  message: `Recompute canteen and petrol deduction amounts across all lines in the ${monthName(run.month)} ${run.year} run.`,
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
                    message: `Generate payroll lines for every eligible employee in the ${monthName(run.month)} ${run.year} run — calculates and approves in one step. Employees stay Pending until the salary is credited: finance marks them Processed from Reports > Payroll > Overall, or use Mark Processed here.`,
                    confirmLabel: 'Run Auto Payroll',
                    run: handleAutoPayroll,
                  })}>
                    Auto Payroll
                  </Button>
                </>
              )}

              {/* Summary button */}
              <Button size="sm" onClick={() => setSummaryOpen(true)}>Summary</Button>

              {run.status === 'CALCULATED' && (
                <>
                  <span className="mx-1 h-5 w-px" style={{ backgroundColor: 'var(--border-main)' }} aria-hidden />
                  <Button variant="success" size="sm" disabled={busy} onClick={() => setConfirm({
                    title: 'Approve Payroll Run',
                    message: `Approve the ${monthName(run.month)} ${run.year} run? The pay figures are finalised — you can still lock the run afterwards.`,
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
                  <Button size="sm" disabled={busy} onClick={() => setConfirm({
                    title: 'Reopen Payroll Run',
                    message: `Reopen the ${monthName(run.month)} ${run.year} run? This reverts it to Calculated so it can be recalculated and re-approved.`,
                    confirmLabel: 'Reopen',
                    run: () => runAction(`/api/payroll/runs/${run.id}/reopen`, 'POST'),
                  })}>
                    Reopen
                  </Button>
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

            {/* Bulk actions for selected rows */}
            {visibleSelected.length > 0 && canEdit && (
              <div className="flex flex-wrap items-center gap-2 border-t pt-3" style={{ borderColor: 'var(--border-main)' }}>
                <span className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                  {visibleSelected.length} selected:
                </span>
                <Button size="sm" disabled={busy} onClick={() => setConfirm({
                  title: 'Mark Complete',
                  message: `Mark ${visibleSelected.length} selected employee line(s) Complete?`,
                  confirmLabel: 'Mark Complete',
                  run: () => handleBulkStatus('OK'),
                })}>
                  Mark Complete
                </Button>
                <Button size="sm" variant="danger" disabled={busy} onClick={() => { setHoldReason(''); setHoldDialogOpen(true); }}>
                  Put On Hold
                </Button>
                <Button size="sm" variant="success" disabled={busy} onClick={() => setConfirm({
                  title: 'Mark Processed',
                  message: `Mark ${visibleSelected.length} selected employee line(s) as Processed?`,
                  confirmLabel: 'Mark Processed',
                  run: () => handleBulkStatus('PROCESSED'),
                })}>
                  Mark Processed
                </Button>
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

      {/* KPI totals */}
      {run && lines.length > 0 && (
        <KPIGrid columns={4}>
          <KPICard label="Employees" value={totals.employees} subtitle={totals.hold > 0 ? `${totals.hold} on hold` : 'All clear'} tone={totals.hold > 0 ? 'warning' : 'success'} />
          <KPICard label="Total Gross" value={fmt(totals.gross)} subtitle={`OT ${fmt(totals.ot)}`} tone="info" />
          <KPICard label="Total Deductions" value={fmt(totals.deductions)} subtitle="PF + ESI + PT + TDS + other" tone="danger" />
          <KPICard label="Total Net Payable" value={fmt(totals.net)} tone="success" />
        </KPIGrid>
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
        title="Put On Hold"
        subtitle={`${visibleSelected.length} employee(s) will be put on hold. Enter a reason:`}
        onClose={() => setHoldDialogOpen(false)}
        size="md"
        footer={
          <>
            <Button size="sm" onClick={() => setHoldDialogOpen(false)}>Cancel</Button>
            <Button size="sm" variant="danger" disabled={!holdReason.trim() || busy} loading={busy} onClick={() => { handleBulkStatus('HOLD', holdReason); setHoldDialogOpen(false); }}>
              Confirm Hold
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
              <div className="grid grid-cols-3 gap-3">
                <div className="rounded-lg border p-4 text-center" style={{ borderColor: 'var(--border-main)' }}>
                  <div className="text-2xl font-bold" style={{ color: 'var(--color-success)' }}>{totals.processed}</div>
                  <div className="text-xs" style={{ color: 'var(--text-secondary)' }}>Processed</div>
                </div>
                <div className="rounded-lg border p-4 text-center" style={{ borderColor: 'var(--border-main)' }}>
                  <div className="text-2xl font-bold" style={{ color: 'var(--color-warning)' }}>{totals.pending}</div>
                  <div className="text-xs" style={{ color: 'var(--text-secondary)' }}>Pending (OK)</div>
                </div>
                <div className="rounded-lg border p-4 text-center" style={{ borderColor: 'var(--border-main)' }}>
                  <div className="text-2xl font-bold" style={{ color: 'var(--color-danger)' }}>{totals.hold}</div>
                  <div className="text-xs" style={{ color: 'var(--text-secondary)' }}>On Hold</div>
                </div>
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
