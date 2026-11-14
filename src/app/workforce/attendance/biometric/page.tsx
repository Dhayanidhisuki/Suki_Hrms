/**
 * Biometric Attendance — Phase 1.
 *
 * Viewer: shows one calendar day's imported rows (from BiometricAttendanceImport,
 * merged from all 3 legacy sources) via GET /api/biometric/import?date=.
 *
 * Bulk upload: one plain template — EMP_ID, Name, Date, In-Time, Out-Time,
 * one row per employee per day — the fallback path for when the automated
 * device push isn't working. "Download Template" gets a blank CSV; fill it
 * in and upload it back. Client-side, the per-day rows are grouped by
 * calendar month per employee and reshaped into the wide day1..day31 shape
 * POST /api/biometric/import expects (as an 'intime' and an 'outtime'
 * source, one call per month present in the file) — the same endpoint a
 * live device/vendor push would call. Working hours and OT are computed
 * from the in/out times by the shared conversion pipeline
 * (src/lib/biometricConversion.ts), not here — that applies to every
 * biometric ingestion path, not just this upload form.
 *
 * Reopen: when the viewed calendar month is FROZEN, an in-page Reopen action
 * calls the existing /api/workforce/attendance/monthly/reopen endpoint
 * directly — no detour to the Monthly Attendance page needed to correct
 * biometric data.
 */

'use client';

import { useState, useEffect, useCallback, useMemo, type ReactNode, useRef } from 'react';
import { ConfirmDialog, DataTable, FormModal, KPICard, KPIGrid, PageHeader, PreviewButton, SectionCard, StatusBadge, StatusFilterTabs, Button, SearchableSelect, useToast, type Column, type FieldDef } from '@/components/ui';
import FilePicker from '@/components/ui/FilePicker';
import MasterGroupTabs from '@/components/masters/MasterGroupTabs';
import { useStatusTabs } from '@/hooks/useStatusTabs';
import { useTableFilters, type FilterDef } from '@/hooks/useTableFilters';
import { useEmployeeDirectory } from '@/hooks/useEmployeeDirectory';
import Icon from '@/components/layout/NavIcons';
import { empId, EMP_ID_LABEL } from '@/lib/employeeId';
import DateInput from '@/components/ui/DateInput';

/** Distinguishes the automated 8-hourly job from a person clicking "Sync Now" — same icon language as the rest of the page, no new visual system. */
const TRIGGER_ICON: Record<string, ReactNode> = {
  scheduled: <Icon name="clock" size={13} />,
  manual: <Icon name="profile" size={13} />,
};

interface ImportRow {
  id: number;
  empIdRaw: string;
  year: number;
  attForMonth: string;
  fromWhere: string;
  matchedEmployee: { id: number; employeeCode: string; oldEmployeeCode?: string | null; firstName: string; lastName: string } | null;
  processedAt: string | null;
  hours: string | null;
  inTimeRaw: string | null;
  outTimeRaw: string | null;
}

interface SyncRun {
  id: number;
  trigger: string;
  rangeStart: string;
  rangeEnd: string;
  status: string;
  rowsFetched: number;
  daysCreated: number;
  daysUpdated: number;
  daysUnchanged: number;
  skippedFrozen: number;
  error: string | null;
  startedAt: string;
  finishedAt: string | null;
  /** 'bio+app' = the combined run (device + app punches, merged with web); 'biometric' = device only. */
  source?: string;
}

interface SyncStatus {
  configured: boolean;
  apiUrl: string | null;
  scheduler: { intervalHours: number; running: boolean; lastStartedAt: string | null; lastFinishedAt: string | null; nextRunAt: string | null } | null;
  runs: SyncRun[];
  unmatched: { userid: string; username: string; days: number }[];
}

function todayIso() {
  return new Date().toISOString().slice(0, 10);
}

/** "HH.MM" -> "HH:MM" for display; 0/null means no punch that day. */
function formatRawTime(raw: string | null): string {
  if (raw === null) return '—';
  const value = Number(raw);
  if (!Number.isFinite(value) || value <= 0) return '—';
  const hour = Math.floor(value);
  const minute = Math.round((value - hour) * 100);
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

/** Splits one CSV line into cells, honoring double-quoted fields (Excel wraps saved cells in quotes). */
function splitCsvLine(line: string): string[] {
  const cells: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      cells.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  cells.push(cur);
  return cells;
}

/**
 * Parses an uploaded CSV (from the downloaded template) into an array of
 * {COLUMN_NAME: rawValue} rows — the same shape parseSsmsGrid used to
 * produce, so the mapHoursRow/mapInTimeRow/mapOutTimeRow functions below
 * work unchanged regardless of source.
 */
function parseCsv(raw: string): Record<string, string>[] {
  const lines = raw.replace(/\r\n/g, '\n').split('\n').filter((l) => l.trim() !== '');
  if (lines.length < 2) return [];
  const headers = splitCsvLine(lines[0]).map((h) => h.trim().toUpperCase());
  const rows: Record<string, string>[] = [];
  for (let i = 1; i < lines.length; i++) {
    const cells = splitCsvLine(lines[i]);
    const rowObj: Record<string, string> = {};
    headers.forEach((h, idx) => {
      rowObj[h] = (cells[idx] ?? '').trim();
    });
    rows.push(rowObj);
  }
  return rows;
}

const TEMPLATE_HEADERS = ['EMP_ID', 'NAME', 'DATE', 'IN_TIME', 'OUT_TIME'];

const TEMPLATE_FILENAME = 'biometric_attendance_template.csv';

/** The blank bulk-upload template, one example row included for guidance — downloaded or previewed. */
function templateBlob(): Blob {
  const example = ['100265', 'Employee Name (for your reference only)', todayIso(), '09:05', '18:30'];
  const csv = [TEMPLATE_HEADERS.join(','), example.join(',')].join('\n');
  return new Blob([csv], { type: 'text/csv;charset=utf-8;' });
}

function downloadTemplate() {
  const url = URL.createObjectURL(templateBlob());
  const a = document.createElement('a');
  a.href = url;
  a.download = TEMPLATE_FILENAME;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 60_000); // Safari cancels the download if revoked at once
}

