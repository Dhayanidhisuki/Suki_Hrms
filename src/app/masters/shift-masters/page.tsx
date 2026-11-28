'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import { usePersistedState } from '@/hooks/usePersistedState';
import { usePageSize } from '@/hooks/usePageSize';
import { DataTable, FormModal, ConfirmDialog, useToast, type Column, type FieldDef, StatusPillTabs, KPICard, KPIGrid, FilePreviewModal } from '@/components/ui';
import { CalendarClock, CircleCheck, Clock3, Download, Eye } from 'lucide-react';
import { useModuleStats } from '@/hooks/useModuleStats';
import MasterGroupTabs from '@/components/masters/MasterGroupTabs';
import { codeField } from '@/components/ui/codeField';
import { PlainWords } from '@/components/masters-ui/SideCards';
import { ActiveTick, CodeChip, HeadError, InlineForm, ListPanel, NameInput, Section, ViewSwitch, grid2, useCardSelection, type FormCtx, type ListView } from './_components/InlineEditor';
import { DayBar, clock12, hm, shiftLength, shiftWords, toMinutes } from './_components/shiftWords';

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

export default function ShiftMastersPage() {
  const toast = useToast();
  const { stats } = useModuleStats('shift-masters');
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
    toast.success(id ? 'Shift updated successfully.' : 'Shift created successfully.');
  };
  const handleSubmit = saveShift(editingId);

  const handleDelete = async (id: number) => {
    const res = await fetch(`/api/masters/shift-masters/${id}`, { method: 'DELETE' });
    if (!res.ok) { const err = await res.json(); toast.error(err.error ?? 'Delete failed'); return; }
    fetchData();
    toast.success('Shift deleted successfully.');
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
  const onAddClick = () => (view === 'table' ? handleAdd() : sel.pick('new'));

  /** The record's editor — the Edit/Add form laid out in three steps. */
  const editor = (row: ShiftMaster | null) => (
    <InlineForm
      key={row ? String(row.id) : 'new'}
      fields={fieldsFor(row !== null)}
      initialValues={row ? editValues(row) : { ...ADD_VALUES }}
      onSubmit={saveShift(row?.id ?? null)}
      onSaved={(v) => { if (!row) sel.savedNew(String(v.name ?? '')); }}
      onDirty={sel.setDirty}
      onRemove={row ? () => setDeleteId(row.id) : undefined}
      submitLabel={row ? 'Save shift' : 'Create shift'}
      head={(c) => (
        <>
          <CodeChip code={row?.code ?? (String(c.values.code ?? '') || 'New')} />
          <NameInput c={c} label="Shift name" />
          <ActiveTick c={c} />
          <HeadError text={c.errors.name} />
        </>
      )}
      steps={[
        {
          k: '1',
          label: 'Timing',
          fields: ['startTime', 'endTime', 'breakMinutes', 'code', 'description'],
          render: (c) => (
            <Section title="Working hours" why="The bar shows the day at a glance.">
              <DayBar values={c.values} />
              <div className={`${grid2} mt-4`}>
                {c.field('startTime', { label: 'Starts at', help: '24-hour time, HH:mm' })}
                {c.field('endTime', { label: 'Ends at', help: 'Earlier than the start = ends the next day (night shift)' })}
                {c.field('breakMinutes', { label: 'Break', unit: 'minutes', help: 'Taken off the working hours.' })}
                {c.field('code', { label: 'Shift code', help: row ? 'Set automatically' : 'Leave blank and the next code is set automatically.' })}
                {c.field('description', { label: 'Description', full: true })}
              </div>
            </Section>
          ),
        },
        {
          k: '2',
          label: 'Late & punch',
          fields: ['graceMinutes', 'bufferMinutes', 'punchToleranceMinutes'],
          render: (c) => {
            const start = toMinutes(c.values.startTime);
            const grace = Number(c.values.graceMinutes) || 0;
            return (
              <Section title="Late coming and punching" why="How much leeway people get around the start time.">
                <div className={grid2}>
                  {c.field('graceMinutes', { label: 'Grace', unit: 'minutes', help: start !== null ? `Up to ${clock12(start + grace)} is not late.` : 'Minutes after the start that are not late.' })}
                  {c.field('bufferMinutes', { label: 'Buffer', unit: 'minutes', help: 'Extra minutes allowed beyond the shift window.' })}
                  {c.field('punchToleranceMinutes', { label: 'Punch-in matched within', unit: 'min of start', help: 'A punch-in this close to the start counts for this shift. Outside every shift, HR is told.' })}
                </div>
              </Section>
            );
          },
        },
        {
          k: '3',
          label: 'Allowances',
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
      side={(v) => <PlainWords items={shiftWords(v)} />}
    />
  );

  return (
    <div className="space-y-4">
      <MasterGroupTabs groupLabel="Workforce" />
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-xl font-semibold" style={{ color: 'var(--text-primary)' }}>Shift Masters</h1>
          <p className="mt-1 text-sm" style={{ color: 'var(--text-muted)' }}>
            Working hours, grace, breaks and shift allowances.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <ViewSwitch value={view} onChange={changeView} />
          <button onClick={() => setPreviewOpen(true)} disabled={records.length === 0} className="flex items-center gap-1.5 rounded-lg border px-3.5 py-2 text-sm font-medium shadow-sm transition hover:opacity-80 disabled:cursor-not-allowed disabled:opacity-50"
            style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }}>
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
          <button onClick={handleExportCsv} className="flex items-center gap-1.5 rounded-lg border px-3.5 py-2 text-sm font-medium shadow-sm transition hover:opacity-80"
            style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }}>
            <Download className="h-4 w-4" />
            <span>Export CSV</span>
          </button>
          <button onClick={onAddClick} className="rounded-lg px-4 py-2 text-sm font-medium text-white transition hover:opacity-90"
            style={{ backgroundColor: 'var(--primary)' }}>+ Add Shift Master</button>
        </div>
      </div>

      <KPIGrid columns={3}>
        <KPICard
          label="Configured Shifts"
          value={stats.total}
          tone="info"
          icon={<CalendarClock />}
          subtitle={typeof stats.custom?.shiftNames === 'string' && stats.custom.shiftNames ? stats.custom.shiftNames : undefined}
        />
        <KPICard
          label="24-Hour Coverage"
          value={`${stats.custom?.coveragePct ?? 0}%`}
          tone={Number(stats.custom?.coveragePct ?? 0) >= 100 ? 'success' : 'warning'}
          icon={<CircleCheck />}
          subtitle={
            Number(stats.custom?.coveragePct ?? 0) >= 100
              ? 'Active shifts span the full day'
              : 'Gaps exist in the daily shift window'
          }
        />
        <KPICard
          label="Avg Shift Duration"
          value={`${stats.custom?.avgShiftHours ?? 0}h ${stats.custom?.avgShiftMinutes ?? 0}m`}
          tone="accent"
          icon={<Clock3 />}
          subtitle="Across active shift definitions"
        />
      </KPIGrid>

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
        <div className="grid gap-4 lg:grid-cols-[240px_minmax(0,1fr)]">
          <ListPanel
            items={records.map((r) => ({ id: r.id, code: r.code, name: r.name, meta: shiftMeta(r), inactive: !r.isActive }))}
            selectedId={sel.selectedId}
            onPick={sel.pick}
            onAdd={() => sel.pick('new')}
            addLabel="+ Add shift"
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
                {loading ? 'Loading…' : 'No shift here yet. Use “+ Add shift” to create one.'}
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
      {sel.confirmDialog}
    </div>
  );
}
