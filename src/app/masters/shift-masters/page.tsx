'use client';

import { useState, useEffect, useCallback, useMemo, type ReactNode } from 'react';
import Link from 'next/link';
import { usePersistedState } from '@/hooks/usePersistedState';
import { usePageSize } from '@/hooks/usePageSize';
import { DataTable, FormModal, ConfirmDialog, useToast, type Column, type FieldDef, StatusPillTabs, FilePreviewModal } from '@/components/ui';
import { CircleCheck, Download, Eye, FileText, Lock, Moon, Plus, Route, Timer } from 'lucide-react';
import { useModuleStats } from '@/hooks/useModuleStats';
import MasterGroupTabs from '@/components/masters/MasterGroupTabs';
import { codeField } from '@/components/ui/codeField';
import { HeadError, InlineForm, ListPanel, NameInput, Section, UnsavedDot, ViewSwitch, grid2, useCardSelection, type FormCtx, type ListView } from './_components/InlineEditor';
import { DayBar, clock12, clock24, coverageGaps, hm, shiftLength, shiftWordGroups, toMinutes, type WordGroup } from './_components/shiftWords';
import { SetupPipeline, ShiftsTabs } from './_components/ShiftsSetup';

interface ShiftMaster {
  id: number; code: string; name: string; startTime: string; endTime: string;
  graceMinutes: number;
  nightAllowed: boolean;
  bufferMinutes: number;
  snacksAllowed: boolean;
  mealsAllowed: boolean;
  snacksMealsDurationMinutes: number | null;
  breakMinutes: number;
  punchToleranceMinutes: number;
  nightAllowanceAmount: number | null;
  nightAllowanceFromHour: number | null;
  snacksAllowanceAmount: number | null;
  foodAllowanceAmount: number | null;
  mealsAllowanceAmount: number | null;
  description: string | null; isActive: boolean; deletedAt: string | null;
}

interface ApiResponse { data: ShiftMaster[]; pagination: { page: number; limit: number; total: number; totalPages: number }; }

/** Just what the "In N rotation plans" line needs from a rotation plan. */
interface PlanRef { id: number; slots: { shiftMasterId: number }[] }

/**
 * Stable per-shift badge colour — hashed from the code so General/Morning/
 * Evening/Night (or whatever a company names its shifts) each get a
 * consistent, distinct colour without anyone maintaining a code→colour map.
 * Uses the app's own tone tokens, not Stitch's literal palette, so it still
 * themes correctly across accents and dark mode.
 */
const CODE_TONES = ['info', 'warning', 'success', 'accent', 'danger'] as const;
const TONE_PAIR: Record<(typeof CODE_TONES)[number], { bg: string; fg: string }> = {
  info: { bg: 'var(--color-info-bg)', fg: 'var(--color-info)' },
  warning: { bg: 'var(--color-warning-bg)', fg: 'var(--color-warning)' },
  success: { bg: 'var(--color-success-bg)', fg: 'var(--color-success)' },
  accent: { bg: 'var(--primary-light)', fg: 'var(--primary)' },
  danger: { bg: 'var(--color-danger-bg)', fg: 'var(--color-danger)' },
};
function codeTone(code: string): { bg: string; fg: string } {
  let h = 0;
  for (let i = 0; i < code.length; i++) h = (h * 31 + code.charCodeAt(i)) >>> 0;
  return TONE_PAIR[CODE_TONES[h % CODE_TONES.length]];
}

const baseFields: FieldDef[] = [
  { name: 'name', label: 'Name', type: 'text', required: true, placeholder: 'e.g. General Shift' },
  { name: 'startTime', label: 'Start Time', type: 'text', required: true, placeholder: '09:00', helpText: 'HH:mm format' },
  { name: 'endTime', label: 'End Time', type: 'text', required: true, placeholder: '18:00', helpText: 'HH:mm format' },
  { name: 'graceMinutes', label: 'Grace Minutes', type: 'number', defaultValue: 0, min: 0 },
  { name: 'punchToleranceMinutes', label: 'Punch-in Tolerance (min)', type: 'number', defaultValue: 180, min: 1, helpText: 'A punch-in is matched to the nearest shift start within this many minutes. Outside every shift tolerance, HR is notified.' },
  { name: 'bufferMinutes', label: 'Buffer Minutes', type: 'number', defaultValue: 0, min: 0, helpText: 'Extra minutes tolerated beyond the shift window.' },
  { name: 'breakMinutes', label: 'Break Minutes', type: 'number', defaultValue: 0, min: 0, helpText: 'Lunch/tea break deducted from working duration.' },
  { name: 'nightAllowed', label: 'Night Allowed', type: 'checkbox', defaultValue: false, helpText: 'This shift qualifies for night-shift allowance.' },
  { name: 'nightAllowanceAmount', label: 'Night Allowance Amount', type: 'number', min: 0, step: '0.01', helpText: 'Flat amount per day when night allowance applies.' },
  { name: 'snacksAllowed', label: 'Snacks Allowed', type: 'checkbox', defaultValue: false },
  { name: 'snacksAllowanceAmount', label: 'Snacks Allowance Amount', type: 'number', min: 0, step: '0.01', helpText: 'Flat amount per day when snacks allowance applies.' },
  { name: 'mealsAllowed', label: 'Meals Allowed', type: 'checkbox', defaultValue: false },
  { name: 'mealsAllowanceAmount', label: 'Meals Allowance Amount', type: 'number', min: 0, step: '0.01', helpText: 'Flat amount per day when meals allowance applies.' },
  { name: 'description', label: 'Description', type: 'textarea', placeholder: 'Optional' },
  { name: 'isActive', label: 'Active', type: 'checkbox', defaultValue: true },
];

