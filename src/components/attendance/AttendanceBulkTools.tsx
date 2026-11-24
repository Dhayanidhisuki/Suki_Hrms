'use client';

/**
 * Bulk attendance tools shared by Daily and Monthly Attendance (2026-11-18):
 *   - <BulkStatusBar>: the selected employee-days → any status. Present / Half
 *     day / On duty take each person's shift timing; Leave asks for the leave
 *     type (and half day) and deducts the balance.
 *   - <BulkUploadModal>: download the rows in view as Excel, edit, upload,
 *     check the preview, save. Day-by-day format on both pages (one row per
 *     employee per date); Monthly also offers the muster format (2026-11-20):
 *     one row per employee, a drop-down day code per day.
 * Both post to /api/workforce/attendance/bulk (src/lib/attendanceBulk.ts).
 */

import { useEffect, useMemo, useState, type ReactNode } from 'react';
import * as XLSX from 'xlsx';
import { Button, OverlayModal, SearchableSelect, useToast } from '@/components/ui';
import FilePicker from '@/components/ui/FilePicker';
import { musterLeaveEntries, parseMusterCell } from '@/lib/attendanceMusterCodes';

export const BULK_STATUS_OPTIONS = [
  { value: 'Present', label: 'Present' },
  { value: 'Absent', label: 'Absent' },
  { value: 'HalfDay', label: 'Half day' },
  { value: 'OnDuty', label: 'On duty' },
  { value: 'Leave', label: 'Leave' },
  { value: 'LOP', label: 'Loss of pay' },
  { value: 'WeeklyOff', label: 'Weekly off' },
  { value: 'Holiday', label: 'Holiday' },
  { value: 'Permission', label: 'Permission' },
  { value: 'MissingPunch', label: 'Missing punch' },
];
const STATUS_LABEL: Record<string, string> = Object.fromEntries(BULK_STATUS_OPTIONS.map((o) => [o.value, o.label]));
export const statusLabel = (s: string | null | undefined) => (s ? STATUS_LABEL[s] ?? s : '');
const TIMED = new Set(['Present', 'HalfDay', 'OnDuty']);

interface LeaveTypeOption { id: number; code: string; name: string }

function useLeaveTypes(enabled: boolean) {
  const [types, setTypes] = useState<LeaveTypeOption[]>([]);
  useEffect(() => {
    if (!enabled || types.length) return;
    fetch('/api/masters/leave-masters?limit=500')
      .then((r) => (r.ok ? r.json() : { data: [] }))
      .then((j: { data?: (LeaveTypeOption & { isActive?: boolean })[] }) => setTypes((j.data ?? []).filter((t) => t.isActive !== false)))
      .catch(() => setTypes([]));
  }, [enabled, types.length]);
  return types;
}

export interface BulkTarget { employeeId: number; date: string }

interface BulkResultRow {
  row: number; employeeCode: string; name: string; date: string; fromStatus: string | null; status: string;
  inTime: string | null; outTime: string | null; leaveType: string | null;
  result: 'unchanged' | 'change' | 'saved' | 'error'; message?: string;
}
interface BulkResponse { results: BulkResultRow[]; summary: { total: number; unchanged: number; change: number; saved: number; errors: number } }

type BulkItem = Record<string, unknown> & { row?: number };

/** Posts in chunks so a whole month (thousands of rows) stays within the request limit. */
async function postBulk(items: BulkItem[], dryRun: boolean, mode: 'select' | 'upload', onProgress?: (done: number) => void): Promise<BulkResponse> {
  const CHUNK = dryRun ? 1000 : 300;
  const all: BulkResultRow[] = [];
  for (let i = 0; i < items.length; i += CHUNK) {
    const res = await fetch('/api/workforce/attendance/bulk', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ items: items.slice(i, i + CHUNK), dryRun, mode }),
    });
    const json = await res.json().catch(() => null);
    if (!res.ok) throw new Error(json?.error ?? `Request failed (${res.status})`);
    all.push(...(json as BulkResponse).results);
    onProgress?.(Math.min(items.length, i + CHUNK));
  }
  const summary = { total: all.length, unchanged: 0, change: 0, saved: 0, errors: 0 };
  for (const r of all) {
    if (r.result === 'unchanged') summary.unchanged++;
    else if (r.result === 'change') summary.change++;
    else if (r.result === 'saved') summary.saved++;
    else summary.errors++;
  }
  return { results: all, summary };
}