/** "HH:MM" -> the legacy HH.MM decimal encoding the import API/conversion pipeline expects, or null for a blank/invalid cell (no punch that day). */
function hhmmToDecimal(v: string | undefined): number | null {
  if (!v || !v.trim()) return null;
  const m = v.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const hour = Number(m[1]);
  const minute = Number(m[2]);
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;
  return hour + minute / 100;
}

interface MonthGroup {
  periodStartDate: string; // YYYY-MM-01
  attForMonth: string; // e.g. "September"
  year: number;
  intimeRows: Map<string, Record<string, unknown>>; // empIdRaw -> row
  outtimeRows: Map<string, Record<string, unknown>>;
}

/**
 * Groups the template's per-day rows by calendar month, reshaping each
 * employee's days in that month into the wide day1InTime../day1OutTime..
 * shape the import API expects — one call per (month, source) covers every
 * employee in the file, same as the legacy wide-table upload path did.
 */
function buildMonthGroups(rows: Record<string, string>[]): { groups: MonthGroup[]; rowErrors: string[] } {
  const groups = new Map<string, MonthGroup>();
  const rowErrors: string[] = [];

  rows.forEach((c, idx) => {
    const empIdRaw = c['EMP_ID']?.trim();
    const dateStr = c['DATE']?.trim();
    if (!empIdRaw || !dateStr) {
      rowErrors.push(`Row ${idx + 2}: EMP_ID and DATE are required — skipped.`);
      return;
    }
    const dateMatch = dateStr.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!dateMatch) {
      rowErrors.push(`Row ${idx + 2}: DATE "${dateStr}" isn't YYYY-MM-DD — skipped.`);
      return;
    }
    const [, yearStr, monthStr, dayStr] = dateMatch;
    const year = Number(yearStr);
    const monthNum = Number(monthStr);
    const dayOfMonth = Number(dayStr);

    const inDecimal = hhmmToDecimal(c['IN_TIME']);
    const outDecimal = hhmmToDecimal(c['OUT_TIME']);
    if (c['IN_TIME']?.trim() && inDecimal === null) rowErrors.push(`Row ${idx + 2}: IN_TIME "${c['IN_TIME']}" isn't HH:MM — ignored.`);
    if (c['OUT_TIME']?.trim() && outDecimal === null) rowErrors.push(`Row ${idx + 2}: OUT_TIME "${c['OUT_TIME']}" isn't HH:MM — ignored.`);
    if (inDecimal === null && outDecimal === null) return; // nothing usable for this row

    const monthKey = `${year}-${monthStr}`;
    const attForMonth = new Date(Date.UTC(year, monthNum - 1, 1)).toLocaleString('en-US', { month: 'long', timeZone: 'UTC' });
    let group = groups.get(monthKey);
    if (!group) {
      group = { periodStartDate: `${yearStr}-${monthStr}-01`, attForMonth, year, intimeRows: new Map(), outtimeRows: new Map() };
      groups.set(monthKey, group);
    }

    if (inDecimal !== null) {
      const row = group.intimeRows.get(empIdRaw) ?? { empIdRaw, year, attForMonth };
      row[`day${dayOfMonth}InTime`] = inDecimal;
      group.intimeRows.set(empIdRaw, row);
    }
    if (outDecimal !== null) {
      const row = group.outtimeRows.get(empIdRaw) ?? { empIdRaw, year, attForMonth };
      row[`day${dayOfMonth}OutTime`] = outDecimal;
      group.outtimeRows.set(empIdRaw, row);
    }
  });

  return { groups: [...groups.values()], rowErrors };
}

interface ImportSummary {
  monthsProcessed: number;
  imported: number;
  unmatched: number;
  duplicatesMerged: number;
  converted: number;
  skippedFrozen: number;
  skippedProtected: number;
  unmatchedTimes: number;
  rowErrors: string[];
  apiErrors: string[];
}

// An import row either resolved to an employee or did not.
const MATCH_STATUSES = ['matched', 'unmatched'];
const MATCH_TONES = { matched: 'success', unmatched: 'danger' } as const;
const getMatchStatus = (r: ImportRow) => (r.matchedEmployee ? 'matched' : 'unmatched');

/** True when a raw "HH.MM" punch carries no real time (null or 0 means no punch that day). */
const noPunch = (raw: string | null) => !(Number(raw) > 0);

