/**
 * Double Machine Incentive — legacy flow: the grid lists only saved records
 * (empty until HR adds rows), footer buttons Delete / Bulk Upload / On Hold /
 * Complete / Edit / Add, and Add/Edit opens a modal with the employee picker
 * and the five incentive amount fields.
 */

'use client';

import { usePersistedState } from '@/hooks/usePersistedState';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import * as XLSX from 'xlsx';
import { downloadXlsx, xlsxBlob, buildCsv, downloadCsv, type Cell } from '@/lib/payroll/incentiveExport';
import {
  Alert,
  Button,
  Checkbox,
  ConfirmDialog,
  OverlayModal,
  PageHeader,
  PreviewButton,
  SearchableSelect,
  SectionCard,
  StatusBadge,
  StatusFilterTabs,
  useToast,
  type BadgeTone,
} from '@/components/ui';
import FilePicker from '@/components/ui/FilePicker';
import Icon from '@/components/layout/NavIcons';
import { EMP_ID_LABEL } from '@/lib/employeeId';
import { useStatusTabs } from '@/hooks/useStatusTabs';
import {
  buildDoubleMachineTemplateWorkbook,
  monthName,
  parseDoubleMachineWorkbookRows,
  type DoubleMachineImportRow,
} from '@/lib/double-machine-bulk-import';
import ResetFiltersButton from '@/components/ui/ResetFiltersButton';

interface IncentiveRow {
  recordId: number | null;
  employeeId: number;
  employeeCode: string;
  oldEmployeeCode: string | null;
  referenceCode: string;
  employeeName: string;
  department: { id: number; name: string } | null;
  designation: { id: number; name: string } | null;
  year: number;
  month: number;
  doubleMachine: number;
  attendanceBonus: number;
  shiftIncentive: number;
  otWeeklyInc: number;
  employeeR: number;
  status: string;
  remarks: string | null;
  hasPayrollLine: boolean;
  approvedBy: string | null;
  approvedAt: string | null;
  updatedBy: string | null;
  updatedAt: string | null;
  rejectionReason: string | null;
}

const AMOUNT_KEYS = ['doubleMachine', 'attendanceBonus', 'shiftIncentive', 'otWeeklyInc', 'employeeR'] as const;
type AmountKey = (typeof AMOUNT_KEYS)[number];

const AMOUNT_FIELDS: { key: AmountKey; label: string }[] = [
  { key: 'doubleMachine', label: 'Double Machine Cost (DM Cost)' },
  { key: 'attendanceBonus', label: 'Attendance Bonus' },
  { key: 'shiftIncentive', label: 'Shift Incentive' },
  { key: 'otWeeklyInc', label: 'OT Weekly Inc' },
  { key: 'employeeR', label: 'Employee R' },
];

const MONTH_OPTIONS = [
  { value: 1, label: 'January' },
  { value: 2, label: 'February' },
  { value: 3, label: 'March' },
  { value: 4, label: 'April' },
  { value: 5, label: 'May' },
  { value: 6, label: 'June' },
  { value: 7, label: 'July' },
  { value: 8, label: 'August' },
  { value: 9, label: 'September' },
  { value: 10, label: 'October' },
  { value: 11, label: 'November' },
  { value: 12, label: 'December' },
];

const INCENTIVE_STATUSES = ['draft', 'process', 'submitted', 'hold', 'complete'];
const INCENTIVE_STATUS_LABELS = { submitted: 'Awaiting approval' };
const INCENTIVE_PILL_TONES = { draft: 'neutral', process: 'warning', submitted: 'default', hold: 'danger', complete: 'success' } as const;
const getIncentiveStatus = (r: IncentiveRow) => r.status;

const STATUS_TONES: Record<string, BadgeTone> = {
  draft: 'neutral',
  process: 'warning',
  submitted: 'info',
  hold: 'danger',
  complete: 'success',
};

const BULK_CONFIRM: Record<'submit' | 'approve' | 'hold' | 'return', { title: string; message: (n: number) => string; confirmLabel: string }> = {
  submit: {
    title: 'Submit for Approval',
    message: (n) => `Send ${n} record(s) to the approver? They appear under Approvals → Payroll → Incentive Approval, and you can't approve them yourself. Nothing is paid until they are approved.`,
    confirmLabel: 'Submit',
  },
  approve: {
    title: 'Approve Records',
    message: (n) => `Approve ${n} records for payment?`,
    confirmLabel: 'Approve',
  },
  hold: {
    title: 'Put Records on Hold',
    message: (n) => `Put ${n} records on hold? Payroll honours the hold flag — held rows aren't paid.`,
    confirmLabel: 'Put on Hold',
  },
  return: {
    title: 'Return Records',
    message: (n) => `Return ${n} records to Process for rework? Payroll honours the flag — they stay unpaid until re-approved.`,
    confirmLabel: 'Return',
  },
};

function fmtAmt(n: number) {
  return Number(n || 0).toFixed(1);
}

const EMPTY_AMOUNTS: Record<AmountKey, string> = {
  doubleMachine: '',
  attendanceBonus: '',
  shiftIncentive: '',
  otWeeklyInc: '',
  employeeR: '',
};

/**
 * The four states a DoubleMachineIncentive row moves through, in order.
 * `hold` is a branch off the main line rather than a step on it — it is the
 * only status that stops payment, and a held row can be returned to process.
 */
const WORKFLOW_STEPS = ['draft', 'process', 'submitted', 'complete'] as const;

/** Which salary component each amount field reaches the payslip as. */
const FIELD_TO_COMPONENT: Record<AmountKey, string> = {
  doubleMachine: 'DM_INCENTIVE',
  attendanceBonus: 'ATT_BONUS',
  shiftIncentive: 'SHIFT_BONUS',
  otWeeklyInc: 'OT_WEEKLY_INC',
  employeeR: 'EMP_REFERRAL',
};

