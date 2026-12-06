/**
 * Daily Attendance — one date's attendance across employees: a status
 * composition bar that doubles as the filter, a missing-out-punch callout,
 * and mark/correct/bulk actions on top of the same single-row POST.
 */

'use client';

import { usePersistedState } from '@/hooks/usePersistedState';
import { useState, useEffect, useCallback, useMemo, useRef, type ReactNode } from 'react';
import Link from 'next/link';
import { Camera, ChevronLeft, ChevronRight, CircleHelp, CircleX, Clock, ExternalLink, LogIn, TriangleAlert } from 'lucide-react';
import { DataTable, PersonPhoto, FormModal, KPICard, OverlayModal, StatusBadge, PageHeader, Button, useToast, attendanceStatusTone, leaveStatusTone, toneColors, type Column, type FieldDef } from '@/components/ui';
import MasterGroupTabs from '@/components/masters/MasterGroupTabs';
import { computeAttendanceMetrics, deriveAttendanceStatus } from '@/lib/attendanceCalc';
import { useTableFilters, type FilterDef } from '@/hooks/useTableFilters';
import { useEmployeeDirectory } from '@/hooks/useEmployeeDirectory';
import { empId } from '@/lib/employeeId';
import { ON_DUTY_COLOR, WFH_COLOR } from '@/lib/attendanceTypeColors';
import ResetFiltersButton from '@/components/ui/ResetFiltersButton';
import DateInput from '@/components/ui/DateInput';
import { POSE_LABEL } from '@/lib/faceScoring';
import { BulkStatusBar, BulkUploadModal, type TemplateRow } from '@/components/attendance/AttendanceBulkTools';
import { LiveOdLines, groupLiveOds, type LiveOdRow } from '@/components/attendance/LiveOdLine';

/** Left edge of the Late/Early/OT/LOM cluster — separates it from the In/Out/Work cluster with a subtle rule. */
const CLUSTER_DIVIDER = 'border-l border-[var(--border-main)]';

/** The four minute fields normally derived from in/out + shift. Typing into
 * one marks it a manual override — the server then saves it verbatim instead
 * of recomputing it. */
const METRIC_FIELDS = ['workingMinutes', 'lateMinutes', 'earlyOutMinutes', 'otMinutesCalculated'] as const;

/** Statuses the punches themselves decide — the edit modal keeps these in
 * step with the in/out times as HR keys them (a completed pair can't stay
 * "Missing punch"; 3 worked hours is a half day, not Present). Every other
 * status (On duty, Leave, Weekly off, …) is HR's call and is left alone. */
const PUNCH_DERIVED_STATUSES = new Set(['Present', 'HalfDay', 'Absent', 'MissingPunch']);