/** Add: a typed code is kept, a blank one is assigned by the server (SHF001…). Edit: shown read-only. */
const fieldsFor = (isEditing: boolean): FieldDef[] =>
  isEditing
    ? [{ name: 'code', label: 'Shift Code', type: 'text', disabled: true, helpText: 'Generated automatically' } as FieldDef, ...baseFields]
    : [codeField({ label: 'Shift Code' }), ...baseFields];

/** What the Add form opens with. */
const ADD_VALUES = { code: '', isActive: true, graceMinutes: 0, breakMinutes: 0, punchToleranceMinutes: 180 };

/**
 * What the Edit form opens with. It also carries the three values the form
 * doesn't show (nightAllowanceFromHour, foodAllowanceAmount,
 * snacksMealsDurationMinutes), so a save sends them back unchanged.
 */
function editValues(row: ShiftMaster): Record<string, string | number | boolean | undefined> {
  return {
    code: row.code,
    name: row.name,
    startTime: row.startTime,
    endTime: row.endTime,
    graceMinutes: row.graceMinutes,
    punchToleranceMinutes: row.punchToleranceMinutes ?? 180,
    bufferMinutes: row.bufferMinutes,
    breakMinutes: row.breakMinutes,
    nightAllowed: row.nightAllowed,
    nightAllowanceAmount: row.nightAllowanceAmount ?? '',
    nightAllowanceFromHour: row.nightAllowanceFromHour ?? '',
    snacksAllowed: row.snacksAllowed,
    snacksAllowanceAmount: row.snacksAllowanceAmount ?? '',
    mealsAllowed: row.mealsAllowed,
    mealsAllowanceAmount: row.mealsAllowanceAmount ?? '',
    foodAllowanceAmount: row.foodAllowanceAmount ?? '',
    snacksMealsDurationMinutes: row.snacksMealsDurationMinutes ?? '',
    description: row.description ?? '',
    isActive: row.isActive,
  };
}

/** "09:00 – 18:00 · 9h" for a list card. */
function shiftMeta(r: ShiftMaster) {
  const s = toMinutes(r.startTime);
  const e = toMinutes(r.endTime);
  const base = `${r.startTime} – ${r.endTime}`;
  if (s === null || e === null) return base;
  return `${base} · ${hm(shiftLength(s, e))}${e <= s ? ' · night' : ''}`;
}

/** One allowance: the tick, and its amount once ticked (or already filled in). */
function Allowance({ c, flag, amount, title, hint }: { c: FormCtx; flag: string; amount: string; title: string; hint: string }) {
  const on = Boolean(c.values[flag]);
  const filled = c.values[amount] !== '' && c.values[amount] !== undefined && c.values[amount] !== null;
  return (
    <div className="rounded-xl border px-3 py-2.5" style={{ borderColor: on ? 'var(--primary-subtle)' : 'var(--border-main)' }}>
      <label data-field={flag} className="flex cursor-pointer items-start gap-2.5">
        <input type="checkbox" checked={on} onChange={(e) => c.set(flag, e.target.checked)} className="mt-1 h-4 w-4" style={{ accentColor: 'var(--primary)' }} />
        <span>
          <span className="block text-sm font-medium" style={{ color: 'var(--text-primary)' }}>{title}</span>
          <span className="block text-xs" style={{ color: 'var(--text-muted)' }}>{hint}</span>
        </span>
      </label>
      {(on || filled) && <div className="mt-2.5 max-w-xs sm:pl-6">{c.field(amount, { label: 'Amount a day', prefix: '₹', help: '' })}</div>}
    </div>
  );
}