/** Draft → Process → Complete, with Hold shown as the branch it is. */
function StatusPipeline({ status }: { status: string }) {
  if (status === 'hold') {
    return (
      <span className="inline-flex items-center gap-1 text-[11px]" style={{ color: 'var(--color-warning)' }}>
        <Icon name="clock" size={11} /> On hold — pays ₹0
      </span>
    );
  }
  const at = WORKFLOW_STEPS.indexOf(status as (typeof WORKFLOW_STEPS)[number]);
  return (
    <span className="inline-flex items-center gap-0.5 text-[11px]" title={`Draft → Process → Submitted → Complete (currently ${status})`}>
      {WORKFLOW_STEPS.map((step, i) => (
        <span key={step} className="inline-flex items-center gap-0.5">
          <span
            className="rounded px-1 py-px"
            style={
              i < at
                ? { backgroundColor: 'var(--bg-hover)', color: 'var(--text-muted)' }
                : i === at
                  ? { backgroundColor: step === 'complete' ? 'var(--color-success)' : 'var(--primary)', color: '#fff', fontWeight: 600 }
                  : { color: 'var(--text-muted)', opacity: 0.5 }
            }
          >
            {step}
          </span>
          {i < WORKFLOW_STEPS.length - 1 && <span aria-hidden style={{ color: 'var(--text-muted)', opacity: 0.5 }}>›</span>}
        </span>
      ))}
    </span>
  );
}

/** What this row does to payroll for the selected period, in plain terms. */
function payrollImpact(row: IncentiveRow): { tone: 'paid' | 'blocked' | 'none'; headline: string; detail: string } {
  const nonzero = AMOUNT_KEYS.filter((k) => Number(row[k]) > 0);
  const total = nonzero.reduce((s, k) => s + Number(row[k]), 0);
  if (!row.hasPayrollLine) {
    return {
      tone: 'blocked',
      headline: 'No payroll line — will not reach any payslip',
      detail: 'This employee has no payroll line for the period, so nothing here can be paid even once approved.',
    };
  }
  if (row.status === 'hold') {
    return {
      tone: 'blocked',
      headline: 'Paid ₹0 — held',
      detail: row.rejectionReason ? `Reason: ${row.rejectionReason}` : 'No reason recorded.',
    };
  }
  if (row.status === 'submitted') {
    return {
      tone: 'none',
      headline: 'Waiting for the approver — not paid yet',
      detail: 'It is in the Incentive Approval queue (Approvals → Payroll). Once approved, recalculate the run.',
    };
  }
  if (row.status !== 'complete') {
    return {
      tone: 'none',
      headline: `Will NOT be paid — status is ${row.status}`,
      detail: 'Submit it for approval. Payroll pays only approved rows.',
    };
  }
  if (nonzero.length === 0) {
    return { tone: 'none', headline: 'Approved, but every amount is zero', detail: 'Nothing to pay.' };
  }
  return {
    tone: 'paid',
    headline: `Will be paid — ${fmtAmt(total)} across ${nonzero.length} component${nonzero.length === 1 ? '' : 's'}`,
    detail: nonzero.map((k) => `${FIELD_TO_COMPONENT[k]} ${fmtAmt(Number(row[k]))}`).join(' · '),
  };
}