interface EmployeeOption {
  id: number;
  employeeCode: string;
  oldEmployeeCode?: string | null;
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

type SourceGroup = 'Matrix' | 'eSSL' | 'Biometric' | 'App/Web';
const SOURCE_GROUP_LABEL: Record<SourceGroup, string> = {
  Matrix: 'Matrix device',
  eSSL: 'eSSL device',
  Biometric: 'Biometric device',
  'App/Web': 'App / Web',
};
const SOURCE_GROUP_ORDER: SourceGroup[] = ['Matrix', 'eSSL', 'Biometric', 'App/Web'];

interface AttendanceRow {
  id: number;
  employeeId: number;
  date: string;
  status: string;
  inTime: string | null;
  outTime: string | null;
  workingMinutes: number;
  lateMinutes: number;
  /** Late-in to show: lateMinutes less the shift grace (from the API). */
  lateAfterGraceMinutes?: number;
  earlyOutMinutes: number;
  otMinutesCalculated: number;
  lomMinutes: number;
  /** Part of the early-out covered by punching in before the shift start — taken off when the LOM is approved. */
  earlyInCreditMinutes?: number;
  lomApprovalStatus?: string | null;
  lomApprovedMinutes?: number | null;
  otPayableMinutes: number;
  /** Job Info > Overtime allowed. OT is only calculated for eligible employees. */
  otEligible?: boolean;
  permissionExcusedMinutes?: number;
  permissionOverrideMinutes?: number | null;
  metricsManual?: boolean;
  /** An approved Work From Home request covers this day (the row itself stays Present). */
  wfh?: boolean;
  /** Days left per leave type; null without leave types or the leave permission. */
  leaveBalance?: { total: number; text: string } | null;
  remarks: string | null;
  inSource: string | null;
  outSource: string | null;
  /** Feed that wrote the row ('biometric' | 'app' | 'manual' …). */
  source?: string | null;
  /** Where the employee is expected to punch, by attendance site (API: attendanceSourceGroups.ts). */
  sourceGroup?: SourceGroup | null;
  /** Where today's punch actually came from: eSSL / Matrix / App / Web / Manual (empty = no punch). */
  sourceTags?: string[];
  /** Web punch selfie vs face photos: match | mismatch | noface | multiple | spoof | small | noprofile | error. */
  inPhotoCheck?: string | null;
  inPhotoScore?: number | null;
  outPhotoCheck?: string | null;
  outPhotoScore?: number | null;
  employee: { id: number; employeeCode: string; oldEmployeeCode?: string | null; firstName: string; lastName: string };
  shiftMaster: { id: number; code: string; name: string; startTime: string; endTime: string; graceMinutes: number } | null;
}

/** Late-in shown everywhere on this page: after the shift grace (the edit form keeps the raw minutes). */
const lateShown = (r: AttendanceRow) => r.lateAfterGraceMinutes ?? r.lateMinutes;

/** LOM as payroll will take it: the approved minutes once decided (rejected / revoked = none), else the calculated figure. */
const lomShown = (r: AttendanceRow) =>
  r.lomApprovalStatus === 'approved'
    ? r.lomApprovedMinutes ?? r.lomMinutes
    : r.lomApprovalStatus === 'rejected' || r.lomApprovalStatus === 'revoked'
    ? 0
    : r.lomMinutes;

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

const STATUS_LABELS: Record<string, string> = {
  Present: 'Present',
  OnDuty: 'On duty',
  HalfDay: 'Half day',
  Permission: 'Permission',
  MissingPunch: 'Missing punch',
  Absent: 'Absent',
  LOP: 'Loss of pay',
  Leave: 'On leave',
  WeeklyOff: 'Weekly off',
  Holiday: 'Holiday',
  NoRecord: 'No record',
};

/** Legend/bar order: at work first, then problems, then planned time off. */
const STATUS_ORDER = ['Present', 'OnDuty', 'HalfDay', 'Permission', 'MissingPunch', 'Absent', 'LOP', 'Leave', 'WeeklyOff', 'Holiday', 'NoRecord'];

// 'NoRecord' is a synthetic placeholder for "nothing to show yet" — never a
// status an admin manually assigns, so it's excluded from the picker.
const STATUS_OPTIONS = STATUS_ORDER.filter((s) => s !== 'NoRecord').map((s) => ({ label: STATUS_LABELS[s], value: s }));

const OUT_PUNCH_REASONS = ['Forgot to punch out', 'Biometric device issue', 'On duty outside office', 'Correction by HR'];

/** Local calendar date — the workplace's "today", not UTC's. */
function todayIso() {
  return new Date().toLocaleDateString('en-CA');
}

function addDays(iso: string, n: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

const WEEKDAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTH_NAMES_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

// Hand-formatted rather than toLocaleDateString('en-GB', {weekday:'long', ...}):
// Node's ICU data and the browser's can punctuate the same locale/options
// differently (comma after the weekday or not), which made this a server/
// client hydration mismatch — see the React hydration error this replaced.
function longDateLabel(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return `${WEEKDAY_NAMES[dt.getUTCDay()]}, ${d} ${MONTH_NAMES_LONG[m - 1]} ${y}`;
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
  return format12h(d.getUTCHours() * 60 + d.getUTCMinutes());
}

function format12h(totalMinutes: number): string {
  const hour = Math.floor(totalMinutes / 60);
  const minute = totalMinutes % 60;
  const period = hour >= 12 ? 'PM' : 'AM';
  const hour12 = hour % 12 === 0 ? 12 : hour % 12;
  return `${hour12}:${String(minute).padStart(2, '0')} ${period}`;
}

/** Stored wall-clock instant → "09:30" for a time input (UTC fields, same convention as above); '' when unset. */
function wallClockHHMM(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  return `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
}

function wallClockMinutes(iso: string): number {
  const d = new Date(iso);
  return d.getUTCHours() * 60 + d.getUTCMinutes();
}

/** "18:30" / "18:30:00" → minutes past midnight; null if unparseable. */
function hhmmToMinutes(hhmm: string | null | undefined): number | null {
  // Shift masters may carry "09.30" as well as "09:30".
  const m = /^(\d{1,2})[:.](\d{2})/.exec(hhmm ?? '');
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

/** A plain YYYY-MM-DD calendar date, not a UTC instant — format with timeZone: 'UTC' so it never shifts by a day for a viewer on a negative UTC offset. */
function isoDateLabel(iso: string): string {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
}

function statusColor(status: string): string {
  return toneColors(attendanceStatusTone(status)).fg;
}

function fullName(e: { firstName: string; lastName: string }): string {
  return `${e.firstName} ${e.lastName}`.trim();
}

function initials(e: { firstName: string; lastName: string }): string {
  return `${e.firstName?.[0] ?? ''}${e.lastName?.[0] ?? ''}`.toUpperCase() || '?';
}

// Bio = the biometric device, App = the mobile app, Web = the HRMS web punch (Clock In/Out).
const ENDPOINT_SOURCE_LABELS: Record<string, string> = { app: 'App', biometric: 'Bio', hrms: 'Web' };

/**
 * A punch's tag. The device sync writes rows without per-punch sources
 * (only the merge path fills inSource/outSource), so fall back to the row's
 * own feed when it is a device or app feed — manual entries stay untagged.
 */
function punchSource(endpoint: string | null, row: { source?: string | null }): string | null {
  if (endpoint) return endpoint;
  return row.source === 'biometric' || row.source === 'app' || row.source === 'hrms' ? row.source : null;
}

/**
 * Small "App"/"Bio"/"Web" tag under a punch time when the merge recorded
 * which feed supplied it. An 'hrms' tag is clickable — it's the only source
 * with a liveness selfie behind it, so `onViewPhoto` opens that evidence.
 */
function SourceTag({ source, onViewPhoto }: { source: string | null; onViewPhoto?: () => void }) {
  if (!source) return null;
  const label = ENDPOINT_SOURCE_LABELS[source] ?? source;
  const tagStyle = { borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-subtle)', color: 'var(--text-muted)' };
  if (source === 'hrms' && onViewPhoto) {
    return (
      <button
        onClick={onViewPhoto}
        title="View the camera check captured for this punch"
        className="mt-0.5 inline-flex cursor-pointer items-center gap-0.5 rounded border px-1 text-[10px] font-medium hover:opacity-70"
        style={tagStyle}
      >
        {label} <Camera className="h-2.5 w-2.5" />
      </button>
    );
  }
  return (
    <span className="mt-0.5 inline-block rounded border px-1 text-[10px] font-medium" style={tagStyle}>
      {label}
    </span>
  );
}

/** Punch photo results HR should look at — the punch went through, but the selfie is questionable. */
const PHOTO_WARNINGS: Record<string, string> = {
  mismatch: "Punch photo doesn't match the employee's face photos",
  noface: 'No face found in the punch photo',
  multiple: 'More than one face in the punch photo',
  spoof: 'Punch photo looks like a photo of a photo or a screen',
  small: 'Face too small in the punch photo to check',
};

function PhotoWarning({ check, score, onView }: { check?: string | null; score?: number | null; onView: () => void }) {
  if (!check || !PHOTO_WARNINGS[check]) return null;
  const text = PHOTO_WARNINGS[check] + (score != null ? ` (similarity ${Math.round(score * 100)}%)` : '') + ' — click to review';
  return (
    <button onClick={onView} title={text} aria-label={text} className="mt-0.5 inline-flex cursor-pointer items-center gap-0.5 rounded border px-1 text-[10px] font-semibold hover:opacity-80" style={{ borderColor: 'var(--color-warning)', backgroundColor: 'var(--color-warning-bg)', color: 'var(--color-warning-text)' }}>
      <TriangleAlert className="h-2.5 w-2.5" /> Invalid photo
    </button>
  );
}

/** One line under each photo in the review popup: what the automatic check found. */
function PhotoCheckNote({ check, score, matched }: { check?: string | null; score?: number | null; matched?: string | null }) {
  if (!check) return null;
  const label = PHOTO_WARNINGS[check] ?? (check === 'match' ? "Matches the employee's face photos" : check === 'noprofile' ? 'No face photos or usable profile photo to compare with' : check === 'fingerprint' ? 'Verified by fingerprint on the registered phone — no photo' : 'Not checked');
  const warn = !!PHOTO_WARNINGS[check];
  // Which photo the score came from: an enrolled pose, a learned punch, or the profile photo (nothing enrolled yet).
  const against = !matched ? null
    : matched === 'profile' ? 'compared with the profile photo — no face photos enrolled yet'
    : `closest: ${(POSE_LABEL[matched] ?? matched).toLowerCase()} photo`;
  return (
    <div className="flex flex-col items-center gap-1 text-center">
      {warn && (
        <span className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold" style={{ backgroundColor: 'var(--color-danger-bg)', color: 'var(--color-danger)' }}>
          <CircleX className="h-3 w-3" /> Invalid photo
        </span>
      )}
      <p className="text-xs font-medium" style={{ color: warn ? 'var(--color-warning-text)' : 'var(--text-muted)' }}>
        {label}{score != null ? ` · similarity ${Math.round(score * 100)}%` : ''}
      </p>
      {against && <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>{against}</p>}
    </div>
  );
}

/** Tinted only when non-zero (DataTable already dims the zeros), so the eye lands on rows that lost or earned time. */
/** Shown in the OT columns of an employee who is not OT-eligible. */
function NotOtEligible() {
  return <span className="text-[11px] italic" style={{ color: 'var(--text-muted)' }} title="Overtime is not calculated for this employee (Job Info > Overtime allowed is off)">Not eligible for OT</span>;
}

function MinutesCell({ value, color }: { value: number; color: string }) {
  if (!value) return <>0</>;
  return <span className="font-medium" style={{ color }}>{value}</span>;
}

function WhySection({ title, error, empty, children }: { title: string; error: string | null; empty: string; children: ReactNode }) {
  return (
    <div>
      <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--text-secondary)' }}>
        {title}
      </h3>
      {error ? (
        <p className="text-sm italic" style={{ color: 'var(--text-secondary)' }}>{error}</p>
      ) : children ?? (
        <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>{empty}</p>
      )}
    </div>
  );
}

const inputStyle = { backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)', borderColor: 'var(--border-main)' };

export default function DailyAttendancePage() {
  const toast = useToast();
  const [date, setDate] = usePersistedState('date', todayIso());

  // ?date=YYYY-MM-DD deep-links a specific day (the Attendance Overview page
  // links here per row); ?employeeId= narrows the table to that person and
  // opens their row for editing once the day's records arrive. Read once on
  // mount, client-side only.
  const deepLinkEmployeeRef = useRef<number | null>(null);
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const q = params.get('date');
    if (q && /^\d{4}-\d{2}-\d{2}$/.test(q)) setDate(q);
    const emp = Number(params.get('employeeId'));
    if (emp > 0) deepLinkEmployeeRef.current = emp;
  }, []);

  // Wall-clock minutes now, for "as of" and the at-work vs missing-out split.
  // Set after mount (not during render) so server and client markup agree.
  const [nowMinutes, setNowMinutes] = useState<number | null>(null);
  useEffect(() => {
    const tick = () => {
      const d = new Date();
      setNowMinutes(d.getHours() * 60 + d.getMinutes());
    };
    tick();
    const t = setInterval(tick, 60_000);
    return () => clearInterval(t);
  }, []);

  const [allRecords, setRecords] = useState<AttendanceRow[]>([]);
  // Live On-Duty of this date, by employee: one OD line under their row (src/lib/liveOnDuty.ts).
  const [liveOds, setLiveOds] = useState<Map<number, LiveOdRow[]>>(new Map());
  // Dashboard drill-down links (?unitId=&departmentId=&shiftId=&onlyEmployeeId=)
  // narrow the whole page — KPIs and table — to the dashboard's selection,
  // matched on the employee's current placement. "Show everyone" clears it.
  const scopeDir = useEmployeeDirectory();
  const [dashScope, setDashScope] = useState<{ unitId?: number; departmentId?: number; shiftId?: number; employeeId?: number } | null>(null);
  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    const n = (k: string) => (Number(p.get(k)) > 0 ? Number(p.get(k)) : undefined);
    const s = { unitId: n('unitId'), departmentId: n('departmentId'), shiftId: n('shiftId'), employeeId: n('onlyEmployeeId') };
    // eslint-disable-next-line react-hooks/set-state-in-effect -- read once from the URL after mount
    if (Object.values(s).some((v) => v !== undefined)) setDashScope(s);
  }, []);
  const records = useMemo(() => {
    if (!dashScope) return allRecords;
    return allRecords.filter((r) => {
      const o = scopeDir.byId.get(r.employeeId);
      if (dashScope.employeeId !== undefined && r.employeeId !== dashScope.employeeId) return false;
      if (dashScope.unitId !== undefined && o?.unitId !== dashScope.unitId) return false;
      if (dashScope.departmentId !== undefined && o?.departmentId !== dashScope.departmentId) return false;
      if (dashScope.shiftId !== undefined && o?.shiftId !== dashScope.shiftId) return false;
      return true;
    });
  }, [allRecords, dashScope, scopeDir]);
  const [employees, setEmployees] = useState<EmployeeOption[]>([]);
  const [shiftMasters, setShiftMasters] = useState<ShiftMasterOption[]>([]);
  // Leave types for status = Leave (the leave is entered and its balance deducted).
  const [leaveTypes, setLeaveTypes] = useState<{ id: number; name: string; isActive?: boolean }[]>([]);
  const [loading, setLoading] = useState(true);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingRow, setEditingRow] = useState<AttendanceRow | null>(null);
  const [initialValues, setInitialValues] = useState<Record<string, string | number | boolean | undefined>>({});
  // Minute fields the user typed into directly — saved verbatim, and they
  // opt out of the in/out-triggered recalc. Reset per modal open.
  const [manualFields, setManualFields] = useState<Set<string>>(new Set());
  // True once HR picks a status by hand in the open modal — from then on a
  // time edit must not overwrite their choice with the derived one.
  const statusTouchedRef = useRef(false);

  const [whyRow, setWhyRow] = useState<AttendanceRow | null>(null);
  const [whyLoading, setWhyLoading] = useState(false);
  const [whyResult, setWhyResult] = useState<WhyResult | null>(null);

  // Liveness selfie(s) from an HRMS-sourced punch — fetched on demand so the
  // list response never has to carry base64 photos for every row.
  const [photoRow, setPhotoRow] = useState<AttendanceRow | null>(null);
  const [photoLoading, setPhotoLoading] = useState(false);
  const [photoResult, setPhotoResult] = useState<{ inPhoto: string | null; outPhoto: string | null; inPhotoMatch: string | null; outPhotoMatch: string | null; facePhoto: string | null } | null>(null);

  const fetchHrmsPhotos = useCallback(async (row: AttendanceRow) => {
    setPhotoRow(row);
    setPhotoLoading(true);
    setPhotoResult(null);
    try {
      const res = await fetch(`/api/workforce/attendance/hrms-punch-photo?employeeId=${row.employeeId}&date=${row.date.slice(0, 10)}`);
      const json = await res.json();
      if (res.ok) setPhotoResult({ inPhoto: json.inPhoto, outPhoto: json.outPhoto, inPhotoMatch: json.inPhotoMatch ?? null, outPhotoMatch: json.outPhotoMatch ?? null, facePhoto: json.facePhoto ?? null });
    } finally {
      setPhotoLoading(false);
    }
  }, []);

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
    fetch('/api/employees?limit=5000&view=options')
      .then((r) => r.json())
      .then((json: { data: EmployeeOption[] }) => setEmployees(json.data ?? []))
      .catch(() => {});
    fetch('/api/masters/shift-masters?limit=100')
      .then((r) => r.json())
      .then((json: { data: ShiftMasterOption[] }) => setShiftMasters(json.data ?? []))
      .catch(() => {});
    fetch('/api/masters/leave-masters?limit=500')
      .then((r) => (r.ok ? r.json() : { data: [] }))
      .then((json: { data?: { id: number; name: string; isActive?: boolean }[] }) => setLeaveTypes((json.data ?? []).filter((t) => t.isActive !== false)))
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
      // Live OD lines are extra: a failure there must not hide the attendance.
      const [res, odJson] = await Promise.all([
        fetch(`/api/workforce/attendance/daily?date=${date}`),
        fetch(`/api/workforce/attendance/live-od?from=${date}&to=${date}`)
          .then((r) => (r.ok ? r.json() : { data: [] }))
          .catch(() => ({ data: [] })) as Promise<{ data?: LiveOdRow[] }>,
      ]);
      if (!res.ok) throw new Error('Failed to fetch');
      const json: { data: AttendanceRow[] } = await res.json();
      if (seq !== fetchSeqRef.current) return;
      setRecords(json.data);
      setLiveOds(groupLiveOds(odJson.data ?? []));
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

  const today = todayIso();
  const isToday = date === today;

  const goToDate = (next: string) => {
    if (!next || next > today) return;
    setDate(next);
    setStatusFilter('');
    setSelectedIds(new Set());
  };

  /**
   * An in-punch with no out-punch is only a problem once the shift is over:
   * on today's date, before shift end + 30 min, that person is simply still
   * at work. Past dates, or rows with no shift end to compare to, count as
   * missing straight away.
   */
  const isAtWork = useCallback(
    (r: AttendanceRow) => {
      if (!r.inTime || r.outTime || !isToday || nowMinutes === null) return false;
      const end = hhmmToMinutes(r.shiftMaster?.endTime);
      const start = hhmmToMinutes(r.shiftMaster?.startTime);
      if (end === null) return true;
      // Night shift ends tomorrow — always still "at work" today.
      if (start !== null && end <= start) return true;
      return nowMinutes < end + 30;
    },
    [isToday, nowMinutes]
  );
  const needsOutPunch = useCallback((r: AttendanceRow) => !!r.inTime && !r.outTime && !isAtWork(r), [isAtWork]);

  const employeeOptions = employees.map((e) => ({
    label: `${empId(e)} — ${e.firstName} ${e.lastName}`,
    value: e.id,
  }));

  const shiftOptions = shiftMasters.map((s) => ({
    label: `${s.code} — ${s.name} (${s.startTime}–${s.endTime}, grace ${s.graceMinutes}m)`,
    value: s.id,
  }));

  // A synthetic "No record" placeholder (negative id) being edited is really
  // a fresh mark, not a correction of something that existed — only a real
  // row (positive id) counts as "correcting".
  const isCorrection = !!editingRow && editingRow.id > 0;

  const fields: FieldDef[] = [
    { name: 'employeeId', label: 'Employee', type: 'select', required: true, options: employeeOptions, disabled: !!editingRow },
    { name: 'shiftMasterId', label: 'Shift', type: 'select', options: shiftOptions, helpText: 'Pre-fills from the employee roster when unset — drives late/early/OT/LOM' },
    { name: 'status', label: 'Status', type: 'select', required: true, options: STATUS_OPTIONS },
    {
      name: 'leaveMasterId',
      label: 'Leave type',
      type: 'select',
      options: leaveTypes.map((t) => ({ value: t.id, label: t.name })),
      showIf: (v) => v.status === 'Leave',
      helpText: 'The leave is entered as approved and the balance deducted',
    },
    { name: 'leaveHalfDay', label: 'Half day leave', type: 'checkbox', showIf: (v) => v.status === 'Leave' },
    { name: 'inTime', label: 'In Time', type: 'time', helpText: 'e.g. 09:30' },
    { name: 'outTime', label: 'Out Time', type: 'time', helpText: 'e.g. 18:40' },
    { name: 'workingMinutes', label: 'Working Minutes', type: 'number', helpText: 'Auto-calculated from in/out + shift — type a value to override' },
    { name: 'lateMinutes', label: 'Late Minutes', type: 'number', helpText: 'Minutes after shift start, before grace (grace is taken off in the table and in LOM). Auto-calculated from in/out + shift — type a value to override' },
    { name: 'earlyOutMinutes', label: 'Early-Out Minutes', type: 'number', helpText: 'Auto-calculated from in/out + shift — type a value to override' },
    { name: 'otMinutesCalculated', label: 'OT Minutes (raw)', type: 'number', helpText: 'Auto-calculated from in/out + shift — type a value to override' },
    { name: 'permissionMinutes', label: 'Permission (min)', type: 'number', helpText: 'Excused from LOM — approved requests fill this; edit to set the day\'s total manually' },
    { name: 'remarks', label: 'Remarks', type: 'textarea', required: isCorrection, helpText: isCorrection ? 'Required when correcting a record' : undefined },
  ];

  /**
   * Live recalc for the form: editing In/Out/Shift recomputes the four
   * minute fields with the same helper the server uses — except fields
   * flagged manual, which keep the typed value. Typing into a metric field
   * flags it manual. The Status follows the punches too, while it's one the
   * punches decide (see PUNCH_DERIVED_STATUSES) and HR hasn't picked one by
   * hand: both punches → Present / Half day / Absent by worked minutes
   * (same threshold as biometric sync), one punch → Missing punch.
   */
  const handleAttendanceFieldChange = useCallback(
    (
      name: string,
      _value: string | number | boolean,
      values: Record<string, string | number | boolean | undefined>
    ) => {
      if (name === 'status') {
        statusTouchedRef.current = true;
        return;
      }
      if ((METRIC_FIELDS as readonly string[]).includes(name)) {
        setManualFields((prev) => new Set(prev).add(name));
        return;
      }
      if (name !== 'inTime' && name !== 'outTime' && name !== 'shiftMasterId') return;
      const autoStatus = !statusTouchedRef.current && PUNCH_DERIVED_STATUSES.has(String(values.status ?? ''));
      const sm = shiftMasters.find((s) => s.id === Number(values.shiftMasterId));
      const inT = values.inTime ? String(values.inTime) : '';
      const outT = values.outTime ? String(values.outTime) : '';
      if (!inT || !outT) {
        // One punch without the other is a missing punch, whatever the day
        // read before. Neither punch says nothing — HR may be marking a
        // punch-less Present/Absent on purpose.
        return autoStatus && (inT || outT) ? { status: 'MissingPunch' } : undefined;
      }
      const patch: Record<string, number | string> = {};
      if (!sm) {
        // No shift to measure late/early/OT against — but working minutes
        // (out - in, overnight-aware) still compute.
        if (!manualFields.has('workingMinutes')) {
          const [ih, im] = inT.split(':').map(Number);
          const [oh, om] = outT.split(':').map(Number);
          let w = oh * 60 + om - (ih * 60 + im);
          if (w < 0) w += 24 * 60;
          patch.workingMinutes = Math.max(0, w);
        }
      } else {
        const computed = computeAttendanceMetrics(
          `${date}T${inT}:00.000Z`,
          `${date}T${outT}:00.000Z`,
          { startTime: sm.startTime, endTime: sm.endTime, graceMinutes: sm.graceMinutes }
        );
        for (const k of METRIC_FIELDS) if (!manualFields.has(k)) patch[k] = computed[k];
      }
      if (autoStatus) {
        // A hand-typed Working Minutes is authoritative for the status too.
        const worked = patch.workingMinutes ?? values.workingMinutes;
        patch.status = deriveAttendanceStatus(Number(worked) || 0);
      }
      return Object.keys(patch).length ? patch : undefined;
    },
    [shiftMasters, date, manualFields]
  );

  const handleAdd = () => {
    setEditingRow(null);
    setManualFields(new Set());
    statusTouchedRef.current = false;
    setInitialValues({ date, status: 'Present', workingMinutes: 0, lateMinutes: 0, earlyOutMinutes: 0, otMinutesCalculated: 0 });
    setModalOpen(true);
  };

  const handleEdit = (row: AttendanceRow) => {
    setEditingRow(row);
    const inT = wallClockHHMM(row.inTime);
    const outT = wallClockHHMM(row.outTime);
    const sm = row.shiftMaster;
    // A row whose metrics were keyed by hand keeps them exactly as stored
    // (all four flagged manual — the banner explains it). Every other row
    // gets a fresh compute on open, so stale stored values self-heal on
    // the next save instead of silently persisting.
    const isManualRow = !!row.metricsManual;
    setManualFields(isManualRow ? new Set(METRIC_FIELDS) : new Set());
    statusTouchedRef.current = false;
    const fresh =
      !isManualRow && inT && outT && sm
        ? computeAttendanceMetrics(
            `${date}T${inT}:00.000Z`,
            `${date}T${outT}:00.000Z`,
            { startTime: sm.startTime, endTime: sm.endTime, graceMinutes: sm.graceMinutes }
          )
        : null;
    // A stored "Missing punch" that in fact has both punches (an out-punch
    // added without the status being updated) can't be right — open it on
    // the status those punches imply, so the next save heals it.
    const workedMinutes = fresh?.workingMinutes ?? row.workingMinutes;
    const healedStatus =
      row.status === 'MissingPunch' && inT && outT ? deriveAttendanceStatus(workedMinutes) : row.status;
    setInitialValues({
      employeeId: row.employeeId,
      shiftMasterId: row.shiftMaster?.id ?? '',
      // A placeholder row (negative id — no record saved yet, shown as Absent /
      // No record) opens on 'Present', same as a brand-new mark.
      status: row.id < 0 || healedStatus === 'NoRecord' ? 'Present' : healedStatus,
      inTime: inT,
      outTime: outT,
      workingMinutes: fresh?.workingMinutes ?? row.workingMinutes,
      lateMinutes: fresh?.lateMinutes ?? row.lateMinutes,
      earlyOutMinutes: fresh?.earlyOutMinutes ?? row.earlyOutMinutes,
      otMinutesCalculated: fresh?.otMinutesCalculated ?? row.otMinutesCalculated,
      // Prefill with the day's effective excused minutes (manual override
      // when one was already set, else the approved-request sum) so the
      // field shows what LOM is currently deducting.
      permissionMinutes: row.permissionOverrideMinutes ?? row.permissionExcusedMinutes ?? 0,
      remarks: row.remarks ?? '',
    });
    setModalOpen(true);
  };

  const handleSubmit = async (values: Record<string, string | number | boolean>) => {
    // Leave goes through the leave entry: approved at once, balance deducted,
    // the day linked to it (same engine as the bulk status bar).
    if (values.status === 'Leave') {
      if (!values.leaveMasterId) throw new Error('Pick the leave type');
      const res = await fetch('/api/workforce/attendance/bulk', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'select',
          dryRun: false,
          items: [{
            employeeId: Number(values.employeeId),
            date,
            status: 'Leave',
            leaveMasterId: Number(values.leaveMasterId),
            halfDay: !!values.leaveHalfDay,
            remarks: values.remarks ? String(values.remarks) : null,
          }],
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) throw new Error(json?.error ?? 'Save failed');
      const r = json?.results?.[0];
      if (r?.result === 'error') throw new Error(r.message ?? 'Save failed');
      fetchData();
      return;
    }
    const payload = {
      employeeId: Number(values.employeeId),
      date,
      shiftMasterId: values.shiftMasterId ? Number(values.shiftMasterId) : null,
      status: values.status,
      inTime: values.inTime ? `${date}T${values.inTime}:00.000Z` : null,
      outTime: values.outTime ? `${date}T${values.outTime}:00.000Z` : null,
      workingMinutes: Number(values.workingMinutes) || 0,
      lateMinutes: Number(values.lateMinutes) || 0,
      earlyOutMinutes: Number(values.earlyOutMinutes) || 0,
      otMinutesCalculated: Number(values.otMinutesCalculated) || 0,
      manualMetrics: manualFields.size > 0,
      // Only sent when the user actually changed the prefilled value — an
      // untouched field means "keep deriving from approved requests", not
      // "freeze the current number as an override".
      ...(Number(values.permissionMinutes) || 0) !== (Number(initialValues.permissionMinutes) || 0)
        ? { permissionOverrideMinutes: Number(values.permissionMinutes) || 0 }
        : {},
      remarks: values.remarks || null,
    };

    // A synthetic "No record" row (negative id, see the API's placeholder)
    // has nothing to PUT against yet — the POST route upserts on
    // [employeeId, date] regardless, so it's the right call for both a
    // brand-new mark and turning a placeholder into a real row.
    const isRealRow = !!editingRow && editingRow.id > 0;
    const url = isRealRow ? `/api/workforce/attendance/daily/${editingRow!.id}` : '/api/workforce/attendance/daily';
    const method = isRealRow ? 'PUT' : 'POST';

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

  const [statusFilter, setStatusFilter] = usePersistedState('status', '');
  const [search, setSearch] = usePersistedState('search', '');
  // ?status= carries a dashboard KPI's own filter (__punchedIn, __absent, …) or an exact status.
  useEffect(() => {
    const st = new URLSearchParams(window.location.search).get('status');
    if (st && /^[A-Za-z_]{1,24}$/.test(st)) setStatusFilter(st);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once on mount
  }, []);

  const statusCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const r of records) counts[r.status] = (counts[r.status] ?? 0) + 1;
    return counts;
  }, [records]);
  const presentStatuses = STATUS_ORDER.filter((s) => statusCounts[s]);
  // Anything the API returns that STATUS_ORDER doesn't know still gets a segment.
  const extraStatuses = Object.keys(statusCounts).filter((s) => !STATUS_ORDER.includes(s));
  const barStatuses = [...presentStatuses, ...extraStatuses];
  const punchedIn = records.filter((r) => r.inTime).length;
  const missingOut = records.filter(needsOutPunch);
  const lateCount = records.filter((r) => lateShown(r) > 0).length;
  const lateMinutesTotal = records.reduce((a, r) => a + lateShown(r), 0);
  // Punched / expected per source — shows whose device or app data is missing.
  const sourceSummary = useMemo(() => {
    const by = new Map<SourceGroup, { total: number; punched: number }>();
    for (const r of records) {
      if (!r.sourceGroup) continue;
      const g = by.get(r.sourceGroup) ?? { total: 0, punched: 0 };
      g.total += 1;
      if (r.inTime || r.outTime) g.punched += 1;
      by.set(r.sourceGroup, g);
    }
    return SOURCE_GROUP_ORDER.filter((s) => by.has(s)).map((s) => ({ group: s, ...by.get(s)! }));
  }, [records]);

  /**
   * Group filters a dashboard KPI links here with (?status=__punchedIn …) and
   * this page's own KPI cards toggle — wider than one exact status.
   */
  const GROUP_FILTERS: Record<string, { label: string; test: (r: AttendanceRow) => boolean }> = useMemo(() => ({
    __punchedIn: { label: 'Punched in', test: (r) => !!r.inTime },
    __present: { label: 'Present', test: (r) => ['Present', 'HalfDay', 'OnDuty'].includes(r.status) && !(lateShown(r) > 0) },
    __late: { label: 'Late arrivals', test: (r) => lateShown(r) > 0 },
    __absent: { label: 'Absent / loss of pay', test: (r) => ['Absent', 'LOP'].includes(r.status) },
    __leave: { label: 'On leave', test: (r) => ['Leave', 'Permission'].includes(r.status) },
    __absentLeave: { label: 'Absent / on leave', test: (r) => ['Absent', 'LOP', 'Leave'].includes(r.status) },
    __missingOut: { label: 'Missing out-punch', test: (r) => needsOutPunch(r) },
  }), [needsOutPunch]);
  const groupFilter = GROUP_FILTERS[statusFilter];

  const statusFilteredRecords = useMemo(() => {
    const q = search.trim().toLowerCase();
    return records.filter(
      (r) =>
        (!statusFilter || (groupFilter ? groupFilter.test(r) : r.status === statusFilter)) &&
        (!q || fullName(r.employee).toLowerCase().includes(q) || r.employee.employeeCode.toLowerCase().includes(q) || (r.employee.oldEmployeeCode ?? '').toLowerCase().includes(q))
    );
  }, [records, statusFilter, search, groupFilter]);

  // Dropdown filters compose with the status legend + search above: Department /
  // Designation / Employee Type come from the employee directory (rows carry only
  // an employee id), Shift from the row, Exceptions are overlapping flags.
  const directory = useEmployeeDirectory();
  const hasDirectory = directory.byId.size > 0;
  const filterDefs = useMemo<FilterDef<AttendanceRow>[]>(() => {
    const org = (r: AttendanceRow) => directory.byId.get(r.employeeId);
    return [
      ...(hasDirectory
        ? ([
            { key: 'department', label: 'Departments', get: (r) => org(r)?.department },
            { key: 'designation', label: 'Designations', get: (r) => org(r)?.designation },
            { key: 'employeeType', label: 'Employee Types', get: (r) => org(r)?.employeeType },
            { key: 'unit', label: 'Units', get: (r) => org(r)?.unit },
          ] as FilterDef<AttendanceRow>[])
        : []),
      { key: 'shift', label: 'Shifts', get: (r) => r.shiftMaster?.name },
      {
        // Expected source by attendance site (Matrix / eSSL / App / Web), plus where
        // the punch actually came from. With Exceptions → No punch: whose data is missing.
        key: 'source',
        label: 'Sources',
        options: [
          ...SOURCE_GROUP_ORDER.map((s) => ({ value: `group:${s}`, label: SOURCE_GROUP_LABEL[s], test: (r: AttendanceRow) => r.sourceGroup === s })),
          { value: 'via:App', label: 'Punched via App', test: (r: AttendanceRow) => !!r.sourceTags?.includes('App') },
          { value: 'via:Web', label: 'Punched via Web', test: (r: AttendanceRow) => !!r.sourceTags?.includes('Web') },
          { value: 'via:Manual', label: 'Marked manually', test: (r: AttendanceRow) => !!r.sourceTags?.includes('Manual') },
        ],
      },
      {
        key: 'exceptions',
        label: 'Exceptions',
        options: [
          { value: 'late', label: 'Late', test: (r) => lateShown(r) > 0 },
          { value: 'early', label: 'Early Out', test: (r) => r.earlyOutMinutes > 0 },
          { value: 'lom', label: 'LOM', test: (r) => lomShown(r) > 0 },
          { value: 'ot', label: 'OT', test: (r) => r.otMinutesCalculated > 0 || r.otPayableMinutes > 0 },
          { value: 'missing', label: 'Missing Punch', test: (r) => r.status === 'MissingPunch' || !r.inTime !== !r.outTime },
          { value: 'nopunch', label: 'No punch', test: (r) => !r.inTime && !r.outTime },
          { value: 'manual', label: 'Manual override', test: (r) => !!r.metricsManual },
        ],
      },
    ];
  }, [directory, hasDirectory]);
  const tableFilters = useTableFilters(statusFilteredRecords, filterDefs);
  const filteredRecords = tableFilters.filtered;
  const filteredStatuses = new Set(filteredRecords.map((r) => r.status));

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

  // Excel bulk upload of the rows in view (AttendanceBulkTools).
  const [uploadOpen, setUploadOpen] = useState(false);
  const selectedRows = filteredRecords.filter((r) => visibleSelectedIds.has(r.id));
  const selectedMissingOut = selectedRows.filter(needsOutPunch);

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
  const postRows = async (targets: AttendanceRow[], build: (row: AttendanceRow) => Record<string, unknown>) => {
    const results = await Promise.allSettled(
      targets.map((row) =>
        fetch('/api/workforce/attendance/daily', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            employeeId: row.employeeId,
            date,
            shiftMasterId: row.shiftMaster?.id ?? null,
            status: row.status,
            inTime: row.inTime,
            outTime: row.outTime,
            workingMinutes: row.workingMinutes,
            lateMinutes: row.lateMinutes,
            earlyOutMinutes: row.earlyOutMinutes,
            otMinutesCalculated: row.otMinutesCalculated,
            remarks: row.remarks,
            ...build(row),
          }),
        }).then(async (res) => {
          if (!res.ok) {
            const err = await res.json().catch(() => ({}));
            throw new Error(`${empId(row.employee)} — ${err.error ?? 'failed'}`);
          }
        })
      )
    );
    return results.filter((r): r is PromiseRejectedResult => r.status === 'rejected');
  };

  const reportFailures = (total: number, failed: PromiseRejectedResult[], success: string) => {
    if (failed.length === 0) {
      toast.success(success);
      return;
    }
    const firstReason = failed[0].reason instanceof Error ? failed[0].reason.message : 'failed';
    toast.error(`${total - failed.length} updated, ${failed.length} failed. ${firstReason}${failed.length > 1 ? ` (+${failed.length - 1} more)` : ''}`);
  };

  // The rows in view, for the bulk upload sheet (current values filled in).
  const uploadTemplateRows = (): TemplateRow[] =>
    filteredRecords.map((r) => ({
      empId: empId(r.employee),
      name: fullName(r.employee),
      date,
      shift: r.shiftMaster?.name ?? null,
      status: r.status === 'NoRecord' ? '' : r.status,
      inTime: r.inTime ? r.inTime.slice(11, 16) : null,
      outTime: r.outTime ? r.outTime.slice(11, 16) : null,
      remarks: r.remarks,
      leaveBalance: r.leaveBalance?.text ?? null,
      otMinutes: r.otEligible === false ? null : r.otMinutesCalculated,
      permissionMinutes: r.permissionExcusedMinutes ?? 0,
      lomMinutes: lomShown(r),
    }));

  // ── Add out-punch ────────────────────────────────────────────────────────
  const [outTargets, setOutTargets] = useState<AttendanceRow[]>([]);
  const [outTime, setOutTime] = useState('');
  const [outReason, setOutReason] = useState(OUT_PUNCH_REASONS[0]);
  const [outError, setOutError] = useState('');
  const [outSubmitting, setOutSubmitting] = useState(false);

  const openOutPunch = (targets: AttendanceRow[]) => {
    if (!targets.length) return;
    setOutTargets(targets);
    // Pre-fill the shift end only when it's after every in-punch; otherwise leave it for HR to type.
    const shiftEnd = targets[0].shiftMaster?.endTime?.slice(0, 5) ?? '18:30';
    const endMins = hhmmToMinutes(shiftEnd);
    const latestIn = Math.max(...targets.map((r) => (r.inTime ? wallClockMinutes(r.inTime) : 0)));
    setOutTime(endMins !== null && endMins > latestIn ? shiftEnd : '');
    setOutReason(OUT_PUNCH_REASONS[0]);
    setOutError('');
  };

  /**
   * The out time goes up as an explicit-UTC ISO string so it lands on the
   * same wall-clock convention formatWallClockTime reads back — a bare
   * "YYYY-MM-DDTHH:MM" would be parsed in the server's local timezone.
   * A MissingPunch row becomes Present once it has both punches; any other
   * status (HalfDay, OnDuty, …) is kept as HR set it.
   */
  const handleOutPunch = async () => {
    const mins = hhmmToMinutes(outTime);
    if (mins === null) return setOutError('Enter an out time.');
    const tooEarly = outTargets.find((r) => r.inTime && mins <= wallClockMinutes(r.inTime));
    if (tooEarly) {
      return setOutError(`Out time must be after ${fullName(tooEarly.employee)}'s in-punch (${formatWallClockTime(tooEarly.inTime)}).`);
    }
    setOutSubmitting(true);
    const failed = await postRows(outTargets, (row) => ({
      outTime: `${date}T${outTime}:00.000Z`,
      status: row.status === 'MissingPunch' ? 'Present' : row.status,
      remarks: outReason,
    }));
    setOutSubmitting(false);
    const n = outTargets.length;
    setOutTargets([]);
    setSelectedIds(new Set());
    reportFailures(n, failed, n === 1 ? `Out-punch added for ${fullName(outTargets[0].employee)}.` : `Out-punch added for ${n} employees.`);
    fetchData();
  };

