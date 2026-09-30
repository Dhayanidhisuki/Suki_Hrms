/**
 * Monthly Attendance — employee × date grid with status badges, KPI summary
 * cards, and filters (search, department, designation, employee type, status).
 */

'use client';

import { useState, useEffect, useCallback, useMemo, type CSSProperties } from 'react';
import Link from 'next/link';
import { Users, CircleCheck, CircleX, Clock, Briefcase, CalendarDays, AlertTriangle, RotateCcw, ShieldCheck } from 'lucide-react';
import { FormModal, useToast, type FieldDef, KPICard, StatusBadge, EmptyState, PageHeader, Button, SearchableSelect, periodStatusTone, toneColors, type BadgeTone } from '@/components/ui';
import MasterGroupTabs from '@/components/masters/MasterGroupTabs';
import { dayStatus } from '@/lib/attendanceDayStatus';
import { downloadUrl } from '@/lib/downloadUrl';

interface DayRecord {
  id: number;
  date: string;
  status: string;
  inTime: string | null;
  outTime: string | null;
  workingMinutes: number;
  lateMinutes: number;
  earlyOutMinutes: number;
  otMinutesCalculated: number;
  otMinutesApproved: number | null;
  remarks: string | null;
  source: string | null;
  inSource: string | null;
  outSource: string | null;
}

interface EmployeeMonth {
  employeeId: number;
  employeeCode: string;
  oldEmployeeCode: string | null;
  name: string;
  department?: string | null;
  designation?: string | null;
  employeeType?: string | null;
  days: DayRecord[];
  summary: {
    status: 'OPEN' | 'FINALIZED' | 'FROZEN';
    reopenedAt: string | null;
    reopenedByName: string | null;
    reopenReason: string | null;
    verifiedAt: string | null;
    verifiedByName: string | null;
  } | null;
}

interface GridResponse {
  data: EmployeeMonth[];
  year: number;
  month: number;
}

interface MasterOption {
  id: number | string;
  name: string;
}

function daysInMonth(year: number, month: number) {
  return new Date(year, month, 0).getDate();
}