export default function DoubleMachineIncentivePage() {
  const toast = useToast();
  const now = new Date();
  const [year, setYear] = usePersistedState('year', now.getFullYear());
  const [month, setMonth] = usePersistedState('month', now.getMonth() + 1);
  const [departmentId, setDepartmentId] = usePersistedState('dept', '');
  const [searchInput, setSearchInput] = usePersistedState('searchInput', '');
  const [search, setSearch] = usePersistedState('search', '');
  const [rows, setRows] = useState<IncentiveRow[]>([]);
  const [departments, setDepartments] = useState<{ id: number; name: string }[]>([]);
  // Payroll for this period is APPROVED/LOCKED — the payslips are out, so
  // every write control is disabled rather than letting the user discover the
  // 409 by pressing a button.
  const [periodLocked, setPeriodLocked] = useState(false);
  const [periodRunStatus, setPeriodRunStatus] = useState<string | null>(null);
  const [statusCounts, setStatusCounts] = useState<Record<string, number>>({});
  /** Row whose audit trail is open. */
  const [auditRow, setAuditRow] = useState<IncentiveRow | null>(null);
  const [auditEntries, setAuditEntries] = useState<{ id: number; activityType: string; at: string; by: string | null; oldValue: string | null; newValue: string | null }[] | null>(null);
  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState({ page: 1, limit: 50, total: 0, totalPages: 1 });
  // Totals come from the server across the whole filtered set, not just the
  // visible page — a page-only total reads as a grand total and misleads.
  const [serverTotals, setServerTotals] = useState<Record<AmountKey, number> & { recordCount: number }>(
    { doubleMachine: 0, attendanceBonus: 0, shiftIncentive: 0, otWeeklyInc: 0, employeeR: 0, recordCount: 0 }
  );
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<IncentiveRow | null>(null);
  const [bulkAction, setBulkAction] = useState<'submit' | 'approve' | 'hold' | 'return' | null>(null);

  // Add / Edit modal
  const [modalOpen, setModalOpen] = useState(false);
  const [modalEmployeeId, setModalEmployeeId] = useState<number | ''>('');
  const [modalYear, setModalYear] = useState(year);
  const [modalMonth, setModalMonth] = useState(month);
  const [modalAmounts, setModalAmounts] = useState<Record<AmountKey, string>>({ ...EMPTY_AMOUNTS });
  const [modalRemarks, setModalRemarks] = useState('');
  const [editingId, setEditingId] = useState<number | null>(null);
  const [modalSaving, setModalSaving] = useState(false);

  const [importOpen, setImportOpen] = useState(false);
  const [importRows, setImportRows] = useState<(DoubleMachineImportRow & { status: 'ready' | 'failed' })[]>([]);
  const [chosenFile, setChosenFile] = useState<File | null>(null);
  const [parsing, setParsing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [importConfirmOpen, setImportConfirmOpen] = useState(false);


  const yearOptions = useMemo(() => {
    const y = new Date().getFullYear();
    return [y - 2, y - 1, y, y + 1];
  }, []);

  // Server-paged: the counts come from the API (whole period, ignoring the
  // other filters) and the selected pill is sent back as `status`.
  const statusTabs = useStatusTabs(rows, getIncentiveStatus, {
    statuses: INCENTIVE_STATUSES,
    labels: INCENTIVE_STATUS_LABELS,
    tones: INCENTIVE_PILL_TONES,
    serverCounts: statusCounts,
  });
  const statusFilter = statusTabs.value;
  const setStatusFilter = statusTabs.setValue;

  // Discards a stale response rather than letting it clobber a later one —
  // React dev-mode's StrictMode double-invoke otherwise fires two real
  // requests on mount. Same fetchSeqRef pattern as Daily Attendance.
  const fetchSeqRef = useRef(0);

  const loadData = useCallback(async () => {
    const seq = ++fetchSeqRef.current;
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({
        year: String(year),
        month: String(month),
        status: statusFilter,
        search,
        page: String(page),
      });
      if (departmentId) qs.set('departmentId', departmentId);
      const res = await fetch(`/api/payroll/double-machine?${qs.toString()}`);
      const json = await res.json().catch(() => null);
      if (!res.ok) throw new Error(json?.error ?? 'Failed to load');
      if (seq !== fetchSeqRef.current) return;
      setRows(json.data?.rows ?? []);
      setDepartments(json.data?.departments ?? []);
      setPeriodLocked(Boolean(json.data?.periodLocked));
      setPeriodRunStatus(json.data?.periodRunStatus ?? null);
      setStatusCounts(json.data?.statusCounts ?? {});
      if (json.data?.pagination) setPagination(json.data.pagination);
      if (json.data?.totals) setServerTotals(json.data.totals);
      setSelectedIds(new Set());
    } catch (err) {
      if (seq !== fetchSeqRef.current) return;
      const message = err instanceof Error ? err.message : 'Failed to load';
      setError(message);
      toast.error(message);
      setRows([]);
    } finally {
      if (seq === fetchSeqRef.current) setLoading(false);
    }
  }, [year, month, departmentId, statusFilter, search, page, toast]);

  // Any filter change puts us back on page 1 — otherwise narrowing the filters
  // while on page 4 shows an empty grid that looks like "no records".
  useEffect(() => {
    setPage(1);
  }, [year, month, departmentId, statusFilter, search]);

  // Audit trail for the open row — from the endpoint that reads the
  // EmployeeActivity rows this module has always written under
  // module='double-machine', which nothing previously surfaced.
  useEffect(() => {
    if (!auditRow?.recordId) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`/api/payroll/double-machine/${auditRow.recordId}/audit`);
        const json = await res.json();
        if (!cancelled) setAuditEntries(res.ok ? json.data ?? [] : []);
      } catch {
        if (!cancelled) setAuditEntries([]);
      }
    })();
    return () => { cancelled = true; };
  }, [auditRow]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // The grid lists only saved records — employees without a record for the
  // period are still available for the Add/Edit modal picker.
  const records = useMemo(() => rows.filter((r) => r.recordId !== null), [rows]);
  const allEmployees = rows;

  const toggleAll = () => {
    setSelectedIds((prev) =>
      prev.size === records.length ? new Set() : new Set(records.map((r) => r.recordId!))
    );
  };

  const toggleOne = (id: number) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectedRecords = records.filter((r) => selectedIds.has(r.recordId!));

  // The grid had no totals at all, so an import could not be sanity-checked
  // or reconciled against the OT & Other Incentive register. These cover every
  // row the current filters match, not just this page.
  const columnTotals = serverTotals;
  const grandTotal = AMOUNT_KEYS.reduce((sum, k) => sum + columnTotals[k], 0);

  // Is the grid narrowed right now, and does the period hold anything at all?
  // Without both, an over-narrow filter is indistinguishable from "no data",
  // which is exactly how the old empty state misled.
  const filtersActive = departmentId !== '' || statusFilter !== '' || search.trim() !== '';
  const periodRecordCount =
    (statusCounts.process ?? 0) + (statusCounts.submitted ?? 0) + (statusCounts.hold ?? 0) + (statusCounts.complete ?? 0);
  const clearFilters = () => {
    setDepartmentId('');
    setStatusFilter('');
    setSearch('');
    setSearchInput('');
  };

  /**
   * One transactional request for the whole selection. This used to fire one
   * POST per row, so a mid-way failure left the selection half-applied with no
   * indication of which half. `complete` is now reachable only through here —
   * it is what payroll pays.
   */
  const bulkStatus = async (action: 'submit' | 'approve' | 'hold' | 'return') => {
    if (selectedRecords.length === 0) return;
    setBusy(true);
    try {
      const res = await fetch('/api/payroll/double-machine/bulk-status', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids: selectedRecords.map((r) => r.recordId), action }),
      });
      const json = await res.json();
      if (!res.ok) {
        const detail = Array.isArray(json.rejected) && json.rejected.length
          ? ` — ${json.rejected[0].reason}`
          : '';
        throw new Error((json.error ?? 'Action failed') + detail);
      }
      const verb = action === 'submit' ? 'submitted for approval' : action === 'approve' ? 'approved' : action === 'hold' ? 'put on hold' : 'returned';
      toast.success(`${json.updated} record(s) ${verb}.`);
      await loadData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Action failed');
    } finally {
      setBusy(false);
    }
  };

  const deleteRecord = async (row: IncentiveRow) => {
    if (!row.recordId) return;
    setBusy(true);
    try {
      const res = await fetch('/api/payroll/double-machine', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids: [row.recordId] }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? 'Delete failed');
      toast.success('Record deleted.');
      await loadData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Delete failed');
    } finally {
      setBusy(false);
    }
  };

  const openAdd = () => {
    setEditingId(null);
    setModalEmployeeId('');
    setModalYear(year);
    setModalMonth(month);
    setModalAmounts({ ...EMPTY_AMOUNTS });
    setModalRemarks('');
    setModalOpen(true);
  };

  const openEdit = (row: IncentiveRow) => {
    setEditingId(row.recordId);
    setModalEmployeeId(row.employeeId);
    setModalYear(row.year);
    setModalMonth(row.month);
    setModalAmounts({
      doubleMachine: String(row.doubleMachine || ''),
      attendanceBonus: String(row.attendanceBonus || ''),
      shiftIncentive: String(row.shiftIncentive || ''),
      otWeeklyInc: String(row.otWeeklyInc || ''),
      employeeR: String(row.employeeR || ''),
    });
    setModalRemarks(row.remarks ?? '');
    setModalOpen(true);
  };

  const modalEmployee = allEmployees.find((e) => e.employeeId === modalEmployeeId) ?? null;

  const saveModal = async () => {
    if (modalEmployeeId === '') {
      toast.warning('Select an employee.');
      return;
    }
    setModalSaving(true);
    try {
      const amounts = Object.fromEntries(
        AMOUNT_KEYS.map((k) => [k, modalAmounts[k] === '' ? 0 : Number(modalAmounts[k])])
      );
      const hasValue = Object.values(amounts).some((v) => (v as number) > 0);
      const res = await fetch('/api/payroll/double-machine', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          employeeId: modalEmployeeId,
          year: modalYear,
          month: modalMonth,
          ...amounts,
          status: hasValue ? 'process' : 'draft',
          remarks: modalRemarks || null,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? 'Save failed');
      toast.success(editingId ? 'Incentive updated.' : 'Incentive added.');
      setModalOpen(false);
      await loadData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setModalSaving(false);
    }
  };

  /**
   * The export used to reuse buildDoubleMachineTemplateWorkbook — the *upload
   * template* builder — so it silently dropped status, the approver and the
   * hold reason, which is most of what this screen is now about. The sample
   * download below still uses the template, because that one is meant to be
   * filled in and re-uploaded.
   */
  const buildExportSpec = () => {
    const header = [
      'S.No', EMP_ID_LABEL, 'Employee', 'Department', 'Designation', 'Month',
      'Double Machine', 'Att. Bonus', 'Shift Incentive', 'OT Weekly Inc', 'Employee R',
      'Total', 'Status', 'Payroll Impact', 'Approved By', 'Approved On', 'Hold / Return Reason',
    ];
    const rows: Cell[][] = records.map((r, i) => {
      const total = AMOUNT_KEYS.reduce((sum, k) => sum + Number(r[k]), 0);
      const im = payrollImpact(r);
      return [
        i + 1, r.employeeCode, r.employeeName, r.department?.name ?? '', r.designation?.name ?? '',
        monthName(r.month),
        r.doubleMachine, r.attendanceBonus, r.shiftIncentive, r.otWeeklyInc, r.employeeR,
        total, r.status, im.headline,
        r.approvedBy ?? '', r.approvedAt ? new Date(r.approvedAt) : null, r.rejectionReason ?? '',
      ];
    });
    return {
      titleRows: [
        ['KUN AEROSPACE PVT LTD'],
        [`DOUBLE MACHINE & OTHER INCENTIVES — ${monthName(month).toUpperCase()} ${year}`],
        [`Draft ${statusCounts.draft ?? 0} · Process ${statusCounts.process ?? 0} · Awaiting approval ${statusCounts.submitted ?? 0} · Hold ${statusCounts.hold ?? 0} · Complete ${statusCounts.complete ?? 0} — only complete rows are paid`],
      ],
      header,
      rows,
      totalRow: [
        `Total — ${records.length} record(s)`, '', '', '', '', '',
        columnTotals.doubleMachine, columnTotals.attendanceBonus, columnTotals.shiftIncentive,
        columnTotals.otWeeklyInc, columnTotals.employeeR, grandTotal, '', '', '', null, '',
      ] as Cell[],
      widths: [6, 10, 22, 18, 20, 10, 15, 12, 14, 14, 13, 13, 10, 40, 24, 13, 40],
      numericColumns: [6, 7, 8, 9, 10, 11],
      dateColumns: [15],
    };
  };

  const exportFileBase = `double-machine-incentive-${year}-${String(month).padStart(2, '0')}`;

  const exportExcel = async () => {
    try {
      await downloadXlsx(
        `${exportFileBase}.xlsx`,
        { ...buildExportSpec(), name: 'Other Incentives', freezeColumns: 3 }
      );
    } catch {
      toast.error('Could not build the Excel file. Try Export CSV instead.');
    }
  };

  /** Same spec as the spreadsheet, so the two downloads cannot disagree. */
  const exportCsv = () => {
    downloadCsv(
      `${exportFileBase}.csv`,
      buildCsv(buildExportSpec())
    );
  };

  const downloadSample = () => {
    const wb = buildDoubleMachineTemplateWorkbook(
      allEmployees.map((r) => ({
        employeeCode: r.employeeCode,
        employeeName: r.employeeName,
        departmentName: r.department?.name ?? null,
        designationName: r.designation?.name ?? null,
        month,
        doubleMachine: 0,
        attendanceBonus: 0,
        shiftIncentive: 0,
        otWeeklyInc: 0,
        employeeR: 0,
      }))
    );
    XLSX.writeFile(wb, 'double-machine-incentive-sample.xlsx');
  };

  const handleUploadParse = async () => {
    if (!chosenFile) {
      toast.warning('Choose a file first.');
      return;
    }
    setParsing(true);
    try {
      const parsed = await parseDoubleMachineWorkbookRows(chosenFile, allEmployees);
      if (parsed.length === 0) {
        toast.warning('No records found.');
        setImportRows([]);
        return;
      }
      setImportRows(parsed.map((r) => ({ ...r, status: r.error ? 'failed' : 'ready' })));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to read file');
    } finally {
      setParsing(false);
    }
  };

  const confirmImport = async () => {
    const ready = importRows.filter((r) => r.status === 'ready' && r.employeeId);
    if (ready.length === 0) {
      toast.warning('No valid rows to confirm.');
      return;
    }
    setConfirming(true);
    try {
      const res = await fetch('/api/payroll/double-machine/bulk', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          year,
          month,
          rows: ready.map((r) => ({
            employeeId: r.employeeId,
            doubleMachine: r.doubleMachine,
            attendanceBonus: r.attendanceBonus,
            shiftIncentive: r.shiftIncentive,
            otWeeklyInc: r.otWeeklyInc,
            employeeR: r.employeeR,
          })),
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? 'Import failed');
      toast.success(json.message ?? 'Import complete.');
      setImportOpen(false);
      setImportRows([]);
      setChosenFile(null);
      await loadData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Import failed');
    } finally {
      setConfirming(false);
    }
  };

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Workforce · Benefits"
        title="Double Machine & Other Incentives"
        description="Period-wise incentive records — approve rows so payroll pays them, or hold them to pay ₹0."
        actions={
          <>
            <a href="/approvals/payroll/other-incentives" className="inline-flex items-center text-xs font-semibold" style={{ color: 'var(--primary)' }}>
              Go to Other Incentive Approval →
            </a>
            {/* Preview shows the Excel export — the same styled workbook Export Excel saves. */}
            <PreviewButton
              source={() => xlsxBlob(exportFileBase + '.xlsx', { ...buildExportSpec(), name: 'Other Incentives', freezeColumns: 3 })}
              title={`Double Machine & Other Incentives — ${monthName(month)} ${year}`}
              fileName={exportFileBase + '.xlsx'}
              size="sm"
              disabled={records.length === 0}
            />
            <Button size="sm" variant="secondary" onClick={exportCsv} disabled={records.length === 0} leftIcon={<Icon name="download" size={14} />}>
              Export CSV
            </Button>
            <Button size="sm" variant="primary" onClick={exportExcel} disabled={records.length === 0} leftIcon={<Icon name="export" size={14} />}>
              Export Excel
            </Button>
          </>
        }
      />

      {/* Filters */}
      <SectionCard>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 items-end">
          <Field label="Year">
            <SearchableSelect
              value={year}
              options={yearOptions.map((y) => ({ value: y, label: String(y) }))}
              onChange={(v) => { if (v !== '') setYear(Number(v)); }}
              placeholder="Year"
            />
          </Field>
          <Field label="Month">
            <SearchableSelect
              value={month}
              options={MONTH_OPTIONS}
              onChange={(v) => { if (v !== '') setMonth(Number(v)); }}
              placeholder="Month"
            />
          </Field>
          <Field label="Department">
            <SearchableSelect
              value={departmentId}
              options={departments.map((d) => ({ value: d.id, label: d.name }))}
              onChange={(v) => setDepartmentId(String(v))}
              placeholder="All Departments"
            />
          </Field>
          <Field label="Search By">
            <input
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') setSearch(searchInput.trim());
              }}
              placeholder="Emp ID / Name"
              className="form-control"
            />
          </Field>
        </div>
      </SectionCard>

      {/* Records grid */}
      {(Object.keys(statusCounts).length > 0 || statusFilter !== '') && (
        <section className="rounded-xl border px-3 py-2" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}>
          <StatusFilterTabs tabs={statusTabs} className="mb-1.5" />
          <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
            Counts cover the whole period{filtersActive ? ' (they ignore the filters above)' : ''}.{' '}
            {(statusCounts.complete ?? 0) === 0
              ? 'Nothing is approved yet — payroll will pay none of this.'
              : `Only the ${statusCounts.complete} complete row(s) will be paid.`}
          </p>
        </section>
      )}

      {periodLocked && (
        <Alert tone="warning">
          Payroll for this period is <strong>{periodRunStatus?.toLowerCase()}</strong> — payslips have already been
          produced from these figures, so nothing here can be added, edited, approved or deleted. Reopen the payroll
          run first if a correction is genuinely needed.
        </Alert>
      )}

      <SectionCard
        title={`Employee Incentives — ${monthName(month)} ${year}`}
        count={serverTotals.recordCount}
        actions={
          <>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                setImportOpen(true);
                setImportRows([]);
                setChosenFile(null);
              }}
              disabled={periodLocked}
              leftIcon={<Icon name="upload" size={14} />}
            >
              Bulk Upload
            </Button>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => setBulkAction('return')}
              disabled={busy || selectedIds.size === 0 || periodLocked}
              title="Send an approved or held row back to Process for rework"
            >
              {busy ? 'Working…' : `Return${selectedIds.size ? ` (${selectedIds.size})` : ''}`}
            </Button>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => setBulkAction('hold')}
              disabled={busy || selectedIds.size === 0 || periodLocked}
              title="Do not pay this row — payroll and the OT & Other Incentive register both honour it"
              style={{ borderColor: 'var(--color-warning)', color: 'var(--color-warning)' }}
            >
              {busy ? 'Working…' : `On Hold${selectedIds.size ? ` (${selectedIds.size})` : ''}`}
            </Button>
            <Button
              size="sm"
              variant="success"
              onClick={() => setBulkAction('submit')}
              disabled={busy || selectedIds.size === 0 || periodLocked}
              title="Send the selected rows to the approver — payroll pays only approved rows"
            >
              {busy ? 'Working…' : `Submit for approval${selectedIds.size ? ` (${selectedIds.size})` : ''}`}
            </Button>
            <Button
              size="sm"
              variant="primary"
              onClick={openAdd}
              disabled={busy || periodLocked}
            >
              Add
            </Button>
          </>
        }
        flush
      >
        <div className="overflow-x-auto">
          <table className="min-w-full text-sm">
            <thead>
              <tr style={{ backgroundColor: 'var(--bg-hover)' }}>
                <th className="px-3 py-2 text-left font-medium" style={{ color: 'var(--text-secondary)' }}>
                  <Checkbox
                    checked={records.length > 0 && selectedIds.size === records.length}
                    onChange={toggleAll}
                    aria-label="Select all"
                  />
                </th>
                <Th>S.No</Th>
                <Th>{EMP_ID_LABEL}</Th>
                <Th>Employee</Th>
                <Th>Dept</Th>
                <Th>Designation</Th>
                <Th>Month</Th>
                <ThRight>Double Machine</ThRight>
                <ThRight>Att. Bonus</ThRight>
                <ThRight>Shift Incentive</ThRight>
                <ThRight>OT Weekly Inc</ThRight>
                <ThRight>Employee R</ThRight>
                <Th>Status</Th>
                <Th>Payroll Impact</Th>
                <Th>Actions</Th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={14} className="px-3 py-8 text-center" style={{ color: 'var(--text-muted)' }}>
                    Loading...
                  </td>
                </tr>
              ) : error ? (
                <tr>
                  <td colSpan={14} className="px-3 py-8">
                    <Alert tone="danger">{error}</Alert>
                  </td>
                </tr>
              ) : records.length === 0 ? (
                <tr>
                  <td colSpan={14} className="px-3 py-8 text-center" style={{ color: 'var(--text-muted)' }}>
                    {filtersActive && periodRecordCount > 0 ? (
                      <>
                        <p style={{ color: 'var(--text-primary)' }}>
                          No records match the current filters.
                        </p>
                        <p className="mt-1 text-xs">
                          {periodRecordCount} record{periodRecordCount === 1 ? '' : 's'} exist for this period —
                          {' '}{[
                            departmentId ? `department "${departments.find((d) => String(d.id) === departmentId)?.name ?? departmentId}"` : null,
                            statusFilter ? `status "${statusFilter}"` : null,
                            search.trim() ? `search "${search.trim()}"` : null,
                          ].filter(Boolean).join(' and ')} {' '}excluded them.
                        </p>
                        <ResetFiltersButton count={[(departmentId !== ''), (statusFilter !== ''), (search.trim() !== '')].filter(Boolean).length} onClick={clearFilters} className="mt-2" />
                      </>
                    ) : (
                      'No records found. Use Add to create one.'
                    )}
                  </td>
                </tr>
              ) : (
                records.map((row, idx) => {
                  const zebraBg = idx % 2 === 1 ? 'var(--bg-subtle)' : 'transparent';
                  return (
                    <tr
                      key={row.recordId}
                      className="transition-colors"
                      style={{ borderTop: '1px solid var(--border-main)', backgroundColor: zebraBg }}
                      onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'var(--bg-hover)')}
                      onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = zebraBg)}
                    >
                      <td className="px-3 py-1.5">
                        <Checkbox
                          checked={selectedIds.has(row.recordId!)}
                          onChange={() => toggleOne(row.recordId!)}
                          aria-label={`Select ${row.employeeCode}`}
                        />
                      </td>
                      <Td>{idx + 1}</Td>
                      <Td>{row.employeeCode}</Td>
                      <Td>{row.employeeName}</Td>
                      <Td>{row.department?.name ?? ''}</Td>
                      <Td>{row.designation?.name ?? ''}</Td>
                      <Td>{monthName(row.month)}</Td>
                      <td className="px-3 py-1.5 text-right tabular-nums" style={{ color: 'var(--text-primary)' }}>{fmtAmt(row.doubleMachine)}</td>
                      <td className="px-3 py-1.5 text-right tabular-nums" style={{ color: 'var(--text-primary)' }}>{fmtAmt(row.attendanceBonus)}</td>
                      <td className="px-3 py-1.5 text-right tabular-nums" style={{ color: 'var(--text-primary)' }}>{fmtAmt(row.shiftIncentive)}</td>
                      <td className="px-3 py-1.5 text-right tabular-nums" style={{ color: 'var(--text-primary)' }}>{fmtAmt(row.otWeeklyInc)}</td>
                      <td className="px-3 py-1.5 text-right tabular-nums" style={{ color: 'var(--text-primary)' }}>{fmtAmt(row.employeeR)}</td>
                      <td className="px-3 py-1.5 align-top whitespace-nowrap">
                        <StatusBadge
                          tone={STATUS_TONES[row.status] ?? 'neutral'}
                          title={
                            row.status === 'complete' && row.approvedBy
                              ? `Approved by ${row.approvedBy}${row.approvedAt ? ` on ${row.approvedAt.slice(0, 10)}` : ''} — payroll pays this`
                              : row.rejectionReason
                                ? `Reason: ${row.rejectionReason}`
                                : row.updatedBy
                                  ? `Last changed by ${row.updatedBy}${row.updatedAt ? ` on ${row.updatedAt.slice(0, 10)}` : ''}`
                                  : undefined
                          }
                        >
                          {row.status}
                        </StatusBadge>
                        {(row.approvedBy || row.updatedBy) && (
                          <div className="mt-0.5 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                            {row.status === 'complete' && row.approvedBy
                              ? `✓ ${row.approvedBy}`
                              : row.updatedBy}
                          </div>
                        )}
                        <div className="mt-1"><StatusPipeline status={row.status} /></div>
                        {row.recordId && (
                          <Button
                            variant="ghost"
                            size="xs"
                            onClick={() => { setAuditRow(row); setAuditEntries(null); }}
                            className="mt-1 underline"
                            style={{ color: 'var(--text-muted)' }}
                          >
                            audit trail
                          </Button>
                        )}
                      </td>
                      <td className="px-3 py-1.5 align-top">
                        {(() => {
                          const im = payrollImpact(row);
                          const tone = im.tone === 'paid' ? 'var(--color-success)' : im.tone === 'blocked' ? 'var(--color-warning)' : 'var(--text-muted)';
                          return (
                            // Constrain an inner block, not the <td>: this table is
                            // layout:auto, where max-width on a cell does not size the
                            // column, so the text overflowed across the Actions buttons
                            // instead of wrapping.
                            <div className="w-[260px] whitespace-normal break-words">
                              <div className="text-xs font-medium" style={{ color: tone }}>{im.headline}</div>
                              <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>{im.detail}</div>
                            </div>
                          );
                        })()}
                      </td>
                      <td className="px-3 py-1.5 align-top whitespace-nowrap">
                        <div className="flex items-center gap-1.5">
                          <Button
                            size="xs"
                            variant="ghost"
                            onClick={() => openEdit(row)}
                            disabled={busy || periodLocked}
                            style={{ color: 'var(--primary)' }}
                          >
                            Edit
                          </Button>
                          <Button
                            size="xs"
                            variant="ghost"
                            onClick={() => setDeleteTarget(row)}
                            disabled={busy || periodLocked}
                            style={{ color: 'var(--color-danger)' }}
                          >
                            Delete
                          </Button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
            {!loading && serverTotals.recordCount > 0 && (
              <tfoot>
                <tr style={{ borderTop: '2px solid var(--border-main)', fontWeight: 600 }}>
                  <td className="px-3 py-2" colSpan={7} style={{ color: 'var(--text-primary)' }}>
                    Total — {serverTotals.recordCount} record(s) matching the current filters
                  </td>
                  {AMOUNT_KEYS.map((k) => (
                    <td key={k} className="px-3 py-2 text-right tabular-nums" style={{ color: 'var(--text-primary)' }}>
                      {fmtAmt(columnTotals[k])}
                    </td>
                  ))}
                  <td className="px-3 py-2 text-right tabular-nums" colSpan={3} style={{ color: 'var(--text-primary)' }}>
                    {fmtAmt(grandTotal)}
                  </td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
        {pagination.totalPages > 1 && (
          <div className="flex flex-col items-center gap-2 border-t px-3 py-3" style={{ borderColor: 'var(--border-main)' }}>
            <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
              Showing {(pagination.page - 1) * pagination.limit + 1}–
              {Math.min(pagination.page * pagination.limit, pagination.total)} of {pagination.total}
            </span>
            <div className="flex items-center gap-2">
              <Button
                size="xs"
                variant="secondary"
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                disabled={loading || pagination.page <= 1}
              >
                Previous
              </Button>
              <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
                Page {pagination.page} of {pagination.totalPages}
              </span>
              <Button
                size="xs"
                variant="secondary"
                onClick={() => setPage((p) => Math.min(pagination.totalPages, p + 1))}
                disabled={loading || pagination.page >= pagination.totalPages}
              >
                Next
              </Button>
            </div>
          </div>
        )}
      </SectionCard>

      {/* Add / Edit modal */}
      <OverlayModal
        open={modalOpen}
        title={`${editingId ? 'Edit' : 'Add'} Double Machine Incentive`}
        onClose={() => setModalOpen(false)}
        size="lg"
        footer={
          <div className="flex w-full justify-end gap-2">
            <Button
              variant="secondary"
              onClick={() => {
                setModalAmounts({ ...EMPTY_AMOUNTS });
                setModalRemarks('');
                setModalEmployeeId('');
              }}
            >
              Clear
            </Button>
            <Button
              variant="primary"
              onClick={saveModal}
              loading={modalSaving}
            >
              Save
            </Button>
          </div>
        }
      >
        <div className="space-y-4 pb-4">
          <div>
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--text-secondary)' }}>
              Control Plan Parameters
            </h3>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="Employee Name">
                <SearchableSelect
                  value={modalEmployeeId}
                  disabled={editingId !== null}
                  options={allEmployees.map((e) => ({ value: e.employeeId, label: `${e.employeeCode} — ${e.employeeName}` }))}
                  onChange={(v) => setModalEmployeeId(v === '' ? '' : Number(v))}
                  placeholder="Select Employee"
                />
              </Field>
              <Field label={EMP_ID_LABEL}>
                <input value={modalEmployee?.employeeCode ?? ''} disabled className="form-control" />
              </Field>
              <Field label="Department">
                <input value={modalEmployee?.department?.name ?? ''} disabled className="form-control" />
              </Field>
              <Field label="Designation">
                <input value={modalEmployee?.designation?.name ?? ''} disabled className="form-control" />
              </Field>
              <Field label="Year">
                <SearchableSelect
                  value={modalYear}
                  options={yearOptions.map((y) => ({ value: y, label: String(y) }))}
                  onChange={(v) => { if (v !== '') setModalYear(Number(v)); }}
                  placeholder="Year"
                />
              </Field>
              <Field label="Month">
                <SearchableSelect
                  value={modalMonth}
                  options={MONTH_OPTIONS}
                  onChange={(v) => { if (v !== '') setModalMonth(Number(v)); }}
                  placeholder="Month"
                />
              </Field>
            </div>
          </div>

          <div>
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--text-secondary)' }}>
              Incentive Details
            </h3>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {AMOUNT_FIELDS.map((f) => (
                <Field key={f.key} label={f.label}>
                  <input
                    type="number"
                    step="0.1"
                    min={0}
                    value={modalAmounts[f.key]}
                    onChange={(e) => setModalAmounts((prev) => ({ ...prev, [f.key]: e.target.value }))}
                    placeholder="₹ 0.00"
                    className="form-control"
                  />
                </Field>
              ))}
              <Field label="Remarks">
                <input
                  value={modalRemarks}
                  onChange={(e) => setModalRemarks(e.target.value)}
                  className="form-control"
                />
              </Field>
            </div>
          </div>
        </div>
      </OverlayModal>

      {/* Bulk upload modal */}
      {importOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4" onClick={() => setImportOpen(false)}>
          <div
            className="flex max-h-[90vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl shadow-2xl"
            style={{ backgroundColor: 'var(--bg-card)', border: '1px solid var(--border-main)' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b px-4 py-3" style={{ borderColor: 'var(--border-main)' }}>
              <h2 className="text-base font-bold" style={{ color: 'var(--text-primary)' }}>
                Double Machine File Upload
              </h2>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setImportOpen(false)}
                title="Close"
                aria-label="Close"
                style={{ color: 'var(--text-muted)' }}
              >
                <Icon name="close" size={16} />
              </Button>
            </div>

            <div className="flex flex-wrap items-center gap-3 border-b px-4 py-3" style={{ borderColor: 'var(--border-main)' }}>
              <div className="w-full sm:w-96">
                <FilePicker
                  accept=".xlsx,.xls"
                  fileName={chosenFile?.name}
                  hint="Filled Double Machine template (.xlsx / .xls)"
                  onChange={(f) => {
                    setChosenFile(f);
                    setImportRows([]);
                  }}
                />
              </div>
              <Button
                variant="primary"
                size="sm"
                onClick={handleUploadParse}
                loading={parsing}
                leftIcon={<Icon name="upload" size={14} />}
              >
                Upload
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={downloadSample}
                leftIcon={<Icon name="download" size={14} />}
              >
                Sample
              </Button>
            </div>

            <div className="min-h-[240px] flex-1 overflow-auto p-4">
              <table className="min-w-full text-sm">
                <thead>
                  <tr style={{ backgroundColor: 'var(--bg-hover)' }}>
                    <Th>S.No</Th>
                    <Th>{EMP_ID_LABEL}</Th>
                    <Th>Employee</Th>
                    <Th>Dept</Th>
                    <Th>Designation</Th>
                    <Th>Month</Th>
                    <ThRight>Double Machine</ThRight>
                    <ThRight>Att. Bonus</ThRight>
                    <ThRight>Shift Incentive</ThRight>
                    <ThRight>OT Weekly Inc</ThRight>
                    <ThRight>Employee R</ThRight>
                    <Th>Status</Th>
                  </tr>
                </thead>
                <tbody>
                  {importRows.length === 0 ? (
                    <tr>
                      <td colSpan={12} className="px-3 py-10 text-center text-sm" style={{ color: 'var(--text-muted)' }}>
                        No records found. Choose a filled template and click Upload.
                      </td>
                    </tr>
                  ) : (
                    importRows.map((r, i) => (
                      <tr key={r.row} style={{ borderTop: '1px solid var(--border-main)' }}>
                        <Td>{i + 1}</Td>
                        <Td>{r.employeeCode}</Td>
                        <Td>{r.employeeName}</Td>
                        <Td>{r.departmentName}</Td>
                        <Td>{r.designationName}</Td>
                        <Td>{r.month || monthName(month)}</Td>
                        <td className="px-3 py-1.5 text-right tabular-nums" style={{ color: 'var(--text-primary)' }}>{fmtAmt(r.doubleMachine)}</td>
                        <td className="px-3 py-1.5 text-right tabular-nums" style={{ color: 'var(--text-primary)' }}>{fmtAmt(r.attendanceBonus)}</td>
                        <td className="px-3 py-1.5 text-right tabular-nums" style={{ color: 'var(--text-primary)' }}>{fmtAmt(r.shiftIncentive)}</td>
                        <td className="px-3 py-1.5 text-right tabular-nums" style={{ color: 'var(--text-primary)' }}>{fmtAmt(r.otWeeklyInc)}</td>
                        <td className="px-3 py-1.5 text-right tabular-nums" style={{ color: 'var(--text-primary)' }}>{fmtAmt(r.employeeR)}</td>
                        <td className="px-3 py-1.5">
                          {r.error ? (
                            <span className="text-xs font-medium" style={{ color: 'var(--color-danger)' }}>{r.error}</span>
                          ) : (
                            <StatusBadge tone="neutral">ready</StatusBadge>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            <div className="flex items-center justify-end gap-2 border-t px-4 py-3" style={{ borderColor: 'var(--border-main)' }}>
              <Button
                variant="secondary"
                onClick={() => setImportOpen(false)}
              >
                Cancel
              </Button>
              <Button
                variant="primary"
                onClick={() => setImportConfirmOpen(true)}
                disabled={confirming || importRows.every((r) => r.status !== 'ready')}
                loading={confirming}
              >
                Confirm
              </Button>
            </div>
          </div>
        </div>
      )}
      {auditRow && (
        <OverlayModal
          open
          title="Audit trail"
          subtitle={`${auditRow.employeeCode} — ${auditRow.employeeName} · ${monthName(auditRow.month)} ${auditRow.year}`}
          onClose={() => setAuditRow(null)}
          size="lg"
          footer={
            <div className="flex w-full justify-end">
              <Button variant="secondary" onClick={() => setAuditRow(null)}>
                Close
              </Button>
            </div>
          }
        >
          <div className="pb-4">
            <div className="rounded-lg border p-3 text-xs" style={{ borderColor: 'var(--border-main)', color: 'var(--text-muted)' }}>
              <div><strong style={{ color: 'var(--text-primary)' }}>Current status:</strong> {auditRow.status}</div>
              {auditRow.approvedBy && (
                <div><strong style={{ color: 'var(--text-primary)' }}>Approved by:</strong> {auditRow.approvedBy}
                  {auditRow.approvedAt ? ` on ${auditRow.approvedAt.slice(0, 10)}` : ''}</div>
              )}
              {auditRow.rejectionReason && (
                <div><strong style={{ color: 'var(--text-primary)' }}>Hold / return reason:</strong> {auditRow.rejectionReason}</div>
              )}
              {auditRow.updatedBy && (
                <div><strong style={{ color: 'var(--text-primary)' }}>Last changed by:</strong> {auditRow.updatedBy}
                  {auditRow.updatedAt ? ` on ${auditRow.updatedAt.slice(0, 10)}` : ''}</div>
              )}
            </div>

            <div className="mt-3 space-y-2">
              {auditEntries === null && (
                <p className="text-xs" style={{ color: 'var(--text-muted)' }}>Loading…</p>
              )}
              {auditEntries?.length === 0 && (
                <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                  No recorded activity. Rows created before the transition routes existed have no trail.
                </p>
              )}
              {auditEntries?.map((e) => (
                <div key={e.id} className="rounded-lg border p-2 text-xs" style={{ borderColor: 'var(--border-main)' }}>
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="font-medium" style={{ color: 'var(--text-primary)' }}>
                      {e.activityType.replace(/^double_machine_/, '').replace(/_/g, ' ')}
                    </span>
                    <span style={{ color: 'var(--text-muted)' }}>{e.at.slice(0, 19).replace('T', ' ')}</span>
                  </div>
                  <div style={{ color: 'var(--text-muted)' }}>
                    {e.by ?? 'unknown user'}
                    {e.oldValue && e.newValue ? ` · ${e.oldValue} → ${e.newValue}` : ''}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </OverlayModal>
      )}

      <ConfirmDialog
        title="Delete Incentive Record"
        message={deleteTarget ? `Delete the ${monthName(deleteTarget.month)} ${deleteTarget.year} incentive record for ${deleteTarget.employeeName} (${deleteTarget.employeeCode})?` : ''}
        isOpen={deleteTarget !== null}
        onConfirm={() => { if (deleteTarget) deleteRecord(deleteTarget); }}
        onClose={() => setDeleteTarget(null)}
        confirmLabel="Delete"
      />
      <ConfirmDialog
        title={bulkAction ? BULK_CONFIRM[bulkAction].title : ''}
        message={bulkAction ? BULK_CONFIRM[bulkAction].message(selectedRecords.length) : ''}
        isOpen={bulkAction !== null}
        onConfirm={() => { if (bulkAction) bulkStatus(bulkAction); }}
        onClose={() => setBulkAction(null)}
        confirmLabel={bulkAction ? BULK_CONFIRM[bulkAction].confirmLabel : undefined}
      />
      <ConfirmDialog
        title="Import Incentive Rows"
        message={`Import ${importRows.filter((r) => r.status === 'ready' && r.employeeId).length} double-machine incentive rows${chosenFile ? ` from "${chosenFile.name}"` : ''} for ${monthName(month)} ${year}? This can't be bulk-undone.`}
        isOpen={importConfirmOpen}
        onConfirm={confirmImport}
        onClose={() => setImportConfirmOpen(false)}
        confirmLabel="Import"
      />

    </div>
  );
}

function Th({ children }: { children: ReactNode }) {
  return (
    <th className="whitespace-nowrap px-3 py-2 text-left text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
      {children}
    </th>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
        {label}
      </label>
      {children}
    </div>
  );
}

function ThRight({ children }: { children: ReactNode }) {
  return (
    <th className="whitespace-nowrap px-3 py-2 text-right text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
      {children}
    </th>
  );
}

function Td({ children }: { children: ReactNode }) {
  return (
    <td className="whitespace-nowrap px-3 py-1.5" style={{ color: 'var(--text-primary)' }}>
      {children}
    </td>
  );
}
