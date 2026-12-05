/**
 * Leave Entry — HR keys leave in for an employee (BRD §10), edits or cancels
 * any existing record, and overrides one employee's entitlement per leave
 * type. HR entries are approved immediately: balance, attendance and LOP
 * follow at once (see src/lib/leave/hrLeave.ts). The day count is computed
 * on the server from working days.
 *
 * Also hosts Bulk Upload: download a template, upload it, review a dry-run
 * validation report, then import. The dry run writes nothing, which matters
 * here because back-dated rows import as approved and move the balance
 * ledger — see the bulk-upload route for the status rule.
 */

'use client';

import { usePersistedState } from '@/hooks/usePersistedState';
import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { DataTable, FormModal, PageHeader, SectionCard, StatusBadge, StatusFilterTabs, leaveStatusTone, Alert, Button, ConfirmDialog, SearchableSelect, Tabs, Checkbox, OverlayModal, Drawer, KPICard, KPIGrid, PreviewButton, Spinner, useToast, type Column, type FieldDef } from '@/components/ui';
import { buildLeaveTemplateWorkbook, LEAVE_SHEET } from '@/lib/leave-bulk-import';
import { downloadTemplateWithDropdowns, templateBlobWithDropdowns, type DropdownRule } from '@/lib/templateDownload';
import { useStatusTabs } from '@/hooks/useStatusTabs';
import { useTableFilters, type FilterDef } from '@/hooks/useTableFilters';
import { useEmployeeDirectory, type EmployeeDirectory } from '@/hooks/useEmployeeDirectory';
import ResetFiltersButton from '@/components/ui/ResetFiltersButton';
import { leaveLabel } from '@/lib/leave/leaveNames';

interface BulkRowResult {
  row: number;
  employeeCode: string;
  employeeName: string | null;
  leaveTypeCode: string;
  fromDate: string | null;
  toDate: string | null;
  numberOfDays: number | null;
  plannedStatus: 'approved' | 'pending_manager' | null;
  status: 'ok' | 'error';
  errors: string[];
  warnings: string[];
  applicationId?: number;
}

interface BulkSummary {
  total: number;
  ok: number;
  errors: number;
  toApprove: number;
  toPending: number;
  blankRowsSkipped: number;
  imported?: number;
  failedDuringImport?: number;
}

interface BulkResponse {
  mode: 'validate' | 'import';
  summary: BulkSummary;
  rows: BulkRowResult[];
}

interface EmployeeOption {
  id: number;
  employeeCode: string;
  oldEmployeeCode: string | null;
  firstName: string;
  lastName: string;
}
interface LeaveMasterOption {
  id: number;
  code: string;
  name: string;
}
interface LeaveApplicationRow {
  id: number;
  fromDate: string;
  toDate: string;
  numberOfDays: string;
  isHalfDay: boolean;
  reason: string | null;
  status: string;
  entryMode: string | null;
  leaveMasterId: number;
  employeeId: number;
  employee: { oldEmployeeCode: string | null; firstName: string; lastName: string };
  leaveMaster: { code: string; name: string };
}
interface OverviewLeaveType {
  id: number;
  code: string;
  name: string;
}
interface OverviewRow {
  id: number; // = employeeId, the DataTable row key
  employeeId: number;
  employeeCode: string | null;
  firstName: string;
  lastName: string;
  balances: Record<number, number>;
  compOffBalance: number;
  pendingDays: number;
}
interface BalanceRow {
  id: number; // = leaveMasterId, the DataTable row key
  leaveMasterId: number;
  code: string;
  name: string;
  defaultAnnualDays: number;
  hasBalance: boolean;
  openingBalance: number;
  accrued: number;
  availed: number;
  adjusted: number;
  closingBalance: number;
  pending: number;
}
interface BalanceHistoryRow {
  id: string; // `${year}-${leaveMasterId}`, the DataTable row key
  year: number;
  leaveMasterId: number;
  code: string;
  name: string;
  openingBalance: number;
  accrued: number;
  availed: number;
  adjusted: number;
  closingBalance: number;
}
interface CalendarRow {
  id: string; // date, the DataTable row key
  date: string;
  status: string;
  kind: string | null;
  leaveApplicationId: number | null;
  leaveTypeCode: string | null;
  leaveTypeName: string | null;
}

const ymd = (iso: string) => iso.slice(0, 10);
const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DAYS_OF_WEEK = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
// 2 years back to 1 year ahead of today — covers back-dated and planned leave without an unbounded list.
const YEAR_OPTIONS = Array.from({ length: 4 }, (_, i) => new Date().getFullYear() - 2 + i);
const employeeLabel = (e: { oldEmployeeCode: string | null; firstName: string; lastName: string }) =>
  e.oldEmployeeCode ? `${e.oldEmployeeCode} — ${e.firstName} ${e.lastName}` : `${e.firstName} ${e.lastName}`;

/** Month-grid calendar for an employee's declared leave days — Leave in
 *  green, LOP in amber, half-days marked ½. Same visual language as the
 *  ESS holiday calendar grid. */
