/**
 * Daily Attendance — mark/correct one employee's attendance for one date.
 * Pattern A-ish: DataTable + FormModal, but the "list" is scoped to a
 * selected date rather than paginated across all records.
 */

'use client';

import { useState, useEffect, useCallback, useMemo, useRef, type ReactNode } from 'react';
import Link from 'next/link';
import { CircleCheck, CircleHelp, ExternalLink } from 'lucide-react';
import { DataTable, FormModal, ModuleKpiRow, OverlayModal, StatusBadge, useToast, attendanceStatusTone, leaveStatusTone, type Column, type FieldDef } from '@/components/ui';
import MasterGroupTabs from '@/components/masters/MasterGroupTabs';

/** Left edge of the Late/Early/OT/LOM cluster — separates it from the In/Out/Work cluster with a subtle rule. */
const CLUSTER_DIVIDER = 'border-l border-[var(--border)]';

interface EmployeeOption {
  id: number;
  employeeCode: string;
  firstName: string;
  lastName: string;
}

interface ShiftMasterOption {
  id: number;
  code: string;
  name: string;
  startTime: string;
  endTime: string;
  graceMinutes: number;
}

interface AttendanceRow {
  id: number;
  employeeId: number;
  date: string;
  status: string;
  inTime: string | null;
  outTime: string | null;
  workingMinutes: number;
  lateMinutes: number;
  earlyOutMinutes: number;
  otMinutesCalculated: number;
  lomMinutes: number;
  otPayableMinutes: number;
  remarks: string | null;
  verifiedAt: string | null;
  verifiedByUserId: number | null;
  employee: { id: number; employeeCode: string; firstName: string; lastName: string };
  shiftMaster: { id: number; code: string; name: string; startTime: string; endTime: string; graceMinutes: number } | null;
}

/**
 * Statuses ambiguous enough to be worth a "why" lookup — Present/OnDuty/
 * WeeklyOff/Holiday are self-explanatory from the status cell alone.
 */
const NEEDS_WHY = new Set(['Absent', 'LOP', 'HalfDay', 'MissingPunch', 'Leave', 'Permission']);

interface WhyMispunch {
  id: number;
  requestedInTime: string | null;
  requestedOutTime: string | null;
  reason: string;
}

interface WhyPermission {
  id: number;
  fromTime: string;
  toTime: string;
  hours: number;
  reason: string | null;
}

interface WhyLeave {
  id: number;
  fromDate: string;
  toDate: string;
  numberOfDays: number;
  status: string;
  reason: string | null;
  leaveMaster: { name: string } | null;
}

interface WhyResult {
  /** Only 'pending_hr' is visible to an HR/admin viewer looking up someone else's record — see fetchWhy. */
  mispunchPendingHr: WhyMispunch | null;
  mispunchError: string | null;
  permissionPendingHr: WhyPermission | null;
  permissionError: string | null;
  leaves: WhyLeave[];
  leaveError: string | null;
}

const STATUS_OPTIONS = [
  'Present',
  'Absent',
  'HalfDay',
  'WeeklyOff',
  'Holiday',
  'Leave',
  'Permission',
  'OnDuty',
  'MissingPunch',
  'LOP',
].map((s) => ({ label: s, value: s }));

function todayIso() {
  return new Date().toISOString().slice(0, 10);
}

/**
 * inTime/outTime are stored via setUTCHours as a neutral wall-clock value
 * ("09:10" means 9:10am at the workplace, not a true UTC instant) — every
 * write path (biometric conversion, manual correction) uses this same
 * convention. Must read back with getUTCHours/getUTCMinutes, never
 * toLocaleTimeString/getHours, which would re-project through the viewer's
 * browser timezone and show the wrong clock time entirely.
 */
function formatWallClockTime(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  const hour = d.getUTCHours();
  const minute = d.getUTCMinutes();
  const period = hour >= 12 ? 'PM' : 'AM';
  const hour12 = hour % 12 === 0 ? 12 : hour % 12;
  return `${hour12}:${String(minute).padStart(2, '0')} ${period}`;
}

/** A plain YYYY-MM-DD calendar date, not a UTC instant — format with timeZone: 'UTC' so it never shifts by a day for a viewer on a negative UTC offset. */
function isoDateLabel(iso: string): string {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
}

function WhySection({ title, error, empty, children }: { title: string; error: string | null; empty: string; children: ReactNode }) {
  return (
    <div>
      <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--foreground-muted)' }}>
        {title}
      </h3>
      {error ? (
        <p className="text-sm italic" style={{ color: 'var(--foreground-muted)' }}>{error}</p>
      ) : children ?? (
        <p className="text-sm" style={{ color: 'var(--foreground-muted)' }}>{empty}</p>
      )}
    </div>
  );
}

