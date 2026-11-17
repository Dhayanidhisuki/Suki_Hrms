/**
 * Performance Incentive — single page with Company Incentive configuration
 * (HR/Admin) and Individual Incentive employee-level grid (Reporting Manager
 * or HR/Admin), per the BRD. Replaces the previous PMS Incentive page.
 */

'use client';

import Link from 'next/link';
import { usePersistedState } from '@/hooks/usePersistedState';
import { useState, useEffect, useCallback, useMemo, useRef, type ReactNode } from 'react';
import * as XLSX from 'xlsx';
import { useTableFilters, type FilterDef } from '@/hooks/useTableFilters';
import { useEmployeeDirectory } from '@/hooks/useEmployeeDirectory';
import { Alert, Button, ConfirmDialog, DataTable, OverlayModal, PageHeader, PreviewButton, SearchableSelect, SectionCard, StatusBadge, useToast, type BadgeTone, type Column } from '@/components/ui';
import FilePicker from '@/components/ui/FilePicker';
import Icon from '@/components/layout/NavIcons';
import { buildPmsTemplateWorkbook, parsePmsWorkbookRows, monthName, type PmsImportRow } from '@/lib/pms-bulk-import';
import { EMP_ID_LABEL } from '@/lib/employeeId';
import ResetFiltersButton from '@/components/ui/ResetFiltersButton';
import DateInput from '@/components/ui/DateInput';

interface UserAccess {
  canViewAll: boolean;
  canManageConfig: boolean;
  canApprove: boolean;
  canSubmit: boolean;
  isReportingManager: boolean;
  ownEmployeeId: number | null;
}

interface PmsConfig {
  id: number | null;
  financialYear: string;
  effectiveFrom: string;
  effectiveTo: string;
  calculationBasis: string;
  salaryComponentId: number | null;
  incentiveType: string;
  companyPercent: number;
  companyValue: number | null;
  targetIncentiveAmount: number | null;
  remarks: string;
  status: string;
}

interface IncentiveRow {
  recordId: number | null;
  employeeId: number;
  employeeCode: string;
  employeeName: string;
  department: { id: number; name: string } | null;
  designation: { id: number; name: string } | null;
  reportingManager: { id: number; employeeCode: string; firstName: string; lastName: string } | null;
  year: number;
  month: number;
  financialYear: string;
  calculationBasis: string;
  salaryComponentId: number | null;
  incentiveType: string;
  basisAmount: number;
  companyPercent: number;
  individualPercent: number;
  totalPercent: number;
  companyValue: number | null;
  individualValue: number | null;
  companyAmount: number;
  individualAmount: number;
  overallAmount: number;
  performanceIncentive: number;
  monthDays: number;
  presentDays: number;
  incentiveMoney: number;
  incentiveEarn: number;
  employeeEsi: number;
  employerEsi: number;
  pmsNet: number;
  status: string;
  supportingFileName: string | null;
  supportingFilePath: string | null;
  remarks: string | null;
  rejectionReason: string | null;
  submittedByUserId: number | null;
  approvedByUserId: number | null;
  approvedDate: string | null;
}

interface RowEdit {
  companyPercent?: number | '';
  companyValue?: number | null;
  individualPercent?: number | '';
  individualValue?: number | null;
  remarks?: string | null;
}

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

type GridRow = IncentiveRow & { id: number; sno: number };