/* ------------------------------------------------------------ status bar */

export function BulkStatusBar({
  targets,
  onApplied,
  onClear,
  children,
  requireReason = true,
}: {
  targets: BulkTarget[];
  onApplied: () => void;
  onClear: () => void;
  /** Extra actions (e.g. Add out-punch) shown before the status picker. */
  children?: ReactNode;
  /** A reason is saved to every day's remarks and correction history. */
  requireReason?: boolean;
}) {
  const toast = useToast();
  const [status, setStatus] = useState('');
  const [leaveId, setLeaveId] = useState<number | ''>('');
  const [halfDay, setHalfDay] = useState(false);
  const [remarks, setRemarks] = useState('');
  const [busy, setBusy] = useState(false);
  const leaveTypes = useLeaveTypes(status === 'Leave');

  const apply = async () => {
    if (!status) return toast.error('Pick a status first');
    if (status === 'Leave' && !leaveId) return toast.error('Pick the leave type');
    if (requireReason && !remarks.trim()) return toast.error("Enter a reason — it is saved to every day's history");
    setBusy(true);
    try {
      const items = targets.map((t) => ({
        employeeId: t.employeeId,
        date: t.date,
        status,
        ...(status === 'Leave' ? { leaveMasterId: Number(leaveId), halfDay } : {}),
        ...(remarks.trim() ? { remarks: remarks.trim() } : {}),
      }));
      const { summary, results } = await postBulk(items, false, 'select');
      const failed = results.filter((r) => r.result === 'error');
      if (summary.saved) toast.success(`${summary.saved} day(s) updated${summary.unchanged ? ` · ${summary.unchanged} already so` : ''}`);
      else if (!failed.length) toast.success('Nothing to change — already set');
      if (failed.length) {
        toast.error(`${failed.length} not changed: ${failed.slice(0, 3).map((f) => `${f.name || f.employeeCode} ${f.date} — ${f.message}`).join('; ')}${failed.length > 3 ? '…' : ''}`);
      }
      setStatus('');
      setRemarks('');
      onApplied();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not update');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      role="region"
      aria-label="Change selected days"
      className="fixed bottom-5 left-1/2 z-30 flex max-w-[calc(100vw-2rem)] -translate-x-1/2 flex-wrap items-center gap-2 rounded-xl border py-2 pl-4 pr-2 shadow-xl"
      style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}
    >
      <span className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>
        {targets.length} selected
      </span>
      {children}
      <div className="w-40">
        <SearchableSelect value={status} onChange={(v) => setStatus(String(v))} placeholder="Change to…" options={BULK_STATUS_OPTIONS} />
      </div>
      {status === 'Leave' && (
        <>
          <div className="w-44">
            <SearchableSelect
              value={leaveId}
              onChange={(v) => setLeaveId(v === '' ? '' : Number(v))}
              placeholder="Leave type"
              options={leaveTypes.map((t) => ({ value: t.id, label: t.name }))}
            />
          </div>
          <label className="flex items-center gap-1.5 text-xs" style={{ color: 'var(--text-secondary)' }}>
            <input type="checkbox" checked={halfDay} onChange={(e) => setHalfDay(e.target.checked)} /> Half day
          </label>
        </>
      )}
      {TIMED.has(status) && (
        <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>
          In / Out = each person&apos;s shift timing
        </span>
      )}
      {status && (
        <input
          value={remarks}
          onChange={(e) => setRemarks(e.target.value)}
          placeholder={requireReason ? 'Reason (required)' : 'Remarks (optional)'}
          className="h-8 w-44 rounded-lg border px-2 text-xs"
          style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }}
        />
      )}
      <Button size="sm" variant="primary" onClick={apply} disabled={busy || !status}>
        {busy ? 'Saving…' : 'Apply'}
      </Button>
      <Button variant="ghost" size="sm" onClick={onClear}>
        Clear
      </Button>
    </div>
  );
}

/* ------------------------------------------------------------ Excel upload */

/** One employee's month for the muster sheet. */
export interface MusterTemplateRow {
  empId: string;
  name: string;
  shift?: string | null;
  /** One code per day ('' = nothing saved). */
  cells: string[];
  /** Weekly off / holiday days (1-based), shaded grey. */
  offDays?: number[];
}