  const columns: Column<AttendanceRow>[] = [
    {
      key: 'employee',
      label: 'Employee',
      render: (r) => (
        <div className="flex min-w-[200px] items-center gap-2.5">
          <PersonPhoto employeeId={r.employee.id} employeeCode={r.employee.employeeCode} name={fullName(r.employee)} size={32}>
            <span
              className="grid h-8 w-8 flex-none place-items-center rounded-full text-[11px] font-semibold"
              style={{ backgroundColor: 'var(--primary-light)', color: 'var(--primary)' }}
              aria-hidden
            >
              {initials(r.employee)}
            </span>
          </PersonPhoto>
          <span className="min-w-0">
            <Link
              href={`/employees/${r.employeeId}`}
              title={`${fullName(r.employee)} — open employee profile`}
              onClick={(e) => e.stopPropagation()}
              className="block truncate font-medium capitalize hover:underline"
              style={{ color: 'var(--text-primary)' }}
            >
              {fullName(r.employee).toLowerCase()}
            </Link>
            <span className="block text-xs" style={{ color: 'var(--text-muted)' }}>{empId(r.employee)}</span>
          </span>
        </div>
      ),
    },
    {
      key: 'shiftMaster',
      label: 'Shift',
      render: (r) => (
        <span className="inline-flex flex-col whitespace-nowrap">
          {r.shiftMaster ? (
            <>
              <span>{r.shiftMaster.name}</span>
              <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
                {r.shiftMaster.startTime.replace('.', ':')}–{r.shiftMaster.endTime.replace('.', ':')}
              </span>
            </>
          ) : (
            <span style={{ color: 'var(--text-muted)' }}>— Unassigned</span>
          )}
        </span>
      ),
    },
    {
      key: 'status',
      label: 'Status',
      render: (r) => (
        <span className="inline-flex max-w-[190px] flex-col items-start gap-0.5">
          {/* An approved WFH day is stored as Present (payroll reads it so); show it as WFH. */}
          {r.wfh && r.status === 'Present' ? (
            <StatusBadge color={WFH_COLOR} dot title="Approved Work From Home — counted as Present">Work from home</StatusBadge>
          ) : r.status === 'OnDuty' ? (
            <StatusBadge color={ON_DUTY_COLOR} dot title="Approved On-Duty — counted as Present">{STATUS_LABELS.OnDuty}</StatusBadge>
          ) : (
            <StatusBadge tone={attendanceStatusTone(r.status)} dot>{STATUS_LABELS[r.status] ?? r.status}</StatusBadge>
          )}
          {r.remarks && (
            <span className="max-w-full truncate text-xs" style={{ color: 'var(--text-muted)' }} title={r.remarks}>
              {r.remarks}
            </span>
          )}
        </span>
      ),
    },
    // In / Out / Work(min) — one cluster.
    {
      key: 'inTime',
      label: 'In',
      render: (r) => (
        <span className="inline-flex flex-col whitespace-nowrap">
          {formatWallClockTime(r.inTime)}
          <SourceTag source={r.inTime ? punchSource(r.inSource, r) : null} onViewPhoto={r.inSource === 'hrms' ? () => fetchHrmsPhotos(r) : undefined} />
          {r.inSource === 'hrms' && <PhotoWarning check={r.inPhotoCheck} score={r.inPhotoScore} onView={() => fetchHrmsPhotos(r)} />}
        </span>
      ),
    },
    {
      key: 'outTime',
      label: 'Out',
      render: (r) => {
        if (r.outTime) {
          return (
            <span className="inline-flex flex-col whitespace-nowrap">
              {formatWallClockTime(r.outTime)}
              <SourceTag source={punchSource(r.outSource, r)} onViewPhoto={r.outSource === 'hrms' ? () => fetchHrmsPhotos(r) : undefined} />
              {r.outSource === 'hrms' && <PhotoWarning check={r.outPhotoCheck} score={r.outPhotoScore} onView={() => fetchHrmsPhotos(r)} />}
            </span>
          );
        }
        if (isAtWork(r)) return <span style={{ color: 'var(--text-secondary)' }}>At work</span>;
        if (r.inTime) {
          return (
            <button
              type="button"
              onClick={() => openOutPunch([r])}
              title="Add the missing out-punch"
              className="whitespace-nowrap rounded-lg border px-2 py-0.5 text-xs font-medium transition-opacity hover:opacity-80"
              style={{ borderColor: 'var(--color-warning)', backgroundColor: 'var(--color-warning-bg)', color: 'var(--color-warning)' }}
            >
              Missing · Add
            </button>
          );
        }
        return <span style={{ color: 'var(--text-muted)' }}>—</span>;
      },
    },
    { key: 'workingMinutes', label: 'Work (min)', numeric: true },
    // Late / Early / Permission / OT / LOM — second cluster, set off by a divider.
    {
      key: 'lateMinutes', label: 'Late (min)', numeric: true, className: CLUSTER_DIVIDER, numericValue: (r) => lateShown(r),
      render: (r) => <MinutesCell value={lateShown(r)} color="var(--color-warning)" />,
    },
    {
      key: 'earlyOutMinutes', label: 'Early (min)', numeric: true, numericValue: (r) => r.earlyOutMinutes,
      render: (r) => <MinutesCell value={r.earlyOutMinutes} color="var(--color-warning)" />,
    },
    {
      key: 'permissionExcusedMinutes', label: 'Permission (h)', numeric: true, numericValue: (r) => r.permissionExcusedMinutes ?? 0,
      render: (r) => <MinutesCell value={Math.round(((r.permissionExcusedMinutes ?? 0) / 60) * 100) / 100} color="var(--text-primary)" />,
    },
    {
      key: 'otMinutesCalculated', label: 'OT Raw (min)', numeric: true, numericValue: (r) => (r.otEligible === false ? 0 : r.otMinutesCalculated),
      render: (r) => (r.otEligible === false ? <NotOtEligible /> : <>{r.otMinutesCalculated}</>),
    },
    {
      key: 'otPayableMinutes', label: 'OT Pay (min)', numeric: true, numericValue: (r) => r.otPayableMinutes,
      render: (r) => (r.otEligible === false ? <NotOtEligible /> : <MinutesCell value={r.otPayableMinutes} color="var(--color-success)" />),
    },
    {
      key: 'lomMinutes', label: 'LOM (min)', numeric: true, numericValue: (r) => lomShown(r),
      render: (r) => {
        const decided = r.lomApprovalStatus === 'approved' || r.lomApprovalStatus === 'rejected' || r.lomApprovalStatus === 'revoked';
        const credit = r.earlyInCreditMinutes ?? 0;
        return (
          <div className="leading-tight">
            <MinutesCell value={lomShown(r)} color="var(--color-danger)" />
            {decided && r.lomMinutes > 0 ? (
              <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>{r.lomApprovalStatus === 'approved' ? 'approved' : 'waived'}</div>
            ) : !decided && credit > 0 && r.lomMinutes > 0 ? (
              <div className="text-[10px]" style={{ color: 'var(--color-success)' }} title="Came in before the shift start — these minutes come off when the LOM is approved">
                −{credit} came early
              </div>
            ) : null}
          </div>
        );
      },
    },
    {
      key: 'leaveBalance', label: 'Leave balance', numericValue: (r) => r.leaveBalance?.total ?? 0,
      render: (r) => (
        // One leave type per line ("Casual Leave: 3"), so full names stay readable.
        <span className="flex flex-col text-xs tabular-nums" style={{ color: r.leaveBalance ? 'var(--text-primary)' : 'var(--text-muted)' }}>
          {r.leaveBalance
            ? r.leaveBalance.text.split(' · ').map((part) => <span key={part} className="whitespace-nowrap">{part}</span>)
            : '—'}
        </span>
      ),
    },
  ];