export default function DailyAttendancePage() {
  const toast = useToast();
  const [date, setDate] = useState(todayIso());

  // ?date=YYYY-MM-DD deep-links a specific day (the Attendance Overview page
  // links here per row). Read once on mount, client-side only.
  useEffect(() => {
    const q = new URLSearchParams(window.location.search).get('date');
    if (q && /^\d{4}-\d{2}-\d{2}$/.test(q)) setDate(q);
  }, []);
  const [records, setRecords] = useState<AttendanceRow[]>([]);
  const [employees, setEmployees] = useState<EmployeeOption[]>([]);
  const [shiftMasters, setShiftMasters] = useState<ShiftMasterOption[]>([]);
  const [loading, setLoading] = useState(true);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingRow, setEditingRow] = useState<AttendanceRow | null>(null);
  const [initialValues, setInitialValues] = useState<Record<string, string | number | boolean | undefined>>({});

  const [whyRow, setWhyRow] = useState<AttendanceRow | null>(null);
  const [whyLoading, setWhyLoading] = useState(false);
  const [whyResult, setWhyResult] = useState<WhyResult | null>(null);

  /**
   * Cross-queries the HR-facing mispunch/permission/leave endpoints for one
   * employee's record on the selected date, so "why is this person LOP"
   * doesn't require leaving the page. Deliberately scoped to what those
   * endpoints can actually answer for an HR/admin viewer looking up someone
   * else's record: mispunch and permission only expose a caller's own
   * pending_hr queue at 'hr' scope (pending_manager and any already-decided
   * history are visible only to 'mine'/'manager' scope, which don't apply
   * here) — leave applications have no such restriction and come back with
   * full history. filteredEmployee is checked on every response before
   * trusting it, since the API silently falls back to an unfiltered list
   * when the id doesn't resolve, per its own documented contract.
   */
  const fetchWhy = useCallback(async (row: AttendanceRow) => {
    setWhyRow(row);
    setWhyLoading(true);
    setWhyResult(null);
    const [mispunchRes, permissionRes, leaveRes] = await Promise.allSettled([
      fetch(`/api/workforce/mispunch?scope=hr&employeeId=${row.employeeId}`),
      fetch(`/api/workforce/permission?scope=hr&employeeId=${row.employeeId}`),
      fetch(`/api/workforce/leave/applications?employeeId=${row.employeeId}`),
    ]);
    // row.date is the full ISO datetime the attendance API returns for this
    // row (e.g. "2026-09-10T00:00:00.000Z"), not the plain YYYY-MM-DD page
    // date — every comparison below needs it sliced down to match.
    const rowDate = row.date.slice(0, 10);

    const readMispunch = async (): Promise<{ record: WhyMispunch | null; error: string | null }> => {
      if (mispunchRes.status !== 'fulfilled') return { record: null, error: 'Could not reach the mispunch service.' };
      const res = mispunchRes.value;
      const json = await res.json().catch(() => null);
      if (!res.ok) return { record: null, error: json?.error ?? 'Not permitted to view mispunch requests.' };
      if (json?.filteredEmployee?.id !== row.employeeId) return { record: null, error: null };
      const match = (json.data ?? []).find((r: { date: string }) => r.date.slice(0, 10) === rowDate);
      return { record: match ?? null, error: null };
    };

    const readPermission = async (): Promise<{ record: WhyPermission | null; error: string | null }> => {
      if (permissionRes.status !== 'fulfilled') return { record: null, error: 'Could not reach the permission service.' };
      const res = permissionRes.value;
      const json = await res.json().catch(() => null);
      if (!res.ok) return { record: null, error: json?.error ?? 'Not permitted to view permission requests.' };
      if (json?.filteredEmployee?.id !== row.employeeId) return { record: null, error: null };
      const match = (json.data ?? []).find((r: { date: string }) => r.date.slice(0, 10) === rowDate);
      return { record: match ?? null, error: null };
    };

    const readLeave = async (): Promise<{ records: WhyLeave[]; error: string | null }> => {
      if (leaveRes.status !== 'fulfilled') return { records: [], error: 'Could not reach the leave service.' };
      const res = leaveRes.value;
      const json = await res.json().catch(() => null);
      if (!res.ok) return { records: [], error: json?.error ?? 'Not permitted to view leave applications.' };
      const matches = (json.data ?? []).filter(
        (r: { fromDate: string; toDate: string }) => r.fromDate.slice(0, 10) <= rowDate && rowDate <= r.toDate.slice(0, 10)
      );
      return { records: matches, error: null };
    };

    const [mispunch, permission, leave] = await Promise.all([readMispunch(), readPermission(), readLeave()]);
    setWhyResult({
      mispunchPendingHr: mispunch.record,
      mispunchError: mispunch.error,
      permissionPendingHr: permission.record,
      permissionError: permission.error,
      leaves: leave.records,
      leaveError: leave.error,
    });
    setWhyLoading(false);
  }, []);

  useEffect(() => {
    fetch('/api/employees?limit=200')
      .then((r) => r.json())
      .then((json: { data: EmployeeOption[] }) => setEmployees(json.data ?? []))
      .catch(() => {});
    fetch('/api/masters/shift-masters?limit=100')
      .then((r) => r.json())
      .then((json: { data: ShiftMasterOption[] }) => setShiftMasters(json.data ?? []))
      .catch(() => {});
  }, []);

  /**
   * The mount effect below can call setDate() from ?date= right after the
   * initial render, so fetchData fires once for the default (today) and
   * again for the deep-linked date in quick succession — whichever response
   * lands last wins, which isn't necessarily the one for the date currently
   * on screen. fetchSeqRef discards any response that isn't from the most
   * recently issued call, so a slow today's-date request can never clobber
   * a faster one for the date the user actually navigated to.
   */
  const fetchSeqRef = useRef(0);
  const fetchData = useCallback(async () => {
    const seq = ++fetchSeqRef.current;
    setLoading(true);
    try {
      const res = await fetch(`/api/workforce/attendance/daily?date=${date}`);
      if (!res.ok) throw new Error('Failed to fetch');
      const json: { data: AttendanceRow[] } = await res.json();
      if (seq !== fetchSeqRef.current) return;
      setRecords(json.data);
    } catch (err) {
      if (seq !== fetchSeqRef.current) return;
      toast.error(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      if (seq === fetchSeqRef.current) setLoading(false);
    }
  }, [date, toast]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const employeeOptions = employees.map((e) => ({
    label: `${e.employeeCode} — ${e.firstName} ${e.lastName}`,
    value: e.id,
  }));

  const shiftOptions = shiftMasters.map((s) => ({
    label: `${s.code} — ${s.name} (${s.startTime}–${s.endTime}, grace ${s.graceMinutes}m)`,
    value: s.id,
  }));

  const fields: FieldDef[] = [
    { name: 'employeeId', label: 'Employee', type: 'select', required: true, options: employeeOptions, disabled: !!editingRow },
    { name: 'shiftMasterId', label: 'Shift', type: 'select', options: shiftOptions, helpText: 'Used to auto-calculate late/early/OT/LOM' },
    { name: 'status', label: 'Status', type: 'select', required: true, options: STATUS_OPTIONS },
    { name: 'inTime', label: 'In Time', type: 'text', placeholder: 'e.g. 2026-09-05T08:30' },
    { name: 'outTime', label: 'Out Time', type: 'text', placeholder: 'e.g. 2026-09-05T17:30' },
    { name: 'workingMinutes', label: 'Working Minutes', type: 'number', helpText: 'Auto-calculated from in/out + shift' },
    { name: 'lateMinutes', label: 'Late Minutes', type: 'number', helpText: 'Auto-calculated from in/out + shift' },
    { name: 'earlyOutMinutes', label: 'Early-Out Minutes', type: 'number', helpText: 'Auto-calculated from in/out + shift' },
    { name: 'otMinutesCalculated', label: 'OT Minutes (raw)', type: 'number', helpText: 'Auto-calculated from in/out + shift' },
    { name: 'remarks', label: 'Remarks', type: 'textarea', required: !!editingRow, helpText: editingRow ? 'Required when correcting a record' : undefined },
  ];

  const handleAdd = () => {
    setEditingRow(null);
    setInitialValues({ date, status: 'Present', workingMinutes: 0, lateMinutes: 0, earlyOutMinutes: 0, otMinutesCalculated: 0 });
    setModalOpen(true);
  };

  const handleEdit = (row: AttendanceRow) => {
    setEditingRow(row);
    setInitialValues({
      employeeId: row.employeeId,
      shiftMasterId: row.shiftMaster?.id ?? '',
      status: row.status,
      inTime: row.inTime ?? '',
      outTime: row.outTime ?? '',
      workingMinutes: row.workingMinutes,
      lateMinutes: row.lateMinutes,
      earlyOutMinutes: row.earlyOutMinutes,
      otMinutesCalculated: row.otMinutesCalculated,
      remarks: row.remarks ?? '',
    });
    setModalOpen(true);
  };

  const handleSubmit = async (values: Record<string, string | number | boolean>) => {
    const payload = {
      employeeId: Number(values.employeeId),
      date,
      shiftMasterId: values.shiftMasterId ? Number(values.shiftMasterId) : null,
      status: values.status,
      inTime: values.inTime || null,
      outTime: values.outTime || null,
      workingMinutes: Number(values.workingMinutes) || 0,
      lateMinutes: Number(values.lateMinutes) || 0,
      earlyOutMinutes: Number(values.earlyOutMinutes) || 0,
      otMinutesCalculated: Number(values.otMinutesCalculated) || 0,
      remarks: values.remarks || null,
    };

    const url = editingRow ? `/api/workforce/attendance/daily/${editingRow.id}` : '/api/workforce/attendance/daily';
    const method = editingRow ? 'PUT' : 'POST';

    const res = await fetch(url, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error ?? 'Save failed');
    }
    fetchData();
  };

  const columns: Column<AttendanceRow>[] = [
    { key: 'employee', label: 'Employee', render: (r) => `${r.employee.employeeCode} — ${r.employee.firstName} ${r.employee.lastName}` },
    { key: 'shiftMaster', label: 'Shift', render: (r) => r.shiftMaster?.code ?? '—' },
    {
      key: 'status', label: 'Status',
      render: (r) => <StatusBadge tone={attendanceStatusTone(r.status)}>{r.status}</StatusBadge>,
    },
    {
      key: 'verifiedAt', label: 'Verified',
      // Its own dimension, not a competing status pill — neutral/gray reads
      // as "no signal yet" rather than a fourth color fighting for attention
      // next to Present/Absent/LOP's tones.
      render: (r) => <StatusBadge tone={r.verifiedAt ? 'success' : 'neutral'} dot>{r.verifiedAt ? 'Verified' : 'Unverified'}</StatusBadge>,
    },
    // In / Out / Work(min) — one cluster.
    { key: 'inTime', label: 'In', render: (r) => formatWallClockTime(r.inTime) },
    { key: 'outTime', label: 'Out', render: (r) => formatWallClockTime(r.outTime) },
    { key: 'workingMinutes', label: 'Work (min)', numeric: true },
    // Late / Early / OT Raw / OT Pay / LOM — second cluster, set off by a divider.
    { key: 'lateMinutes', label: 'Late (min)', numeric: true, className: CLUSTER_DIVIDER },
    { key: 'earlyOutMinutes', label: 'Early (min)', numeric: true },
    { key: 'otMinutesCalculated', label: 'OT Raw (min)', numeric: true },
    { key: 'otPayableMinutes', label: 'OT Pay (min)', numeric: true },
    { key: 'lomMinutes', label: 'LOM (min)', numeric: true },
    { key: 'remarks', label: 'Remarks', render: (r) => r.remarks ?? '—' },
  ];

  const [statusFilter, setStatusFilter] = useState('');
  // Separate from statusFilter rather than folded into the same dropdown —
  // Verified/Unverified isn't a value of `status`, and mixing the two would
  // make "LOP" and "Unverified" look like mutually-exclusive options in one
  // list when a row can be both at once.
  const [verifiedFilter, setVerifiedFilter] = useState<'' | 'verified' | 'unverified'>('');
  const filteredRecords = useMemo(
    () =>
      records.filter((r) => {
        if (statusFilter && r.status !== statusFilter) return false;
        if (verifiedFilter === 'verified' && !r.verifiedAt) return false;
        if (verifiedFilter === 'unverified' && r.verifiedAt) return false;
        return true;
      }),
    [records, statusFilter, verifiedFilter]
  );

  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  // selectedIds can carry ids that are no longer in view (date changed,
  // filter narrowed, a refetch removed the row) — rather than an effect to
  // prune it, derive the view-relevant subset here so the toolbar count and
  // the rows a bulk action actually touches never drift apart, and stale
  // ids just sit inert in state until the next toggle overwrites them.
  const visibleSelectedIds = useMemo(() => {
    const visible = new Set(filteredRecords.map((r) => r.id));
    return new Set([...selectedIds].filter((id) => visible.has(id)));
  }, [filteredRecords, selectedIds]);

  const toggleRow = (row: AttendanceRow) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(row.id)) next.delete(row.id);
      else next.add(row.id);
      return next;
    });
  };
  const toggleAll = (checked: boolean) => {
    setSelectedIds(checked ? new Set(filteredRecords.map((r) => r.id)) : new Set());
  };

  const [bulkStatus, setBulkStatus] = useState('');
  const [bulkModalOpen, setBulkModalOpen] = useState(false);
  const [bulkRemarks, setBulkRemarks] = useState('');
  const [bulkSubmitting, setBulkSubmitting] = useState(false);
  const selectedRows = filteredRecords.filter((r) => visibleSelectedIds.has(r.id));

  /**
   * Reuses the same single-row POST every "Mark"/"Correct" already goes
   * through, once per selected row, rather than a new bulk endpoint — that
   * endpoint already handles shift-based recalculation, freeze checks, and
   * DailyAttendanceHistory snapshotting, and duplicating that logic here
   * would risk it drifting out of sync. Every field except `status` and
   * `remarks` is carried over unchanged from the row's current values —
   * workingMinutes/lateMinutes/earlyOutMinutes/otMinutesCalculated default
   * to 0 in the API's schema when omitted, so leaving them out would silently
   * zero out real metrics instead of preserving them.
   */
  const handleBulkApply = async () => {
    setBulkSubmitting(true);
    const targets = selectedRows;
    const results = await Promise.allSettled(
      targets.map((row) =>
        fetch('/api/workforce/attendance/daily', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            employeeId: row.employeeId,
            date,
            shiftMasterId: row.shiftMaster?.id ?? null,
            status: bulkStatus,
            inTime: row.inTime,
            outTime: row.outTime,
            workingMinutes: row.workingMinutes,
            lateMinutes: row.lateMinutes,
            earlyOutMinutes: row.earlyOutMinutes,
            otMinutesCalculated: row.otMinutesCalculated,
            remarks: bulkRemarks,
          }),
        }).then(async (res) => {
          if (!res.ok) {
            const err = await res.json().catch(() => ({}));
            throw new Error(`${row.employee.employeeCode} — ${err.error ?? 'failed'}`);
          }
        })
      )
    );

    const failed = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected');
    setBulkSubmitting(false);
    setBulkModalOpen(false);
    setSelectedIds(new Set());
    setBulkStatus('');
    setBulkRemarks('');
    if (failed.length === 0) {
      toast.success(`Marked ${targets.length} record${targets.length === 1 ? '' : 's'} as ${bulkStatus}.`);
    } else {
      const firstReason = failed[0].reason instanceof Error ? failed[0].reason.message : 'failed';
      toast.error(
        `${targets.length - failed.length} updated, ${failed.length} failed. ${firstReason}${failed.length > 1 ? ` (+${failed.length - 1} more)` : ''}`
      );
    }
    fetchData();
  };

  const [verifyModalOpen, setVerifyModalOpen] = useState(false);
  const [verifySubmitting, setVerifySubmitting] = useState(false);

  /**
   * Deliberately a separate, lighter endpoint from the status bulk-mark
   * above — verification isn't a data correction (no history snapshot, no
   * OT/LOM side effects), so it doesn't belong going through
   * upsertDailyAttendanceWithHistory for every row. One request for the
   * whole batch instead of one per row, since there's no per-row
   * recalculation to do.
   */
  const handleBulkVerify = async () => {
    setVerifySubmitting(true);
    const targets = selectedRows;
    try {
      const res = await fetch('/api/workforce/attendance/daily/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids: targets.map((r) => r.id) }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? 'Failed to verify');
      toast.success(`Marked ${json.count ?? targets.length} record${targets.length === 1 ? '' : 's'} as verified.`);
      setSelectedIds(new Set());
      fetchData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setVerifySubmitting(false);
      setVerifyModalOpen(false);
    }
  };

  const [verifyingRowId, setVerifyingRowId] = useState<number | null>(null);

  /**
   * The one-click row action for the common case — one record HR just
   * checked, not a batch to clear. Same endpoint as the bulk action (one id
   * instead of many), no confirmation modal: unlike the bulk action, the
   * blast radius here is exactly the row you're looking at, so the same
   * "double-check before confirming" friction isn't earning its keep.
   */
  const handleVerifyOne = async (row: AttendanceRow) => {
    setVerifyingRowId(row.id);
    try {
      const res = await fetch('/api/workforce/attendance/daily/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids: [row.id] }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? 'Failed to verify');
      toast.success(`${row.employee.employeeCode} marked verified.`);
      fetchData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setVerifyingRowId(null);
    }
  };

  // Computed client-side from the rows already loaded for this date — no extra query.
  const summary = useMemo(() => {
    const count = (status: string) => filteredRecords.filter((r) => r.status === status).length;
    return [
      { id: 'present', label: 'Present', value: count('Present') },
      { id: 'absent', label: 'Absent', value: count('Absent') },
      { id: 'lop', label: 'LOP', value: count('LOP') },
      { id: 'leave', label: 'Leave', value: count('Leave') },
      { id: 'unverified', label: 'Unverified', value: filteredRecords.filter((r) => !r.verifiedAt).length },
    ];
  }, [filteredRecords]);

  return (
    <div className="space-y-4">
      <MasterGroupTabs moduleLabel="Workforce" groupLabel="Attendance" />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-semibold" style={{ color: 'var(--foreground)' }}>
          Daily Attendance
        </h1>
        <div className="flex items-center gap-3">
          <input
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            className="rounded-lg border px-3 py-2 text-sm"
            style={{ backgroundColor: 'var(--surface)', color: 'var(--foreground)', borderColor: 'var(--border)' }}
          />
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="rounded-lg border px-3 py-2 text-sm"
            style={{ backgroundColor: 'var(--surface)', color: 'var(--foreground)', borderColor: 'var(--border)' }}
          >
            <option value="">All Statuses</option>
            {STATUS_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </select>
          <select
            value={verifiedFilter}
            onChange={(e) => setVerifiedFilter(e.target.value as typeof verifiedFilter)}
            className="rounded-lg border px-3 py-2 text-sm"
            style={{ backgroundColor: 'var(--surface)', color: 'var(--foreground)', borderColor: 'var(--border)' }}
          >
            <option value="">Verified & Unverified</option>
            <option value="verified">Verified only</option>
            <option value="unverified">Unverified only</option>
          </select>
          <button
            onClick={handleAdd}
            className="rounded-lg px-4 py-2 text-sm font-medium text-white transition hover:opacity-90"
            style={{ backgroundColor: 'var(--accent)' }}
          >
            + Mark Attendance
          </button>
        </div>
      </div>

      {!loading && records.length > 0 && (
        <ModuleKpiRow items={summary} variant="simple" columns={5} className="mb-0" />
      )}

      {visibleSelectedIds.size > 0 && (
        <div className="flex flex-wrap items-center gap-3 rounded-lg border px-3 py-2" style={{ borderColor: 'var(--accent)', backgroundColor: 'var(--accent-soft)' }}>
          <span className="text-sm font-medium" style={{ color: 'var(--foreground)' }}>
            {visibleSelectedIds.size} selected
          </span>
          <select
            value={bulkStatus}
            onChange={(e) => setBulkStatus(e.target.value)}
            className="rounded-lg border px-3 py-1.5 text-sm"
            style={{ backgroundColor: 'var(--surface)', color: 'var(--foreground)', borderColor: 'var(--border)' }}
          >
            <option value="">Mark as…</option>
            {STATUS_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </select>
          <button
            onClick={() => setBulkModalOpen(true)}
            disabled={!bulkStatus}
            className="rounded-lg px-3 py-1.5 text-sm font-medium text-white transition hover:opacity-90 disabled:opacity-40"
            style={{ backgroundColor: 'var(--accent)' }}
          >
            Apply
          </button>
          <span className="h-5 w-px" style={{ backgroundColor: 'var(--border)' }} />
          <button
            onClick={() => setVerifyModalOpen(true)}
            className="rounded-lg px-3 py-1.5 text-sm font-medium text-white transition hover:opacity-90"
            style={{ backgroundColor: 'var(--success)' }}
          >
            Mark Verified
          </button>
          <button
            onClick={() => setSelectedIds(new Set())}
            className="text-sm font-medium hover:underline"
            style={{ color: 'var(--foreground-muted)' }}
          >
            Clear selection
          </button>
        </div>
      )}

      <DataTable
        columns={columns}
        data={filteredRecords}
        loading={loading}
        onEdit={handleEdit}
        selectedKeys={visibleSelectedIds}
        onToggleRow={toggleRow}
        onToggleAll={toggleAll}
        renderRowActions={(row) => (
          <div className="flex items-center gap-1">
            {!row.verifiedAt && (
              <button
                onClick={() => handleVerifyOne(row)}
                disabled={verifyingRowId === row.id}
                title="Mark verified"
                aria-label="Mark verified"
                className="inline-flex h-7 w-7 items-center justify-center rounded-lg transition-colors hover:bg-[var(--surface-hover)] disabled:opacity-40"
                style={{ color: 'var(--success)' }}
              >
                <CircleCheck size={15} />
              </button>
            )}
            {NEEDS_WHY.has(row.status) && (
              <button
                onClick={() => fetchWhy(row)}
                title="Why this status?"
                aria-label="Why this status?"
                className="inline-flex h-7 w-7 items-center justify-center rounded-lg transition-colors hover:bg-[var(--surface-hover)]"
                style={{ color: 'var(--foreground-muted)' }}
              >
                <CircleHelp size={15} />
              </button>
            )}
          </div>
        )}
        actionStyle="icon"
        zebra
        emptyMessage={statusFilter ? `No ${statusFilter} records for ${date}.` : `No attendance marked for ${date} yet.`}
      />

      <FormModal
        title={editingRow ? 'Correct Attendance' : 'Mark Attendance'}
        fields={fields}
        initialValues={initialValues}
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        onSubmit={handleSubmit}
        submitLabel={editingRow ? 'Save Correction' : 'Mark'}
      />

      <OverlayModal
        open={whyRow !== null}
        onClose={() => { setWhyRow(null); setWhyResult(null); }}
        title={whyRow ? `Why ${whyRow.status}?` : ''}
        subtitle={whyRow ? `${whyRow.employee.employeeCode} — ${whyRow.employee.firstName} ${whyRow.employee.lastName} · ${isoDateLabel(whyRow.date)}` : undefined}
        size="md"
      >
        {whyLoading || !whyResult ? (
          <div className="py-8 text-center text-sm" style={{ color: 'var(--foreground-muted)' }}>Looking for linked requests…</div>
        ) : (
          <div className="space-y-4 pb-4">
            <WhySection
              title="Mispunch correction"
              error={whyResult.mispunchError}
              empty="No mispunch correction awaiting HR approval for this date."
            >
              {whyResult.mispunchPendingHr && (
                <div className="rounded-lg border p-3 text-sm" style={{ borderColor: 'var(--border)' }}>
                  <StatusBadge tone="warning" dot>Pending HR Approval</StatusBadge>
                  <p className="mt-2" style={{ color: 'var(--foreground)' }}>
                    Requested {formatWallClockTime(whyResult.mispunchPendingHr.requestedInTime)} – {formatWallClockTime(whyResult.mispunchPendingHr.requestedOutTime)}
                  </p>
                  <p className="mt-1 text-xs" style={{ color: 'var(--foreground-muted)' }}>{whyResult.mispunchPendingHr.reason}</p>
                </div>
              )}
            </WhySection>

            <WhySection
              title="Permission request"
              error={whyResult.permissionError}
              empty="No permission request awaiting HR approval for this date."
            >
              {whyResult.permissionPendingHr && (
                <div className="rounded-lg border p-3 text-sm" style={{ borderColor: 'var(--border)' }}>
                  <StatusBadge tone="warning" dot>Pending HR Approval</StatusBadge>
                  <p className="mt-2" style={{ color: 'var(--foreground)' }}>
                    {formatWallClockTime(whyResult.permissionPendingHr.fromTime)} – {formatWallClockTime(whyResult.permissionPendingHr.toTime)} ({whyResult.permissionPendingHr.hours}h)
                  </p>
                  {whyResult.permissionPendingHr.reason && (
                    <p className="mt-1 text-xs" style={{ color: 'var(--foreground-muted)' }}>{whyResult.permissionPendingHr.reason}</p>
                  )}
                </div>
              )}
            </WhySection>

            <div>
              <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--foreground-muted)' }}>
                Leave application
              </h3>
              {whyResult.leaveError ? (
                <p className="text-sm italic" style={{ color: 'var(--foreground-muted)' }}>{whyResult.leaveError}</p>
              ) : whyResult.leaves.length === 0 ? (
                <p className="text-sm" style={{ color: 'var(--foreground-muted)' }}>No leave application covers this date.</p>
              ) : (
                <div className="space-y-2">
                  {whyResult.leaves.map((lv) => (
                    <div key={lv.id} className="rounded-lg border p-3 text-sm" style={{ borderColor: 'var(--border)' }}>
                      <div className="flex items-center gap-2">
                        <StatusBadge tone={leaveStatusTone(lv.status)} dot>{lv.status.replace('_', ' ')}</StatusBadge>
                        <span style={{ color: 'var(--foreground)' }}>{lv.leaveMaster?.name ?? 'Leave'}</span>
                      </div>
                      <p className="mt-1" style={{ color: 'var(--foreground)' }}>
                        {isoDateLabel(lv.fromDate)} – {isoDateLabel(lv.toDate)} ({lv.numberOfDays} day{lv.numberOfDays === 1 ? '' : 's'})
                      </p>
                      {lv.reason && <p className="mt-1 text-xs" style={{ color: 'var(--foreground-muted)' }}>{lv.reason}</p>}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {!whyResult.mispunchPendingHr && !whyResult.permissionPendingHr && whyResult.leaves.length === 0 && !whyResult.mispunchError && !whyResult.permissionError && !whyResult.leaveError && (
              <p className="text-xs italic" style={{ color: 'var(--foreground-muted)' }}>
                Nothing open or on file for this date. If a request was already approved, rejected, or is still awaiting the reporting manager, it won&apos;t show here — check the full history links below.
              </p>
            )}

            <div className="flex flex-wrap gap-4 border-t pt-3 text-xs font-medium" style={{ borderColor: 'var(--border)' }}>
              <Link href={`/workforce/mispunch?employeeId=${whyRow?.employeeId}`} className="inline-flex items-center gap-1 hover:underline" style={{ color: 'var(--accent)' }}>
                Full mispunch history <ExternalLink size={12} />
              </Link>
              <Link href={`/approvals/workforce/permission?employeeId=${whyRow?.employeeId}`} className="inline-flex items-center gap-1 hover:underline" style={{ color: 'var(--accent)' }}>
                Full permission history <ExternalLink size={12} />
              </Link>
            </div>
          </div>
        )}
      </OverlayModal>

      <OverlayModal
        open={bulkModalOpen}
        onClose={() => !bulkSubmitting && setBulkModalOpen(false)}
        title={`Mark ${selectedRows.length} record${selectedRows.length === 1 ? '' : 's'} as ${bulkStatus}?`}
        subtitle={isoDateLabel(date)}
        size="md"
      >
        <div className="space-y-4 pb-4">
          <div className="max-h-40 overflow-y-auto rounded-lg border" style={{ borderColor: 'var(--border)' }}>
            {selectedRows.map((r) => (
              <div key={r.id} className="flex items-center justify-between border-b px-3 py-1.5 text-sm last:border-b-0" style={{ borderColor: 'var(--border)' }}>
                <span style={{ color: 'var(--foreground)' }}>{r.employee.employeeCode} — {r.employee.firstName} {r.employee.lastName}</span>
                <span style={{ color: 'var(--foreground-muted)' }}>{r.status} → {bulkStatus}</span>
              </div>
            ))}
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium" style={{ color: 'var(--foreground-muted)' }}>
              Reason (required — saved to every record&apos;s remarks and correction history)
            </label>
            <textarea
              value={bulkRemarks}
              onChange={(e) => setBulkRemarks(e.target.value)}
              rows={3}
              className="w-full rounded-lg border px-3 py-2 text-sm"
              style={{ backgroundColor: 'var(--surface)', color: 'var(--foreground)', borderColor: 'var(--border)' }}
            />
          </div>
          <p className="text-xs italic" style={{ color: 'var(--foreground-muted)' }}>
            Only status changes — in/out times, shift, and worked minutes are left as they are for every row. A record in a finalized or frozen month will be rejected individually rather than blocking the rest.
          </p>
          <div className="flex justify-end gap-2">
            <button
              onClick={() => setBulkModalOpen(false)}
              disabled={bulkSubmitting}
              className="rounded-lg border px-4 py-2 text-sm font-medium disabled:opacity-40"
              style={{ borderColor: 'var(--border)', color: 'var(--foreground)' }}
            >
              Cancel
            </button>
            <button
              onClick={handleBulkApply}
              disabled={bulkSubmitting || !bulkRemarks.trim()}
              className="rounded-lg px-4 py-2 text-sm font-medium text-white transition hover:opacity-90 disabled:opacity-40"
              style={{ backgroundColor: 'var(--accent)' }}
            >
              {bulkSubmitting ? 'Applying…' : `Confirm — mark ${selectedRows.length} as ${bulkStatus}`}
            </button>
          </div>
        </div>
      </OverlayModal>

      <OverlayModal
        open={verifyModalOpen}
        onClose={() => !verifySubmitting && setVerifyModalOpen(false)}
        title={`Mark ${selectedRows.length} record${selectedRows.length === 1 ? '' : 's'} as verified?`}
        subtitle={isoDateLabel(date)}
        size="md"
      >
        <div className="space-y-4 pb-4">
          <div className="max-h-40 overflow-y-auto rounded-lg border" style={{ borderColor: 'var(--border)' }}>
            {selectedRows.map((r) => (
              <div key={r.id} className="flex items-center justify-between border-b px-3 py-1.5 text-sm last:border-b-0" style={{ borderColor: 'var(--border)' }}>
                <span style={{ color: 'var(--foreground)' }}>{r.employee.employeeCode} — {r.employee.firstName} {r.employee.lastName}</span>
                <span style={{ color: 'var(--foreground-muted)' }}>{r.status}{r.verifiedAt ? ' · already verified' : ''}</span>
              </div>
            ))}
          </div>
          <p className="text-xs italic" style={{ color: 'var(--foreground-muted)' }}>
            This only records that HR reviewed these rows — status, times, and minutes are untouched. There&apos;s no un-verify action yet, so double-check the list before confirming.
          </p>
          <div className="flex justify-end gap-2">
            <button
              onClick={() => setVerifyModalOpen(false)}
              disabled={verifySubmitting}
              className="rounded-lg border px-4 py-2 text-sm font-medium disabled:opacity-40"
              style={{ borderColor: 'var(--border)', color: 'var(--foreground)' }}
            >
              Cancel
            </button>
            <button
              onClick={handleBulkVerify}
              disabled={verifySubmitting}
              className="rounded-lg px-4 py-2 text-sm font-medium text-white transition hover:opacity-90 disabled:opacity-40"
              style={{ backgroundColor: 'var(--success)' }}
            >
              {verifySubmitting ? 'Marking…' : `Confirm — mark ${selectedRows.length} verified`}
            </button>
          </div>
        </div>
      </OverlayModal>
    </div>
  );
}