export interface TemplateRow {
  empId: string;
  name: string;
  /** YYYY-MM-DD */
  date: string;
  shift?: string | null;
  status?: string | null;
  inTime?: string | null;
  outTime?: string | null;
  leaveType?: string | null;
  remarks?: string | null;
}

const ddmmyyyy = (iso: string) => `${iso.slice(8, 10)}-${iso.slice(5, 7)}-${iso.slice(0, 4)}`;

/** Excel cell → text: serial dates → DD-MM-YYYY, day fractions → HH:MM. */
function cellText(v: unknown, kind: 'date' | 'time' | 'text'): string {
  if (v === null || v === undefined) return '';
  if (typeof v === 'number') {
    if (kind === 'time') {
      const mins = Math.round((v % 1) * 24 * 60);
      return `${String(Math.floor(mins / 60) % 24).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`;
    }
    if (kind === 'date') {
      const d = new Date(Math.round((v - 25569) * 86400 * 1000));
      return `${String(d.getUTCDate()).padStart(2, '0')}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${d.getUTCFullYear()}`;
    }
  }
  if (v instanceof Date) return kind === 'time' ? `${String(v.getHours()).padStart(2, '0')}:${String(v.getMinutes()).padStart(2, '0')}` : ddmmyyyy(v.toISOString());
  return String(v).trim();
}

/** Excel serial day → YYYY-MM-DD (the muster sheet's row 1 holds real dates). */
const serialIso = (v: unknown): string | null => {
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v !== 'number' || !Number.isFinite(v)) return null;
  return new Date(Math.round((v - 25569) * 86400 * 1000)).toISOString().slice(0, 10);
};

/** Muster sheet rows → bulk items, one per filled day cell (matching days are skipped server-side). */
function readMuster(
  rows: unknown[][],
  leaves: ReturnType<typeof musterLeaveEntries>,
  expect?: { year: number; month: number; dates?: string[] },
): BulkItem[] {
  const head = rows[0] ?? [];
  const text = head.map((h) => String(h ?? '').trim().toLowerCase());
  const empCol = text.indexOf('emp id');
  const shiftCol = text.indexOf('shift');
  const remarksCol = text.indexOf('remarks');
  if (empCol < 0) throw new Error('This file has no Emp ID column — download the muster sheet from here and fill that one.');
  const dayCols = head.map((h, i) => ({ i, iso: serialIso(h) })).filter((d): d is { i: number; iso: string } => !!d.iso);
  if (!dayCols.length) throw new Error('No dates found in row 1 — download the muster sheet from here and fill that one.');
  if (expect) {
    const want = `${expect.year}-${String(expect.month).padStart(2, '0')}`;
    const got = dayCols[0].iso.slice(0, 7);
    if (expect.dates ? dayCols.some((d) => !expect.dates!.includes(d.iso)) : got !== want) {
      if (expect.dates) throw new Error(`This sheet’s dates are not in the month shown. Switch the page to that month, or download the sheet again.`);
      const [y, m] = got.split('-').map(Number);
      const label = new Date(y, m - 1, 1).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
      throw new Error(`This sheet is for ${label}. Switch the page to that month, or download the sheet again.`);
    }
  }
  const out: BulkItem[] = [];
  rows.slice(1).forEach((r, i) => {
    const empId = cellText(r[empCol], 'text');
    if (!empId) return;
    const shift = shiftCol >= 0 ? cellText(r[shiftCol], 'text') || null : null;
    const remarks = remarksCol >= 0 ? cellText(r[remarksCol], 'text') || null : null;
    for (const { i: c, iso } of dayCols) {
      const cell = parseMusterCell(r[c], leaves);
      if (!cell) continue;
      out.push({
        row: i + 2,
        employeeCode: empId,
        date: ddmmyyyy(iso),
        status: cell.status,
        ...(cell.leaveType ? { leaveType: cell.leaveType, halfDay: !!cell.halfDay } : {}),
        ...(shift ? { shift } : {}),
        ...(remarks ? { remarks } : {}),
        keepIfSame: true,
      });
    }
  });
  if (!out.length) throw new Error('No day codes are filled in this file.');
  return out;
}