function isoDate(year: number, month: number, day: number) {
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function formatTime(iso: string | null): string {
  if (!iso) return '--:--';
  const d = new Date(iso);
  const hour = d.getUTCHours();
  const minute = d.getUTCMinutes();
  const period = hour >= 12 ? 'PM' : 'AM';
  const hour12 = hour % 12 === 0 ? 12 : hour % 12;
  return `${hour12}:${String(minute).padStart(2, '0')} ${period}`;
}

/**
 * Same tone tokens as the shared StatusBadge system (attendanceStatusTone),
 * so a status never reads as a different colour depending which Attendance
 * page you're on. 'overtime' has no direct Daily Attendance counterpart
 * (it's a day characteristic Monthly derives from OT minutes, not a raw
 * status value) so it gets the one tone the daily mapping doesn't use.
 */
const DAY_TONE: Record<string, BadgeTone> = {
  present: 'success',
  absent: 'danger',
  lop: 'danger',
  leave: 'neutral',
  overtime: 'accent',
  'early-out': 'warning',
  'weekly-off': 'info',
  holiday: 'info',
  permission: 'warning',
  'half-day': 'warning',
  'missing-punch': 'danger',
};

const statusConfig: Record<string, { label: string; icon: string }> = {
  present: { label: 'Present', icon: '✓' },
  absent: { label: 'Absent', icon: '✕' },
  lop: { label: 'LOP', icon: 'LP' },
  leave: { label: 'Leave', icon: 'L' },
  overtime: { label: 'Overtime', icon: 'OT' },
  'early-out': { label: 'Early Out', icon: 'EO' },
  'weekly-off': { label: 'Weekly Off', icon: 'WO' },
  holiday: { label: 'Holiday', icon: 'HO' },
  permission: { label: 'Permission', icon: 'P' },
  'half-day': { label: 'Half Day', icon: 'HD' },
  'missing-punch': { label: 'Missing Punch', icon: 'MP' },
  none: { label: '—', icon: '' },
};

function cellContent(status: ReturnType<typeof dayStatus>): { bg: string; fg: string; text: string } {
  const tone = DAY_TONE[status];
  const { bg, fg } = tone ? toneColors(tone) : { bg: 'transparent', fg: 'var(--text-secondary)' };
  return { bg, fg, text: dayShort(status) };
}

function dayShort(status: string): string {
  switch (status) {
    case 'present':
      return 'P';
    case 'absent':
      return 'A';
    case 'lop':
      return 'LP';
    case 'half-day':
      return 'HD';
    case 'leave':
      return 'L';
    case 'overtime':
      return 'OT';
    case 'early-out':
      return 'EO';
    case 'weekly-off':
      return 'WO';
    case 'holiday':
      return 'HO';
    case 'permission':
      return 'P';
    case 'missing-punch':
      return 'MP';
    default:
      return '';
  }
}

function cellTooltip(day: DayRecord | undefined, dateLabel: string): string {
  if (!day) return dateLabel;
  return [
    dateLabel,
    `Status: ${day.status}`,
    `In: ${formatTime(day.inTime)}  Out: ${formatTime(day.outTime)}`,
    `Late: ${day.lateMinutes}m  Early-Out: ${day.earlyOutMinutes}m`,
    `OT: ${day.otMinutesApproved ?? day.otMinutesCalculated}m`,
    day.source ? `Source: ${day.source === 'biometric+app' ? 'Biometric + App' : day.source === 'app' ? 'App' : day.source}` : '',
    day.remarks ? `Remarks: ${day.remarks}` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

function classNames(...c: (string | false | undefined)[]) {
  return c.filter(Boolean).join(' ');
}

/**
 * Identity columns stay pinned while day 1-31 scrolls — this grid is easily
 * 2,000px+ wide against a normal viewport, so without this, reading a day
 * far to the right meant losing track of whose row it was. Same technique as
 * the OT & Other Incentive register's STICKY_COLS/stickyStyle.
 */
const STICKY_COLS: Record<string, { left: number; width: number }> = {
  sNo: { left: 0, width: 50 },
  employeeCode: { left: 50, width: 90 },
  refCode: { left: 140, width: 90 },
  employeeName: { left: 230, width: 160 },
  department: { left: 390, width: 130 },
};
const STICKY_TOTAL = 520;

function stickyStyle(key: string, bg: string, isHeader: boolean): CSSProperties {
  const s = STICKY_COLS[key];
  if (!s) return {};
  return {
    position: 'sticky',
    left: s.left,
    minWidth: s.width,
    maxWidth: s.width,
    // Without this, content wider than the column (a long department or
    // employee name) doesn't wrap — whiteSpace: nowrap on these cells means
    // it just overflows the box and paints over the sticky cell's neighbours,
    // which for a `position: sticky` element renders above the day-grid cells
    // regardless of DOM order.
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    zIndex: isHeader ? 3 : 1,
    backgroundColor: bg,
    boxShadow: s.left + s.width === STICKY_TOTAL ? '1px 0 0 var(--border-main)' : undefined,
  };
}

const now = new Date();

export default function MonthlyAttendancePage() {
  const toast = useToast();
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [data, setData] = useState<EmployeeMonth[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [reopenModalOpen, setReopenModalOpen] = useState(false);
  // Phase 18 — grid filters.
  const [search, setSearch] = useState('');
  const [departmentFilter, setDepartmentFilter] = useState('');
  const [designationFilter, setDesignationFilter] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  // Independent of `statusFilter` (OPEN/FINALIZED/FROZEN) — verification is
  // its own dimension, same as it was on the old Daily Attendance page.
  const [verifiedFilter, setVerifiedFilter] = useState<'' | 'verified' | 'unverified'>('');
  const [verifyingEmployeeId, setVerifyingEmployeeId] = useState<number | null>(null);
  const [departments, setDepartments] = useState<MasterOption[]>([]);
  const [designations, setDesignations] = useState<MasterOption[]>([]);
  const [employeeTypes, setEmployeeTypes] = useState<MasterOption[]>([]);

  const numDays = daysInMonth(year, month);
  const dayList = useMemo(() => Array.from({ length: numDays }, (_, i) => i + 1), [numDays]);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/workforce/attendance/monthly?year=${year}&month=${month}`);
      if (!res.ok) throw new Error('Failed to fetch');
      const json: GridResponse = await res.json();
      setData(json.data);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setLoading(false);
    }
  }, [year, month, toast]);

  const fetchMasters = useCallback(async () => {
    try {
      const [dRes, des, tRes] = await Promise.all([
        fetch('/api/masters/departments?limit=500'),
        fetch('/api/masters/designations?limit=500'),
        fetch('/api/masters/employee-types?limit=500'),
      ]);
      if (dRes.ok) {
        const dJson = await dRes.json();
        setDepartments((dJson.data ?? dJson.items ?? dJson ?? []).map((x: { id: number; name: string }) => ({ id: x.id, name: x.name })));
      }
      if (des.ok) {
        const desJson = await des.json();
        setDesignations((desJson.data ?? desJson.items ?? desJson ?? []).map((x: { id: number; name: string }) => ({ id: x.id, name: x.name })));
      }
      if (tRes.ok) {
        const tJson = await tRes.json();
        setEmployeeTypes((tJson.data ?? tJson.items ?? tJson ?? []).map((x: { id: number; name: string }) => ({ id: x.id, name: x.name })));
      }
    } catch {
      // master filters are optional
    }
  }, []);

  useEffect(() => {
    fetchData();
    fetchMasters();
  }, [fetchData, fetchMasters]);

  const filteredData = useMemo(() => {
    return data.filter((emp) => {
      const term = search.trim().toLowerCase();
      if (term && !emp.employeeCode.toLowerCase().includes(term) && !emp.name.toLowerCase().includes(term) && !(emp.oldEmployeeCode ?? '').toLowerCase().includes(term)) return false;
      if (departmentFilter && emp.department !== departmentFilter) return false;
      if (designationFilter && emp.designation !== designationFilter) return false;
      if (typeFilter && emp.employeeType !== typeFilter) return false;
      if (statusFilter) {
        const match = emp.days.some((d) => dayStatus(d) === statusFilter);
        if (!match) return false;
      }
      if (verifiedFilter === 'verified' && !emp.summary?.verifiedAt) return false;
      if (verifiedFilter === 'unverified' && emp.summary?.verifiedAt) return false;
      return true;
    });
  }, [data, search, departmentFilter, designationFilter, typeFilter, statusFilter, verifiedFilter]);

  const stats = useMemo(() => {
    let present = 0;
    let absent = 0;
    let lop = 0;
    let earlyOut = 0;
    let overtime = 0;
    let leave = 0;
    for (const emp of filteredData) {
      for (const d of emp.days) {
        const s = dayStatus(d);
        if (s === 'present') present++;
        else if (s === 'absent') absent++;
        else if (s === 'lop') lop++;
        else if (s === 'early-out') earlyOut++;
        else if (s === 'overtime') overtime++;
        else if (s === 'leave') leave++;
      }
    }
    return {
      totalEmployees: filteredData.length,
      present,
      absent,
      lop,
      earlyOut,
      overtime,
      leave,
      verified: filteredData.filter((e) => e.summary?.verifiedAt).length,
    };
  }, [filteredData]);

  const monthStatus = data[0]?.summary?.status ?? 'OPEN';
  const reopenInfo = data.find((e) => e.summary?.reopenedAt)?.summary ?? null;

  const runAction = async (url: string, body: Record<string, unknown>, successMsg: string) => {
    setBusy(true);
    try {
      const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? 'Action failed');
      toast.success(json.message ?? successMsg);
      fetchData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setBusy(false);
    }
  };

  const reopenFields: FieldDef[] = [{ name: 'reason', label: 'Reopen Reason', type: 'textarea', required: true }];

  /** Per-row toggle — same one-click, no-confirm-modal treatment the old Daily Attendance verify button had. */
  const toggleEmployeeVerified = async (emp: EmployeeMonth) => {
    const url = emp.summary?.verifiedAt
      ? '/api/workforce/attendance/monthly/unverify'
      : '/api/workforce/attendance/monthly/verify';
    setVerifyingEmployeeId(emp.employeeId);
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ year, month, employeeId: emp.employeeId }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? 'Action failed');
      toast.success(emp.summary?.verifiedAt ? `${emp.employeeCode} marked unverified.` : `${emp.employeeCode} marked verified.`);
      fetchData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setVerifyingEmployeeId(null);
    }
  };

  const handleExport = () => {
    downloadUrl(`/api/biometric/export?year=${year}&month=${month}`);
  };

  return (
    <div className="space-y-4">
      <MasterGroupTabs moduleLabel="Workforce" groupLabel="Attendance" />
      <PageHeader
        eyebrow="Attendance"
        title="Monthly Attendance"
        description="Track and manage employee attendance records"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <div className="w-36">
              <SearchableSelect
                value={month}
                onChange={(v) => setMonth(Number(v))}
                options={Array.from({ length: 12 }, (_, i) => ({
                  label: new Date(2000, i, 1).toLocaleString('default', { month: 'long' }),
                  value: i + 1,
                }))}
              />
            </div>
            <input
              type="number"
              value={year}
              onChange={(e) => setYear(Number(e.target.value))}
              className="w-24 rounded-lg border px-3 py-2 text-sm"
              style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)', borderColor: 'var(--border-main)' }}
            />
            <StatusBadge tone={periodStatusTone(monthStatus)} size="sm">
              {monthStatus === 'FROZEN' ? '🔒 Frozen' : monthStatus}
            </StatusBadge>
            {/* Phase 18 — filter and export controls */}
            <input
              type="text"
              placeholder="Search employee…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-40 rounded-lg border px-3 py-2 text-sm"
              style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)', borderColor: 'var(--border-main)' }}
            />
            <div className="w-40">
              <SearchableSelect
                value={statusFilter}
                onChange={(v) => setStatusFilter(String(v))}
                placeholder="All Statuses"
                options={[
                  { label: 'Open', value: 'OPEN' },
                  { label: 'Finalized', value: 'FINALIZED' },
                  { label: 'Frozen', value: 'FROZEN' },
                  { label: 'Ready for Payroll', value: 'READY_FOR_PAYROLL' },
                ]}
              />
            </div>
            <Button variant="primary" onClick={handleExport}>Export CSV</Button>
            {monthStatus === 'OPEN' && (
              <Button
                variant="primary"
                disabled={busy}
                onClick={() => runAction('/api/workforce/attendance/monthly/finalize', { year, month }, 'Finalized')}
              >
                Finalize
              </Button>
            )}
            {monthStatus === 'FINALIZED' && (
              <Button
                variant="danger"
                disabled={busy}
                onClick={() => runAction('/api/workforce/attendance/monthly/freeze', { year, month }, 'Frozen')}
              >
                Freeze
              </Button>
            )}
            {monthStatus === 'FROZEN' && (
              <Button variant="secondary" disabled={busy} onClick={() => setReopenModalOpen(true)}>
                Reopen
              </Button>
            )}
            <span className="h-6 w-px" style={{ backgroundColor: 'var(--border-main)' }} />
            <Button
              variant="success"
              disabled={busy}
              onClick={() => runAction('/api/workforce/attendance/monthly/verify', { year, month }, 'Verified')}
            >
              Verify Month
            </Button>
            <Button
              variant="secondary"
              disabled={busy}
              onClick={() => runAction('/api/workforce/attendance/monthly/unverify', { year, month }, 'Unverified')}
            >
              Unverify Month
            </Button>
          </div>
        }
      />

      {/* KPI Cards */}
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-8">
        <KPICard label="Total Employees" value={stats.totalEmployees} tone="info" icon={<Users />} />
        <KPICard label="Present" value={stats.present} tone="success" icon={<CircleCheck />} />
        <KPICard label="Absent" value={stats.absent} tone="danger" icon={<CircleX />} />
        <KPICard label="LOP" value={stats.lop} tone="danger" icon={<AlertTriangle />} />
        <KPICard label="Early Out" value={stats.earlyOut} tone="warning" icon={<Clock />} />
        <KPICard label="Overtime" value={stats.overtime} tone="info" icon={<Briefcase />} />
        {/* Leave isn't a failure state — 'danger' read as a red X for something routine. KPICard has no neutral tone, so 'accent' is the closest non-alarming option. */}
        <KPICard label="Leave" value={stats.leave} tone="accent" icon={<CalendarDays />} />
        <KPICard label="Verified" value={stats.verified} tone="success" icon={<ShieldCheck />} />
      </div>

      {reopenInfo?.reopenedAt && (
        <div className="rounded-lg px-3 py-2 text-sm" style={{ backgroundColor: 'var(--color-warning-bg)', color: 'var(--color-warning-text)', border: '1px solid var(--color-warning)' }}>
          Reopened by <strong>{reopenInfo.reopenedByName ?? 'Unknown'}</strong> on {new Date(reopenInfo.reopenedAt).toLocaleString()}
          {reopenInfo.reopenReason ? <> — {reopenInfo.reopenReason}</> : null}
        </div>
      )}

      {/* Filters */}
      <div className="flex flex-wrap items-end gap-3 rounded-lg border p-3" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}>
        <div className="flex-1 min-w-[200px]">
          <label className="mb-1 block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
            Search by code or name…
          </label>
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search"
            className="w-full rounded-lg border px-3 py-2 text-sm"
            style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)', borderColor: 'var(--border-main)' }}
          />
        </div>
        <FilterSelect label="Department" value={departmentFilter} onChange={setDepartmentFilter} options={departments} />
        <FilterSelect label="Designation" value={designationFilter} onChange={setDesignationFilter} options={designations} />
        <FilterSelect label="Type" value={typeFilter} onChange={setTypeFilter} options={employeeTypes} />
        <div className="w-40">
          <label className="mb-1 block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
            Status
          </label>
          <SearchableSelect
            value={statusFilter}
            onChange={(v) => setStatusFilter(String(v))}
            placeholder="All Status"
            options={[
              { label: 'Present', value: 'present' },
              { label: 'Absent', value: 'absent' },
              { label: 'LOP', value: 'lop' },
              { label: 'Leave', value: 'leave' },
              { label: 'Overtime', value: 'overtime' },
              { label: 'Early Out', value: 'early-out' },
            ]}
          />
        </div>
        <div className="w-44">
          <label className="mb-1 block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
            Verification
          </label>
          <SearchableSelect
            value={verifiedFilter}
            onChange={(v) => setVerifiedFilter(v as typeof verifiedFilter)}
            placeholder="Verified & Unverified"
            options={[
              { label: 'Verified only', value: 'verified' },
              { label: 'Unverified only', value: 'unverified' },
            ]}
          />
        </div>
      </div>

      {/* Grid */}
      <div className="overflow-x-auto rounded-lg border" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}>
        <table className="text-xs">
          <thead>
            <tr style={{ backgroundColor: 'var(--bg-hover)' }}>
              <th className="px-3 py-2 text-left font-medium" style={{ color: 'var(--text-secondary)', ...stickyStyle('sNo', 'var(--bg-hover)', true) }}>
                S.No
              </th>
              <th className="px-3 py-2 text-left font-medium" style={{ color: 'var(--text-secondary)', ...stickyStyle('employeeCode', 'var(--bg-hover)', true) }}>
                Employee Code
              </th>
              <th className="px-3 py-2 text-left font-medium" style={{ color: 'var(--text-secondary)', ...stickyStyle('refCode', 'var(--bg-hover)', true) }}>
                Ref Code
              </th>
              <th className="px-3 py-2 text-left font-medium" style={{ color: 'var(--text-secondary)', ...stickyStyle('employeeName', 'var(--bg-hover)', true) }}>
                Employee Name
              </th>
              <th className="px-3 py-2 text-left font-medium" style={{ color: 'var(--text-secondary)', ...stickyStyle('department', 'var(--bg-hover)', true) }}>
                Department
              </th>
              {dayList.map((d) => (
                <th key={d} className="px-2 py-2 text-center font-medium" style={{ color: 'var(--text-secondary)', minWidth: 34 }}>
                  {d}
                </th>
              ))}
              <th
                className="px-3 py-2 text-center font-medium"
                style={{
                  color: 'var(--text-secondary)',
                  position: 'sticky',
                  right: 0,
                  minWidth: 110,
                  zIndex: 3,
                  backgroundColor: 'var(--bg-hover)',
                  boxShadow: '-1px 0 0 var(--border-main)',
                }}
              >
                Verify
              </th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={numDays + 6} className="px-4 py-8 text-center" style={{ color: 'var(--text-secondary)' }}>
                  Loading...
                </td>
              </tr>
            ) : data.length === 0 ? (
              <tr>
                <td colSpan={numDays + 6}>
                  <EmptyState title="No attendance data for this month" description="Nothing has been recorded yet for this period." />
                </td>
              </tr>
            ) : filteredData.length === 0 ? (
              <tr>
                <td colSpan={numDays + 6}>
                  <EmptyState
                    title="No employees match the current filters"
                    description="Try clearing the search, department, designation, type, or status filter."
                  />
                </td>
              </tr>
            ) : (
              filteredData.map((emp, idx) => {
                const byDate = new Map(emp.days.map((d) => [d.date.slice(0, 10), d]));
                const rowBg = idx % 2 === 1 ? 'var(--bg-subtle)' : 'var(--bg-card)';
                return (
                  <tr
                    key={emp.employeeId}
                    style={{ borderTop: '1px solid var(--border-main)', backgroundColor: rowBg }}
                    className="transition-colors"
                    onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'var(--bg-hover)')}
                    onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = rowBg)}
                  >
                    <td className="whitespace-nowrap px-3 py-1.5" style={{ color: 'var(--text-secondary)', ...stickyStyle('sNo', rowBg, false) }}>
                      {idx + 1}
                    </td>
                    <td className="whitespace-nowrap px-3 py-1.5" style={{ color: 'var(--text-primary)', ...stickyStyle('employeeCode', rowBg, false) }}>
                      {emp.oldEmployeeCode ?? '—'}
                    </td>
                    <td className="whitespace-nowrap px-3 py-1.5" style={{ color: 'var(--text-secondary)', ...stickyStyle('refCode', rowBg, false) }}>
                      {emp.employeeCode}
                    </td>
                    <td className="whitespace-nowrap px-3 py-1.5" style={{ color: 'var(--text-primary)', ...stickyStyle('employeeName', rowBg, false) }}>
                      <Link
                        href={`/workforce/attendance/overview?employeeId=${emp.employeeId}&year=${year}&month=${month}`}
                        title={emp.name.length > 18 ? `${emp.name} — open day-by-day overview` : 'Open day-by-day overview'}
                        className="hover:underline"
                      >
                        {emp.name}
                      </Link>
                    </td>
                    <td className="whitespace-nowrap px-3 py-1.5" style={{ color: 'var(--text-secondary)', ...stickyStyle('department', rowBg, false) }} title={emp.department ?? undefined}>
                      {emp.department ?? '—'}
                    </td>
                    {dayList.map((d) => {
                      const iso = isoDate(year, month, d);
                      const day = byDate.get(iso);
                      const status = dayStatus(day);
                      const { bg, fg, text } = cellContent(status);
                      return (
                        <td
                          key={d}
                          title={cellTooltip(day, iso)}
                          className="px-1 py-1.5 text-center"
                          style={{ backgroundColor: bg, color: fg, minWidth: 34 }}
                        >
                          {text}
                        </td>
                      );
                    })}
                    <td
                      className="px-2 py-1.5 text-center"
                      style={{
                        position: 'sticky',
                        right: 0,
                        minWidth: 110,
                        zIndex: 1,
                        backgroundColor: rowBg,
                        boxShadow: '-1px 0 0 var(--border-main)',
                      }}
                    >
                      <div className="flex items-center justify-center gap-1.5">
                        <StatusBadge tone={emp.summary?.verifiedAt ? 'success' : 'neutral'} dot size="sm">
                          {emp.summary?.verifiedAt ? 'Verified' : 'Unverified'}
                        </StatusBadge>
                        <button
                          onClick={() => toggleEmployeeVerified(emp)}
                          disabled={verifyingEmployeeId === emp.employeeId}
                          title={emp.summary?.verifiedAt ? 'Mark unverified' : 'Mark verified'}
                          aria-label={emp.summary?.verifiedAt ? 'Mark unverified' : 'Mark verified'}
                          className="inline-flex h-6 w-6 items-center justify-center rounded-lg transition-colors hover:bg-[var(--bg-hover)] disabled:opacity-40"
                          style={{ color: emp.summary?.verifiedAt ? 'var(--text-secondary)' : 'var(--color-success)' }}
                        >
                          {emp.summary?.verifiedAt ? <RotateCcw size={13} /> : <CircleCheck size={15} />}
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Legend */}
      <div className="flex flex-wrap items-center gap-3 rounded-lg border p-3 text-xs" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}>
        <span className="font-medium" style={{ color: 'var(--text-primary)' }}>Legend:</span>
        {Object.entries(statusConfig)
          .filter(([key]) => key !== 'none')
          .map(([key, cfg]) => {
            const { bg, fg } = toneColors(DAY_TONE[key]);
            return (
              <div key={key} className="flex items-center gap-1.5">
                <span className="inline-flex h-5 w-5 items-center justify-center rounded text-[10px] font-semibold" style={{ backgroundColor: bg, color: fg }}>
                  {cfg.icon}
                </span>
                <span style={{ color: 'var(--text-secondary)' }}>{cfg.label}</span>
              </div>
            );
          })}
      </div>

      <FormModal
        title="Reopen Month"
        fields={reopenFields}
        initialValues={{}}
        isOpen={reopenModalOpen}
        onClose={() => setReopenModalOpen(false)}
        onSubmit={async (values) => {
          await runAction('/api/workforce/attendance/monthly/reopen', { year, month, reason: values.reason }, 'Reopened');
        }}
        submitLabel="Reopen"
      />
    </div>
  );
}

function FilterSelect({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: MasterOption[];
}) {
  return (
    <div className="w-40">
      <label className="mb-1 block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
        {label}
      </label>
      <SearchableSelect
        value={value}
        onChange={(v) => onChange(String(v))}
        placeholder={`All ${label}s`}
        options={options.map((o) => ({ label: o.name, value: o.name }))}
      />
    </div>
  );
}