export default function BiometricAttendancePage() {
  const toast = useToast();
  const [date, setDate] = useState(todayIso());
  const [rows, setRows] = useState<ImportRow[]>([]);
  const [loading, setLoading] = useState(true);
  const tabs = useStatusTabs(rows, getMatchStatus, { statuses: MATCH_STATUSES, tones: MATCH_TONES });

  // Import rows carry only the matched employee's id, so org dimensions come from the directory
  // (unmatched rows have no placement and fall out of any Department/Designation/Type pick).
  const directory = useEmployeeDirectory();
  const hasDirectory = directory.byId.size > 0;
  const filterDefs = useMemo<FilterDef<ImportRow>[]>(
    () => [
      ...(hasDirectory
        ? ([
            { key: 'department', label: 'Departments', get: (r) => (r.matchedEmployee ? directory.byId.get(r.matchedEmployee.id)?.department : '') },
            { key: 'designation', label: 'Designations', get: (r) => (r.matchedEmployee ? directory.byId.get(r.matchedEmployee.id)?.designation : '') },
            { key: 'employeeType', label: 'Employee Types', get: (r) => (r.matchedEmployee ? directory.byId.get(r.matchedEmployee.id)?.employeeType : '') },
            { key: 'unit', label: 'Units', get: (r) => (r.matchedEmployee ? directory.byId.get(r.matchedEmployee.id)?.unit : '') },
          ] as FilterDef<ImportRow>[])
        : []),
      { key: 'source', label: 'Sources', get: (r) => r.fromWhere },
      {
        key: 'exceptions',
        label: 'Exceptions',
        options: [{ value: 'missing', label: 'Missing Punch', test: (r) => noPunch(r.inTimeRaw) !== noPunch(r.outTimeRaw) }],
      },
    ],
    [directory, hasDirectory],
  );
  const dropdowns = useTableFilters(tabs.filtered, filterDefs);
  const [monthStatus, setMonthStatus] = useState<'OPEN' | 'FINALIZED' | 'FROZEN'>('OPEN');
  const [reopenModalOpen, setReopenModalOpen] = useState(false);

  const [uploadedFile, setUploadedFile] = useState<File | null>(null);
  const [fromWhere, setFromWhere] = useState<'MANUAL' | 'BIOMETRIC'>('MANUAL');
  const [importing, setImporting] = useState(false);
  const [importResult, setImportResult] = useState<ImportSummary | null>(null);

  const [year, month] = useMemo(() => {
    const [y, m] = date.split('-').map(Number);
    return [y, m];
  }, [date]);

  const fetchViewer = useCallback(async () => {
    setLoading(true);
    try {
      const [bioRes, monthlyRes] = await Promise.all([
        fetch(`/api/biometric/import?date=${date}`),
        fetch(`/api/workforce/attendance/monthly?year=${year}&month=${month}`),
      ]);
      if (!bioRes.ok) throw new Error('Failed to load biometric data');
      const bioJson: { data: ImportRow[] } = await bioRes.json();
      setRows(bioJson.data ?? []);

      if (monthlyRes.ok) {
        const monthlyJson: { data: { summary: { status: 'OPEN' | 'FINALIZED' | 'FROZEN' } | null }[] } = await monthlyRes.json();
        setMonthStatus(monthlyJson.data[0]?.summary?.status ?? 'OPEN');
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setLoading(false);
    }
  }, [date, year, month, toast]);

  useEffect(() => {
    fetchViewer();
  }, [fetchViewer]);

  const handleImport = async () => {
    setImportResult(null);
    if (!uploadedFile) {
      toast.error('Choose a filled-in template file first.');
      return;
    }
    let text: string;
    try {
      text = await uploadedFile.text();
    } catch {
      toast.error('Could not read the selected file.');
      return;
    }
    const parsedRows = parseCsv(text);
    if (parsedRows.length === 0) {
      toast.error('No data rows found in the uploaded file — make sure the header row and at least one filled-in row are present.');
      return;
    }

    const { groups, rowErrors } = buildMonthGroups(parsedRows);
    if (groups.length === 0) {
      toast.error('No usable rows found — every row needs EMP_ID, DATE, and at least one of IN_TIME/OUT_TIME.');
      return;
    }

    setImporting(true);
    const summary: ImportSummary = {
      monthsProcessed: groups.length,
      imported: 0,
      unmatched: 0,
      duplicatesMerged: 0,
      converted: 0,
      skippedFrozen: 0,
      skippedProtected: 0,
      unmatchedTimes: 0,
      rowErrors,
      apiErrors: [],
    };
    try {
      for (const group of groups) {
        for (const [source, rowsMap] of [
          ['intime', group.intimeRows],
          ['outtime', group.outtimeRows],
        ] as const) {
          if (rowsMap.size === 0) continue;
          const res = await fetch('/api/biometric/import', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              periodStartDate: group.periodStartDate,
              source,
              fromWhere,
              rows: [...rowsMap.values()],
            }),
          });
          const json = await res.json();
          if (!res.ok) {
            summary.apiErrors.push(`${group.attForMonth} ${group.year} (${source}): ${json.error ?? 'import failed'}`);
            continue;
          }
          summary.imported += json.imported;
          summary.unmatched += json.unmatched;
          summary.duplicatesMerged += json.duplicatesMerged;
          summary.converted += json.conversion.converted;
          summary.skippedFrozen += json.conversion.skippedFrozen;
          summary.skippedProtected += json.conversion.skippedProtected ?? 0;
          summary.unmatchedTimes += json.conversion.unmatchedTimes;
        }
      }
      setImportResult(summary);
      setUploadedFile(null);
      fetchViewer();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Import failed');
    } finally {
      setImporting(false);
    }
  };

  const columns: Column<ImportRow & { id: number }>[] = [
    { key: 'empIdRaw', label: EMP_ID_LABEL },
    {
      key: 'matchedEmployee',
      label: 'Employee Name',
      render: (r) =>
        r.matchedEmployee ? (
          `${empId(r.matchedEmployee)} — ${r.matchedEmployee.firstName} ${r.matchedEmployee.lastName}`
        ) : (
          <StatusBadge tone="danger">Unmatched</StatusBadge>
        ),
    },
    { key: 'attForMonth', label: 'Wage Period' },
    { key: 'hours', label: 'Hours', render: (r) => (r.hours ?? '—') },
    { key: 'inTimeRaw', label: 'In Time', render: (r) => formatRawTime(r.inTimeRaw) },
    { key: 'outTimeRaw', label: 'Out Time', render: (r) => formatRawTime(r.outTimeRaw) },
    {
      key: 'fromWhere',
      label: 'Source',
      render: (r) => (
        <StatusBadge tone={r.fromWhere === 'BIOMETRIC' ? 'info' : 'neutral'}>{r.fromWhere}</StatusBadge>
      ),
    },
  ];

  const sNoColumns: Column<ImportRow & { id: number; sNo: number }>[] = [
    { key: 'sNo', label: 'S.No' },
    ...columns,
  ];

  const reopenFields: FieldDef[] = [{ name: 'reason', label: 'Reopen Reason', type: 'textarea', required: true }];

  // ── Device sync (automatic every N hours + manual catch-up) ──────────────
  const [sync, setSync] = useState<SyncStatus | null>(null);
  const [syncBusy, setSyncBusy] = useState(false);
  const [syncRange, setSyncRange] = useState(() => {
    const end = todayIso();
    const start = new Date(Date.now() - 6 * 86400000).toISOString().slice(0, 10);
    return { start, end };
  });
  const [showAllUnmatched, setShowAllUnmatched] = useState(false);
  const UNMATCHED_PREVIEW = 6;
  const [testBusy, setTestBusy] = useState(false);

  /** One probe to the device API — tells HR whether the box is reachable before they hit Sync Now. */
  const testConnection = async () => {
    setTestBusy(true);
    try {
      const res = await fetch('/api/biometric/sync?test=1');
      const json = (await res.json()) as { ok: boolean; url: string; httpStatus: number | null; ms: number; rows?: number; error?: string };
      if (json.ok) {
        toast.success(`Device API at ${json.url} is reachable (HTTP ${json.httpStatus}, ${json.ms} ms${json.rows !== undefined ? `, ${json.rows} rows today` : ''}).`);
      } else {
        toast.error(json.error ?? 'Device API is not reachable.');
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Connection test failed');
    } finally {
      setTestBusy(false);
    }
  };

  const loadSync = useCallback(async () => {
    try {
      const res = await fetch('/api/biometric/sync');
      if (!res.ok) return;
      const json = (await res.json()) as SyncStatus;
      setSync(json);
      // "Sync Now" should catch up everything since the last successful run,
      // not be capped at a fixed lookback window — a device/network outage
      // longer than that window used to mean missed days nobody noticed
      // until someone manually widened the date pickers. Only widens the
      // default start backwards (never forwards past today); the fields
      // stay editable for a deliberately narrower/custom range.
      const lastSuccess = json.runs?.find((r) => r.status === 'success');
      if (lastSuccess) {
        const sinceStart = lastSuccess.rangeEnd.slice(0, 10);
        setSyncRange((prev) => (sinceStart < prev.start ? { ...prev, start: sinceStart } : prev));
      }
    } catch {
      /* status card is best-effort */
    }
  }, []);

  useEffect(() => {
    loadSync();
  }, [loadSync]);

  const runSyncNow = async () => {
    setSyncBusy(true);
    try {
      const res = await fetch('/api/biometric/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ startDate: syncRange.start, endDate: syncRange.end }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? 'Sync failed to start');
      const what = json.combined ? 'Bio + App punches (merged with Web, first in / last out)' : 'device punches';
      toast.info(`Sync started for ${dmy(syncRange.start)} → ${dmy(syncRange.end)}. It runs on the server; this page shows the result when it finishes.`);
      await loadSync();

      // The run happens in the background on the server — follow it in the sync history.
      const startedMs = new Date(json.startedAt ?? Date.now()).getTime() - 5000;
      for (let i = 0; i < 180; i++) {
        await new Promise((r) => setTimeout(r, 5000));
        const statusRes = await fetch('/api/biometric/sync');
        if (!statusRes.ok) continue;
        const status = (await statusRes.json()) as SyncStatus;
        setSync(status);
        const run = status.runs.find((r) => r.trigger === 'manual' && new Date(r.startedAt).getTime() >= startedMs);
        if (!run || run.status === 'running' || run.status === 'cancelling') continue;
        if (run.status === 'cancelled') {
          toast.info('Sync cancelled. Days synced before the cancel are kept.');
          fetchViewer();
          return;
        }
        if (run.status === 'success') {
          toast.success(`Synced ${run.rowsFetched} ${what} → ${run.daysCreated} new, ${run.daysUpdated} updated, ${run.daysUnchanged} unchanged, ${run.skippedFrozen} locked-skipped.`);
        } else if (run.error?.includes('other feed was still merged')) {
          // One feed down (usually the app database): the other one still went in.
          toast.warning(`Partly synced — ${run.error}`);
        } else {
          toast.error(`Sync failed: ${run.error ?? 'unknown error'}`);
        }
        fetchViewer();
        return;
      }
      toast.info('The sync is still running on the server. Its result will appear in Sync History.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Sync failed');
    } finally {
      setSyncBusy(false);
    }
  };

  // ── Derived display bits ─────────────────────────────────────────────────
  const latestRun = sync?.runs[0] ?? null;
  const monthLabel = `${year}-${String(month).padStart(2, '0')}`;
  const monthTone = monthStatus === 'FROZEN' ? 'danger' : monthStatus === 'FINALIZED' ? 'success' : 'neutral';
  const monthText = monthStatus === 'FROZEN' ? 'Frozen' : monthStatus === 'FINALIZED' ? 'Finalized' : 'Open';
  const unmatchedShown = showAllUnmatched ? (sync?.unmatched ?? []) : (sync?.unmatched ?? []).slice(0, UNMATCHED_PREVIEW);
  /** "2026-09-07" (or ISO) -> "7/9/2026" like the mockup's range column. */
  const dmy = (iso: string) => {
    const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
    return `${d}/${m}/${y}`;
  };
  const inputStyle = { backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)', borderColor: 'var(--border-main)' };
  const [rangeOpen, setRangeOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState<boolean | null>(null);
  const [uploadOpen, setUploadOpen] = useState<boolean | null>(null);
  const anyFailedRun = !!sync?.runs.some((r) => r.status === 'failed');
  const historyShown = historyOpen ?? anyFailedRun;
  const uploadShown = uploadOpen ?? (!!uploadedFile || !!importResult);
  // A sync still running — automatic or someone's Sync Now. Older than 30 min = cut short by a restart, not running.
  const inProgress = (status: string) => status === 'running' || status === 'cancelling';
  const activeRun = sync?.runs.find((r) => inProgress(r.status) && Date.now() - new Date(r.startedAt).getTime() < 30 * 60 * 1000) ?? null;
  const lastFinished = sync?.runs.find((r) => !inProgress(r.status)) ?? null;
  const syncState = sync === null ? 'Loading…' : !sync.configured ? 'Not configured' : activeRun || sync.scheduler?.running ? 'In progress' : lastFinished ? (lastFinished.status === 'success' ? 'Successful' : lastFinished.status === 'cancelled' ? 'Cancelled' : 'Failed') : 'Never run';
  const syncWhen = activeRun
    ? `Started ${new Date(activeRun.startedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
    : lastFinished
      ? new Date(lastFinished.finishedAt ?? lastFinished.startedAt).toLocaleString()
      : undefined;
  const unmatchedCount = sync?.unmatched.length ?? 0;
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelBusy, setCancelBusy] = useState(false);
  const cancelSync = async () => {
    if (!activeRun) return;
    setCancelBusy(true);
    try {
      const res = await fetch('/api/biometric/sync/cancel', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ runId: activeRun.id, source: activeRun.source ?? 'biometric' }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? 'Could not cancel the sync');
      toast.info(json.status === 'cancelled' ? 'Sync closed as cancelled.' : 'Cancelling — the sync stops within a few seconds. Days already synced are kept.');
      await loadSync();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not cancel the sync');
    } finally {
      setCancelBusy(false);
    }
  };
  const activeRunKey = activeRun ? `${activeRun.source ?? 'biometric'}-${activeRun.id}` : null;
  const wasRunning = useRef<string | null>(null);
  useEffect(() => {
    if (wasRunning.current && !activeRunKey) fetchViewer(); // a sync just finished — show its data
    wasRunning.current = activeRunKey;
    if (syncBusy) return; // Sync Now polls on its own
    // Every 10 s while a sync runs; every 30 s otherwise, so a sync started elsewhere (the scheduler, another
    // user) shows up without a reload. Skipped while the tab is hidden.
    const t = setInterval(() => { if (!document.hidden) void loadSync(); }, activeRunKey ? 10000 : 30000);
    return () => clearInterval(t);
  }, [activeRunKey, syncBusy, loadSync, fetchViewer]);
  const th = 'whitespace-nowrap px-3 py-2.5 text-left text-xs font-medium';
  const td = 'px-3 py-2.5 text-sm';

  return (
    <div className="space-y-5">
      <MasterGroupTabs moduleLabel="Workforce" groupLabel="Attendance" />
      <PageHeader
        title="Biometric Attendance"
        description="Manage device sync and attendance records"
        actions={
          <>
            <label
              className="inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm"
              style={inputStyle}
            >
              <DateInput
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="bg-transparent outline-none"
                style={{ color: 'var(--text-primary)' }}
              />
              <span style={{ color: 'var(--text-muted)' }}>
                <Icon name="calendar" size={16} />
              </span>
            </label>
            <StatusBadge tone={monthTone} size="sm" dot>
              {monthLabel} {monthText}
            </StatusBadge>
            <div className="relative">
              <Button variant="secondary" size="sm" onClick={() => setRangeOpen((v) => !v)} leftIcon={<Icon name="calendar" size={14} />}>
                Sync range: {dmy(syncRange.start)} → {dmy(syncRange.end)}
              </Button>
              {rangeOpen && (
                <div className="absolute right-0 z-20 mt-2 w-72 space-y-3 rounded-xl border p-4 shadow-lg" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}>
                  <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>Dates the next Sync Now pulls from the device. Defaults to everything since the last successful sync.</p>
                  <label className="block text-xs" style={{ color: 'var(--text-secondary)' }}>
                    From
                    <DateInput value={syncRange.start} onChange={(e) => setSyncRange((r) => ({ ...r, start: e.target.value }))} className="mt-1 w-full rounded-lg border px-3 py-2 text-sm" style={inputStyle} />
                  </label>
                  <label className="block text-xs" style={{ color: 'var(--text-secondary)' }}>
                    To
                    <DateInput value={syncRange.end} onChange={(e) => setSyncRange((r) => ({ ...r, end: e.target.value }))} className="mt-1 w-full rounded-lg border px-3 py-2 text-sm" style={inputStyle} />
                  </label>
                  <Button variant="primary" size="sm" className="w-full" onClick={() => setRangeOpen(false)}>Done</Button>
                </div>
              )}
            </div>
            <Button
              variant="secondary"
              size="sm"
              onClick={testConnection}
              loading={testBusy}
              disabled={sync?.configured === false}
              title="Send one request to the device API and report whether it answers"
            >
              Test Connection
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={runSyncNow}
              loading={syncBusy || !!activeRun}
              disabled={sync?.configured === false || !!activeRun}
              leftIcon={<Icon name="refresh" size={14} />}
            >
              {syncBusy || activeRun ? 'Syncing…' : 'Sync Now'}
            </Button>
            {monthStatus === 'FROZEN' && (
              <Button variant="secondary" size="sm" onClick={() => setReopenModalOpen(true)}>
                Reopen this period
              </Button>
            )}
          </>
        }
      />

      {activeRun && (
        <div
          className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-xl border px-4 py-3 text-sm"
          style={{ borderColor: 'var(--color-info)', backgroundColor: 'var(--color-info-bg)', color: 'var(--text-primary)' }}
          role="status"
        >
          <span className="h-4 w-4 shrink-0 animate-spin rounded-full border-2" style={{ borderColor: 'var(--color-info)', borderTopColor: 'transparent' }} />
          <span className="font-semibold">Sync in progress</span>
          <span style={{ color: 'var(--text-secondary)' }}>
            {activeRun.trigger === 'manual' ? 'Sync Now' : 'Automatic sync'}
            {activeRun.source === 'bio+app' ? ' (Bio + App)' : ''} for {dmy(activeRun.rangeStart)} → {dmy(activeRun.rangeEnd)}, started{' '}
            {new Date(activeRun.startedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}. This page updates by itself when it finishes.
          </span>
          {activeRun.trigger === 'manual' && (
            <span className="ml-auto">
              {activeRun.status === 'cancelling' ? (
                <StatusBadge tone="warning">Cancelling…</StatusBadge>
              ) : (
                <Button size="sm" variant="secondary" loading={cancelBusy} onClick={() => setCancelOpen(true)}>
                  Cancel sync
                </Button>
              )}
            </span>
          )}
        </div>
      )}
      <ConfirmDialog
        isOpen={cancelOpen}
        title="Cancel this sync?"
        message="The sync stops within a few seconds. Days already synced are kept; the rest of the range is not synced — run Sync Now again later, or let the automatic sync pick it up."
        confirmLabel="Cancel sync"
        cancelLabel="Keep running"
        tone="danger"
        onConfirm={() => void cancelSync()}
        onClose={() => setCancelOpen(false)}
      />

      {/* ── Status strip ────────────────────────────────────────────────── */}
      <KPIGrid columns={4}>
        <KPICard label="Last Sync" value={syncState} tone={syncState === 'Failed' ? 'danger' : syncState === 'Successful' ? 'success' : syncState === 'Cancelled' ? 'warning' : 'info'} subtitle={syncWhen} />
        <KPICard label="Next Sync" value={sync?.scheduler?.nextRunAt ? new Date(sync.scheduler.nextRunAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '—'} tone="info" subtitle={sync?.scheduler?.nextRunAt ? new Date(sync.scheduler.nextRunAt).toLocaleDateString() : 'Scheduler not running'} />
        <KPICard label="Records" value={rows.length} tone="accent" subtitle={`for ${dmy(date)}`} />
        <KPICard label="Unmatched IDs" value={unmatchedCount} tone={unmatchedCount > 0 ? 'danger' : 'success'} subtitle={unmatchedCount > 0 ? 'Need an Emp ID mapping' : 'All device users matched'} />
      </KPIGrid>

      {/* ── Records + unmatched ─────────────────────────────────────────── */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_380px]">
      <SectionCard
        title="Latest Updated Attendance Details"
        description="Attendance for the selected date from the device and app syncs, plus manual bulk uploads. New syncs or uploads replace the previous values for the same employee and day."
        actions={<StatusBadge tone="success">{rows.length} records found</StatusBadge>}
      >
        {!loading && (rows.length > 0 || tabs.value) && (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <StatusFilterTabs tabs={tabs} />
            <div className="flex flex-wrap items-center gap-2">{dropdowns.controls}</div>
          </div>
        )}
        <DataTable
          columns={sNoColumns}
          data={dropdowns.filtered.map((r, i) => ({ ...r, sNo: i + 1 }))}
          loading={loading}
          emptyMessage={dropdowns.activeCount > 0 ? 'No records match these filters.' : tabs.value ? `No ${tabs.value} records for this date.` : 'No attendance data available for this date. Sync the device or upload a file.'}
        />
      </SectionCard>

      <div className="self-start">
          <div className="rounded-xl border" style={{ borderColor: 'var(--border-main)' }}>
            <div className="flex flex-wrap items-start justify-between gap-2 px-4 py-3">
              <div>
                <h3 className="text-base font-semibold" style={{ color: 'var(--text-primary)' }}>
                  Unmatched Device IDs <span style={{ color: 'var(--primary)' }}>(Latest Run)</span>
                </h3>
                <p className="mt-0.5 text-xs" style={{ color: 'var(--text-secondary)' }}>
                  {!sync || sync.unmatched.length === 0
                    ? 'Every device user matched an employee.'
                    : "Enter the device ID as the employee's Emp ID to map them; the next sync picks it up."}
                </p>
              </div>
              {sync && sync.unmatched.length > UNMATCHED_PREVIEW && (
                <Button variant="secondary" size="xs" onClick={() => setShowAllUnmatched((v) => !v)}>
                  {showAllUnmatched ? 'Show Less' : 'View All'}
                </Button>
              )}
            </div>
            {sync && sync.unmatched.length > 0 && (
              <div className="overflow-x-auto">
                <table className="w-full">
                  <thead>
                    <tr style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-secondary)' }}>
                      {['S.No', 'Device ID', 'Name', 'Status', 'Days'].map((h) => (
                        <th key={h} className={th}>
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {unmatchedShown.map((u, i) => (
                      <tr key={u.userid} style={{ borderTop: '1px solid var(--border-main)', color: 'var(--text-primary)' }}>
                        <td className={td}>{i + 1}</td>
                        <td className={`${td} font-mono`}>{u.userid}</td>
                        <td className={td}>{u.username || '—'}</td>
                        <td className={td}>
                          <StatusBadge tone="danger"><Icon name="close" size={11} /> Unmatched</StatusBadge>
                        </td>
                        <td className={`${td} tabular-nums`}>{u.days}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
      </div>
      </div>

      <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-2">
      {/* ── Sync history (collapsed unless a run failed) ───────────────── */}
      <SectionCard
        title="Sync History"
        description={
          sync === null
            ? 'Loading…'
            : sync.runs.length === 0
              ? 'No sync runs yet.'
              : anyFailedRun
                ? `${sync.runs.filter((r) => r.status === 'failed').length} of the last ${sync.runs.length} syncs failed.`
                : `Last ${sync.runs.length} syncs, all successful.`
        }
        actions={
          <Button variant="secondary" size="xs" onClick={() => setHistoryOpen(!historyShown)}>
            {historyShown ? 'Hide' : 'Show'}
          </Button>
        }
      >
        {historyShown && (
          <div className="rounded-xl border" style={{ borderColor: 'var(--border-main)' }}>
            <div className="flex items-center gap-2 px-4 py-3">
              <h3 className="text-base font-semibold" style={{ color: 'var(--text-primary)' }}>
                Sync History
              </h3>
              {sync && <StatusBadge tone="success">Recent {sync.runs.length} records</StatusBadge>}
            </div>
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead>
                  <tr style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-secondary)' }}>
                    {['S.No', 'When', 'Trigger', 'Range', 'Result', 'Rows', 'New', 'Upd', 'Same', 'Frozen'].map((h) => (
                      <th key={h} className={th}>
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {!sync || sync.runs.length === 0 ? (
                    <tr>
                      <td colSpan={10} className="px-4 py-8 text-center text-sm" style={{ color: 'var(--text-secondary)' }}>
                        {sync === null ? 'Loading…' : 'No sync runs yet.'}
                      </td>
                    </tr>
                  ) : (
                    sync.runs.map((r, i) => (
                      <tr key={`${r.source ?? 'biometric'}-${r.id}`} style={{ borderTop: '1px solid var(--border-main)', color: 'var(--text-primary)' }} title={r.error ?? undefined}>
                        <td className={td}>{i + 1}</td>
                        <td className={`${td} whitespace-nowrap`}>{new Date(r.startedAt).toLocaleString()}</td>
                        <td className={`${td} capitalize`}>
                          <span className="inline-flex items-center gap-1.5" style={{ color: 'var(--text-secondary)' }}>
                            {TRIGGER_ICON[r.trigger] ?? null}
                            <span style={{ color: 'var(--text-primary)' }}>{r.trigger}</span>
                            {r.source === 'bio+app' && (
                              <span className="rounded-full px-1.5 py-0.5 text-[10px] font-medium normal-case" style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-secondary)' }}>Bio + App</span>
                            )}
                          </span>
                        </td>
                        <td className={`${td} whitespace-nowrap`}>
                          {dmy(r.rangeStart)} → {dmy(r.rangeEnd)}
                        </td>
                        <td className={td}>
                          {r.status === 'success' ? (
                            <StatusBadge tone="success"><Icon name="check" size={11} /> Success</StatusBadge>
                          ) : r.status === 'failed' ? (
                            <StatusBadge tone="danger"><Icon name="close" size={11} /> Failed</StatusBadge>
                          ) : (
                            <StatusBadge tone={r.status === 'cancelled' ? 'neutral' : 'warning'}>
                              {r.status === 'running' ? 'Running…' : r.status === 'cancelling' ? 'Cancelling…' : r.status === 'cancelled' ? 'Cancelled' : r.status}
                            </StatusBadge>
                          )}
                        </td>
                        <td className={`${td} tabular-nums`}>{r.rowsFetched}</td>
                        <td className={`${td} tabular-nums`}>{r.daysCreated}</td>
                        <td className={`${td} tabular-nums`}>{r.daysUpdated}</td>
                        <td className={`${td} tabular-nums`}>{r.daysUnchanged}</td>
                        <td className={`${td} tabular-nums`}>{r.skippedFrozen}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </SectionCard>

      {/* ── Bulk Upload (collapsed by default) ──────────────────────────── */}
      <SectionCard
        title="Bulk Upload"
        description="Manual entry when the device sync is not available: download the template, fill in EMP_ID, Name, Date, In-Time, Out-Time (one row per employee per day), upload it back."
        actions={
          <Button variant="secondary" size="xs" onClick={() => setUploadOpen(!uploadShown)}>
            {uploadShown ? 'Hide' : 'Show'}
          </Button>
        }
      >
        {uploadShown && (
        <>
        <div className="grid grid-cols-1 gap-4">
          {/* Step 1 */}
          <div className="rounded-xl border p-4" style={{ borderColor: 'var(--border-main)' }}>
            <div className="flex items-start gap-3">
              <span className="inline-flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-lg" style={{ backgroundColor: 'var(--color-success-bg)', color: 'var(--color-success)' }}>
                <Icon name="download" size={20} />
              </span>
              <div>
                <div className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>Download Template</div>
                <div className="text-xs" style={{ color: 'var(--text-secondary)' }}>Get the latest template file</div>
              </div>
            </div>
            <div className="mt-4 flex gap-2">
              <PreviewButton size="sm" source={async () => templateBlob()} title="Biometric attendance template" fileName={TEMPLATE_FILENAME} />
              <Button
                variant="secondary"
                size="sm"
                onClick={downloadTemplate}
                leftIcon={<Icon name="download" size={14} />}
                className="flex-1"
              >
                Download Template
              </Button>
            </div>
          </div>

          {/* Step 2 */}
          <div className="rounded-xl border p-4" style={{ borderColor: 'var(--border-main)' }}>
            <div className="flex items-start gap-3">
              <span className="inline-flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-lg" style={{ backgroundColor: 'var(--color-success-bg)', color: 'var(--color-success)' }}>
                <Icon name="document" size={20} />
              </span>
              <div>
                <div className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>Choose File</div>
                <div className="text-xs" style={{ color: 'var(--text-secondary)' }}>Select the filled template file</div>
              </div>
            </div>
            <div className="mt-4">
              <FilePicker
                accept=".csv"
                fileName={uploadedFile?.name}
                hint=".csv — filled biometric template"
                onChange={setUploadedFile}
              />
            </div>
          </div>

          {/* Step 3 */}
          <div className="rounded-xl border p-4" style={{ borderColor: 'var(--border-main)' }}>
            <div className="flex items-start gap-3">
              <span className="inline-flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-lg" style={{ backgroundColor: 'var(--color-success-bg)', color: 'var(--color-success)' }}>
                <Icon name="upload" size={20} />
              </span>
              <div>
                <div className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>Parse &amp; Import</div>
                <div className="text-xs" style={{ color: 'var(--text-secondary)' }}>Validate and import data</div>
              </div>
            </div>
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <label className="text-xs" style={{ color: 'var(--text-primary)' }}>Source Tag</label>
              <div className="min-w-32 flex-1">
                <SearchableSelect
                  value={fromWhere}
                  options={[
                    { value: 'MANUAL', label: 'Manual' },
                    { value: 'BIOMETRIC', label: 'Biometric' },
                  ]}
                  onChange={(v) => setFromWhere(v === 'BIOMETRIC' ? 'BIOMETRIC' : 'MANUAL')}
                />
              </div>
              <Button
                variant="primary"
                size="sm"
                onClick={handleImport}
                loading={importing}
                leftIcon={<Icon name="upload" size={14} />}
                className="ml-auto"
              >
                Parse &amp; Import
              </Button>
            </div>
          </div>
        </div>

        {importResult && (
          <div className="mt-4 space-y-1 rounded-lg px-3 py-2 text-sm" style={{ backgroundColor: 'var(--color-success-bg)', color: 'var(--color-success)' }}>
            <div>
              Processed {importResult.monthsProcessed} month{importResult.monthsProcessed === 1 ? '' : 's'}, {importResult.imported} employee-period
              row(s) imported.
            </div>
            <div>Unmatched EMP_IDs: {importResult.unmatched}</div>
            {importResult.duplicatesMerged > 0 && <div>Duplicate rows for the same employee/period merged: {importResult.duplicatesMerged}</div>}
            <div>
              Pushed to Daily Attendance: {importResult.converted} day(s), skipped (locked month): {importResult.skippedFrozen}, kept as corrected by HR: {importResult.skippedProtected}, unparseable
              punch times: {importResult.unmatchedTimes}
            </div>
            {importResult.rowErrors.length > 0 && (
              <div>
                Row warnings ({importResult.rowErrors.length}):
                <ul className="list-disc pl-5">
                  {importResult.rowErrors.slice(0, 10).map((e, i) => (
                    <li key={i}>{e}</li>
                  ))}
                </ul>
              </div>
            )}
            {importResult.apiErrors.length > 0 && <div style={{ color: 'var(--color-danger)' }}>Errors: {importResult.apiErrors.join('; ')}</div>}
          </div>
        )}
        </>
        )}
      </SectionCard>
      </div>

      <FormModal
        title="Reopen Period"
        fields={reopenFields}
        initialValues={{}}
        isOpen={reopenModalOpen}
        onClose={() => setReopenModalOpen(false)}
        onSubmit={async (values) => {
          const res = await fetch('/api/workforce/attendance/monthly/reopen', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ year, month, reason: values.reason }),
          });
          const json = await res.json();
          if (!res.ok) throw new Error(json.error ?? 'Reopen failed');
          fetchViewer();
        }}
        submitLabel="Reopen"
      />
    </div>
  );
}