/** Break presets plus a box for any other length — the same `breakMinutes` field. */
function BreakPicker({ c }: { c: FormCtx }) {
  const d = c.def('breakMinutes');
  const raw = c.values.breakMinutes;
  const cur = raw === '' || raw === undefined || raw === null ? '' : Number(raw);
  return (
    <div data-field="breakMinutes" className="flex min-w-0 flex-col gap-1">
      <span className="form-label mb-0">Unpaid break</span>
      <div className="flex flex-wrap items-center gap-1.5">
        {[0, 30, 45, 60].map((m) => {
          const on = cur === m;
          return (
            <button
              key={m}
              type="button"
              aria-pressed={on}
              onClick={() => c.set('breakMinutes', m)}
              className="rounded-lg border px-3 py-2 font-mono text-xs tabular-nums transition-colors"
              style={on ? { borderColor: 'var(--primary)', backgroundColor: 'var(--primary-light)', color: 'var(--primary)', fontWeight: 600 } : { borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)', color: 'var(--text-secondary)' }}
            >
              {m}m
            </button>
          );
        })}
        <label className="flex h-[34px] items-stretch overflow-hidden rounded-lg border focus-within:border-[var(--primary)]" style={{ borderColor: c.errors.breakMinutes ? 'var(--color-danger)' : 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}>
          <span className="sr-only">Other break length in minutes</span>
          <input
            type="number"
            value={cur === '' ? '' : String(cur)}
            onChange={(e) => c.set('breakMinutes', e.target.value === '' ? '' : Number(e.target.value))}
            min={d?.min}
            step={1}
            placeholder="Other"
            className="w-16 min-w-0 bg-transparent px-2 font-mono text-xs tabular-nums outline-none"
            style={{ color: 'var(--text-primary)' }}
          />
          <span className="flex items-center px-2 text-[11px]" style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-muted)' }}>min</span>
        </label>
      </div>
      <span className="form-hint mt-0">Taken off the working hours.</span>
      {c.errors.breakMinutes && <span className="form-error mt-0">{c.errors.breakMinutes}</span>}
    </div>
  );
}

/** "Starts at 08:30 · Ends at 16:00 → 7h 30m" — the read-out beside the two time boxes. */
function NetHours({ values }: { values: Record<string, unknown> }) {
  const s = toMinutes(values.startTime);
  const e = toMinutes(values.endTime);
  const brk = Number(values.breakMinutes) || 0;
  const net = s !== null && e !== null ? hm(Math.max(0, shiftLength(s, e) - brk)) : '—';
  return (
    <div className="flex flex-col justify-center rounded-xl border px-3 py-2" style={{ borderColor: 'var(--primary-subtle)', backgroundColor: 'var(--primary-light)' }}>
      <span className="text-[11px] font-semibold" style={{ color: 'var(--primary)' }}>Net working hours</span>
      <span className="text-lg font-semibold tabular-nums" style={{ color: 'var(--text-primary)' }}>{net}</span>
    </div>
  );
}

/** Right column: the shift in plain words, grouped by step, updating as you type. */
function WordsCard({ groups }: { groups: WordGroup[] }) {
  return (
    <div className="rounded-2xl border p-4" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}>
      <div className="mb-3 flex items-center justify-between">
        <h3 className="flex items-center gap-2 text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
          <FileText className="h-4 w-4" style={{ color: 'var(--primary)' }} aria-hidden />
          In plain words
        </h3>
        <span className="text-[11px] font-semibold" style={{ color: 'var(--primary)' }}>Live</span>
      </div>
      <div className="space-y-3">
        {groups.map((g, i) => (
          <div key={g.title} className={i ? 'border-t pt-3' : ''} style={{ borderColor: 'var(--border-main)' }}>
            <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>{g.title}</div>
            {g.lines.length === 0 ? (
              <p className="text-sm" style={{ color: 'var(--text-muted)' }}>Set the start time first.</p>
            ) : i === 0 ? (
              <p className="rounded-md border-l-2 px-2.5 py-1.5 text-sm" style={{ backgroundColor: 'var(--primary-light)', borderColor: 'var(--primary)', color: 'var(--text-primary)' }}>{g.lines[0]}</p>
            ) : (
              <div className="space-y-1">
                {g.lines.map((l, j) => <p key={j} className="text-sm" style={{ color: 'var(--text-secondary)' }}>{l}</p>)}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

function NextBox() {
  const link = 'font-semibold underline underline-offset-2';
  return (
    <div className="rounded-2xl border p-4" style={{ borderColor: 'var(--primary-subtle)', backgroundColor: 'var(--primary-light)' }}>
      <h4 className="flex items-center gap-1.5 text-sm font-semibold" style={{ color: 'var(--primary)' }}>
        <Route className="h-4 w-4" aria-hidden />
        What happens next
      </h4>
      <p className="mt-1 text-sm" style={{ color: 'var(--text-secondary)' }}>
        After saving, add this shift to a <Link href="/masters/shift-rotation-plans" className={link}>Rotation Plan</Link>, or give it to people
        in <Link href="/workforce/shift-plan" className={link}>Shift Plan</Link>.
      </p>
    </div>
  );
}

function Chip({ children, tone = 'plain' }: { children: ReactNode; tone?: 'plain' | 'warn' | 'ok' }) {
  const look =
    tone === 'warn'
      ? { borderColor: 'var(--color-warning)', backgroundColor: 'var(--color-warning-bg)', color: 'var(--color-warning-text)' }
      : tone === 'ok'
        ? { borderColor: 'var(--border-main)', backgroundColor: 'var(--color-success-bg)', color: 'var(--color-success-text)' }
        : { borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' };
  return <div className="inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-medium tabular-nums" style={look}>{children}</div>;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export default function ShiftMastersPage() {
  const toast = useToast();
  const { stats, refetch: refetchStats } = useModuleStats('shift-masters');
  const [records, setRecords] = useState<ShiftMaster[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = usePersistedState('search', '');
  // Server-side: the list is paginated, so a client-side filter would only
  // hide rows on the current page and misreport the total.
  const [status, setStatus] = usePersistedState<'' | 'active' | 'inactive'>('status', '');
  const [page, setPage] = useState(1);
  const pager = usePageSize(20);
  const [pagination, setPagination] = useState({ page: 1, limit: pager.limit, total: 0, totalPages: 0 });
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [initialValues, setInitialValues] = useState<Record<string, string | number | boolean | undefined>>({});
  const [deleteId, setDeleteId] = useState<number | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  // Masters redesign 2026-11-28: list + editor by default; "Table" is the page as it was.
  const [view, setView] = usePersistedState<ListView>('view', 'cards');
  const sel = useCardSelection(records);
  // Bumped after any save/remove so the setup strip, the tab counts and the insight chips re-read.
  const [refreshKey, setRefreshKey] = useState(0);
  // Every active shift (for the 24-hour coverage gap) and every rotation plan (for "In N rotation plans").
  const [activeShifts, setActiveShifts] = useState<ShiftMaster[]>([]);
  const [plans, setPlans] = useState<PlanRef[]>([]);
  // A new shift started from the coverage-gap chip opens with the gap's hours.
  const [newSeed, setNewSeed] = useState<{ startTime: string; endTime: string } | null>(null);
  const [newKey, setNewKey] = useState(0);
  const [toggleRow, setToggleRow] = useState<ShiftMaster | null>(null);

  const fields: FieldDef[] = useMemo(() => fieldsFor(Boolean(editingId)), [editingId]);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({
        page: String(page),
        limit: String(pager.limit),
        ...(search ? { search } : {}),
        ...(status ? { status } : {}),
      });
      const res = await fetch(`/api/masters/shift-masters?${params}`);
      if (!res.ok) throw new Error('Failed to fetch');
      const json: ApiResponse = await res.json();
      setRecords(json.data); setPagination(json.pagination);
    } catch (err) { toast.error(err instanceof Error ? err.message : 'Unknown error'); }
    finally { setLoading(false); }
  }, [page, pager.limit, search, status, toast]);

  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { fetchData(); }, [fetchData]);

  useEffect(() => {
    let cancelled = false;
    const list = <T,>(url: string) => fetch(url).then((r) => (r.ok ? r.json() : { data: [] })).then((j) => (Array.isArray(j?.data) ? (j.data as T[]) : [])).catch(() => [] as T[]);
    Promise.all([list<ShiftMaster>('/api/masters/shift-masters?status=active&limit=500'), list<PlanRef>('/api/masters/shift-rotation-plans?limit=500')]).then(([a, p]) => {
      if (cancelled) return;
      setActiveShifts(a);
      setPlans(p);
    });
    return () => { cancelled = true; };
  }, [refreshKey]);

  /** shift id → how many rotation plans use it. */
  const planUse = useMemo(() => {
    const m = new Map<number, number>();
    for (const p of plans) for (const id of new Set((p.slots ?? []).map((s) => s.shiftMasterId))) m.set(id, (m.get(id) ?? 0) + 1);
    return m;
  }, [plans]);
  const gaps = useMemo(() => coverageGaps(activeShifts), [activeShifts]);
  const changed = () => { setRefreshKey((k) => k + 1); refetchStats(); };

  const handleAdd = () => { setEditingId(null); setInitialValues({ ...ADD_VALUES }); setModalOpen(true); };
  const handleEdit = (row: ShiftMaster) => {
    setEditingId(row.id);
    setInitialValues(editValues(row));
    setModalOpen(true);
  };

  /** The one save, used by the editor and the Table view's modal: PUT for an existing shift, POST for a new one. */
  const saveShift = (id: number | null) => async (values: Record<string, string | number | boolean>) => {
    const payload = { ...values, description: values.description || null };
    const url = id ? `/api/masters/shift-masters/${id}` : '/api/masters/shift-masters';
    const method = id ? 'PUT' : 'POST';
    const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
    if (!res.ok) { const err = await res.json(); throw new Error(err.error ?? 'Save failed'); }
    fetchData();
    changed();
    toast.success(id ? 'Shift updated successfully.' : 'Shift created successfully.');
  };
  const handleSubmit = saveShift(editingId);

  const handleDelete = async (id: number) => {
    const res = await fetch(`/api/masters/shift-masters/${id}`, { method: 'DELETE' });
    if (!res.ok) { const err = await res.json(); toast.error(err.error ?? 'Delete failed'); return; }
    fetchData();
    changed();
    toast.success('Shift deleted successfully.');
  };

  /** Danger zone: flip Active on the saved shift (its saved values, not any unsaved edits on screen). */
  const handleToggleActive = async (row: ShiftMaster) => {
    const values = editValues(row);
    const res = await fetch(`/api/masters/shift-masters/${row.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...values, isActive: !row.isActive, description: values.description || null }),
    });
    if (!res.ok) { const err = await res.json().catch(() => ({})); toast.error(err.error ?? 'Save failed'); return; }
    sel.setDirty(false);
    fetchData();
    changed();
    toast.success(row.isActive ? `${row.name} deactivated.` : `${row.name} is active again.`);
  };

  // The CSV file itself — shared by Export CSV and Preview, so the preview is exactly the saved file.
  const buildCsvBlob = useCallback(() => {
    const headers = [
      'Shift Code', 'Name', 'Start', 'End', 'Grace (min)', 'Buffer (min)', 'Break (min)',
      'Night Allowed', 'Snacks Allowed', 'Meals Allowed', 'Status',
    ];
    const cell = (v: string | number | boolean | null | undefined) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows = records.map((r) => [
      cell(r.code), cell(r.name), cell(r.startTime), cell(r.endTime),
      cell(r.graceMinutes), cell(r.bufferMinutes), cell(r.breakMinutes),
      cell(r.nightAllowed ? 'Yes' : 'No'), cell(r.snacksAllowed ? 'Yes' : 'No'), cell(r.mealsAllowed ? 'Yes' : 'No'),
      cell(r.isActive ? 'Active' : 'Inactive'),
    ].join(','));
    return new Blob(['\ufeff' + [headers.map(cell).join(','), ...rows].join('\r\n')], { type: 'text/csv;charset=utf-8;' });
  }, [records]);

  const handleExportCsv = useCallback(() => {
    if (records.length === 0) {
      toast.warning('Nothing to export for the current filters');
      return;
    }
    const blob = buildCsvBlob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `shift-masters-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 60_000); // Safari cancels the download if revoked at once
    toast.success(`Exported ${records.length} row${records.length === 1 ? '' : 's'}`);
  }, [records, toast, buildCsvBlob]);

  const columns: Column<ShiftMaster>[] = [
    {
      key: 'code',
      label: 'Shift Code',
      sortable: true,
      render: (row) => (
        <span
          className="inline-block rounded-md px-2 py-1 font-mono text-xs font-semibold tracking-wide"
          style={{ backgroundColor: codeTone(row.code).bg, color: codeTone(row.code).fg }}
        >
          {row.code}
        </span>
      ),
    },
    { key: 'name', label: 'Name' },
    { key: 'startTime', label: 'Start' },
    { key: 'endTime', label: 'End' },
    {
      key: 'duration',
      label: 'Shift Hours',
      render: (row) => {
        const parseTime = (t: string) => {
          const [h, m] = t.replace(/[.]/g, ':').split(':');
          const hours = Number(h || 0);
          const mins = m ? Number(m) : 0;
          return { hours, mins, isNaN: Number.isNaN(hours) || Number.isNaN(mins) };
        };
        const start = parseTime(row.startTime);
        const end = parseTime(row.endTime);
        if (start.isNaN || end.isNaN) {
          return <span style={{ color: 'var(--text-muted)' }}>—</span>;
        }
        const startMinutes = start.hours * 60 + start.mins;
        let endMinutes = end.hours * 60 + end.mins;
        if (endMinutes <= startMinutes) endMinutes += 24 * 60;
        const totalMinutes = endMinutes - startMinutes;
        const h = Math.floor(totalMinutes / 60);
        const m = totalMinutes % 60;
        const decimals = (totalMinutes / 60).toFixed(2);
        return (
          <span title={`${totalMinutes} minutes`}>
            {h}h {m}m <span style={{ color: 'var(--text-muted)' }}>({decimals} hrs)</span>
          </span>
        );
      },
    },
    { key: 'graceMinutes', label: 'Grace (min)' },
    { key: 'bufferMinutes', label: 'Buffer (min)' },
    {
      key: 'allowances',
      label: 'Allowances',
      render: (row) => {
        const tags = [
          row.nightAllowed && 'Night',
          row.snacksAllowed && 'Snacks',
          row.mealsAllowed && 'Meals',
        ].filter(Boolean) as string[];
        if (tags.length === 0) return <span style={{ color: 'var(--text-muted)' }}>—</span>;
        return (
          <span className="flex flex-wrap gap-1">
            {tags.map((t) => (
              <span key={t} className="rounded-full px-2 py-0.5 text-xs font-medium" style={{ backgroundColor: 'var(--primary-light)', color: 'var(--primary)' }}>
                {t}
              </span>
            ))}
            {row.snacksMealsDurationMinutes ? ` (${row.snacksMealsDurationMinutes} min)` : ''}
          </span>
        );
      },
    },
    { key: 'description', label: 'Description', render: (row) => row.description ?? '—' },
    {
      key: 'isActive', label: 'Status',
      render: (row) => (
        <span className="px-2 py-0.5 text-xs font-medium rounded-full"
          style={{ backgroundColor: row.isActive ? 'var(--color-success-bg)' : 'var(--color-danger-bg)', color: row.isActive ? 'var(--color-success-text)' : 'var(--color-danger-text)' }}>
          {row.isActive ? 'Active' : 'Inactive'}
        </span>
      ),
    },
  ];

  const changeView = (v: ListView) => { setModalOpen(false); setView(v); };
  const onAddClick = () => {
    setNewSeed(null);
    setNewKey((k) => k + 1);
    if (view === 'table') handleAdd();
    else sel.pick('new');
  };
  /** "Add a shift?" on the coverage-gap chip: a new shift that opens with the uncovered hours. */
  const addForGap = (from: number, to: number) => {
    const seed = { startTime: clock24(from), endTime: clock24(to) };
    setNewSeed(seed);
    setNewKey((k) => k + 1);
    if (view === 'table') { setEditingId(null); setInitialValues({ ...ADD_VALUES, ...seed }); setModalOpen(true); }
    else sel.pick('new');
  };

  const usageLine = (id: number) => {
    const n = planUse.get(id) ?? 0;
    return n > 0 ? `In ${plural(n, 'rotation plan')}` : 'Not in a rotation plan yet';
  };

  /** The record's editor — the Edit/Add form laid out as three guided steps. */
  const editor = (row: ShiftMaster | null) => (
    <InlineForm
      key={row ? `${row.id}:${row.isActive}` : `new-${newKey}`}
      variant="guided"
      fields={fieldsFor(row !== null)}
      initialValues={row ? editValues(row) : { ...ADD_VALUES, ...(newSeed ?? {}) }}
      onSubmit={saveShift(row?.id ?? null)}
      onSaved={(v) => { if (!row) sel.savedNew(String(v.name ?? '')); }}
      onDirty={sel.setDirty}
      submitLabel={row ? 'Save shift' : 'Create shift'}
      head={(c) => {
        const on = Boolean(c.values.isActive);
        return (
          <>
            <span className="flex-none rounded-md px-2.5 py-1 font-mono text-xs font-semibold" style={{ backgroundColor: 'var(--primary)', color: 'var(--primary-foreground, #fff)' }}>
              {row?.code ?? (String(c.values.code ?? '') || 'New')}
            </span>
            <NameInput c={c} label="Shift name" />
            <UnsavedDot c={c} />
            <span
              role="status"
              className="inline-flex flex-none items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold"
              style={on ? { backgroundColor: 'var(--color-success-bg)', color: 'var(--color-success-text)' } : { backgroundColor: 'var(--bg-subtle)', color: 'var(--text-muted)' }}
            >
              {on && <CircleCheck className="h-3.5 w-3.5" aria-hidden />}
              {on ? 'Active' : 'Inactive'}
            </span>
            <HeadError text={c.errors.name} />
          </>
        );
      }}
      steps={[
        {
          k: '1',
          label: 'Timing',
          note: 'Required',
          done: (v) => toMinutes(v.startTime) !== null && toMinutes(v.endTime) !== null,
          fields: ['startTime', 'endTime', 'breakMinutes', 'code', 'description'],
          render: (c) => {
            const s = toMinutes(c.values.startTime);
            const e = toMinutes(c.values.endTime);
            return (
              <div className="space-y-5">
                <DayBar values={c.values} onChange={(name, v) => c.set(name, v)} />
                <div className="grid grid-cols-1 items-end gap-4 sm:grid-cols-3">
                  {c.field('startTime', { label: 'Starts at', help: s !== null ? `= ${clock12(s)} · 24-hour HH:mm` : '24-hour time, HH:mm' })}
                  {c.field('endTime', { label: 'Ends at', help: e !== null ? `= ${clock12(e)}${s !== null && e <= s ? ' the next day' : ''}` : 'Earlier than the start = next day' })}
                  <NetHours values={c.values} />
                </div>
                <div className={grid2}>
                  <BreakPicker c={c} />
                  <div className="min-w-0">
                    {row ? (
                      <div className="flex flex-col gap-1">
                        <span className="form-label mb-0 inline-flex items-center gap-1.5">
                          Shift code <Lock className="h-3.5 w-3.5" style={{ color: 'var(--text-muted)' }} aria-hidden />
                        </span>
                        <div className="flex h-10 items-center rounded-lg border px-3 font-mono text-sm" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-subtle)', color: 'var(--text-secondary)' }}>
                          {row.code}
                        </div>
                        <span className="form-hint mt-0">Set automatically</span>
                      </div>
                    ) : (
                      c.field('code', { label: 'Shift code', help: 'Leave blank and the next code is set automatically.' })
                    )}
                  </div>
                </div>
                {c.field('description', { label: 'Description (optional)', placeholder: 'Notes for supervisors or payroll…' })}
              </div>
            );
          },
        },
        {
          k: '2',
          label: 'Late & punch',
          note: 'Required',
          done: (v) => v.punchToleranceMinutes !== '' && v.punchToleranceMinutes !== undefined && v.punchToleranceMinutes !== null,
          fields: ['graceMinutes', 'bufferMinutes', 'punchToleranceMinutes'],
          render: (c) => {
            const start = toMinutes(c.values.startTime);
            const grace = Number(c.values.graceMinutes) || 0;
            return (
              <div className="space-y-5">
                <DayBar values={c.values} />
                <Section title="Late coming and punching" why="How much leeway people get around the start time.">
                  <div className={grid2}>
                    {c.field('graceMinutes', { label: 'Grace', unit: 'minutes', help: start !== null ? `Up to ${clock12(start + grace)} is not late.` : 'Minutes after the start that are not late.' })}
                    {c.field('bufferMinutes', { label: 'Buffer', unit: 'minutes', help: 'Extra minutes allowed beyond the shift window.' })}
                    {c.field('punchToleranceMinutes', { label: 'Punch-in matched within', unit: 'min of start', help: 'A punch-in this close to the start counts for this shift. Outside every shift, HR is told.' })}
                  </div>
                </Section>
              </div>
            );
          },
        },
        {
          k: '3',
          label: 'Allowances',
          note: 'Optional',
          done: (v) => Boolean(v.nightAllowed || v.snacksAllowed || v.mealsAllowed),
          fields: ['nightAllowed', 'nightAllowanceAmount', 'snacksAllowed', 'snacksAllowanceAmount', 'mealsAllowed', 'mealsAllowanceAmount'],
          render: (c) => (
            <Section title="Shift allowances" why="Tick what this shift pays. The amount box shows once ticked.">
              <div className="space-y-2.5">
                <Allowance c={c} flag="nightAllowed" amount="nightAllowanceAmount" title="Night allowance" hint="This shift qualifies for night-shift allowance." />
                <Allowance c={c} flag="snacksAllowed" amount="snacksAllowanceAmount" title="Snacks allowance" hint="A flat amount per day." />
                <Allowance c={c} flag="mealsAllowed" amount="mealsAllowanceAmount" title="Meals allowance" hint="A flat amount per day." />
              </div>
            </Section>
          ),
        },
      ]}
      below={row && (
        <div
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border p-4"
          style={{ borderColor: 'color-mix(in srgb, var(--color-danger) 30%, var(--border-main))', backgroundColor: 'var(--bg-card)' }}
        >
          <div className="min-w-0">
            <h3 className="text-sm font-semibold" style={{ color: 'var(--color-danger)' }}>Danger zone</h3>
            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
              {usageLine(row.id)}. {row.isActive ? 'Deactivate instead of removing to keep attendance history intact.' : 'Inactive — activate it to use it again.'}
            </p>
          </div>
          <div className="flex flex-none items-center gap-2">
            <button type="button" onClick={() => setToggleRow(row)} className="rounded-lg border px-3 py-1.5 text-xs font-medium transition hover:opacity-80" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }}>
              {row.isActive ? 'Deactivate' : 'Activate'}
            </button>
            <button type="button" onClick={() => setDeleteId(row.id)} className="rounded-lg border px-3 py-1.5 text-xs font-medium transition hover:opacity-80" style={{ borderColor: 'var(--color-danger-bg)', backgroundColor: 'var(--bg-card)', color: 'var(--color-danger)' }}>
              Remove
            </button>
          </div>
        </div>
      )}
      side={(v) => (
        <>
          <WordsCard groups={shiftWordGroups(v)} />
          <NextBox />
        </>
      )}
    />
  );

  const btnQuiet = 'flex items-center gap-1.5 rounded-lg border px-3.5 py-2 text-sm font-medium transition hover:opacity-80 disabled:cursor-not-allowed disabled:opacity-50';
  const quietStyle = { borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)', color: 'var(--text-secondary)' };
  const activeCount = Number(stats.active ?? activeShifts.length);
  const gap = gaps[0];

  return (
    <div className="space-y-5">
      <MasterGroupTabs groupLabel="Workforce" />

      <SetupPipeline current="shifts" refreshKey={refreshKey} />

      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-3">
          <div>
            <h1 className="text-xl font-semibold sm:text-2xl" style={{ color: 'var(--text-primary)' }}>Shifts</h1>
            <p className="mt-0.5 text-sm" style={{ color: 'var(--text-muted)' }}>
              Define working hours, late rules and allowances. Shifts are then grouped into rotation plans.
            </p>
          </div>
          <ShiftsTabs current="shifts" refreshKey={refreshKey} />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <ViewSwitch value={view} onChange={changeView} />
          <button onClick={() => setPreviewOpen(true)} disabled={records.length === 0} className={btnQuiet} style={quietStyle}>
            <Eye className="h-4 w-4" />
            <span>Preview</span>
          </button>
          {previewOpen && (
            <FilePreviewModal
              open
              onClose={() => setPreviewOpen(false)}
              title="Shift Masters — export"
              source={() => Promise.resolve(buildCsvBlob())}
              fileName={`shift-masters-${new Date().toISOString().slice(0, 10)}.csv`}
            />
          )}
          <button onClick={handleExportCsv} className={btnQuiet} style={quietStyle}>
            <Download className="h-4 w-4" />
            <span>Export CSV</span>
          </button>
          <button onClick={onAddClick} className="flex items-center gap-1.5 rounded-lg px-4 py-2 text-sm font-semibold transition hover:opacity-90"
            style={{ backgroundColor: 'var(--primary)', color: 'var(--primary-foreground, #fff)' }}>
            <Plus className="h-4 w-4" />
            New shift
          </button>
        </div>
      </div>

      <div aria-label="Shift insights" className="flex flex-wrap items-center gap-2">
        <Chip>
          <i className="h-2 w-2 rounded-full" style={{ backgroundColor: 'var(--color-success)' }} aria-hidden />
          {plural(activeCount, 'active shift')}
        </Chip>
        <Chip>
          <Timer className="h-4 w-4" style={{ color: 'var(--primary)' }} aria-hidden />
          Avg {stats.custom?.avgShiftHours ?? 0}h {String(stats.custom?.avgShiftMinutes ?? 0).padStart(2, '0')}m
        </Chip>
        {gap ? (
          <Chip tone="warn">
            <Moon className="h-4 w-4" aria-hidden />
            Coverage gap {clock24(gap.from)}–{clock24(gap.to)}
            {gaps.length > 1 && <span className="opacity-75">+{gaps.length - 1} more</span>}
            <span className="opacity-50" aria-hidden>·</span>
            <button type="button" onClick={() => addForGap(gap.from, gap.to)} className="font-semibold underline underline-offset-2 hover:opacity-80">
              Add a shift for it?
            </button>
          </Chip>
        ) : activeShifts.length > 0 ? (
          <Chip tone="ok">
            <CircleCheck className="h-4 w-4" aria-hidden />
            Active shifts cover all 24 hours
          </Chip>
        ) : null}
      </div>

      {view === 'table' ? (
        <DataTable columns={columns} data={records} pagination={pagination} loading={loading}
          filtersLead
          filters={
            <StatusPillTabs
              items={[
                { value: '', label: 'All' },
                { value: 'active', label: 'Active', tone: 'success' },
                { value: 'inactive', label: 'Inactive', tone: 'neutral' },
              ]}
              value={status}
              onChange={(v) => { setStatus(v as '' | 'active' | 'inactive'); setPage(1); }}
              idPrefix="shift-masters-status"
            />
          }
          searchValue={search} onSearchChange={(v) => { setSearch(v); setPage(1); }} onPageChange={setPage}
          pageSize={pager.pageSize} onPageSizeChange={(n) => { pager.setPageSize(n); setPage(1); }}
          onEdit={handleEdit} onDelete={(row) => setDeleteId(row.id)} />
      ) : (
        <div className="grid gap-4 lg:grid-cols-[260px_minmax(0,1fr)]">
          <ListPanel
            rich
            searchPlaceholder="Search shifts…"
            items={records.map((r) => {
              const noAllowance = !r.nightAllowed && !r.snacksAllowed && !r.mealsAllowed;
              return {
                id: r.id,
                code: r.code,
                name: r.name,
                meta: shiftMeta(r),
                inactive: !r.isActive,
                foot: (
                  <>
                    <span className="truncate">{usageLine(r.id)}</span>
                    {noAllowance && (
                      <span title="Allowances not set (optional)" className="inline-flex flex-none items-center gap-1 font-medium" style={{ color: 'var(--color-warning-text)' }}>
                        <i className="h-2 w-2 rounded-full" style={{ backgroundColor: 'var(--color-warning)' }} aria-hidden />
                        Allowances
                      </span>
                    )}
                  </>
                ),
              };
            })}
            selectedId={sel.selectedId}
            onPick={sel.pick}
            onAdd={onAddClick}
            addLabel="+ New shift"
            search={search}
            onSearch={(v) => { setSearch(v); setPage(1); }}
            status={status}
            onStatus={(v) => { setStatus(v); setPage(1); }}
            idPrefix="shift-masters-status"
            loading={loading}
            page={page}
            total={pagination.total}
            limit={pager.limit}
            pageSize={pager.pageSize}
            onPage={setPage}
            onPageSize={(n) => { pager.setPageSize(n); setPage(1); }}
          />
          <div className="min-w-0">
            {sel.isNew ? editor(null) : sel.sel ? editor(sel.sel) : (
              <div className="rounded-2xl border p-6 text-sm" style={{ borderColor: 'var(--border-main)', color: 'var(--text-muted)' }}>
                {loading ? 'Loading…' : 'No shift here yet. Use “New shift” to create one.'}
              </div>
            )}
          </div>
        </div>
      )}
      <FormModal title={editingId ? 'Edit Shift Master' : 'Add Shift Master'} fields={fields}
        initialValues={initialValues} isOpen={modalOpen} onClose={() => setModalOpen(false)}
        onSubmit={handleSubmit} submitLabel={editingId ? 'Update' : 'Create'} layout="two-column" />
      <ConfirmDialog title="Delete Shift Master" message="Are you sure you want to soft-delete this shift master?"
        isOpen={deleteId !== null} onConfirm={() => deleteId && handleDelete(deleteId)} onClose={() => setDeleteId(null)} />
      <ConfirmDialog
        title={toggleRow?.isActive ? `Deactivate ${toggleRow?.name ?? 'shift'}?` : `Activate ${toggleRow?.name ?? 'shift'}?`}
        message={
          (toggleRow?.isActive
            ? 'The shift and its attendance history are kept; you can activate it again any time.'
            : 'The shift becomes active again.') + ' Unsaved edits on this shift, if any, are dropped.'
        }
        confirmLabel={toggleRow?.isActive ? 'Deactivate' : 'Activate'}
        tone={toggleRow?.isActive ? 'danger' : 'primary'}
        isOpen={toggleRow !== null}
        onConfirm={() => toggleRow && handleToggleActive(toggleRow)}
        onClose={() => setToggleRow(null)}
      />
      {sel.confirmDialog}
    </div>
  );
}