function toDateInput(year: number, month: number, day: number): string {
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function financialYearForDate(date = new Date()): string {
  const y = date.getFullYear();
  const m = date.getMonth() + 1;
  return m >= 4 ? `${y}-${String((y + 1) % 100).padStart(2, '0')}` : `${y - 1}-${String(y % 100).padStart(2, '0')}`;
}

function yearMonthForDate(d: string | Date | null | undefined): { year: number; month: number } {
  const date = d ? (typeof d === 'string' ? new Date(d) : d) : new Date();
  return { year: date.getFullYear(), month: date.getMonth() + 1 };
}

export default function PerformanceIncentivePage() {
  const toast = useToast();
  const [access, setAccess] = useState<UserAccess | null>(null);
  const [config, setConfig] = useState<PmsConfig>(() => {
    const now = new Date();
    const year = now.getFullYear();
    const month = now.getMonth() + 1;
    const lastDay = new Date(year, month, 0).getDate();
    return {
      id: null,
      financialYear: financialYearForDate(now),
      effectiveFrom: toDateInput(year, month, 1),
      effectiveTo: toDateInput(year, month, lastDay),
      calculationBasis: 'basic',
      salaryComponentId: null,
      incentiveType: 'percentage',
      companyPercent: 0,
      companyValue: null,
      targetIncentiveAmount: null,
      remarks: '',
      status: 'active',
    };
  });
  const [rows, setRows] = useState<IncentiveRow[]>([]);
  const [departments, setDepartments] = useState<{ id: number; name: string }[]>([]);
  const [rawSelectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [bulkBusy, setBulkBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savingConfig, setSavingConfig] = useState(false);
  const [search, setSearch] = usePersistedState('search', '');
  const [statusFilter, setStatusFilter] = usePersistedState('status', '');
  const [departmentFilter, setDepartmentFilter] = usePersistedState<string | number>('dept', '');
  const [importOpen, setImportOpen] = useState(false);
  const [importRows, setImportRows] = useState<(PmsImportRow & { status: 'ready' | 'applying' | 'applied' | 'failed' })[]>([]);
  const [importing, setImporting] = useState(false);
  const [parsingImport, setParsingImport] = useState(false);
  const [duplicatePopup, setDuplicatePopup] = useState<{ code: string; name: string; reason: string }[] | null>(null);
  const [chosenFile, setChosenFile] = useState<File | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingRow, setEditingRow] = useState<IncentiveRow | null>(null);
  const [modalEmployeeId, setModalEmployeeId] = useState<number | ''>('');
  const [modalYear, setModalYear] = useState<number>(0);
  const [modalMonth, setModalMonth] = useState<number>(0);
  const [modalForm, setModalForm] = useState<RowEdit>({});
  const [modalSaving, setModalSaving] = useState(false);
  const [confirm, setConfirm] = useState<null | {
    title: string;
    message: ReactNode;
    confirmLabel: string;
    run: () => void | Promise<void>;
  }>(null);


  useEffect(() => {
    fetch('/api/payroll/pms?scope=access')
      .then((r) => r.json())
      .then((json: { data: UserAccess }) => setAccess(json.data))
      .catch(() => {});
  }, []);

  // Discards a stale response rather than letting it clobber a later one —
  // React dev-mode's StrictMode double-invoke otherwise fires two real
  // requests on mount. Same fetchSeqRef pattern as Daily Attendance.
  const fetchSeqRef = useRef(0);
  const loadData = useCallback(async () => {
    if (!config.financialYear) return;
    const { year, month } = yearMonthForDate(config.effectiveFrom);
    const seq = ++fetchSeqRef.current;
    setLoading(true);
    setError(null);
    try {
      const [configRes, listRes] = await Promise.all([
        fetch(`/api/payroll/pms?scope=config&financialYear=${config.financialYear}`),
        fetch(`/api/payroll/pms?scope=list&financialYear=${config.financialYear}&year=${year}&month=${month}&status=${statusFilter}&search=${encodeURIComponent(search)}&limit=1000`),
      ]);
      const configJson = await configRes.json().catch(() => null);
      if (!configRes.ok) throw new Error(configJson?.error ?? 'Failed to load incentive configuration');
      const listJson = await listRes.json().catch(() => null);
      if (!listRes.ok) throw new Error(listJson?.error ?? 'Failed to load incentive records');
      if (seq !== fetchSeqRef.current) return;

      if (configJson?.data) {
        const c = configJson.data.config;
        if (c) {
          setConfig((prev) => ({
            ...prev,
            id: c.id,
            calculationBasis: c.calculationBasis,
            salaryComponentId: c.salaryComponentId,
            incentiveType: c.incentiveType,
            companyPercent: Number(c.companyPercent ?? 0),
            companyValue: c.companyValue === null ? null : Number(c.companyValue),
            targetIncentiveAmount: c.targetIncentiveAmount === null ? null : Number(c.targetIncentiveAmount),
            remarks: c.remarks ?? '',
            status: c.status,
          }));
        }
      }

      if (listJson?.data?.rows) {
        setRows(listJson.data.rows);
        setDepartments(listJson.data.departments ?? []);
      } else {
        setRows([]);
        setDepartments([]);
      }
      setSelectedIds(new Set());
    } catch (err) {
      if (seq !== fetchSeqRef.current) return;
      const message = err instanceof Error ? err.message : 'Failed to load data';
      setError(message);
      toast.error(message);
    } finally {
      if (seq === fetchSeqRef.current) setLoading(false);
    }
  }, [config.financialYear, config.effectiveFrom, search, statusFilter, toast]);

  useEffect(() => {
    const t = setTimeout(() => loadData(), 250);
    return () => clearTimeout(t);
  }, [loadData]);

  const configYearMonth = useMemo(() => yearMonthForDate(config.effectiveFrom), [config.effectiveFrom]);

  // Performance → Monthly KPI Entry score for the same month, per employee — shown
  // beside Individual % as a suggestion (score × the 50% individual share).
  const [kpiMonthScores, setKpiMonthScores] = useState<Map<number, number>>(new Map());
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const res = await fetch(`/api/performance/kpi-tracking?year=${configYearMonth.year}&month=${configYearMonth.month}`).catch(() => null);
      if (!res?.ok || cancelled) return;
      const body = await res.json().catch(() => ({}));
      const map = new Map<number, number>();
      for (const r of body.rows ?? []) if (typeof r.scorePct === 'number') map.set(r.employeeId, r.scorePct);
      setKpiMonthScores(map);
    })();
    return () => { cancelled = true; };
  }, [configYearMonth.year, configYearMonth.month]);

  const yearOptions = useMemo(() => {
    const current = new Date().getFullYear();
    const years: { value: number; label: string }[] = [];
    for (let y = current - 2; y <= current + 2; y++) years.push({ value: y, label: String(y) });
    return years;
  }, []);

  const setYearMonth = (year: number, month: number) => {
    const lastDay = new Date(year, month, 0).getDate();
    const from = new Date(year, month - 1, 1);
    setConfig((c) => ({ ...c, effectiveFrom: toDateInput(year, month, 1), effectiveTo: toDateInput(year, month, lastDay), financialYear: financialYearForDate(from) }));
  };

  const departmentOptions = useMemo(() => {
    return departments.map((d) => ({ value: d.id, label: d.name }));
  }, [departments]);

  const filteredRows = useMemo(() => {
    if (departmentFilter === '') return rows;
    const depId = Number(departmentFilter);
    return rows.filter((r) => r.department?.id === depId);
  }, [rows, departmentFilter]);

  // The grid lists only saved records; employees without a record for the
  // period feed the Add modal's picker.
  const savedRecords = useMemo(() => filteredRows.filter((r) => r.recordId !== null), [filteredRows]);

  // Grid dropdowns beyond the Department / period / status controls already on the page: Designation and
  // Reporting Manager come from the row, Employee Type from the employee directory. The full list is loaded
  // (limit 1000), so this is client-side. Selection, bulk actions and the Excel export follow the visible rows.
  const directory = useEmployeeDirectory();
  const recordFilterDefs = useMemo<FilterDef<IncentiveRow>[]>(
    () => [
      { key: 'designation', label: 'Designations', get: (r) => r.designation?.name },
      ...(directory.byId.size > 0
        ? ([
            { key: 'employeeType', label: 'Employee Types', get: (r) => directory.byId.get(r.employeeId)?.employeeType },
            { key: 'unit', label: 'Units', get: (r) => directory.byId.get(r.employeeId)?.unit },
          ] as FilterDef<IncentiveRow>[])
        : []),
      { key: 'manager', label: 'Reporting Managers', get: (r) => (r.reportingManager ? `${r.reportingManager.firstName} ${r.reportingManager.lastName}`.trim() : '') },
    ],
    [directory],
  );
  const recordFilters = useTableFilters(savedRecords, recordFilterDefs, { showReset: false });
  const records = recordFilters.filtered;

  // Selected ids that are still in the visible grid — a filter change must never leave hidden rows selected for a bulk action.
  const selectedIds = useMemo(() => {
    const visible = new Set(records.map((r) => r.employeeId));
    return new Set([...rawSelectedIds].filter((id) => visible.has(id)));
  }, [rawSelectedIds, records]);

  const canEditRow = (row: IncentiveRow): boolean => {
    if (!access) return false;
    if (access.canApprove) return true;
    if (access.isReportingManager && row.reportingManager?.id === access.ownEmployeeId) {
      return ['draft', 'returned'].includes(row.status) || row.recordId === null;
    }
    return false;
  };

  const saveConfig = async () => {
    if (!access?.canManageConfig) return;
    setSavingConfig(true);
    try {
      const res = await fetch('/api/payroll/pms/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...config,
          effectiveFrom: new Date(config.effectiveFrom).toISOString(),
          effectiveTo: new Date(config.effectiveTo).toISOString(),
          targetIncentiveAmount: null,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? 'Save failed');
      toast.success('Configuration saved.');
      await loadData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSavingConfig(false);
    }
  };

  const buildRowPayload = (row: IncentiveRow, edit: RowEdit, submit = false) => {
    const companyPercent = edit.companyPercent !== undefined && edit.companyPercent !== '' ? Number(edit.companyPercent) : row.companyPercent;
    const companyValue = edit.companyValue !== undefined ? edit.companyValue : row.companyValue;
    const individualPercent = edit.individualPercent !== undefined && edit.individualPercent !== '' ? Number(edit.individualPercent) : row.individualPercent;
    const individualValue = edit.individualValue !== undefined ? edit.individualValue : row.individualValue;

    const payload: Record<string, unknown> = {
      financialYear: row.financialYear,
      year: row.year,
      month: row.month,
      individualPercent,
      individualValue,
      remarks: edit.remarks ?? row.remarks,
      submit,
    };

    if (access?.canApprove) {
      payload.companyPercent = companyPercent;
      payload.companyValue = companyValue;
    }

    return payload;
  };

  async function apiSaveRow(row: IncentiveRow, payload: Record<string, unknown>) {
    const res = row.recordId
      ? await fetch(`/api/payroll/pms/${row.recordId}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        })
      : await fetch('/api/payroll/pms', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...payload, employeeId: row.employeeId }),
        });
    const json = await res.json();
    if (!res.ok) throw new Error(json.error ?? 'Save failed');
    return json;
  }

  const bulkApplyCompany = async () => {
    if (!access?.canApprove) return;
    if (filteredRows.length === 0) {
      toast.warning('No employees to apply.');
      return;
    }
    if (config.companyPercent > 50) {
      toast.warning('Company % cannot exceed 50.');
      return;
    }
    setLoading(true);
    try {
      await Promise.all(
        filteredRows.map((row) =>
          apiSaveRow(row, buildRowPayload(row, { companyPercent: config.companyPercent }, false))
        )
      );
      toast.success(`Company % applied to ${filteredRows.length} employee(s).`);
      await loadData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Bulk apply failed');
    } finally {
      setLoading(false);
    }
  };

  const pmsFileName = `pms-incentive-${configYearMonth.year}-${String(configYearMonth.month).padStart(2, '0')}.xlsx`;

  const pmsTemplateWorkbook = () =>
    buildPmsTemplateWorkbook(
      filteredRows.map((r) => ({
        employeeId: r.employeeId,
        employeeCode: r.employeeCode,
        employeeName: r.employeeName,
        departmentName: r.department?.name ?? null,
        managerName: r.reportingManager ? `${r.reportingManager.firstName} ${r.reportingManager.lastName}` : null,
        year: r.year,
        month: r.month,
        companyPercent: r.companyPercent,
        remarks: r.remarks,
      }))
    );

  const downloadPmsTemplate = () => {
    XLSX.writeFile(pmsTemplateWorkbook(), pmsFileName);
  };

  const handleImportFile = async () => {
    const file = chosenFile;
    if (!file) {
      toast.warning('Choose a file first.');
      return;
    }
    setImportRows([]);
    setParsingImport(true);
    try {
      const parsed = await parsePmsWorkbookRows(file, rows, access?.canApprove === true);
      if (parsed.length === 0) {
        toast.warning('No rows found in the uploaded file.');
        return;
      }
      setImportRows(parsed.map((r) => ({ ...r, status: r.error ? 'failed' : 'ready' })));
      const dups = parsed.filter((p) => p.error?.startsWith('Duplicate'));
      if (dups.length > 0) {
        setDuplicatePopup(dups.map((p) => ({ code: p.employeeCode, name: p.employeeName ?? '', reason: p.error ?? '' })));
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to read the uploaded file');
    } finally {
      setParsingImport(false);
    }
  };

  const runImport = async () => {
    setImporting(true);
    try {
      const byEmployee = new Map(rows.map((r) => [r.employeeId, r]));
      for (let i = 0; i < importRows.length; i++) {
        const r = importRows[i];
        if (r.status !== 'ready' || r.employeeId === undefined) continue;
        setImportRows((prev) => prev.map((row, idx) => (idx === i ? { ...row, status: 'applying' } : row)));
        const row = byEmployee.get(r.employeeId);
        if (!row) continue;
        const edit: RowEdit = { individualPercent: r.individualPercent, remarks: r.remarks ?? row.remarks };
        if (access?.canApprove && r.companyPercent !== undefined) edit.companyPercent = r.companyPercent;
        try {
          // Imported rows always go straight into the Process bucket.
          await apiSaveRow(row, buildRowPayload(row, edit, true));
          setImportRows((prev) => prev.map((row, idx) => (idx === i ? { ...row, status: 'applied' } : row)));
        } catch (err) {
          setImportRows((prev) => prev.map((row, idx) => (idx === i ? { ...row, status: 'failed', error: err instanceof Error ? err.message : 'Failed' } : row)));
        }
      }
      toast.success('Import complete.');
      await loadData();
    } finally {
      setImporting(false);
    }
  };

  const uploadFile = async (row: IncentiveRow, file: File) => {
    if (!row.recordId) {
      toast.warning('Save the incentive record before uploading a file.');
      return;
    }
    const form = new FormData();
    form.append('file', file);
    try {
      const res = await fetch(`/api/payroll/pms/${row.recordId}/upload`, { method: 'POST', body: form });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? 'Upload failed');
      toast.success('Supporting document uploaded.');
      await loadData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Upload failed');
    }
  };

  const selectableRows = records;

  const deleteRecord = async (row: IncentiveRow) => {
    if (!row.recordId) return;
    setBulkBusy(true);
    try {
      const res = await fetch('/api/payroll/pms', {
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
      setBulkBusy(false);
    }
  };

  // ── Add / Edit modal ───────────────────────────────────────────────────
  const openAdd = () => {
    setEditingRow(null);
    setModalEmployeeId('');
    setModalYear(configYearMonth.year);
    setModalMonth(configYearMonth.month);
    setModalForm({ individualPercent: '', individualValue: null, remarks: null });
    setModalOpen(true);
  };

  const openEdit = (row: IncentiveRow) => {
    setEditingRow(row);
    setModalEmployeeId(row.employeeId);
    setModalYear(row.year);
    setModalMonth(row.month);
    setModalForm({
      companyPercent: row.companyPercent,
      companyValue: row.companyValue,
      individualPercent: row.individualPercent,
      individualValue: row.individualValue,
      remarks: row.remarks,
    });
    setModalOpen(true);
  };

  const modalRow = filteredRows.find((r) => r.employeeId === modalEmployeeId) ?? null;
  const modalKpiScore = modalRow ? kpiMonthScores.get(modalRow.employeeId) ?? null : null;

  const saveModal = async () => {
    const row = modalRow;
    if (!row) {
      toast.warning('Select an employee.');
      return;
    }
    setModalSaving(true);
    try {
      const payload = {
        ...buildRowPayload(row, modalForm, true),
        year: modalYear,
        month: modalMonth,
        financialYear: financialYearForDate(new Date(modalYear, modalMonth - 1, 1)),
      };
      await apiSaveRow(row, payload);
      toast.success(editingRow ? 'Incentive updated.' : 'Incentive added.');
      setModalOpen(false);
      await loadData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setModalSaving(false);
    }
  };

  const pmsExportWorkbook = () =>
    buildPmsTemplateWorkbook(
      records.map((r) => ({
        employeeId: r.employeeId,
        employeeCode: r.employeeCode,
        employeeName: r.employeeName,
        departmentName: r.department?.name ?? null,
        managerName: r.reportingManager ? `${r.reportingManager.firstName} ${r.reportingManager.lastName}` : null,
        year: r.year,
        month: r.month,
        companyPercent: r.companyPercent,
        individualPercent: r.individualPercent,
        remarks: r.remarks,
      }))
    );

  const exportPmsExcel = () => {
    XLSX.writeFile(pmsExportWorkbook(), pmsFileName);
  };

  /** The same workbook the Download writes, as a Blob for the in-app preview. */
  const xlsxBlob = (wb: XLSX.WorkBook) =>
    new Blob([XLSX.write(wb, { type: 'array', bookType: 'xlsx' })], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });

  const toggleSelect = (employeeId: number) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(employeeId)) next.delete(employeeId);
      else next.add(employeeId);
      return next;
    });
  };

  const toggleSelectAll = () => {
    setSelectedIds(selectedIds.size === selectableRows.length ? new Set() : new Set(selectableRows.map((r) => r.employeeId)));
  };

  const bulkAction = async (path: 'hold' | 'send-approval') => {
    if (selectedIds.size === 0) return;
    setBulkBusy(true);
    try {
      const results = await Promise.allSettled(
        Array.from(selectedIds).map(async (employeeId) => {
          const row = rows.find((r) => r.employeeId === employeeId);
          if (!row) throw new Error('Row not found');
          // Rows with no saved record yet need one created (as draft) before
          // the status action can target it.
          let recordId = row.recordId;
          if (recordId === null) {
            const created = await apiSaveRow(row, buildRowPayload(row, {}, false));
            recordId = created.id;
          }
          const res = await fetch(`/api/payroll/pms/${recordId}/${path}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: '{}',
          });
          if (!res.ok) throw new Error((await res.json()).error ?? `${path} failed`);
        })
      );
      const failed = results.filter((r) => r.status === 'rejected');
      setSelectedIds(new Set());
      if (failed.length > 0) {
        toast.error(`${failed.length} of ${selectedIds.size} row(s) failed — ${(failed[0] as PromiseRejectedResult).reason?.message ?? 'see console'}`);
      } else {
        toast.success(path === 'send-approval' ? `${selectedIds.size} employee(s) sent to the Admin for approval.` : `${selectedIds.size} employee(s) put on Hold.`);
      }
      await loadData();
    } finally {
      setBulkBusy(false);
    }
  };

  const gridRows = useMemo<GridRow[]>(
    () => records.map((r, idx) => ({ ...r, id: r.recordId ?? r.employeeId, sno: idx + 1 })),
    [records]
  );

  const columns: Column<GridRow>[] = [
    { key: 'sno', label: 'S.No', numeric: true },
    { key: 'employeeCode', label: EMP_ID_LABEL },
    { key: 'employeeName', label: 'Employee', className: 'font-medium' },
    { key: 'department', label: 'Dept', render: (r) => r.department?.name ?? '—' },
    { key: 'designation', label: 'Designation', render: (r) => r.designation?.name ?? '—' },
    {
      key: 'manager',
      label: 'Manager',
      render: (r) => (r.reportingManager ? `${r.reportingManager.firstName} ${r.reportingManager.lastName}` : '—'),
    },
    { key: 'year', label: 'Year', numeric: true },
    { key: 'month', label: 'Month', numeric: true, render: (r) => MONTH_OPTIONS.find((m) => m.value === r.month)?.label ?? r.month },
    { key: 'companyPercent', label: 'Company %', numeric: true, render: (r) => `${r.companyPercent.toFixed(2)}%` },
    { key: 'individualPercent', label: 'Individual %', numeric: true, render: (r) => `${r.individualPercent.toFixed(2)}%` },
    {
      key: 'kpiMonthScore', label: 'KPI Score', numeric: true,
      render: (r) => { const v = kpiMonthScores.get(r.employeeId); return v != null ? `${v.toFixed(1)}%` : '—'; },
    },
    { key: 'totalPercent', label: 'PMS %', numeric: true, className: 'font-medium', render: (r) => `${r.totalPercent.toFixed(2)}%` },
    { key: 'status', label: 'Status', render: (r) => <PmsStatusBadge status={r.status} /> },
    {
      key: 'file',
      label: 'File',
      render: (row) =>
        row.supportingFileName ? (
          <span className="inline-flex items-center gap-1">
            <PreviewButton variant="icon" source={row.supportingFilePath} title={`Supporting file — ${row.employeeName}`} fileName={row.supportingFileName} />
            <a href={row.supportingFilePath ?? '#'} target="_blank" rel="noopener noreferrer" className="text-xs hover:underline" style={{ color: 'var(--primary)' }}>
              {row.supportingFileName}
            </a>
          </span>
        ) : (
          <input
            type="file"
            disabled={!canEditRow(row)}
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) uploadFile(row, file);
            }}
            className="w-28 text-xs"
          />
        ),
    },
    { key: 'remarks', label: 'Remarks', render: (r) => r.remarks ?? '' },
  ];

  if (!access) {
    return (
      <div className="space-y-4">
        <PageHeader eyebrow="Payroll" title="Performance Incentive" />
        <p style={{ color: 'var(--text-muted)' }}>Loading...</p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Payroll"
        title="Performance Incentive"
        description="Company incentive configuration plus the employee-level incentive grid for the selected period."
        actions={
          <>
            <StatusBadge tone="neutral" size="sm">
              {access.canApprove ? 'HR / Admin' : 'Reporting Manager'}
            </StatusBadge>
            <PreviewButton
              size="md"
              disabled={records.length === 0}
              source={() => Promise.resolve(xlsxBlob(pmsExportWorkbook()))}
              title="Performance Incentive — export"
              fileName={pmsFileName}
            />
            <Button
              variant="secondary"
              leftIcon={<Icon name="download" size={14} />}
              onClick={exportPmsExcel}
              disabled={records.length === 0}
            >
              Export Excel
            </Button>
          </>
        }
      />

      {/* Incentive Configuration */}
      {access.canManageConfig && (
        <SectionCard title="Incentive Configuration">
          <div className="grid grid-cols-1 items-end gap-3 sm:grid-cols-2 lg:grid-cols-7">
            <Select
              label="Year"
              value={configYearMonth.year}
              options={yearOptions}
              onChange={(v) => {
                if (v !== '') setYearMonth(Number(v), configYearMonth.month);
              }}
            />
            <Select
              label="Month"
              value={configYearMonth.month}
              options={MONTH_OPTIONS}
              onChange={(v) => {
                if (v !== '') setYearMonth(configYearMonth.year, Number(v));
              }}
            />
            <Select
              label="Department"
              value={departmentFilter}
              options={departmentOptions}
              onChange={(v) => setDepartmentFilter(v)}
              placeholder="All Departments"
            />
            <Field
              label="Company %"
              value={config.companyPercent}
              type="number"
              onChange={(v) => setConfig((c) => ({ ...c, companyPercent: Number(v) }))}
            />
            <Field label="Remarks" value={config.remarks} onChange={(v) => setConfig((c) => ({ ...c, remarks: String(v) }))} />
            <div className="flex items-end gap-2">
              <Button
                variant="primary"
                loading={savingConfig}
                onClick={() =>
                  setConfirm({
                    title: 'Save this configuration?',
                    message: `It changes the incentive rules applied to all employees for financial year ${config.financialYear}.`,
                    confirmLabel: 'Save',
                    run: saveConfig,
                  })
                }
              >
                Save
              </Button>
              <Button
                variant="success"
                loading={loading}
                onClick={() => {
                  if (filteredRows.length === 0) {
                    toast.warning('No employees to apply.');
                    return;
                  }
                  if (config.companyPercent > 50) {
                    toast.warning('Company % cannot exceed 50.');
                    return;
                  }
                  setConfirm({
                    title: 'Apply incentive configuration?',
                    message: `This applies the current configuration to all ${filteredRows.length} employee(s) for ${monthName(configYearMonth.month)} ${configYearMonth.year} (FY ${config.financialYear}).`,
                    confirmLabel: 'Apply',
                    run: bulkApplyCompany,
                  });
                }}
              >
                Apply
              </Button>
            </div>
          </div>
        </SectionCard>
      )}

      {/* Individual Incentive */}
      {error ? (
        <Alert tone="danger">{error}</Alert>
      ) : (
        <DataTable
          variant="card"
          columns={columns}
          data={gridRows}
          rowKey={(r) => r.employeeId}
          loading={loading}
          searchValue={search}
          onSearchChange={setSearch}
          emptyMessage="No records found. Use Add to create one."
          selectedKeys={selectedIds}
          onToggleRow={(row) => toggleSelect(row.employeeId)}
          onToggleAll={() => toggleSelectAll()}
          renderRowActions={(row) => (
            <span className="inline-flex items-center gap-1.5">
              <Button
                size="xs"
                variant="ghost"
                style={{ color: 'var(--primary)' }}
                disabled={bulkBusy || !canEditRow(row)}
                onClick={() => openEdit(row)}
              >
                Edit
              </Button>
              <Button
                size="xs"
                variant="ghost"
                style={{ color: 'var(--color-danger)' }}
                disabled={bulkBusy || !canEditRow(row)}
                onClick={() =>
                  setConfirm({
                    title: 'Delete incentive record?',
                    message: `Delete the incentive record for ${row.employeeName} (${row.employeeCode}) — ${monthName(row.month)} ${row.year}?`,
                    confirmLabel: 'Delete',
                    run: () => deleteRecord(row),
                  })
                }
              >
                Delete
              </Button>
            </span>
          )}
          filters={
            <>
              {access.isReportingManager && !access.canApprove && (
                <>
                  <div className="w-28">
                    <SearchableSelect
                      value={configYearMonth.year}
                      options={yearOptions}
                      onChange={(v) => {
                        if (v !== '') setYearMonth(Number(v), configYearMonth.month);
                      }}
                    />
                  </div>
                  <div className="w-36">
                    <SearchableSelect
                      value={configYearMonth.month}
                      options={MONTH_OPTIONS}
                      onChange={(v) => {
                        if (v !== '') setYearMonth(configYearMonth.year, Number(v));
                      }}
                    />
                  </div>
                </>
              )}
              <div className="w-40">
                <SearchableSelect
                  value={statusFilter}
                  options={[
                    { value: 'draft', label: 'Draft' },
                    { value: 'process', label: 'Process' },
                    { value: 'hold', label: 'Hold' },
                    { value: 'complete', label: 'Complete' },
                  ]}
                  onChange={(v) => setStatusFilter(String(v))}
                  placeholder="All Statuses"
                />
              </div>
              {recordFilters.controls}
              {(statusFilter || search || departmentFilter !== '' || recordFilters.activeCount > 0) && (
                <ResetFiltersButton count={[!!statusFilter, !!search, (departmentFilter !== '')].filter(Boolean).length + recordFilters.activeCount} onClick={() => { setStatusFilter(''); setSearch(''); setDepartmentFilter(''); recordFilters.reset(); }} />
              )}
              <div className="ml-auto flex flex-wrap items-center gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  leftIcon={<Icon name="upload" size={14} />}
                  onClick={() => { setImportOpen(true); setImportRows([]); setChosenFile(null); }}
                >
                  Import
                </Button>
                {access.canApprove && (
                  <>
                    <Button
                      size="sm"
                      variant="secondary"
                      style={{ color: 'var(--color-warning)', borderColor: 'var(--color-warning)' }}
                      disabled={bulkBusy || selectedIds.size === 0}
                      onClick={() =>
                        setConfirm({
                          title: `Put ${selectedIds.size} incentive record(s) on hold?`,
                          message: `This puts the ${selectedIds.size} selected incentive record(s) on hold.`,
                          confirmLabel: 'Put on Hold',
                          run: () => bulkAction('hold'),
                        })
                      }
                    >
                      {bulkBusy ? 'Working…' : `Hold${selectedIds.size ? ` (${selectedIds.size})` : ''}`}
                    </Button>
                    <Button
                      size="sm"
                      variant="success"
                      disabled={bulkBusy || selectedIds.size === 0}
                      onClick={() =>
                        setConfirm({
                          title: `Send ${selectedIds.size} record(s) for approval?`,
                          message: `The Admin will see the ${selectedIds.size} selected incentive record(s) under Approvals → Payroll → Performance Incentive Approval. Nothing is paid until the Admin approves.`,
                          confirmLabel: 'Send',
                          run: () => bulkAction('send-approval'),
                        })
                      }
                    >
                      {bulkBusy ? 'Working…' : `Send for approval${selectedIds.size ? ` (${selectedIds.size})` : ''}`}
                    </Button>
                    <Link href="/approvals/payroll/performance-incentive" className="inline-flex items-center px-1 text-xs font-semibold" style={{ color: 'var(--primary)' }}>
                      Go to Performance Incentive Approval →
                    </Link>
                  </>
                )}
                <Button size="sm" variant="primary" disabled={bulkBusy} onClick={openAdd}>
                  Add
                </Button>
              </div>
            </>
          }
        />
      )}

      {/* Add / Edit modal */}
      <OverlayModal
        open={modalOpen}
        title={`${editingRow ? 'Edit' : 'Add'} Performance Incentive`}
        onClose={() => setModalOpen(false)}
        size="lg"
        footer={
          <div className="flex w-full justify-end gap-2">
            <Button
              size="sm"
              onClick={() => {
                setModalForm({});
                setModalEmployeeId('');
              }}
            >
              Clear
            </Button>
            <Button size="sm" variant="primary" loading={modalSaving} onClick={saveModal}>
              Save
            </Button>
          </div>
        }
      >
        <div className="space-y-4 pb-4">
          <div>
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--text-secondary)' }}>
              Employee Details
            </h3>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <ModalField label="Employee Name">
                <SearchableSelect
                  value={modalEmployeeId}
                  disabled={editingRow !== null}
                  options={(editingRow ? filteredRows : filteredRows.filter((r) => r.recordId === null)).map((e) => ({ value: e.employeeId, label: `${e.employeeCode} — ${e.employeeName}` }))}
                  onChange={(v) => setModalEmployeeId(v === '' ? '' : Number(v))}
                  placeholder="Select Employee"
                />
                {!editingRow && filteredRows.filter((r) => r.recordId === null).length === 0 && (
                  <p className="mt-1 text-xs" style={{ color: 'var(--text-muted)' }}>
                    All employees already have a record for this period.
                  </p>
                )}
              </ModalField>
              <ModalField label={EMP_ID_LABEL}>
                <input value={modalRow?.employeeCode ?? ''} disabled className="form-control" />
              </ModalField>
              <ModalField label="Department">
                <input value={modalRow?.department?.name ?? ''} disabled className="form-control" />
              </ModalField>
              <ModalField label="Designation">
                <input value={modalRow?.designation?.name ?? ''} disabled className="form-control" />
              </ModalField>
              <ModalField label="Year">
                <SearchableSelect
                  value={modalYear}
                  options={yearOptions}
                  onChange={(v) => {
                    if (v !== '') setModalYear(Number(v));
                  }}
                />
              </ModalField>
              <ModalField label="Month">
                <SearchableSelect
                  value={modalMonth}
                  options={MONTH_OPTIONS}
                  onChange={(v) => {
                    if (v !== '') setModalMonth(Number(v));
                  }}
                />
              </ModalField>
            </div>
          </div>

          <div>
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--text-secondary)' }}>
              Incentive Details
            </h3>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {access.canApprove && (
                <ModalField label="Company %">
                  <input
                    type="number"
                    step="0.01"
                    min={0}
                    max={50}
                    value={modalForm.companyPercent ?? ''}
                    onChange={(e) => setModalForm((f) => ({ ...f, companyPercent: e.target.value === '' ? '' : Number(e.target.value) }))}
                    className="form-control"
                  />
                </ModalField>
              )}
              {(modalRow?.incentiveType ?? 'percentage') !== 'fixed' ? (
                <ModalField label="Individual %">
                  <input
                    type="number"
                    step="0.01"
                    min={0}
                    max={50}
                    value={modalForm.individualPercent ?? ''}
                    onChange={(e) => setModalForm((f) => ({ ...f, individualPercent: e.target.value === '' ? '' : Number(e.target.value) }))}
                    className="form-control"
                  />
                  {modalKpiScore != null && (
                    <span className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      KPI month score {modalKpiScore}% → suggested {Math.min(50, Math.round(modalKpiScore * 0.5 * 100) / 100).toFixed(2)}% (score × 50% share)
                      <button
                        type="button"
                        className="cursor-pointer font-semibold"
                        style={{ color: 'var(--primary)' }}
                        onClick={() => setModalForm((f) => ({ ...f, individualPercent: Math.min(50, Math.round(modalKpiScore * 0.5 * 100) / 100) }))}
                      >
                        Apply
                      </button>
                    </span>
                  )}
                </ModalField>
              ) : (
                <ModalField label="Individual Value (₹)">
                  <input
                    type="number"
                    step="0.01"
                    min={0}
                    value={modalForm.individualValue ?? ''}
                    onChange={(e) => setModalForm((f) => ({ ...f, individualValue: e.target.value === '' ? null : Number(e.target.value) }))}
                    className="form-control"
                  />
                </ModalField>
              )}
              <ModalField label="Remarks">
                <input
                  value={modalForm.remarks ?? ''}
                  onChange={(e) => setModalForm((f) => ({ ...f, remarks: e.target.value }))}
                  className="form-control"
                />
              </ModalField>
            </div>
          </div>
        </div>
      </OverlayModal>

      {/* Import Modal */}
      <OverlayModal
        open={importOpen}
        title="Import PMS Incentive"
        subtitle={`${monthName(configYearMonth.month)} ${configYearMonth.year} — ${access.canApprove ? 'all employees' : 'your team'} — fill the Individual % column in the template.`}
        onClose={() => setImportOpen(false)}
        size="xl"
        footer={
          <div className="flex w-full justify-end gap-2">
            <Button size="sm" onClick={() => setImportOpen(false)}>
              Cancel
            </Button>
            <Button
              size="sm"
              variant="primary"
              loading={importing}
              disabled={importRows.every((r) => r.status !== 'ready')}
              onClick={runImport}
            >
              Confirm
            </Button>
          </div>
        }
      >
        <div className="space-y-4 pb-4">
          <div className="flex flex-wrap items-start gap-3">
            <div className="w-full sm:w-96">
              <FilePicker
                accept=".xlsx,.xls"
                fileName={chosenFile?.name ?? null}
                hint="Filled PMS template (.xlsx, .xls)"
                onChange={(file) => {
                  setChosenFile(file);
                  setImportRows([]);
                }}
              />
            </div>
            <div className="flex items-center gap-2 pt-1">
              <Button size="sm" variant="primary" loading={parsingImport} onClick={handleImportFile}>
                Upload
              </Button>
              <PreviewButton
                disabled={filteredRows.length === 0}
                source={() => Promise.resolve(xlsxBlob(pmsTemplateWorkbook()))}
                title="PMS incentive template"
                fileName={pmsFileName}
              />
              <Button
                size="sm"
                variant="secondary"
                leftIcon={<Icon name="download" size={14} />}
                disabled={filteredRows.length === 0}
                onClick={downloadPmsTemplate}
              >
                Sample
              </Button>
            </div>
          </div>

          <div className="min-h-[240px]">
            {importRows.length === 0 ? (
              <div className="py-10 text-center text-sm" style={{ color: 'var(--text-muted)' }}>
                No records found. Choose a filled template and click Upload.
              </div>
            ) : (
              <>
                <div className="mb-2 text-sm" style={{ color: 'var(--text-secondary)' }}>
                  {importRows.length} row(s) — {importRows.filter((r) => r.status === 'ready').length} ready
                  {importRows.some((r) => r.status === 'applied') ? `, ${importRows.filter((r) => r.status === 'applied').length} imported` : ''}
                  {importRows.some((r) => r.status === 'failed') ? `, ${importRows.filter((r) => r.status === 'failed').length} failed` : ''}
                </div>
                <div className="overflow-x-auto rounded-xl border" style={{ borderColor: 'var(--border-main)' }}>
                  <table className="min-w-full text-sm">
                    <thead>
                      <tr style={{ backgroundColor: 'var(--bg-subtle)' }}>
                        <th className="px-3 py-2 text-left text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>Row</th>
                        <th className="px-3 py-2 text-left text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>Employee</th>
                        <th className="px-3 py-2 text-right text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>Company %</th>
                        <th className="px-3 py-2 text-right text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>Individual %</th>
                        <th className="px-3 py-2 text-left text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>Remarks</th>
                        <th className="px-3 py-2 text-left text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {importRows.map((r) => (
                        <tr key={r.row} style={{ borderTop: '1px solid var(--border-main)' }}>
                          <td className="px-3 py-2 tabular-nums" style={{ color: 'var(--text-primary)' }}>{r.row}</td>
                          <td className="px-3 py-2" style={{ color: 'var(--text-primary)' }}>
                            {r.employeeCode}
                            {r.employeeName ? <span className="text-xs" style={{ color: 'var(--text-muted)' }}> — {r.employeeName}</span> : null}
                          </td>
                          <td className="px-3 py-2 text-right tabular-nums" style={{ color: 'var(--text-primary)' }}>{r.companyPercent ?? '—'}</td>
                          <td className="px-3 py-2 text-right tabular-nums" style={{ color: 'var(--text-primary)' }}>{r.individualPercent ?? '—'}</td>
                          <td className="px-3 py-2" style={{ color: 'var(--text-primary)' }}>{r.remarks ?? ''}</td>
                          <td className="px-3 py-2">
                            {r.status === 'failed' ? (
                              <span className="text-xs font-medium" style={{ color: 'var(--color-danger)' }}>{r.error ?? 'Failed'}</span>
                            ) : (
                              <StatusBadge tone={r.status === 'applied' ? 'success' : r.status === 'applying' ? 'warning' : 'neutral'}>
                                {r.status === 'applied' ? 'Imported' : r.status === 'applying' ? 'Applying…' : 'ready'}
                              </StatusBadge>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        </div>
      </OverlayModal>

      {/* Duplicate entries popup — import rows skipped because the employee
          already has a record for this period (or appears twice in the file) */}
      <OverlayModal
        open={duplicatePopup !== null}
        title={`Duplicate entries skipped (${duplicatePopup?.length ?? 0})`}
        subtitle="Same employee, year and month cannot be imported twice."
        onClose={() => setDuplicatePopup(null)}
        size="md"
        layer="nested"
        footer={
          <div className="flex w-full justify-end">
            <Button size="sm" variant="primary" onClick={() => setDuplicatePopup(null)}>
              OK
            </Button>
          </div>
        }
      >
        <div className="max-h-64 overflow-y-auto pb-4">
          {(duplicatePopup ?? []).map((d, i) => (
            <div key={i} className="border-b py-2 text-sm last:border-b-0" style={{ borderColor: 'var(--border-main)' }}>
              <span className="font-medium" style={{ color: 'var(--text-primary)' }}>{d.code}</span>
              {d.name && <span style={{ color: 'var(--text-primary)' }}> — {d.name}</span>}
              <div className="text-xs" style={{ color: 'var(--text-muted)' }}>{d.reason}</div>
            </div>
          ))}
        </div>
      </OverlayModal>

      <ConfirmDialog
        isOpen={confirm !== null}
        title={confirm?.title ?? ''}
        message={confirm?.message ?? ''}
        confirmLabel={confirm?.confirmLabel}
        onConfirm={() => {
          confirm?.run();
        }}
        onClose={() => setConfirm(null)}
      />
    </div>
  );
}

function Field({
  label,
  value,
  onChange,
  disabled = false,
  type = 'text',
  help,
}: {
  label: string;
  value: string | number;
  onChange: (v: string | number) => void;
  disabled?: boolean;
  type?: 'text' | 'number' | 'date';
  help?: string;
}) {
  return (
    <div className="flex flex-col gap-1">
      <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
        {label}
      </label>
      {type === 'date' ? (
        <DateInput value={String(value)} disabled={disabled} onChange={(e) => onChange(e.target.value)} />
      ) : (
        <input
          type={type}
          value={value}
          disabled={disabled}
          onChange={(e) => onChange(type === 'number' ? (e.target.value === '' ? '' : Number(e.target.value)) : e.target.value)}
          className="form-control"
        />
      )}
      {help && <span className="text-xs" style={{ color: 'var(--text-muted)' }}>{help}</span>}
    </div>
  );
}

function Select({
  label,
  value,
  options,
  onChange,
  disabled = false,
  placeholder,
}: {
  label: string;
  value: string | number;
  options: { value: string | number; label: string }[];
  onChange: (v: string | number) => void;
  disabled?: boolean;
  placeholder?: string;
}) {
  return (
    <div className="flex flex-col gap-1">
      <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
        {label}
      </label>
      <SearchableSelect value={value} options={options} onChange={onChange} disabled={disabled} placeholder={placeholder} />
    </div>
  );
}

// Display the same bucket labels the status filter uses: a filled record
// (submitted / under_review / returned / pending_hr) reads as "process",
// rejected reads as "hold", approved/finalized as "complete".
const STATUS_BUCKET: Record<string, string> = {
  draft: 'draft',
  submitted: 'process',
  under_review: 'process',
  returned: 'process',
  pending_hr: 'process',
  pending_admin: 'process',
  rejected: 'hold',
  approved: 'complete',
  finalized: 'complete',
};

const BUCKET_TONES: Record<string, BadgeTone> = {
  draft: 'neutral',
  process: 'warning',
  hold: 'danger',
  complete: 'success',
};

function PmsStatusBadge({ status }: { status: string }) {
  const bucket = STATUS_BUCKET[status] ?? status;
  // A saved amount waits in the approver's queue — say so instead of "process".
  const label = status === 'pending_admin' ? 'awaiting approval' : bucket;
  return <StatusBadge tone={BUCKET_TONES[bucket] ?? 'neutral'}>{label}</StatusBadge>;
}

function ModalField({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
        {label}
      </label>
      {children}
    </div>
  );
}