  const clearFilters = () => {
    setStatusFilter('');
    setSearch('');
    tableFilters.reset();
  };
  // Deep link from Attendance Overview: once this day's rows are in, filter to
  // the linked employee and open their edit form. Guarded on the row's date so
  // a slower "today" response can't open the wrong day.
  useEffect(() => {
    const emp = deepLinkEmployeeRef.current;
    if (!emp || loading) return;
    const row = records.find((r) => r.employeeId === emp && r.date.slice(0, 10) === date);
    if (!row) return;
    deepLinkEmployeeRef.current = null;
    setSearch(empId(row.employee));
    handleEdit(row);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one-shot per deep link
  }, [records, loading, date]);

  const filtering = !!statusFilter || !!search.trim() || tableFilters.activeCount > 0;
  /** A KPI card's "Show them" / "Show all" toggle for one group filter. */
  const toggleAction = (key: string) => ({
    label: statusFilter === key ? 'Show all' : 'Show them',
    onClick: () => setStatusFilter(statusFilter === key ? '' : key),
  });

  const legendButton = (key: string, label: string, count: number, color?: string) => {
    const active = statusFilter === key || (key === '' && !statusFilter);
    return (
      <button
        key={key || 'all'}
        type="button"
        aria-pressed={active}
        onClick={() => setStatusFilter(active && key ? '' : key)}
        className="inline-flex items-center gap-2 rounded-lg border px-2.5 py-1 text-sm transition-colors hover:bg-[var(--bg-hover)]"
        style={{
          borderColor: active ? 'var(--border-main)' : 'transparent',
          backgroundColor: active ? 'var(--bg-subtle)' : 'transparent',
          color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
        }}
      >
        {color && <span className="h-2 w-2 rounded-full" style={{ backgroundColor: color }} aria-hidden />}
        <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>{count}</span>
        {label}
      </button>
    );
  };