export function BulkUploadModal({
  open,
  onClose,
  title,
  subtitle,
  getTemplateRows,
  fileName,
  onDone,
  muster,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  /** e.g. "17 Nov 2026 · Unit: Neo Heights · 212 employees" */
  subtitle: string;
  getTemplateRows: () => TemplateRow[];
  fileName: string;
  onDone: () => void;
  /** Offer the muster format (Monthly): the month shown and its rows. */
  muster?: { year: number; month: number; dates?: string[]; getRows: () => MusterTemplateRow[] };
}) {
  const toast = useToast();
  const [format, setFormat] = useState<'muster' | 'daily'>(muster ? 'muster' : 'daily');
  const asMuster = !!muster && format === 'muster';
  const [items, setItems] = useState<BulkItem[] | null>(null);
  const [preview, setPreview] = useState<BulkResponse | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [saved, setSaved] = useState<BulkResponse | null>(null);
  const [fileLabel, setFileLabel] = useState<string | null>(null);
  // Remounting the picker lets the same file be chosen again after editing it.
  const [pickerKey, setPickerKey] = useState(0);
  const leaveTypes = useLeaveTypes(open);

  // Closing starts the next upload fresh.
  const close = () => {
    if (busy) return;
    setItems(null);
    setPreview(null);
    setSaved(null);
    setFileLabel(null);
    setPickerKey((k) => k + 1);
    onClose();
  };

  // The styled sheet is built on the server (exceljs can't run in the browser bundle).
  const download = async () => {
    setBusy('Preparing the sheet…');
    try {
      const res = asMuster
        ? await fetch('/api/workforce/attendance/bulk/muster-template', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              heading: subtitle.split(' · ')[0] ?? '',
              fileName: `${fileName}-muster`,
              year: muster.year,
              month: muster.month,
              dates: muster.dates,
              rows: muster.getRows(),
            }),
          })
        : await fetch('/api/workforce/attendance/bulk/template', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              heading: subtitle.split(' · ')[0] ?? '',
              fileName,
              leaveTypes: leaveTypes.map((t) => t.name),
              rows: getTemplateRows().map((r) => ({ ...r, status: statusLabel(r.status) || null })),
            }),
          });
      if (!res.ok) throw new Error((await res.json().catch(() => null))?.error ?? `Could not prepare the sheet (${res.status})`);
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement('a');
      a.href = url;
      a.download = `${fileName}${asMuster ? '-muster' : ''}.xlsx`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not download the sheet');
    } finally {
      setBusy(null);
    }
  };

  const onFile = async (file: File) => {
    setFileLabel(file.name);
    setPreview(null);
    setSaved(null);
    setBusy('Checking…');
    try {
      const wb = XLSX.read(await file.arrayBuffer(), { type: 'array' });
      const ws = wb.Sheets['Muster'] ?? wb.Sheets['Attendance'] ?? wb.Sheets[wb.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, raw: true, blankrows: false });
      const header = (rows[0] ?? []).map((h) => String(h ?? '').trim().toLowerCase());
      const col = (name: string) => header.indexOf(name.toLowerCase());
      // Muster sheet: no Date column, real dates across row 1.
      if (col('Date') < 0 && (rows[0] ?? []).some((h) => serialIso(h))) {
        const musterItems = readMuster(rows, musterLeaveEntries(leaveTypes), muster);
        setItems(musterItems);
        setPreview(await postBulk(musterItems, true, 'upload', (n) => setBusy(`Checking ${n} / ${musterItems.length}…`)));
        return;
      }
      const ix = { emp: col('Emp ID'), date: col('Date'), shift: col('Shift'), status: col('Status'), in: col('In'), out: col('Out'), leave: col('Leave type'), half: col('Half day'), remarks: col('Remarks') };
      if (ix.emp < 0 || ix.date < 0 || ix.status < 0) throw new Error('This file has no Emp ID / Date / Status columns — download the sheet from here and fill that one.');
      const parsed: BulkItem[] = [];
      rows.slice(1).forEach((r, i) => {
        const empId = cellText(r[ix.emp], 'text');
        // A row without a status has nothing to change.
        if (!empId || !cellText(r[ix.status], 'text')) return;
        const half = ix.half >= 0 ? cellText(r[ix.half], 'text').toLowerCase() : '';
        parsed.push({
          row: i + 2,
          employeeCode: empId,
          date: cellText(r[ix.date], 'date'),
          status: cellText(r[ix.status], 'text'),
          shift: ix.shift >= 0 ? cellText(r[ix.shift], 'text') || null : null,
          inTime: ix.in >= 0 ? cellText(r[ix.in], 'time') || null : null,
          outTime: ix.out >= 0 ? cellText(r[ix.out], 'time') || null : null,
          leaveType: ix.leave >= 0 ? cellText(r[ix.leave], 'text') || null : null,
          halfDay: half === 'yes' || half === 'y' || half === 'true' || half === '1',
          remarks: ix.remarks >= 0 ? cellText(r[ix.remarks], 'text') || null : null,
        });
      });
      if (!parsed.length) throw new Error('No rows with an Emp ID and a Status in this file.');
      setItems(parsed);
      setPreview(await postBulk(parsed, true, 'upload', (n) => setBusy(`Checking ${n} / ${parsed.length}…`)));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not read the file');
      setFileLabel(null);
    } finally {
      setBusy(null);
      setPickerKey((k) => k + 1);
    }
  };

  const changeRows = useMemo(() => {
    if (!items || !preview) return [];
    const want = new Set(preview.results.filter((r) => r.result === 'change').map((r) => r.row));
    return items.filter((i) => i.row !== undefined && want.has(i.row));
  }, [items, preview]);

  const save = async () => {
    if (!changeRows.length) return;
    setBusy('Saving…');
    try {
      const out = await postBulk(changeRows, false, 'upload', (n) => setBusy(`Saving ${n} / ${changeRows.length}…`));
      setSaved(out);
      if (out.summary.saved) toast.success(`${out.summary.saved} day(s) saved`);
      if (out.summary.errors) toast.error(`${out.summary.errors} row(s) could not be saved — download the errors`);
      onDone();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not save');
    } finally {
      setBusy(null);
    }
  };

  const shown = saved ?? preview;
  const errorRows = shown?.results.filter((r) => r.result === 'error') ?? [];
  const downloadErrors = () => {
    const ws = XLSX.utils.aoa_to_sheet([
      ['Row', 'Emp ID', 'Name', 'Date', 'Status', 'In', 'Out', 'Leave type', 'Problem'],
      ...errorRows.map((r) => [r.row, r.employeeCode, r.name, r.date, statusLabel(r.status), r.inTime ?? '', r.outTime ?? '', r.leaveType ?? '', r.message ?? '']),
    ]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Errors');
    XLSX.writeFile(wb, `${fileName}-errors.xlsx`);
  };
  const listed = shown ? [...shown.results.filter((r) => r.result === 'error'), ...shown.results.filter((r) => r.result === 'change' || r.result === 'saved')].slice(0, 200) : [];

  return (
    <OverlayModal
      open={open}
      onClose={close}
      title={title}
      subtitle={subtitle}
      size="5xl"
      footer={
        <div className="flex flex-wrap items-center justify-end gap-2">
          {busy ? (
            <span className="mr-auto text-sm" style={{ color: 'var(--text-secondary)' }}>{busy}</span>
          ) : (
            !shown && <span className="mr-auto text-xs" style={{ color: 'var(--text-muted)' }}>Choose the filled sheet above — Save turns on once it has been checked.</span>
          )}
          {errorRows.length > 0 && <Button variant="ghost" size="sm" onClick={downloadErrors}>Download errors</Button>}
          <Button variant="ghost" size="sm" onClick={close}>{saved ? 'Done' : 'Cancel'}</Button>
          {!saved && (
            <Button variant="primary" size="sm" onClick={save} disabled={!!busy || !changeRows.length}>
              {changeRows.length ? `Save ${changeRows.length} change${changeRows.length === 1 ? '' : 's'}` : 'Save'}
            </Button>
          )}
        </div>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="rounded-xl border p-4" style={{ borderColor: 'var(--border-main)' }}>
          <p className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>1. Download the sheet</p>
          {muster && (
            <div role="radiogroup" aria-label="Sheet format" className="mt-2 inline-flex rounded-lg border p-0.5" style={{ borderColor: 'var(--border-main)' }}>
              {([['muster', 'Muster'], ['daily', 'Day by day']] as const).map(([v, label]) => (
                <button
                  key={v}
                  type="button"
                  role="radio"
                  aria-checked={format === v}
                  onClick={() => setFormat(v)}
                  className="rounded-md px-3 py-1 text-xs font-medium transition-colors"
                  style={format === v ? { backgroundColor: 'var(--primary)', color: 'var(--bg-card)' } : { color: 'var(--text-secondary)' }}
                >
                  {label}
                </button>
              ))}
            </div>
          )}
          <p className="mb-3 mt-2 text-xs" style={{ color: 'var(--text-secondary)' }}>
            {asMuster
              ? 'One row per employee and a column per day. Each day cell has a drop-down of codes (P, A, HD, LOP, WO, leave codes…) and Shift has a drop-down from the Shift master.'
              : 'An Excel file of the rows in view, one per employee per day, with the saved values filled in and drop-downs for Shift, Status and Leave type.'}
          </p>
          <Button size="sm" onClick={() => void download()} disabled={!!busy}>Download sheet</Button>
        </div>
        <div className="rounded-xl border p-4" style={{ borderColor: 'var(--border-main)' }}>
          <p className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>2. Edit in Excel</p>
          <p className="mt-1 text-xs" style={{ color: 'var(--text-secondary)' }}>
            {asMuster
              ? 'Pick a code in the days you want to change, or drag one across a row. A code that already matches the saved day is skipped, so real punches stay. The Read me sheet lists every code.'
              : 'Change Shift, Status, In, Out, Leave type, Half day or Remarks in the blue columns. Present / Half day / On duty with blank In and Out take the shift timing.'}
          </p>
        </div>
      </div>

      <div className="mt-4">
        <p className="mb-2 text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>3. Upload the filled sheet</p>
        <FilePicker
          key={pickerKey}
          accept=".xlsx,.xls,.csv"
          fileName={fileLabel}
          hint="Click to choose, or drop the Excel file here. It is checked first — nothing is saved until you press Save."
          onChange={(f) => {
            if (f && !busy) void onFile(f);
          }}
        />
      </div>

      {shown && (
        <div className="mt-4">
          <div className="mb-2 flex flex-wrap gap-2 text-xs">
            <span className="rounded-full px-2.5 py-1" style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-secondary)' }}>{shown.summary.unchanged} unchanged</span>
            {saved ? (
              <span className="rounded-full px-2.5 py-1" style={{ backgroundColor: 'var(--color-success-bg)', color: 'var(--color-success)' }}>{shown.summary.saved} saved</span>
            ) : (
              <span className="rounded-full px-2.5 py-1" style={{ backgroundColor: 'var(--color-warning-bg)', color: 'var(--color-warning-text)' }}>{shown.summary.change} will change</span>
            )}
            <span className="rounded-full px-2.5 py-1" style={{ backgroundColor: 'var(--color-danger-bg)', color: 'var(--color-danger)' }}>{shown.summary.errors} errors</span>
          </div>
          {listed.length > 0 && (
            <div className="max-h-80 overflow-auto rounded-xl border" style={{ borderColor: 'var(--border-main)' }}>
              <table className="w-full text-xs">
                <thead style={{ color: 'var(--text-secondary)' }}>
                  <tr>
                    {['Row', 'Emp ID', 'Name', 'Date', 'Now', 'New', 'In', 'Out', 'Result'].map((h) => (
                      <th key={h} className="sticky top-0 px-2 py-1.5 text-left font-medium" style={{ backgroundColor: 'var(--bg-card)' }}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {listed.map((r) => (
                    <tr key={`${r.row}-${r.date}`} className="border-t" style={{ borderColor: 'var(--border-main)', color: 'var(--text-primary)' }}>
                      <td className="px-2 py-1">{r.row}</td>
                      <td className="px-2 py-1">{r.employeeCode}</td>
                      <td className="px-2 py-1">{r.name}</td>
                      <td className="px-2 py-1">{r.date}</td>
                      <td className="px-2 py-1">{statusLabel(r.fromStatus) || '—'}</td>
                      <td className="px-2 py-1">{statusLabel(r.status)}{r.leaveType ? ` · ${r.leaveType}` : ''}</td>
                      <td className="px-2 py-1">{r.inTime ?? ''}</td>
                      <td className="px-2 py-1">{r.outTime ?? ''}</td>
                      <td className="px-2 py-1" style={{ color: r.result === 'error' ? 'var(--color-danger)' : r.result === 'saved' ? 'var(--color-success)' : 'var(--color-warning-text)' }}>
                        {r.result === 'error' ? r.message : r.result === 'saved' ? 'Saved' : 'Will change'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {shown.results.length > listed.length && (
            <p className="mt-1 text-xs" style={{ color: 'var(--text-muted)' }}>Showing the first {listed.length} changes and errors.</p>
          )}
        </div>
      )}
    </OverlayModal>
  );
}