function LeaveCalendarGrid({ rows }: { rows: CalendarRow[] }) {
  const byDate = new Map(rows.map((r) => [r.date, r]));
  const firstLeave = rows[rows.length - 1]?.date; // API returns desc — last is oldest
  const [view, setView] = useState(() => {
    const d = firstLeave ? new Date(`${firstLeave}T00:00:00Z`) : new Date();
    return { y: d.getUTCFullYear(), m: d.getUTCMonth() };
  });

  const daysInMonth = new Date(Date.UTC(view.y, view.m + 1, 0)).getUTCDate();
  const firstDayOfMonth = new Date(Date.UTC(view.y, view.m, 1)).getUTCDay();
  const cells: (number | null)[] = [
    ...Array<number | null>(firstDayOfMonth).fill(null),
    ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
  ];
  while (cells.length % 7 !== 0) cells.push(null);
  const todayStr = new Date().toISOString().slice(0, 10);
  const monthCount = rows.filter((r) => r.date.startsWith(`${view.y}-${String(view.m + 1).padStart(2, '0')}`)).length;

  const navBtn = 'inline-flex h-8 w-8 items-center justify-center rounded-md border text-sm transition hover:brightness-95';
  const goPrev = () => setView((v) => (v.m === 0 ? { y: v.y - 1, m: 11 } : { ...v, m: v.m - 1 }));
  const goNext = () => setView((v) => (v.m === 11 ? { y: v.y + 1, m: 0 } : { ...v, m: v.m + 1 }));

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <button onClick={() => setView((v) => ({ ...v, y: v.y - 1 }))} className={navBtn} style={{ borderColor: 'var(--border-main)', color: 'var(--text-primary)' }} aria-label="Previous year">«</button>
          <button onClick={goPrev} className={navBtn} style={{ borderColor: 'var(--border-main)', color: 'var(--text-primary)' }} aria-label="Previous month">‹</button>
          <span className="min-w-[150px] text-center text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>{MONTH_NAMES[view.m]} {view.y}</span>
          <button onClick={goNext} className={navBtn} style={{ borderColor: 'var(--border-main)', color: 'var(--text-primary)' }} aria-label="Next month">›</button>
          <button onClick={() => setView((v) => ({ ...v, y: v.y + 1 }))} className={navBtn} style={{ borderColor: 'var(--border-main)', color: 'var(--text-primary)' }} aria-label="Next year">»</button>
        </div>
        <StatusBadge tone="accent">{monthCount} leave day{monthCount === 1 ? '' : 's'} this month · {rows.length} total</StatusBadge>
      </div>

      <div className="grid grid-cols-7 gap-1.5">
        {DAYS_OF_WEEK.map((d, i) => (
          <div key={d} className="py-1 text-center text-[11px] font-semibold uppercase tracking-wide" style={{ color: i === 0 || i === 6 ? 'var(--color-danger)' : 'var(--text-muted)' }}>{d}</div>
        ))}
        {cells.map((day, idx) => {
          if (day === null) return <div key={`e${idx}`} className="h-16 rounded-lg" style={{ backgroundColor: 'var(--bg-subtle)', opacity: 0.5 }} />;
          const dateStr = `${view.y}-${String(view.m + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
          const entry = byDate.get(dateStr);
          const isToday = dateStr === todayStr;
          const isWeekend = idx % 7 === 0 || idx % 7 === 6;
          const color = entry ? (entry.status === 'LOP' ? '#f59e0b' : '#16a34a') : null;
          return (
            <div
              key={dateStr}
              title={entry ? `${entry.leaveTypeName ?? entry.status}${entry.kind === 'HALF' ? ' (half day)' : ''}` : undefined}
              className="relative flex h-16 flex-col rounded-lg border p-1.5 text-left"
              style={{
                backgroundColor: color ? `${color}1f` : isWeekend ? 'var(--bg-subtle)' : 'var(--bg-card)',
                borderColor: isToday ? 'var(--primary)' : color ? `${color}66` : 'var(--border-main)',
                boxShadow: isToday ? '0 0 0 1px var(--primary) inset' : undefined,
              }}
            >
              <span
                className="inline-flex h-6 w-6 items-center justify-center rounded-full text-xs font-semibold tabular-nums"
                style={{
                  backgroundColor: isToday ? 'var(--primary)' : 'transparent',
                  color: isToday ? '#fff' : isWeekend && !color ? 'var(--color-danger)' : 'var(--text-primary)',
                }}
              >
                {day}
              </span>
              {entry && (
                <span className="mt-auto flex items-center gap-1 overflow-hidden rounded-md px-1.5 py-0.5 text-[11px] font-semibold leading-tight text-white" style={{ backgroundColor: color ?? undefined }}>
                  <span className="truncate">{entry.kind === 'HALF' ? '½ ' : ''}{entry.leaveTypeName ?? entry.status}</span>
                </span>
              )}
            </div>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center gap-4 text-xs" style={{ color: 'var(--text-secondary)' }}>
        <span className="inline-flex items-center gap-1.5"><span className="h-3 w-3 rounded-sm" style={{ backgroundColor: '#16a34a' }} /> Paid leave</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-3 w-3 rounded-sm" style={{ backgroundColor: '#f59e0b' }} /> LOP (unpaid)</span>
        <span className="inline-flex items-center gap-1.5"><span className="text-[11px] font-bold">½</span> Half day</span>
      </div>
    </div>
  );
}

// Two-stage chain, then the outcome; cancelled is a withdrawal, not a denial.
const LEAVE_STATUSES = ['pending_manager', 'pending_hr', 'approved', 'rejected', 'cancelled', 'revoked'];
const LEAVE_TONES = { cancelled: 'neutral' } as const;
const getApplicationStatus = (a: LeaveApplicationRow) => a.status;

/** Department / Designation / Employee Type defs for rows that carry only an employee id (empty until the directory loads). */
function orgFilterDefs<T extends { employeeId: number }>(dir: EmployeeDirectory): FilterDef<T>[] {
  if (dir.byId.size === 0) return [];
  return [
    { key: 'department', label: 'Departments', get: (r) => dir.byId.get(r.employeeId)?.department },
    { key: 'designation', label: 'Designations', get: (r) => dir.byId.get(r.employeeId)?.designation },
    { key: 'employeeType', label: 'Employee Types', get: (r) => dir.byId.get(r.employeeId)?.employeeType },
    { key: 'unit', label: 'Units', get: (r) => dir.byId.get(r.employeeId)?.unit },
  ];
}

export default function LeaveEntryPage() {
  const toast = useToast();
  const [records, setRecords] = useState<LeaveApplicationRow[]>([]);
  const statusTabs = useStatusTabs(records, getApplicationStatus, { statuses: LEAVE_STATUSES, tones: LEAVE_TONES });
  const [employees, setEmployees] = useState<EmployeeOption[]>([]);
  const [leaveMasters, setLeaveMasters] = useState<LeaveMasterOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [tab, setTab] = useState<'applications' | 'overview' | 'entitlements'>('applications');
  const [editing, setEditing] = useState<LeaveApplicationRow | null>(null);
  const [cancelling, setCancelling] = useState<LeaveApplicationRow | null>(null);

  // Convert-to-LOP
  const [splitting, setSplitting] = useState<LeaveApplicationRow | null>(null);
  const [splitDays, setSplitDays] = useState<{ date: string; status: string; days: number }[]>([]);
  const [splitSelected, setSplitSelected] = useState<Set<string>>(new Set());
  const [splitLoading, setSplitLoading] = useState(false);
  const [splitSaving, setSplitSaving] = useState(false);
  const [splitReason, setSplitReason] = useState('');

  // Entitlements
  const [entEmployeeId, setEntEmployeeId] = useState<number | ''>('');
  const [entYear, setEntYear] = useState(new Date().getFullYear());
  const [balances, setBalances] = useState<BalanceRow[]>([]);
  const [balancesLoading, setBalancesLoading] = useState(false);
  const [overriding, setOverriding] = useState<BalanceRow | null>(null);
  const [entSubTab, setEntSubTab] = useState<'entitlement' | 'applications' | 'history' | 'calendar'>('entitlement');
  const [entApps, setEntApps] = useState<LeaveApplicationRow[]>([]);
  const [entHistory, setEntHistory] = useState<BalanceHistoryRow[]>([]);
  const [entCalendar, setEntCalendar] = useState<CalendarRow[]>([]);
  const [entProfileLoading, setEntProfileLoading] = useState(false);

  // 360° employee profile (drawer)
  const [profileEmployee, setProfileEmployee] = useState<{ id: number; label: string } | null>(null);
  const [profileTab, setProfileTab] = useState<'applications' | 'balance' | 'calendar'>('applications');
  const [profileApplications, setProfileApplications] = useState<LeaveApplicationRow[]>([]);
  const [profileBalance, setProfileBalance] = useState<BalanceHistoryRow[]>([]);
  const [profileCalendar, setProfileCalendar] = useState<CalendarRow[]>([]);
  const [profileLoading, setProfileLoading] = useState(false);

  const openProfile = async (employeeId: number, label: string) => {
    setProfileEmployee({ id: employeeId, label });
    setProfileTab('applications');
    setProfileLoading(true);
    try {
      const [appsRes, balRes, calRes] = await Promise.all([
        fetch(`/api/workforce/leave/applications?employeeId=${employeeId}`),
        fetch(`/api/workforce/leave/balances/history?employeeId=${employeeId}`),
        fetch(`/api/workforce/leave/calendar?employeeId=${employeeId}`),
      ]);
      const [appsJson, balJson, calJson] = await Promise.all([appsRes.json(), balRes.json(), calRes.json()]);
      if (!appsRes.ok) throw new Error(appsJson.error ?? 'Failed to load applications');
      if (!balRes.ok) throw new Error(balJson.error ?? 'Failed to load balance history');
      if (!calRes.ok) throw new Error(calJson.error ?? 'Failed to load leave calendar');
      setProfileApplications(appsJson.data ?? []);
      setProfileBalance((balJson.data ?? []).map((r: Omit<BalanceHistoryRow, 'id'>) => ({ ...r, id: `${r.year}-${r.leaveMasterId}` })));
      setProfileCalendar((calJson.data ?? []).map((r: Omit<CalendarRow, 'id'>) => ({ ...r, id: r.date })));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load employee history');
    } finally {
      setProfileLoading(false);
    }
  };

  const profileApplicationColumns: Column<LeaveApplicationRow>[] = [
    { key: 'leaveMaster', label: 'Type', render: (r) => r.leaveMaster.name },
    { key: 'fromDate', label: 'From', render: (r) => new Date(r.fromDate).toLocaleDateString() },
    { key: 'toDate', label: 'To', render: (r) => new Date(r.toDate).toLocaleDateString() },
    { key: 'numberOfDays', label: 'Days', numeric: true, numericValue: (r) => Number(r.numberOfDays) },
    {
      key: 'status',
      label: 'Status',
      render: (r) => (
        <span className="inline-flex items-center gap-1.5">
          <StatusBadge tone={leaveStatusTone(r.status)} dot size="sm">{r.status}</StatusBadge>
          {r.entryMode && <StatusBadge tone="info" size="sm">{r.entryMode === 'HR_EDIT' ? 'Edited' : r.entryMode === 'APPR_SPLIT' ? 'Split' : 'HR'}</StatusBadge>}
        </span>
      ),
    },
  ];

  const profileBalanceColumns: Column<BalanceHistoryRow>[] = [
    { key: 'year', label: 'Year', render: (r) => r.year },
    { key: 'name', label: 'Leave Type', render: (r) => leaveLabel(r) },
    { key: 'opening', label: 'Opening', numeric: true, render: (r) => r.openingBalance },
    { key: 'accrued', label: 'Accrued', numeric: true, render: (r) => r.accrued },
    { key: 'adjusted', label: 'Adjusted', numeric: true, render: (r) => (r.adjusted > 0 ? `+${r.adjusted}` : r.adjusted) },
    { key: 'availed', label: 'Taken', numeric: true, render: (r) => r.availed },
    { key: 'closing', label: 'Balance', numeric: true, render: (r) => <strong>{r.closingBalance}</strong> },
  ];



  // All-employee overview
  const [overviewYear, setOverviewYear] = usePersistedState('ovYear', new Date().getFullYear());
  const [overviewRows, setOverviewRows] = useState<OverviewRow[]>([]);
  const [overviewLeaveTypes, setOverviewLeaveTypes] = useState<OverviewLeaveType[]>([]);
  const [overviewLoading, setOverviewLoading] = useState(false);
  const [overviewSearch, setOverviewSearch] = usePersistedState('ovSearch', '');
  const [overviewFilter, setOverviewFilter] = usePersistedState<'all' | 'pending' | 'zero' | 'compoff'>('ovFilter', 'all');

  // Bulk upload
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkFile, setBulkFile] = useState<File | null>(null);
  const [bulkBusy, setBulkBusy] = useState<'validate' | 'import' | null>(null);
  const [bulkResult, setBulkResult] = useState<BulkResponse | null>(null);
  const [bulkError, setBulkError] = useState<string | null>(null);
  const [confirmImportOpen, setConfirmImportOpen] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    fetch('/api/employees?limit=5000&view=options')
      .then((r) => r.json())
      .then((json: { data: EmployeeOption[] }) => setEmployees(json.data ?? []))
      .catch(() => {});
    fetch('/api/masters/leave-masters?limit=500')
      .then((r) => r.json())
      .then((json: { data: LeaveMasterOption[] }) => setLeaveMasters(json.data ?? []))
      .catch(() => {});
  }, []);

  // Month + Year dropdowns instead of a native <input type="month"> — pick
  // from a list rather than type/spell a date. monthFilterMonth '' = all
  // months (year is then irrelevant and the select is disabled).
  const currentYear = new Date().getFullYear();
  const [monthFilterMonth, setMonthFilterMonth] = usePersistedState('mfMonth', '');
  const [monthFilterYear, setMonthFilterYear] = usePersistedState('mfYear', String(currentYear));
  const monthFilter = monthFilterMonth ? `${monthFilterYear}-${monthFilterMonth}` : '';

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const url = monthFilter ? `/api/workforce/leave/applications?month=${monthFilter}` : '/api/workforce/leave/applications';
      const res = await fetch(url);
      if (!res.ok) throw new Error('Failed to fetch');
      const json: { data: LeaveApplicationRow[] } = await res.json();
      setRecords(json.data);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setLoading(false);
    }
  }, [toast, monthFilter]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const fields: FieldDef[] = [
    { name: 'employeeId', label: 'Employee', type: 'select', required: true, options: employees.map((e) => ({ label: e.oldEmployeeCode ? `${e.oldEmployeeCode} — ${e.firstName} ${e.lastName}` : `${e.firstName} ${e.lastName}`, value: e.id })) },
    { name: 'leaveMasterId', label: 'Leave Type', type: 'select', required: true, options: leaveMasters.map((l) => ({ label: leaveLabel(l), value: l.id })) },
    { name: 'fromDate', label: 'From Date', type: 'date', required: true },
    { name: 'toDate', label: 'To Date', type: 'date', required: true, showIf: (v) => !v.isHalfDay },
    { name: 'isHalfDay', label: 'Half Day', type: 'checkbox' },
    { name: 'reason', label: 'Reason', type: 'textarea' },
  ];

  const handleSubmit = async (values: Record<string, string | number | boolean>) => {
    const fromDate = String(values.fromDate);
    const isHalfDay = Boolean(values.isHalfDay);
    // A half day is one date; the working-day count is computed on the server.
    const toDate = isHalfDay ? fromDate : String(values.toDate);

    const res = await fetch('/api/workforce/leave/applications', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        employeeId: Number(values.employeeId),
        leaveMasterId: Number(values.leaveMasterId),
        fromDate,
        toDate,
        isHalfDay,
        reason: values.reason || null,
        autoApprove: true,
      }),
    });
    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error ?? 'Save failed');
    }
    const created = await res.json();
    if (created?.plan) {
      const skipped = created.plan.skippedDates?.length ?? 0;
      toast.success(`Leave approved for ${created.plan.count} working day(s)${skipped ? ` — ${skipped} weekly off/holiday skipped` : ''}.`);
    }
    fetchData();
  };

  const editFields: FieldDef[] = [
    { name: 'leaveMasterId', label: 'Leave Type', type: 'select', required: true, options: leaveMasters.map((l) => ({ label: leaveLabel(l), value: l.id })) },
    { name: 'status', label: 'Outcome', type: 'select', required: true, options: [{ label: 'Approved (apply to balance and attendance)', value: 'approved' }, { label: 'Cancelled (restore balance and attendance)', value: 'cancelled' }] },
    { name: 'fromDate', label: 'From Date', type: 'date', required: true, showIf: (v) => v.status !== 'cancelled' },
    { name: 'toDate', label: 'To Date', type: 'date', required: true, showIf: (v) => v.status !== 'cancelled' && !v.isHalfDay },
    { name: 'isHalfDay', label: 'Half Day', type: 'checkbox', showIf: (v) => v.status !== 'cancelled' },
    { name: 'reason', label: 'Reason', type: 'textarea' },
    { name: 'remark', label: 'Why HR is changing this', type: 'textarea', helpText: 'Kept in the audit trail.' },
  ];

  const handleEdit = async (values: Record<string, string | number | boolean>) => {
    if (!editing) return;
    const cancelledOutcome = values.status === 'cancelled';
    const isHalfDay = Boolean(values.isHalfDay);
    const body: Record<string, unknown> = {
      status: values.status,
      reason: values.reason || null,
      remark: values.remark || null,
    };
    if (!cancelledOutcome) {
      body.leaveMasterId = Number(values.leaveMasterId);
      body.fromDate = String(values.fromDate);
      body.toDate = isHalfDay ? String(values.fromDate) : String(values.toDate);
      body.isHalfDay = isHalfDay;
    }
    const res = await fetch(`/api/workforce/leave/applications/${editing.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.error ?? 'Update failed');
    toast.success(cancelledOutcome ? 'Leave cancelled — balance and attendance restored.' : `Leave updated — ${Number(json.numberOfDays)} working day(s) applied.`);
    fetchData();
  };

  const openSplit = async (row: LeaveApplicationRow) => {
    setSplitting(row);
    setSplitSelected(new Set());
    setSplitReason('');
    setSplitLoading(true);
    try {
      const res = await fetch(`/api/workforce/leave/applications/${row.id}/days`);
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? 'Failed to load leave days');
      setSplitDays(json.data ?? []);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load leave days');
      setSplitDays([]);
    } finally {
      setSplitLoading(false);
    }
  };

  const toggleSplitDate = (date: string) => {
    setSplitSelected((prev) => {
      const next = new Set(prev);
      if (next.has(date)) next.delete(date);
      else next.add(date);
      return next;
    });
  };

  const confirmSplit = async () => {
    if (!splitting || splitSelected.size === 0) return;
    setSplitSaving(true);
    try {
      const res = await fetch(`/api/workforce/leave/applications/${splitting.id}/split-to-lop`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dates: [...splitSelected], reason: splitReason || null }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? 'Convert failed');
      const movedDays = splitDays.filter((d) => splitSelected.has(d.date)).reduce((s, d) => s + d.days, 0);
      toast.success(`${movedDays} day(s) converted to LOP.`);
      setSplitting(null);
      fetchData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Convert failed');
    } finally {
      setSplitSaving(false);
    }
  };

  const confirmCancel = async () => {
    const target = cancelling;
    setCancelling(null);
    if (!target) return;
    const res = await fetch(`/api/workforce/leave/applications/${target.id}/cancel`, { method: 'POST' });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      toast.error(json.error ?? 'Cancel failed');
      return;
    }
    toast.success('Leave cancelled — balance and attendance restored.');
    fetchData();
  };

  const loadOverview = useCallback(async (year: number) => {
    setOverviewLoading(true);
    try {
      const res = await fetch(`/api/workforce/leave/balances/overview?year=${year}`);
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? 'Failed to load leave overview');
      setOverviewRows((json.data ?? []).map((r: Omit<OverviewRow, 'id'>) => ({ ...r, id: r.employeeId })));
      setOverviewLeaveTypes(json.leaveTypes ?? []);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load leave overview');
    } finally {
      setOverviewLoading(false);
    }
  }, [toast]);

  const overviewLoadedRef = useRef(false);
  const changeTab = (next: 'applications' | 'overview' | 'entitlements') => {
    setTab(next);
    if (next === 'overview' && !overviewLoadedRef.current) {
      overviewLoadedRef.current = true;
      loadOverview(overviewYear);
    }
  };

  const openEntitlementsFor = (employeeId: number) => {
    setTab('entitlements');
    setEntEmployeeId(employeeId);
    setEntYear(overviewYear);
    setEntSubTab('entitlement');
    loadBalances(employeeId, overviewYear);
    loadEntProfile(employeeId);
  };

  const overviewColumns: Column<OverviewRow>[] = [
    { key: 'employee', label: 'Employee', render: (r) => employeeLabel({ oldEmployeeCode: r.employeeCode, firstName: r.firstName, lastName: r.lastName }) },
    ...overviewLeaveTypes.map((t): Column<OverviewRow> => ({
      key: `type-${t.id}`,
      label: t.name,
      numeric: true,
      numericValue: (r) => (t.code === 'COMPOFF' ? r.compOffBalance : r.balances[t.id] ?? 0),
      render: (r) => (t.code === 'COMPOFF' ? r.compOffBalance : r.balances[t.id] ?? 0),
    })),
    { key: 'pending', label: 'Pending', numeric: true, render: (r) => r.pendingDays },
  ];

  const searchedOverviewRows = overviewSearch.trim()
    ? overviewRows.filter((r) => {
        const q = overviewSearch.trim().toLowerCase();
        return (
          `${r.firstName} ${r.lastName}`.toLowerCase().includes(q) ||
          (r.employeeCode ?? '').toLowerCase().includes(q)
        );
      })
    : overviewRows;

  const filteredOverviewRows =
    overviewFilter === 'pending'
      ? searchedOverviewRows.filter((r) => r.pendingDays > 0)
      : overviewFilter === 'zero'
        ? searchedOverviewRows.filter((r) => overviewLeaveTypes.every((t) => (r.balances[t.id] ?? 0) === 0))
        : overviewFilter === 'compoff'
          ? searchedOverviewRows.filter((r) => r.compOffBalance > 0)
          : searchedOverviewRows;

  // Dropdown filters: applications get Leave Type + org dims (the Month picker above already scopes them);
  // the overview table gets the org dims. KPI tiles keep counting the unfiltered tab data.
  const directory = useEmployeeDirectory();
  const applicationFilterDefs = useMemo<FilterDef<LeaveApplicationRow>[]>(
    () => [{ key: 'leaveType', label: 'Leave Types', get: (r) => r.leaveMaster.name }, ...orgFilterDefs<LeaveApplicationRow>(directory)],
    [directory],
  );
  const applicationFilters = useTableFilters(statusTabs.filtered, applicationFilterDefs);
  const overviewFilterDefs = useMemo(() => orgFilterDefs<OverviewRow>(directory), [directory]);
  const overviewDropdowns = useTableFilters(filteredOverviewRows, overviewFilterDefs);

  const loadBalances = useCallback(async (employeeId: number | '', year: number) => {
    if (!employeeId) {
      setBalances([]);
      return;
    }
    setBalancesLoading(true);
    try {
      const res = await fetch(`/api/workforce/leave/balances?employeeId=${employeeId}&year=${year}`);
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? 'Failed to load balances');
      setBalances(json.data ?? []);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load balances');
    } finally {
      setBalancesLoading(false);
    }
  }, [toast]);

  // 360° leave detail for the selected employee — same three endpoints the
  // overview drawer uses; fetched once per employee (not per year, since
  // applications/history/calendar span all years).
  const loadEntProfile = useCallback(async (employeeId: number | '') => {
    if (!employeeId) {
      setEntApps([]);
      setEntHistory([]);
      setEntCalendar([]);
      return;
    }
    setEntProfileLoading(true);
    try {
      const [appsRes, balRes, calRes] = await Promise.all([
        fetch(`/api/workforce/leave/applications?employeeId=${employeeId}`),
        fetch(`/api/workforce/leave/balances/history?employeeId=${employeeId}`),
        fetch(`/api/workforce/leave/calendar?employeeId=${employeeId}`),
      ]);
      const [appsJson, balJson, calJson] = await Promise.all([appsRes.json(), balRes.json(), calRes.json()]);
      if (!appsRes.ok) throw new Error(appsJson.error ?? 'Failed to load applications');
      if (!balRes.ok) throw new Error(balJson.error ?? 'Failed to load balance history');
      if (!calRes.ok) throw new Error(calJson.error ?? 'Failed to load leave calendar');
      setEntApps(appsJson.data ?? []);
      setEntHistory((balJson.data ?? []).map((r: Omit<BalanceHistoryRow, 'id'>) => ({ ...r, id: `${r.year}-${r.leaveMasterId}` })));
      setEntCalendar((calJson.data ?? []).map((r: Omit<CalendarRow, 'id'>) => ({ ...r, id: r.date })));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load employee leave details');
    } finally {
      setEntProfileLoading(false);
    }
  }, [toast]);

  const overrideFields: FieldDef[] = [
    {
      name: 'totalEntitlement',
      label: `Total entitlement for ${entYear} (days)`,
      type: 'number',
      required: true,
      min: 0,
      max: 365,
      step: '0.5',
      helpText: overriding
        ? `Policy gives ${overriding.openingBalance + overriding.accrued} (opening ${overriding.openingBalance} + accrued ${overriding.accrued}); ${overriding.availed} already taken. HR's difference is stored as an adjustment and survives the yearly credit run.`
        : undefined,
    },
    { name: 'reason', label: 'Reason', type: 'textarea', required: true, maxLength: 500 },
  ];

  const handleOverride = async (values: Record<string, string | number | boolean>) => {
    if (!overriding || !entEmployeeId) return;
    const res = await fetch('/api/workforce/leave/balances', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        employeeId: entEmployeeId,
        leaveMasterId: overriding.leaveMasterId,
        year: entYear,
        totalEntitlement: Number(values.totalEntitlement),
        reason: String(values.reason),
      }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.error ?? 'Save failed');
    toast.success(`${overriding.name} entitlement updated — balance now ${json.closingBalance}.`);
    loadBalances(entEmployeeId, entYear);
  };

  const balanceColumns: Column<BalanceRow>[] = [
    { key: 'name', label: 'Leave Type', render: (r) => leaveLabel(r) },
    { key: 'opening', label: 'Opening', numeric: true, render: (r) => r.openingBalance },
    { key: 'accrued', label: 'Accrued', numeric: true, render: (r) => r.accrued },
    { key: 'adjusted', label: 'HR Adjusted', numeric: true, render: (r) => (r.adjusted > 0 ? `+${r.adjusted}` : r.adjusted) },
    { key: 'availed', label: 'Taken', numeric: true, render: (r) => r.availed },
    { key: 'pending', label: 'Pending', numeric: true, render: (r) => r.pending },
    { key: 'closing', label: 'Balance', numeric: true, render: (r) => <strong>{r.closingBalance}</strong> },
    { key: 'policy', label: 'Default', numeric: true, render: (r) => r.defaultAnnualDays },
  ];

  const leaveTemplateWorkbook = () =>
    buildLeaveTemplateWorkbook(
      leaveMasters.map((l) => ({ id: l.id, code: l.code, name: l.name })),
      employees.map((e) => ({ id: e.id, employeeCode: e.employeeCode, oldEmployeeCode: e.oldEmployeeCode, firstName: e.firstName, lastName: e.lastName }))
    );

  // Drop-downs (2026-11-20): Employee Code and Leave Type Code pick from the
  // masters loaded on this page; Half Day is Yes / No.
  const leaveTemplateDropdowns = (): DropdownRule[] => [
    { sheet: LEAVE_SHEET, header: 'Employee Code', values: employees.map((e) => e.oldEmployeeCode ?? '').filter(Boolean) },
    { sheet: LEAVE_SHEET, header: 'Leave Type Code', values: leaveMasters.map((l) => l.code) },
    { sheet: LEAVE_SHEET, header: 'Half Day (Yes/No)', values: ['Yes', 'No'] },
  ];

  const downloadTemplate = () =>
    void downloadTemplateWithDropdowns(leaveTemplateWorkbook(), 'leave-bulk-upload-template.xlsx', leaveTemplateDropdowns());

  /** The same workbook as a Blob, for the in-app Preview. */
  const leaveTemplateBlob = async () =>
    templateBlobWithDropdowns(leaveTemplateWorkbook(), leaveTemplateDropdowns(), { fileName: 'leave-bulk-upload-template' });

  const resetBulk = () => {
    setBulkFile(null);
    setBulkResult(null);
    setBulkError(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const runBulk = async (mode: 'validate' | 'import') => {
    if (!bulkFile) return;
    if (mode === 'import') setConfirmImportOpen(false);
    setBulkBusy(mode);
    setBulkError(null);
    try {
      const body = new FormData();
      body.append('file', bulkFile);
      body.append('mode', mode);
      const res = await fetch('/api/workforce/leave/bulk-upload', { method: 'POST', body });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? 'Upload failed');
      setBulkResult(json as BulkResponse);
      if (mode === 'import') {
        const s = (json as BulkResponse).summary;
        toast.success(`Imported ${s.imported ?? 0} of ${s.total} row(s)`);
        fetchData();
      }
    } catch (err) {
      setBulkError(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setBulkBusy(null);
    }
  };

  // Only offer Import once a dry run has actually passed something — the
  // button should never be the first thing that touches the database.
  const canImport =
    bulkResult?.mode === 'validate' && bulkResult.summary.ok > 0 && bulkBusy === null;

  // KPI summaries — one block per tab, computed from whatever that tab
  // already has loaded (respects the Month filter on Leave Records, the
  // search filter on Overview).
  const recordStats = {
    total: records.length,
    approved: records.filter((r) => r.status === 'approved').length,
    pending: records.filter((r) => r.status === 'pending_manager' || r.status === 'pending_hr').length,
    closedOut: records.filter((r) => r.status === 'rejected' || r.status === 'cancelled').length,
  };

  const overviewStats = {
    employees: searchedOverviewRows.length,
    pendingDays: searchedOverviewRows.reduce((sum, r) => sum + r.pendingDays, 0),
    zeroBalance: searchedOverviewRows.filter((r) => overviewLeaveTypes.every((t) => (r.balances[t.id] ?? 0) === 0)).length,
    compOffAvailable: searchedOverviewRows.reduce((sum, r) => sum + r.compOffBalance, 0),
  };

  const entitlementStats = {
    totalEntitlement: balances.reduce((sum, b) => sum + b.openingBalance + b.accrued + b.adjusted, 0),
    taken: balances.reduce((sum, b) => sum + b.availed, 0),
    pending: balances.reduce((sum, b) => sum + b.pending, 0),
    balance: balances.reduce((sum, b) => sum + b.closingBalance, 0),
  };

  const columns: Column<LeaveApplicationRow>[] = [
    {
      key: 'employee',
      label: 'Employee',
      render: (r) => (
        <button
          type="button"
          className="underline-offset-2 hover:underline"
          style={{ color: 'var(--primary)' }}
          onClick={(e) => { e.stopPropagation(); openProfile(r.employeeId, employeeLabel(r.employee)); }}
        >
          {employeeLabel(r.employee)}
        </button>
      ),
    },
    { key: 'leaveMaster', label: 'Leave Type', render: (r) => r.leaveMaster.name },
    { key: 'fromDate', label: 'From', render: (r) => new Date(r.fromDate).toLocaleDateString() },
    { key: 'toDate', label: 'To', render: (r) => new Date(r.toDate).toLocaleDateString() },
    { key: 'numberOfDays', label: 'Days', numeric: true, numericValue: (r) => Number(r.numberOfDays) },
    {
      key: 'status',
      label: 'Status',
      render: (r) => (
        <span className="inline-flex items-center gap-1.5">
          <StatusBadge tone={leaveStatusTone(r.status)} dot>{r.status}</StatusBadge>
          {r.entryMode && <StatusBadge tone="info" size="sm">{r.entryMode === 'HR_EDIT' ? 'Edited by HR' : r.entryMode === 'APPR_SPLIT' ? 'Split by approver' : 'Entered by HR'}</StatusBadge>}
        </span>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Leave"
        title="Leave Entry"
        actions={
          <>
            <Button variant="secondary" onClick={() => setBulkOpen((v) => !v)}>
              {bulkOpen ? 'Hide Bulk Upload' : 'Bulk Upload'}
            </Button>
            <Button variant="primary" onClick={() => setModalOpen(true)}>
              + Apply for Leave
            </Button>
          </>
        }
      />

      <Tabs
        tabs={[
          { key: 'applications', label: 'Leave Records' },
          { key: 'overview', label: 'All Employees Overview' },
          { key: 'entitlements', label: 'Employee Entitlements' },
        ]}
        active={tab}
        onChange={changeTab}
      />

      {tab === 'applications' && bulkOpen && (
        <SectionCard
          title="Bulk Upload"
          description="Leave starting before this month is imported as approved — it deducts the balance and marks those days as Leave in attendance. Leave from this month onward is imported as pending and goes through Manager then HR approval. Validate first; nothing is written until you import."
        >
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <PreviewButton size="md" source={leaveTemplateBlob} title="Leave bulk upload template" fileName="leave-bulk-upload-template.xlsx" />
              <Button variant="secondary" onClick={downloadTemplate}>Download Template</Button>
              <input
                ref={fileInputRef}
                type="file"
                accept=".xlsx,.xls,.csv"
                onChange={(e) => { setBulkFile(e.target.files?.[0] ?? null); setBulkResult(null); setBulkError(null); }}
                className="text-sm"
                style={{ color: 'var(--text-primary)' }}
              />
              <Button variant="primary" disabled={!bulkFile || bulkBusy !== null} loading={bulkBusy === 'validate'} onClick={() => runBulk('validate')}>
                {bulkBusy === 'validate' ? 'Validating…' : 'Validate'}
              </Button>
              <Button variant="success" disabled={!canImport} loading={bulkBusy === 'import'} onClick={() => setConfirmImportOpen(true)}>
                {bulkBusy === 'import' ? 'Importing…' : `Import${bulkResult?.mode === 'validate' ? ` ${bulkResult.summary.ok}` : ''}`}
              </Button>
              {(bulkFile || bulkResult) && (
                <Button variant="secondary" onClick={resetBulk}>Clear</Button>
              )}
            </div>

            {bulkError && <Alert tone="danger">{bulkError}</Alert>}

            {bulkResult && (
              <div className="space-y-3">
                <div className="flex flex-wrap gap-4 text-sm" style={{ color: 'var(--text-primary)' }}>
                  <span>Rows: <strong>{bulkResult.summary.total}</strong></span>
                  <span style={{ color: 'var(--color-success)' }}>Ready: <strong>{bulkResult.summary.ok}</strong></span>
                  <span style={{ color: 'var(--color-danger)' }}>Errors: <strong>{bulkResult.summary.errors}</strong></span>
                  <span>Will approve: <strong>{bulkResult.summary.toApprove}</strong></span>
                  <span>Will stay pending: <strong>{bulkResult.summary.toPending}</strong></span>
                  {bulkResult.summary.imported !== undefined && (
                    <span style={{ color: 'var(--color-success)' }}>Imported: <strong>{bulkResult.summary.imported}</strong></span>
                  )}
                </div>

                <div className="overflow-x-auto rounded-lg border" style={{ borderColor: 'var(--border-main)' }}>
                  <table className="w-full text-xs">
                    <thead>
                      <tr style={{ backgroundColor: 'var(--bg-subtle)' }}>
                        {['Row', 'Employee', 'Type', 'From', 'To', 'Days', 'Will be', 'Status', 'Details'].map((h) => (
                          <th key={h} className="px-2 py-1.5 text-left font-semibold" style={{ color: 'var(--text-secondary)' }}>{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {/* Errors first — the whole point of the review step is fixing them. */}
                      {[...bulkResult.rows].sort((a, b) => (a.status === b.status ? a.row - b.row : a.status === 'error' ? -1 : 1)).map((r, i) => {
                        const rowBg = i % 2 === 1 ? 'var(--bg-subtle)' : 'transparent';
                        return (
                        <tr key={r.row} style={{ borderTop: '1px solid var(--border-main)', backgroundColor: rowBg }}>
                          <td className="px-2 py-1.5" style={{ color: 'var(--text-secondary)' }}>{r.row}</td>
                          <td className="px-2 py-1.5" style={{ color: 'var(--text-primary)' }}>{r.employeeCode}{r.employeeName ? ` — ${r.employeeName}` : ''}</td>
                          <td className="px-2 py-1.5" style={{ color: 'var(--text-primary)' }}>{r.leaveTypeCode}</td>
                          <td className="px-2 py-1.5" style={{ color: 'var(--text-primary)' }}>{r.fromDate ?? '—'}</td>
                          <td className="px-2 py-1.5" style={{ color: 'var(--text-primary)' }}>{r.toDate ?? '—'}</td>
                          <td className="px-2 py-1.5 text-right tabular-nums" style={{ color: r.numberOfDays ? 'var(--text-primary)' : 'var(--text-secondary)' }}>{r.numberOfDays ?? '—'}</td>
                          <td className="px-2 py-1.5" style={{ color: 'var(--text-secondary)' }}>
                            {r.plannedStatus === 'approved' ? 'Approved' : r.plannedStatus === 'pending_manager' ? 'Pending' : '—'}
                          </td>
                          <td className="px-2 py-1.5">
                            <StatusBadge tone={r.status === 'ok' ? 'success' : 'danger'} size="sm">
                              {r.status === 'ok' ? (r.applicationId ? 'imported' : 'ready') : 'error'}
                            </StatusBadge>
                          </td>
                          <td className="px-2 py-1.5" style={{ color: r.errors.length ? 'var(--color-danger)' : 'var(--color-warning)' }}>
                            {[...r.errors, ...r.warnings].join('; ') || ''}
                          </td>
                        </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        </SectionCard>
      )}

      {tab === 'applications' && (
        <>
          <KPIGrid columns={4}>
            <KPICard label="Total Applications" value={recordStats.total} tone="info" suffix={monthFilter ? 'this month' : undefined} />
            <KPICard label="Approved" value={recordStats.approved} tone="success" />
            <KPICard label="Pending" value={recordStats.pending} tone="warning" />
            <KPICard label="Rejected / Cancelled" value={recordStats.closedOut} tone="danger" />
          </KPIGrid>
          <SectionCard title="Leave Applications" count={loading ? undefined : records.length} flush>
          <div className="px-4 pt-3">
            <StatusFilterTabs tabs={statusTabs} />
          </div>
          <DataTable
            variant="card"
            columns={columns}
            data={applicationFilters.filtered}
            loading={loading}
            zebra
            emptyMessage={applicationFilters.activeCount > 0 ? 'No leave applications match these filters.' : statusTabs.value ? `No ${statusTabs.value.replace(/_/g, ' ')} leave applications${monthFilter ? ' for this month' : ''}.` : monthFilter ? 'No leave applications for this month.' : 'No leave applications yet.'}
            filters={
              <>
              <div className="flex items-center gap-2">
                <label className="text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>Month</label>
                <select
                  value={monthFilterMonth}
                  onChange={(e) => setMonthFilterMonth(e.target.value)}
                  className="rounded-lg border px-3 py-1.5 text-sm"
                  style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }}
                >
                  <option value="">All months</option>
                  {MONTH_NAMES.map((name, i) => (
                    <option key={name} value={String(i + 1).padStart(2, '0')}>{name}</option>
                  ))}
                </select>
                <select
                  value={monthFilterYear}
                  onChange={(e) => setMonthFilterYear(e.target.value)}
                  disabled={!monthFilterMonth}
                  className="rounded-lg border px-3 py-1.5 text-sm disabled:opacity-50"
                  style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }}
                >
                  {YEAR_OPTIONS.map((y) => (
                    <option key={y} value={y}>{y}</option>
                  ))}
                </select>
                {monthFilter && (
                  <ResetFiltersButton count={1} onClick={() => setMonthFilterMonth('')} />
                )}
              </div>
              {applicationFilters.controls}
              </>
            }
            onEdit={(r) => {
              // A revoke is final — the Admin withdrew the approval; record a new leave instead.
              if (r.status === 'revoked') {
                toast.error('This leave was revoked by the Admin and cannot be edited. Record a new leave instead.');
                return;
              }
              setEditing(r);
            }}
            renderRowActions={(r) => (
              <>
                {r.status === 'approved' && !['LOP', 'COMPOFF'].includes(r.leaveMaster.code) && (
                  <Button variant="ghost" size="xs" onClick={() => openSplit(r)}>→ LOP</Button>
                )}
                {['pending_manager', 'pending_hr', 'approved'].includes(r.status) && (
                  <Button variant="ghost" size="xs" onClick={() => setCancelling(r)}>Cancel</Button>
                )}
              </>
            )}
          />
          </SectionCard>
        </>
      )}

      {tab === 'overview' && (
        <>
          <KPIGrid columns={4}>
            {(
              [
                { key: 'all' as const, card: <KPICard label="Employees" value={overviewStats.employees} tone="info" suffix={`for ${overviewYear}`} /> },
                { key: 'pending' as const, card: <KPICard label="Pending Days" value={overviewStats.pendingDays} tone="warning" /> },
                { key: 'zero' as const, card: <KPICard label="No Entitlement Set" value={overviewStats.zeroBalance} tone="danger" subtitle="zero balance across every type" /> },
                { key: 'compoff' as const, card: <KPICard label="Comp-off Available" value={overviewStats.compOffAvailable} tone="success" /> },
              ]
            ).map(({ key, card }) => (
              <button
                key={key}
                type="button"
                onClick={() => setOverviewFilter((f) => (f === key ? 'all' : key))}
                className="w-full rounded-[20px] text-left transition-shadow focus:outline-none"
                style={{ boxShadow: overviewFilter === key && key !== 'all' ? '0 0 0 2px var(--primary)' : undefined }}
                title={key === 'all' ? 'Show all employees' : 'Click to filter the table — click again to clear'}
              >
                {card}
              </button>
            ))}
          </KPIGrid>
          <SectionCard
          title="All Employees — Leave Overview"
          description="Every active employee's current leave balance by type, comp-off balance, and days still pending approval, for one year. Click an employee to open their Entitlements."
          count={overviewLoading ? undefined : overviewDropdowns.filtered.length}
          flush
        >
          <DataTable
            variant="card"
            columns={overviewColumns}
            data={overviewDropdowns.filtered}
            loading={overviewLoading}
            zebra
            searchValue={overviewSearch}
            onSearchChange={setOverviewSearch}
            searchPlaceholder="Search employee..."
            filters={
              <>
              <div className="flex items-center gap-2">
                <label className="text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>Year</label>
                <input
                  type="number" step="any"
                  value={overviewYear}
                  min={2000}
                  max={2100}
                  onChange={(e) => {
                    const y = Number(e.target.value) || new Date().getFullYear();
                    setOverviewYear(y);
                    if (y >= 2000 && y <= 2100) loadOverview(y);
                  }}
                  className="w-24 rounded-lg border px-3 py-1.5 text-sm"
                  style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }}
                />
              </div>
              {overviewDropdowns.controls}
              </>
            }
            onRowClick={(r) => openEntitlementsFor(r.employeeId)}
            renderRowActions={(r) => (
              <div className="flex items-center gap-1">
                <Button
                  variant="ghost"
                  size="xs"
                  title="View leave details"
                  onClick={(e) => { e.stopPropagation(); openProfile(r.employeeId, employeeLabel({ oldEmployeeCode: r.employeeCode, firstName: r.firstName, lastName: r.lastName })); }}
                >
                  <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8Z" />
                    <circle cx="12" cy="12" r="3" />
                  </svg>
                </Button>
                <Button
                  variant="ghost"
                  size="xs"
                  title="Edit entitlements"
                  onClick={(e) => { e.stopPropagation(); openEntitlementsFor(r.employeeId); }}
                >
                  <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z" />
                  </svg>
                </Button>
              </div>
            )}
            emptyMessage="No active employees found."
          />
          </SectionCard>
        </>
      )}

      {tab === 'entitlements' && (
        <SectionCard
          title="Employee Entitlements"
          description="The leave master sets the default for everyone. Pick an employee to give them more or fewer days for a leave type this year. Changes apply to their balance immediately and are recorded with your reason."
        >
          <div className="space-y-4">
            <div className="flex flex-wrap items-end gap-3">
              <div className="w-full max-w-sm">
                <label className="mb-1 block text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>Employee</label>
                <SearchableSelect
                  value={entEmployeeId}
                  options={employees.map((e) => ({ label: employeeLabel(e), value: e.id }))}
                  onChange={(v) => {
                    const id = v === '' ? '' : Number(v);
                    setEntEmployeeId(id);
                    loadBalances(id, entYear);
                    loadEntProfile(id);
                  }}
                  placeholder="Select employee"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>Year</label>
                <input
                  type="number" step="any"
                  value={entYear}
                  min={2000}
                  max={2100}
                  onChange={(e) => {
                    const y = Number(e.target.value) || new Date().getFullYear();
                    setEntYear(y);
                    if (y >= 2000 && y <= 2100) loadBalances(entEmployeeId, y);
                  }}
                  className="w-24 rounded-lg border px-3 py-2 text-sm"
                  style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }}
                />
              </div>
            </div>
            {entEmployeeId ? (
              <>
                <KPIGrid columns={4}>
                  <KPICard label="Total Entitlement" value={entitlementStats.totalEntitlement} tone="info" suffix={String(entYear)} />
                  <KPICard label="Taken" value={entitlementStats.taken} tone="warning" />
                  <KPICard label="Pending" value={entitlementStats.pending} tone="accent" />
                  <KPICard label="Balance" value={entitlementStats.balance} tone="success" />
                </KPIGrid>
                <Tabs
                  tabs={[
                    { key: 'entitlement', label: `${entYear} Entitlement`, count: balances.length },
                    { key: 'applications', label: 'Applications', count: entApps.length },
                    { key: 'history', label: 'Balance History', count: entHistory.length },
                    { key: 'calendar', label: 'Leave Calendar', count: entCalendar.length },
                  ]}
                  active={entSubTab}
                  onChange={setEntSubTab}
                />
                {entSubTab === 'entitlement' && (
                  <DataTable
                    variant="card"
                    columns={balanceColumns}
                    data={balances}
                    loading={balancesLoading}
                    zebra
                    emptyMessage="No overridable leave types are configured."
                    onEdit={(r) => setOverriding(r)}
                  />
                )}
                {entSubTab === 'applications' && (
                  <DataTable
                    variant="card"
                    columns={profileApplicationColumns}
                    data={entApps}
                    loading={entProfileLoading}
                    zebra
                    emptyMessage="No leave applications, any year."
                  />
                )}
                {entSubTab === 'history' && (
                  <DataTable
                    variant="card"
                    columns={profileBalanceColumns}
                    data={entHistory}
                    loading={entProfileLoading}
                    zebra
                    emptyMessage="No balance history — no entitlement has been set for any year."
                  />
                )}
                {entSubTab === 'calendar' && (
                  entProfileLoading ? (
                    <div className="flex justify-center py-10"><Spinner /></div>
                  ) : entCalendar.length === 0 ? (
                    <Alert tone="info">No leave days recorded in attendance yet — approved leave appears here once it marks attendance.</Alert>
                  ) : (
                    <LeaveCalendarGrid rows={entCalendar} />
                  )
                )}
              </>
            ) : (
              <Alert tone="info">Select an employee to see and change their leave entitlement.</Alert>
            )}
          </div>
        </SectionCard>
      )}

      <FormModal
        title="Apply for Leave"
        fields={fields}
        initialValues={{ isHalfDay: false }}
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        onSubmit={handleSubmit}
        submitLabel="Apply & Approve"
      />

      <FormModal
        key={editing?.id ?? 'edit'}
        title={editing ? `Edit Leave — ${employeeLabel(editing.employee)}` : 'Edit Leave'}
        fields={editFields}
        initialValues={editing ? {
          leaveMasterId: editing.leaveMasterId,
          status: editing.status === 'cancelled' || editing.status === 'rejected' ? 'cancelled' : 'approved',
          fromDate: ymd(editing.fromDate),
          toDate: ymd(editing.toDate),
          isHalfDay: editing.isHalfDay,
          reason: editing.reason ?? '',
          remark: '',
        } : undefined}
        isOpen={editing !== null}
        onClose={() => setEditing(null)}
        onSubmit={handleEdit}
        submitLabel="Save Changes"
      />

      <FormModal
        key={overriding ? `ov-${overriding.leaveMasterId}-${entYear}` : 'ov'}
        title={overriding ? `Entitlement — ${overriding.name}` : 'Entitlement'}
        fields={overrideFields}
        initialValues={overriding ? {
          totalEntitlement: overriding.openingBalance + overriding.accrued + overriding.adjusted,
          reason: '',
        } : undefined}
        isOpen={overriding !== null}
        onClose={() => setOverriding(null)}
        onSubmit={handleOverride}
        submitLabel="Save Entitlement"
      />

      <ConfirmDialog
        title="Cancel Leave"
        message={cancelling ? `Cancel ${cancelling.leaveMaster.name} for ${employeeLabel(cancelling.employee)} (${ymd(cancelling.fromDate)} to ${ymd(cancelling.toDate)})? ${cancelling.status === 'approved' ? 'The balance is refunded and the days go back to their attendance status.' : ''}` : ''}
        isOpen={cancelling !== null}
        onConfirm={confirmCancel}
        onClose={() => setCancelling(null)}
        confirmLabel="Cancel Leave"
        cancelLabel="Keep"
      />

      <OverlayModal
        open={splitting !== null}
        title={splitting ? `Convert to LOP — ${employeeLabel(splitting.employee)}` : 'Convert to LOP'}
        subtitle={splitting ? `${splitting.leaveMaster.name}, ${ymd(splitting.fromDate)} to ${ymd(splitting.toDate)}` : undefined}
        onClose={() => setSplitting(null)}
        size="md"
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setSplitting(null)}>Cancel</Button>
            <Button variant="primary" disabled={splitSelected.size === 0} loading={splitSaving} onClick={confirmSplit}>
              Convert {splitSelected.size > 0 ? `${splitSelected.size} day(s)` : ''} to LOP
            </Button>
          </div>
        }
      >
        <div className="space-y-4">
          <Alert tone="info">Pick the days to move to LOP. The balance debited for them is refunded on {splitting?.leaveMaster.name}; the rest of the leave is unaffected.</Alert>
          {splitLoading ? (
            <div className="py-6 text-center text-sm" style={{ color: 'var(--text-secondary)' }}>Loading…</div>
          ) : splitDays.length === 0 ? (
            <Alert tone="warning">No attendance days are linked to this leave — nothing to convert.</Alert>
          ) : (
            <div className="space-y-1.5">
              {splitDays.map((d) => (
                <label key={d.date} className="flex items-center justify-between gap-3 rounded-lg border px-3 py-2" style={{ borderColor: 'var(--border-main)' }}>
                  <Checkbox checked={splitSelected.has(d.date)} onChange={() => toggleSplitDate(d.date)} label={new Date(d.date).toLocaleDateString(undefined, { weekday: 'short', day: '2-digit', month: 'short' })} />
                  <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>{d.days === 0.5 ? 'Half day' : 'Full day'}</span>
                </label>
              ))}
            </div>
          )}
          <div>
            <label className="mb-1 block text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>Reason (kept in the audit trail)</label>
            <textarea
              value={splitReason}
              onChange={(e) => setSplitReason(e.target.value)}
              rows={2}
              className="w-full rounded-lg border px-3 py-2 text-sm"
              style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }}
            />
          </div>
        </div>
      </OverlayModal>

      <Drawer
        open={profileEmployee !== null}
        title={profileEmployee?.label ?? 'Employee'}
        subtitle="360° leave history — every application, balance by year, and attendance-linked leave days."
        onClose={() => setProfileEmployee(null)}
        width="lg"
        footer={
          profileEmployee ? (
            <Button
              variant="secondary"
              onClick={() => {
                const id = profileEmployee.id;
                setProfileEmployee(null);
                openEntitlementsFor(id);
              }}
            >
              Edit Entitlements →
            </Button>
          ) : undefined
        }
      >
        <div className="space-y-4">
          <Tabs
            tabs={[
              { key: 'applications', label: 'Applications', count: profileApplications.length },
              { key: 'balance', label: 'Balance History', count: profileBalance.length },
              { key: 'calendar', label: 'Leave Calendar', count: profileCalendar.length },
            ]}
            active={profileTab}
            onChange={setProfileTab}
          />
          {profileTab === 'applications' && (
            <DataTable
              variant="card"
              columns={profileApplicationColumns}
              data={profileApplications}
              loading={profileLoading}
              zebra
              emptyMessage="No leave applications, any year."
            />
          )}
          {profileTab === 'balance' && (
            <DataTable
              variant="card"
              columns={profileBalanceColumns}
              data={profileBalance}
              loading={profileLoading}
              zebra
              emptyMessage="No balance history — no entitlement has been set for any year."
            />
          )}
          {profileTab === 'calendar' && (
            profileLoading ? (
              <div className="flex justify-center py-10"><Spinner /></div>
            ) : profileCalendar.length === 0 ? (
              <Alert tone="info">No leave days recorded in attendance yet.</Alert>
            ) : (
              <LeaveCalendarGrid rows={profileCalendar} />
            )
          )}
        </div>
      </Drawer>

      <ConfirmDialog
        title="Import Leave Applications"
        message={
          bulkResult?.mode === 'validate'
            ? `Import ${bulkResult.summary.ok} row(s) from "${bulkFile?.name ?? 'this file'}"? ${bulkResult.summary.toApprove} will be recorded as approved (deducting balance immediately); ${bulkResult.summary.toPending} will go to Manager/HR approval. This can't be bulk-undone.`
            : ''
        }
        isOpen={confirmImportOpen}
        onConfirm={() => runBulk('import')}
        onClose={() => setConfirmImportOpen(false)}
        confirmLabel="Import"
      />
    </div>
  );
}