  return (
    <div className="space-y-4 pb-20">
      <MasterGroupTabs moduleLabel="Workforce" groupLabel="Attendance" />
      <PageHeader
        eyebrow="Attendance"
        title="Daily Attendance"
        description={
          isToday && nowMinutes !== null ? `${longDateLabel(date)}, as of ${format12h(nowMinutes)}` : longDateLabel(date)
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button onClick={() => setUploadOpen(true)} title="Download the rows in view as Excel, edit, upload">
              Bulk upload
            </Button>
            <div
              role="group"
              aria-label="Choose date"
              className="flex items-center overflow-hidden rounded-lg border"
              style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}
            >
              <button
                type="button"
                aria-label="Previous day"
                onClick={() => goToDate(addDays(date, -1))}
                className="px-2 py-2 transition-colors hover:bg-[var(--bg-hover)]"
                style={{ color: 'var(--text-secondary)' }}
              >
                <ChevronLeft size={16} />
              </button>
              <DateInput
                aria-label="Date"
                value={date}
                max={today}
                onChange={(e) => goToDate(e.target.value)}
                className="border-x px-2.5 py-1.5 text-sm"
                style={{ ...inputStyle, colorScheme: 'light dark' }}
              />
              <button
                type="button"
                aria-label="Next day"
                onClick={() => goToDate(addDays(date, 1))}
                disabled={date >= today}
                className="px-2 py-2 transition-colors hover:bg-[var(--bg-hover)] disabled:cursor-default disabled:opacity-35 disabled:hover:bg-transparent"
                style={{ color: 'var(--text-secondary)' }}
              >
                <ChevronRight size={16} />
              </button>
            </div>
            <Button onClick={() => goToDate(today)} disabled={isToday}>Today</Button>
            <Button variant="primary" onClick={handleAdd}>+ Mark Attendance</Button>
          </div>
        }
      />

      {dashScope && (
        <div
          className="flex flex-wrap items-center gap-2 rounded-xl border px-3 py-2 text-xs"
          style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-subtle)', color: 'var(--text-secondary)' }}
        >
          <span className="font-semibold">Dashboard selection</span>
          <span>· {records.length} of {allRecords.length} employees for this day</span>
          <button
            type="button"
            onClick={() => setDashScope(null)}
            className="ml-auto cursor-pointer font-semibold hover:underline"
            style={{ color: 'var(--primary)' }}
          >
            Show everyone
          </button>
        </div>
      )}

      {groupFilter && (
        <div
          className="flex flex-wrap items-center gap-2 rounded-xl border px-3 py-2 text-sm"
          style={{ borderColor: 'var(--primary)', backgroundColor: 'var(--bg-card)', color: 'var(--text-secondary)' }}
          role="status"
        >
          <span>Showing</span>
          <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>{groupFilter.label}</span>
          <span>· {statusFilteredRecords.length} of {records.length} for {longDateLabel(date)}</span>
          <button
            type="button"
            onClick={() => setStatusFilter('')}
            className="ml-auto cursor-pointer font-semibold hover:underline"
            style={{ color: 'var(--primary)' }}
          >
            Show all statuses
          </button>
        </div>
      )}

      {!loading && records.length > 0 && (
        <section aria-label="Day KPIs" className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
          <KPICard
            label="Punched in"
            value={punchedIn}
            tone="success"
            icon={<LogIn />}
            progress={{ max: records.length, label: 'employees' }}
          />
          <KPICard
            label="Missing out-punch"
            value={missingOut.length}
            tone={missingOut.length ? 'warning' : 'success'}
            icon={<TriangleAlert />}
            highlight={missingOut.length > 0}
            subtitle={missingOut.length ? 'Hours & OT wait on it' : 'All punches complete'}
            action={missingOut.length ? toggleAction('__missingOut') : undefined}
          />
          <KPICard
            label="Late arrivals"
            value={lateCount}
            tone="warning"
            icon={<Clock />}
            subtitle={lateCount ? `${lateMinutesTotal} min late in total` : 'Everyone on time'}
            action={lateCount ? toggleAction('__late') : undefined}
          />
          <KPICard
            label="LOP + absent"
            value={(statusCounts.LOP ?? 0) + (statusCounts.Absent ?? 0)}
            tone="danger"
            icon={<CircleX />}
            subtitle={`${statusCounts.LOP ?? 0} loss of pay · ${statusCounts.Absent ?? 0} absent`}
            action={(statusCounts.LOP ?? 0) + (statusCounts.Absent ?? 0) ? toggleAction('__absent') : undefined}
          />
        </section>
      )}

      {!loading && records.length > 0 && (
        <section
          aria-label="Day summary"
          className="rounded-2xl border px-5 pb-3.5 pt-4"
          style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}
        >
          <div className="mb-3 flex flex-wrap items-baseline justify-between gap-3">
            <strong className="text-base font-semibold" style={{ color: 'var(--text-primary)' }}>
              Status breakdown
            </strong>
            {filtering && (
              <ResetFiltersButton count={[!!statusFilter, !!search.trim()].filter(Boolean).length + tableFilters.activeCount} onClick={clearFilters} />
            )}
          </div>
          <div className="flex h-3 gap-[3px] overflow-hidden rounded-md" style={{ backgroundColor: 'var(--bg-subtle)' }} aria-hidden>
            {barStatuses.map((s) => (
              <i
                key={s}
                className="block h-full transition-opacity"
                style={{
                  flexGrow: statusCounts[s],
                  backgroundColor: statusColor(s),
                  opacity: statusFilter && !filteredStatuses.has(s) ? 0.25 : 1,
                }}
              />
            ))}
          </div>
          <div className="mt-2.5 flex flex-wrap gap-1">
            {legendButton('', 'All', records.length)}
            {barStatuses.map((s) => legendButton(s, STATUS_LABELS[s] ?? s, statusCounts[s], statusColor(s)))}
          </div>
          {sourceSummary.length > 0 && (
            <div className="mt-2.5 flex flex-wrap items-baseline gap-x-5 gap-y-1 border-t pt-2.5 text-sm" style={{ borderColor: 'var(--border-main)', color: 'var(--text-secondary)' }}>
              <span className="font-medium" style={{ color: 'var(--text-primary)' }}>
                Punched by source
              </span>
              {sourceSummary.map((g) => (
                <span key={g.group}>
                  {SOURCE_GROUP_LABEL[g.group]}{' '}
                  <strong style={{ color: 'var(--text-primary)' }}>{g.punched}</strong> / {g.total}
                  {g.total > g.punched && <span style={{ color: 'var(--color-danger)' }}> · {g.total - g.punched} no punch</span>}
                </span>
              ))}
            </div>
          )}
        </section>
      )}

      <DataTable
        variant="card"
        columns={columns}
        data={filteredRecords}
        loading={loading}
        searchValue={search}
        onSearchChange={setSearch}
        searchPlaceholder="Search by name or employee code"
        filters={tableFilters.controls}
        onEdit={handleEdit}
        selectedKeys={visibleSelectedIds}
        onToggleRow={toggleRow}
        onToggleAll={toggleAll}
        renderRowActions={(row) => (
          <div className="flex items-center gap-1">
            {NEEDS_WHY.has(row.status) && (
              <button
                onClick={() => fetchWhy(row)}
                title="Why this status?"
                aria-label="Why this status?"
                className="inline-flex h-7 w-7 items-center justify-center rounded-lg transition-colors hover:bg-[var(--bg-hover)]"
                style={{ color: 'var(--text-secondary)' }}
              >
                <CircleHelp size={15} />
              </button>
            )}
          </div>
        )}
        renderExpandedRow={(row) => {
          const ods = liveOds.get(row.employeeId);
          return ods && ods.length > 0 ? <LiveOdLines ods={ods} /> : null;
        }}
        actionStyle="icon"
        zebra
        emptyMessage={
          filtering
            ? 'No employees match these filters.'
            : `No attendance recorded for ${isoDateLabel(date)} yet.`
        }
      />

      {visibleSelectedIds.size > 0 && (
        // Any status for the selected rows: Present / Half day / On duty take each
        // person's shift timing, Leave asks for the leave type and deducts the balance.
        <BulkStatusBar
          targets={selectedRows.map((r) => ({ employeeId: r.employeeId, date }))}
          onApplied={() => {
            setSelectedIds(new Set());
            fetchData();
          }}
          onClear={() => setSelectedIds(new Set())}
        >
          <Button size="sm" onClick={() => openOutPunch(selectedMissingOut)} disabled={!selectedMissingOut.length}>
            {selectedMissingOut.length ? `Add out-punch (${selectedMissingOut.length})` : 'Add out-punch'}
          </Button>
        </BulkStatusBar>
      )}

      <BulkUploadModal
        open={uploadOpen}
        onClose={() => setUploadOpen(false)}
        title="Bulk upload attendance"
        subtitle={`${isoDateLabel(date)} · ${filteredRecords.length} employee${filteredRecords.length === 1 ? '' : 's'}${tableFilters.active.length ? ` · ${tableFilters.active.map((a) => `${a.label}: ${a.value}`).join(', ')}` : ''}`}
        getTemplateRows={uploadTemplateRows}
        fileName={`attendance-${date}`}
        onDone={fetchData}
      />

      <FormModal
        title={isCorrection ? 'Correct Attendance' : 'Mark Attendance'}
        fields={fields}
        initialValues={initialValues}
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        onSubmit={handleSubmit}
        submitLabel={isCorrection ? 'Save Correction' : 'Mark'}
        onFieldChange={handleAttendanceFieldChange}
      >
        {manualFields.size > 0 && (
          <div
            className="flex items-start gap-2 rounded-xl border px-3 py-2.5 text-xs"
            style={{
              backgroundColor: 'var(--color-warning-bg)',
              borderColor: 'color-mix(in srgb, var(--color-warning) 35%, transparent)',
            }}
          >
            <TriangleAlert size={14} className="mt-px shrink-0" style={{ color: 'var(--color-warning)' }} />
            <div>
              <p className="font-semibold" style={{ color: 'var(--text-primary)' }}>
                Manual override — system calculation bypassed
              </p>
              <p className="mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                Working/Late/Early/OT minutes are normally auto-calculated from In/Out + shift.
                Values you type are saved as-is and drive LOM and payable OT.
                Edit In/Out or Shift to recalculate the fields you haven&apos;t overridden.
              </p>
            </div>
          </div>
        )}
      </FormModal>

      <OverlayModal
        open={outTargets.length > 0}
        onClose={() => !outSubmitting && setOutTargets([])}
        title={outTargets.length > 1 ? `Add out-punch for ${outTargets.length} employees` : 'Add out-punch'}
        subtitle={
          outTargets.length > 1
            ? 'The same out time is applied to everyone selected.'
            : outTargets[0]
              ? `${fullName(outTargets[0].employee)} punched in at ${formatWallClockTime(outTargets[0].inTime)} · ${isoDateLabel(date)}`
              : undefined
        }
        size="md"
      >
        <div className="space-y-4 pb-4">
          <div>
            <label htmlFor="out-time" className="mb-1 block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
              Out time
            </label>
            <input
              id="out-time"
              type="time"
              value={outTime}
              onChange={(e) => { setOutTime(e.target.value); setOutError(''); }}
              className="w-full rounded-lg border px-3 py-2 text-sm"
              style={{ ...inputStyle, colorScheme: 'light dark' }}
            />
          </div>
          <div>
            <label htmlFor="out-reason" className="mb-1 block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
              Reason (saved to remarks and correction history)
            </label>
            <select
              id="out-reason"
              value={outReason}
              onChange={(e) => setOutReason(e.target.value)}
              className="w-full rounded-lg border px-3 py-2 text-sm"
              style={inputStyle}
            >
              {OUT_PUNCH_REASONS.map((r) => <option key={r}>{r}</option>)}
            </select>
          </div>
          {outError && <p role="alert" className="text-sm" style={{ color: 'var(--color-danger)' }}>{outError}</p>}
          <p className="text-xs italic" style={{ color: 'var(--text-secondary)' }}>
            {outTargets.every((r) => r.shiftMaster)
              ? 'Worked, late, early and OT minutes are recalculated from the shift.'
              : 'No shift is assigned, so worked, late, early and OT minutes won’t be recalculated — use Correct to set a shift.'}{' '}
            A missing-punch record becomes Present.
          </p>
          <div className="flex justify-end gap-2">
            <Button onClick={() => setOutTargets([])} disabled={outSubmitting}>Cancel</Button>
            <Button variant="primary" onClick={handleOutPunch} disabled={outSubmitting || !outTime} loading={outSubmitting}>
              {outSubmitting ? 'Saving…' : 'Add out-punch'}
            </Button>
          </div>
        </div>
      </OverlayModal>

      <OverlayModal
        open={whyRow !== null}
        onClose={() => { setWhyRow(null); setWhyResult(null); }}
        title={whyRow ? `Why ${STATUS_LABELS[whyRow.status] ?? whyRow.status}?` : ''}
        subtitle={whyRow ? `${empId(whyRow.employee)} — ${whyRow.employee.firstName} ${whyRow.employee.lastName} · ${isoDateLabel(whyRow.date)}` : undefined}
        size="md"
      >
        {whyLoading || !whyResult ? (
          <div className="py-8 text-center text-sm" style={{ color: 'var(--text-secondary)' }}>Looking for linked requests…</div>
        ) : (
          <div className="space-y-4 pb-4">
            <WhySection
              title="Mispunch correction"
              error={whyResult.mispunchError}
              empty="No mispunch correction awaiting HR approval for this date."
            >
              {whyResult.mispunchPendingHr && (
                <div className="rounded-lg border p-3 text-sm" style={{ borderColor: 'var(--border-main)' }}>
                  <StatusBadge tone="warning" dot>Pending HR Approval</StatusBadge>
                  <p className="mt-2" style={{ color: 'var(--text-primary)' }}>
                    Requested {formatWallClockTime(whyResult.mispunchPendingHr.requestedInTime)} – {formatWallClockTime(whyResult.mispunchPendingHr.requestedOutTime)}
                  </p>
                  <p className="mt-1 text-xs" style={{ color: 'var(--text-secondary)' }}>{whyResult.mispunchPendingHr.reason}</p>
                </div>
              )}
            </WhySection>

            <WhySection
              title="Permission request"
              error={whyResult.permissionError}
              empty="No permission request awaiting HR approval for this date."
            >
              {whyResult.permissionPendingHr && (
                <div className="rounded-lg border p-3 text-sm" style={{ borderColor: 'var(--border-main)' }}>
                  <StatusBadge tone="warning" dot>Pending HR Approval</StatusBadge>
                  <p className="mt-2" style={{ color: 'var(--text-primary)' }}>
                    {formatWallClockTime(whyResult.permissionPendingHr.fromTime)} – {formatWallClockTime(whyResult.permissionPendingHr.toTime)} ({whyResult.permissionPendingHr.hours}h)
                  </p>
                  {whyResult.permissionPendingHr.reason && (
                    <p className="mt-1 text-xs" style={{ color: 'var(--text-secondary)' }}>{whyResult.permissionPendingHr.reason}</p>
                  )}
                </div>
              )}
            </WhySection>

            <div>
              <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--text-secondary)' }}>
                Leave application
              </h3>
              {whyResult.leaveError ? (
                <p className="text-sm italic" style={{ color: 'var(--text-secondary)' }}>{whyResult.leaveError}</p>
              ) : whyResult.leaves.length === 0 ? (
                <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>No leave application covers this date.</p>
              ) : (
                <div className="space-y-2">
                  {whyResult.leaves.map((lv) => (
                    <div key={lv.id} className="rounded-lg border p-3 text-sm" style={{ borderColor: 'var(--border-main)' }}>
                      <div className="flex items-center gap-2">
                        <StatusBadge tone={leaveStatusTone(lv.status)} dot>{lv.status.replace('_', ' ')}</StatusBadge>
                        <span style={{ color: 'var(--text-primary)' }}>{lv.leaveMaster?.name ?? 'Leave'}</span>
                      </div>
                      <p className="mt-1" style={{ color: 'var(--text-primary)' }}>
                        {isoDateLabel(lv.fromDate)} – {isoDateLabel(lv.toDate)} ({lv.numberOfDays} day{lv.numberOfDays === 1 ? '' : 's'})
                      </p>
                      {lv.reason && <p className="mt-1 text-xs" style={{ color: 'var(--text-secondary)' }}>{lv.reason}</p>}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {!whyResult.mispunchPendingHr && !whyResult.permissionPendingHr && whyResult.leaves.length === 0 && !whyResult.mispunchError && !whyResult.permissionError && !whyResult.leaveError && (
              <p className="text-xs italic" style={{ color: 'var(--text-secondary)' }}>
                Nothing open or on file for this date. If a request was already approved, rejected, or is still awaiting the reporting manager, it won&apos;t show here — check the full history links below.
              </p>
            )}

            <div className="flex flex-wrap gap-4 border-t pt-3 text-xs font-medium" style={{ borderColor: 'var(--border-main)' }}>
              <Link href={`/workforce/mispunch?employeeId=${whyRow?.employeeId}`} className="inline-flex items-center gap-1 hover:underline" style={{ color: 'var(--primary)' }}>
                Full mispunch history <ExternalLink size={12} />
              </Link>
              <Link href={`/approvals/workforce/permission?employeeId=${whyRow?.employeeId}`} className="inline-flex items-center gap-1 hover:underline" style={{ color: 'var(--primary)' }}>
                Full permission history <ExternalLink size={12} />
              </Link>
            </div>
          </div>
        )}
      </OverlayModal>

      <OverlayModal
        open={photoRow !== null}
        onClose={() => { setPhotoRow(null); setPhotoResult(null); }}
        title="HRMS punch — camera check"
        subtitle={photoRow ? `${empId(photoRow.employee)} — ${photoRow.employee.firstName} ${photoRow.employee.lastName} · ${isoDateLabel(photoRow.date)}` : undefined}
        size={photoResult?.facePhoto ? 'lg' : 'md'}
      >
        {photoLoading || !photoResult ? (
          <p className="py-6 text-center text-sm" style={{ color: 'var(--text-secondary)' }}>Loading…</p>
        ) : !photoResult.inPhoto && !photoResult.outPhoto ? (
          <p className="py-6 text-center text-sm" style={{ color: 'var(--text-secondary)' }}>No camera check on file for this punch.</p>
        ) : (
          <div className={`grid gap-4 py-2 ${photoResult.facePhoto ? 'grid-cols-2 sm:grid-cols-3' : 'grid-cols-2'}`}>
            {photoResult.facePhoto && (
              // The account holder, from face setup — what the punch photos are matched against.
              <div className="col-span-2 flex flex-col items-center gap-2 sm:col-span-1">
                <p className="text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>Face setup</p>
                <p className="text-center text-xs" style={{ color: 'var(--text-muted)' }}>Original photo of {photoRow?.employee.firstName ?? 'the employee'}</p>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={photoResult.facePhoto} alt="Face setup photo" className="w-full max-w-[220px] rounded-lg border object-cover" style={{ borderColor: 'var(--border-main)' }} />
              </div>
            )}
            <div className="flex flex-col items-center gap-2">
              <p className="text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>Punch In</p>
              <PhotoCheckNote check={photoRow?.inPhotoCheck} score={photoRow?.inPhotoScore} matched={photoResult.inPhotoMatch} />
              {photoResult.inPhoto ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={photoResult.inPhoto} alt="Punch in camera check" className="w-full rounded-lg border-2 object-cover" style={{ borderColor: photoRow?.inPhotoCheck && PHOTO_WARNINGS[photoRow.inPhotoCheck] ? 'var(--color-danger)' : 'var(--border-main)' }} />
              ) : (
                <p className="text-xs" style={{ color: 'var(--text-muted)' }}>Not captured</p>
              )}
            </div>
            <div className="flex flex-col items-center gap-2">
              <p className="text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>Punch Out</p>
              <PhotoCheckNote check={photoRow?.outPhotoCheck} score={photoRow?.outPhotoScore} matched={photoResult.outPhotoMatch} />
              {photoResult.outPhoto ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={photoResult.outPhoto} alt="Punch out camera check" className="w-full rounded-lg border-2 object-cover" style={{ borderColor: photoRow?.outPhotoCheck && PHOTO_WARNINGS[photoRow.outPhotoCheck] ? 'var(--color-danger)' : 'var(--border-main)' }} />
              ) : (
                <p className="text-xs" style={{ color: 'var(--text-muted)' }}>Not captured</p>
              )}
            </div>
          </div>
        )}
      </OverlayModal>

    </div>
  );
}
