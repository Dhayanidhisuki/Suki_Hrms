'use client';

/**
 * Shift Rotation Plans — an ordered weekly cycle of shifts (e.g. Shift 1 ->
 * Shift 2 -> Shift 3 -> back to Shift 1), anchored to a real calendar date.
 * Assigned to an employee via Employee > Job Profile > Shift Assignment =
 * Rotational; the actual shift for any given day is computed from this plan
 * (see resolveEmployeeShiftConfig in src/lib/biometricConversion.ts), not
 * stored per-day.
 *
 * The ordered shift list needs its own add/remove UI a flat field can't
 * express (no reorder support in the shared repeater type), so it stays a
 * custom section rendered via FormModal's `children` slot rather than a
 * repeater field — everything else (Code/Name/Anchor Date/Description/
 * Active) is a normal FormModal field.
 *
 * Masters redesign (2026-11-28): the default view is the plan list on the
 * left with the plan open beside it — the weekly cycle as week cards that can
 * be moved up/down (saved as the same shiftMasterIds array, in the new order)
 * and a read-only 6-week preview. "Table" keeps the page as it was.
 */

import { useState, useEffect, useCallback, useRef } from 'react';
import { usePersistedState } from '@/hooks/usePersistedState';
import { usePageSize } from '@/hooks/usePageSize';
import { DataTable, SearchableSelect, ConfirmDialog, FormModal, PageHeader, Button, StatusPillTabs, useToast, type Column, type FieldDef } from '@/components/ui';
import Icon from '@/components/layout/NavIcons';
import MasterGroupTabs from '@/components/masters/MasterGroupTabs';
import { codeField, AUTO_CODE_HELP } from '@/components/ui/codeField';
import { PlainWords } from '@/components/masters-ui/SideCards';
import { ActiveTick, CodeChip, HeadError, InlineForm, ListPanel, NameInput, Section, ViewSwitch, grid2, useCardSelection, type ListView } from '../shift-masters/_components/InlineEditor';
import { ShiftsTabs } from '../shift-masters/_components/ShiftsSetup';

interface ShiftRef {
  id: number;
  code: string;
  name: string;
  startTime: string;
  endTime: string;
}

interface Slot {
  id: number;
  sequenceOrder: number;
  shiftMasterId: number;
  shiftMaster: ShiftRef;
}

interface RotationPlan {
  id: number;
  code: string;
  name: string;
  anchorDate: string;
  description: string | null;
  isActive: boolean;
  slots: Slot[];
}

interface ApiResponse { data: RotationPlan[]; pagination: { page: number; limit: number; total: number; totalPages: number } }

function todayIso() {
  return new Date().toISOString().slice(0, 10);
}

/** Code: required and editable on Edit; optional on Add — a blank code is assigned by the server (ROT001…). */
const fieldsFor = (isEditing: boolean): FieldDef[] => [
  isEditing
    ? { name: 'code', label: 'Code', type: 'text', required: true, placeholder: 'e.g. ROT-3W' }
    : codeField({ helpText: `e.g. ROT-3W. ${AUTO_CODE_HELP}` }),
  { name: 'name', label: 'Name', type: 'text', required: true, placeholder: 'e.g. 3-Week Rotation' },
  {
    name: 'anchorDate',
    label: 'Anchor Date',
    type: 'date',
    required: true,
    span: 'full',
    helpText: 'The week containing this date uses the first shift below; the cycle repeats every week after that.',
  },
  { name: 'description', label: 'Description', type: 'textarea', placeholder: 'Optional' },
  { name: 'isActive', label: 'Active', type: 'checkbox', defaultValue: true },
];

const addValues = () => ({ code: '', anchorDate: todayIso(), isActive: true });

function editValues(row: RotationPlan) {
  return {
    code: row.code,
    name: row.name,
    anchorDate: row.anchorDate.slice(0, 10),
    description: row.description ?? '',
    isActive: row.isActive,
  };
}

// ─── 6-week preview (display only) ───────────────────────────────────────

const DAY = 86_400_000;
const utc = (ymd: string) => Date.parse(`${ymd.slice(0, 10)}T00:00:00Z`);
const localToday = () => new Date().toLocaleDateString('en-CA');
const dm = (ms: number) => new Date(ms).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const dmy = (ms: number) => new Date(ms).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const weekday = (ms: number) => new Date(ms).toLocaleDateString('en-IN', { weekday: 'short', timeZone: 'UTC' });

/**
 * The same arithmetic payroll uses (resolveDailyShift): 7-day blocks counted
 * from the anchor date, block k uses slot k mod n. Returns the block holding
 * today and the next five.
 */
function sixWeeks(anchor: string, n: number) {
  if (!/^\d{4}-\d{2}-\d{2}/.test(anchor) || n === 0) return [];
  const a = utc(anchor);
  const k0 = Math.floor((utc(localToday()) - a) / (7 * DAY));
  return Array.from({ length: 6 }, (_, i) => {
    const k = k0 + i;
    return { start: a + k * 7 * DAY, slot: ((k % n) + n) % n };
  });
}

const SLOT_TONES = [
  { bg: 'var(--primary-light)', fg: 'var(--primary)' },
  { bg: 'var(--color-warning-bg)', fg: 'var(--color-warning-text)' },
  { bg: 'var(--color-success-bg)', fg: 'var(--color-success-text)' },
  { bg: 'var(--color-info-bg)', fg: 'var(--color-info)' },
  { bg: 'var(--color-danger-bg)', fg: 'var(--color-danger-text)' },
];

export default function ShiftRotationPlansPage() {
  const toast = useToast();
  const [records, setRecords] = useState<RotationPlan[]>([]);
  const [shiftOptions, setShiftOptions] = useState<ShiftRef[]>([]);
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
  const [cycle, setCycle] = useState<number[]>([]); // ordered shiftMasterIds
  const [deleteId, setDeleteId] = useState<number | null>(null);
  const [view, setView] = usePersistedState<ListView>('view', 'cards');
  const sel = useCardSelection(records);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({
        page: String(page),
        limit: String(pager.limit),
        ...(search ? { search } : {}),
        ...(status ? { status } : {}),
      });
      const [plansRes, shiftsRes] = await Promise.all([
        fetch(`/api/masters/shift-rotation-plans?${params}`),
        fetch('/api/masters/shift-masters?limit=500'),
      ]);
      if (!plansRes.ok) throw new Error('Failed to fetch');
      const json: ApiResponse = await plansRes.json();
      setRecords(json.data);
      setPagination(json.pagination);
      if (shiftsRes.ok) {
        const shiftsJson: { data: ShiftRef[] } = await shiftsRes.json();
        setShiftOptions(shiftsJson.data);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setLoading(false);
    }
  }, [page, pager.limit, search, status, toast]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    fetchData();
  }, [fetchData]);

  const handleAdd = () => {
    setEditingId(null);
    setInitialValues(addValues());
    setCycle([]);
    setModalOpen(true);
  };

  const handleEdit = (row: RotationPlan) => {
    setEditingId(row.id);
    setInitialValues(editValues(row));
    setCycle(row.slots.map((s) => s.shiftMasterId));
    setModalOpen(true);
  };

  const handleDelete = async (id: number) => {
    const res = await fetch(`/api/masters/shift-rotation-plans/${id}`, { method: 'DELETE' });
    if (!res.ok) {
      const err = await res.json();
      toast.error(err.error ?? 'Delete failed');
      return;
    }
    fetchData();
  };

  /** The one save, used by the editor and the Table view's modal. */
  const savePlan = async (id: number | null, values: Record<string, string | number | boolean>, shiftMasterIds: number[]) => {
    if (shiftMasterIds.length < 2) {
      throw new Error('Add at least 2 shifts to the rotation cycle.');
    }
    const url = id ? `/api/masters/shift-rotation-plans/${id}` : '/api/masters/shift-rotation-plans';
    const method = id ? 'PUT' : 'POST';
    const res = await fetch(url, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        code: values.code,
        name: values.name,
        anchorDate: values.anchorDate,
        description: values.description || null,
        isActive: values.isActive,
        shiftMasterIds,
      }),
    });
    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error ?? 'Save failed');
    }
    setModalOpen(false);
    fetchData();
  };
  const handleSave = (values: Record<string, string | number | boolean>) => savePlan(editingId, values, cycle);

  const shiftLabel = (id: number) => {
    const s = shiftOptions.find((o) => o.id === id);
    return s ? `${s.code} — ${s.name} (${s.startTime}-${s.endTime})` : `#${id}`;
  };

  const columns: Column<RotationPlan>[] = [
    { key: 'code', label: 'Code', sortable: true, className: 'font-medium' },
    { key: 'name', label: 'Name' },
    { key: 'anchorDate', label: 'Anchor Date', render: (row) => row.anchorDate.slice(0, 10) },
    {
      key: 'slots',
      label: 'Weekly Cycle',
      render: (row) => row.slots.map((s) => s.shiftMaster.code).join(' → ') || '—',
    },
    {
      key: 'isActive',
      label: 'Status',
      render: (row) => (
        <span
          className="px-2 py-0.5 text-xs font-medium rounded-full"
          style={{
            backgroundColor: row.isActive ? 'var(--color-success-bg)' : 'var(--color-danger-bg)',
            color: row.isActive ? 'var(--color-success-text)' : 'var(--color-danger-text)',
          }}
        >
          {row.isActive ? 'Active' : 'Inactive'}
        </span>
      ),
    },
  ];

  const fields = fieldsFor(Boolean(editingId));

  const changeView = (v: ListView) => { setModalOpen(false); setView(v); };
  const onAddClick = () => (view === 'table' ? handleAdd() : sel.pick('new'));

  return (
    <div className="space-y-4">
      <MasterGroupTabs groupLabel="Workforce" />
      {/* Shifts redesign 2026-12-04: the Shift Masters / Rotation Plans switch replaces the layout tab strip. */}
      <ShiftsTabs current="rotation" />
      <PageHeader
        title="Shift Rotation Plans"
        description="A weekly shift cycle (e.g. Shift 1 → Shift 2 → Shift 3 → back to Shift 1). Assign it via Employees > Job Profile > Shift Assignment = Rotational — the shift for any day is worked out from the anchor date."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <ViewSwitch value={view} onChange={changeView} />
            <Button variant="primary" onClick={onAddClick}>+ Add Rotation Plan</Button>
          </div>
        }
      />

      {view === 'table' ? (
        <DataTable
          columns={columns}
          data={records}
          pagination={pagination}
          loading={loading}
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
              idPrefix="shift-rotation-plans-status"
            />
          }
          searchValue={search}
          onSearchChange={(v) => { setSearch(v); setPage(1); }}
          onPageChange={setPage}
          pageSize={pager.pageSize}
          onPageSizeChange={(n) => { pager.setPageSize(n); setPage(1); }}
          onEdit={handleEdit}
          onDelete={(row) => setDeleteId(row.id)}
        />
      ) : (
        <div className="grid gap-4 lg:grid-cols-[240px_minmax(0,1fr)]">
          <ListPanel
            items={records.map((r) => ({ id: r.id, code: r.code, name: r.name, meta: r.slots.map((s) => s.shiftMaster.code).join(' → ') || 'No weeks yet', inactive: !r.isActive }))}
            selectedId={sel.selectedId}
            onPick={sel.pick}
            onAdd={() => sel.pick('new')}
            addLabel="+ Add rotation plan"
            search={search}
            onSearch={(v) => { setSearch(v); setPage(1); }}
            status={status}
            onStatus={(v) => { setStatus(v); setPage(1); }}
            idPrefix="shift-rotation-plans-status"
            loading={loading}
            page={page}
            total={pagination.total}
            limit={pager.limit}
            pageSize={pager.pageSize}
            onPage={setPage}
            onPageSize={(n) => { pager.setPageSize(n); setPage(1); }}
          />
          <div className="min-w-0">
            {sel.isNew || sel.sel ? (
              <RotationEditor
                key={sel.sel && !sel.isNew ? String(sel.sel.id) : 'new'}
                row={sel.isNew ? null : sel.sel}
                shiftOptions={shiftOptions}
                onSave={savePlan}
                onSaved={(row, name) => {
                  if (!row) { sel.savedNew(name); toast.success('Rotation plan created.'); }
                }}
                onDirty={sel.setDirty}
                onRemove={(id) => setDeleteId(id)}
              />
            ) : (
              <div className="rounded-2xl border p-6 text-sm" style={{ borderColor: 'var(--border-main)', color: 'var(--text-muted)' }}>
                {loading ? 'Loading…' : 'No rotation plan here yet. Use “+ Add rotation plan” to create one.'}
              </div>
            )}
          </div>
        </div>
      )}

      <FormModal
        title={editingId ? 'Edit Rotation Plan' : 'Add Rotation Plan'}
        fields={fields}
        initialValues={initialValues}
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        onSubmit={handleSave}
        submitLabel={editingId ? 'Update' : 'Create'}
        layout="two-column"
      >
        <div className="flex flex-col gap-2">
          <label className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>Weekly Cycle * (in order)</label>
          {cycle.map((shiftId, idx) => (
            <div key={idx} className="flex items-center gap-2">
              <span className="text-xs w-14" style={{ color: 'var(--text-muted)' }}>Week {idx + 1}</span>
              <div className="flex-1">
                <SearchableSelect
                  value={shiftId}
                  options={shiftOptions.map((s) => ({ label: `${s.code} — ${s.name} (${s.startTime}-${s.endTime})`, value: s.id }))}
                  onChange={(v) => setCycle((prev) => prev.map((id, i) => (i === idx ? Number(v) : id)))}
                />
              </div>
              <button
                type="button"
                onClick={() => setCycle((prev) => prev.filter((_, i) => i !== idx))}
                className="p-1.5 rounded"
                style={{ color: 'var(--color-danger)' }}
                aria-label={`Remove week ${idx + 1}`}
              >
                <Icon name="delete" size={14} />
              </button>
            </div>
          ))}
          <button
            type="button"
            onClick={() => setCycle((prev) => [...prev, shiftOptions[0]?.id ?? 0])}
            disabled={shiftOptions.length === 0}
            className="rounded-lg border px-3 py-2 text-sm font-medium self-start disabled:opacity-50"
            style={{ borderColor: 'var(--border-main)', color: 'var(--text-primary)' }}
          >
            + Add week to cycle
          </button>
          {cycle.length > 0 && (
            <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
              Preview: {cycle.map(shiftLabel).join(' → ')} → (repeats)
            </span>
          )}
        </div>
      </FormModal>

      <ConfirmDialog
        title="Delete Rotation Plan"
        message="Are you sure you want to soft-delete this rotation plan?"
        isOpen={deleteId !== null}
        onConfirm={() => deleteId && handleDelete(deleteId)}
        onClose={() => setDeleteId(null)}
      />
      {sel.confirmDialog}
    </div>
  );
}

// ─── The plan editor (cards view) ────────────────────────────────────────

function RotationEditor({
  row,
  shiftOptions,
  onSave,
  onSaved,
  onDirty,
  onRemove,
}: {
  row: RotationPlan | null;
  shiftOptions: ShiftRef[];
  onSave: (id: number | null, values: Record<string, string | number | boolean>, shiftMasterIds: number[]) => Promise<void>;
  onSaved: (row: RotationPlan | null, name: string) => void;
  onDirty: (d: boolean) => void;
  onRemove: (id: number) => void;
}) {
  const [startCycle, setStartCycle] = useState<number[]>(() => (row ? row.slots.map((s) => s.shiftMasterId) : []));
  const [cycle, setCycle] = useState<number[]>(startCycle);
  const fieldsDirty = useRef(false);
  const cycleDirty = useRef(false);

  const changeCycle = (next: number[]) => {
    setCycle(next);
    cycleDirty.current = next.join(',') !== startCycle.join(',');
    onDirty(fieldsDirty.current || cycleDirty.current);
  };
  const move = (i: number, by: -1 | 1) => {
    const j = i + by;
    if (j < 0 || j >= cycle.length) return;
    const next = [...cycle];
    [next[i], next[j]] = [next[j], next[i]];
    changeCycle(next);
  };
  const shiftOf = (id: number) => shiftOptions.find((o) => o.id === id);
  const options = shiftOptions.map((s) => ({ label: `${s.code} — ${s.name} (${s.startTime}-${s.endTime})`, value: s.id }));

  const words = (values: Record<string, unknown>) => {
    const out: string[] = [];
    const names = cycle.map((id) => shiftOf(id)?.name ?? `#${id}`);
    out.push(cycle.length >= 2 ? `${cycle.length} shifts, one week each, then it repeats.` : 'Add at least 2 weeks to the cycle.');
    const anchor = String(values.anchorDate ?? '');
    if (/^\d{4}-\d{2}-\d{2}/.test(anchor) && cycle.length > 0) {
      const a = utc(anchor);
      out.push(`The 7 days from ${dmy(a)} are week 1: ${names[0]}.`);
      out.push(`Weeks run ${weekday(a)} to ${weekday(a + 6 * DAY)}.`);
      const now = sixWeeks(anchor, cycle.length)[0];
      if (now) out.push(`This week (${dm(now.start)} – ${dm(now.start + 6 * DAY)}) is ${names[now.slot]}.`);
    }
    out.push('Use ↑ ↓ to change the order; it is saved in the new order.');
    if (values.isActive === false) out.push('Marked inactive.');
    return out;
  };

  return (
    <InlineForm
      fields={fieldsFor(row !== null)}
      initialValues={row ? editValues(row) : addValues()}
      onSubmit={(values) => onSave(row?.id ?? null, values, cycle)}
      onSaved={(v) => {
        setStartCycle(cycle);
        cycleDirty.current = false;
        fieldsDirty.current = false;
        onSaved(row, String(v.name ?? ''));
      }}
      onDirty={(d) => { fieldsDirty.current = d; onDirty(d || cycleDirty.current); }}
      onReset={() => { setCycle(startCycle); cycleDirty.current = false; }}
      onRemove={row ? () => onRemove(row.id) : undefined}
      submitLabel={row ? 'Save plan' : 'Create plan'}
      head={(c) => (
        <>
          <CodeChip code={row?.code ?? (String(c.values.code ?? '') || 'New')} />
          <NameInput c={c} label="Plan name" />
          <ActiveTick c={c} />
          <HeadError text={c.errors.name} />
        </>
      )}
      body={(c) => {
        const weeks = sixWeeks(String(c.values.anchorDate ?? ''), cycle.length);
        const days = weeks[0] ? Array.from({ length: 7 }, (_, d) => weekday(weeks[0].start + d * DAY)) : [];
        return (
          <div className="space-y-6">
            <Section title="Weekly cycle" why="Each week uses one shift, in this order, then it repeats. At least 2 weeks.">
              <div className="flex flex-wrap items-stretch gap-2">
                {cycle.map((shiftId, idx) => {
                  const s = shiftOf(shiftId);
                  const tone = SLOT_TONES[idx % SLOT_TONES.length];
                  return (
                    <div key={idx} className="flex w-full min-w-0 flex-col gap-1.5 rounded-xl border p-2.5 sm:w-[220px]" style={{ borderColor: 'var(--border-main)' }}>
                      <div className="flex items-center gap-1">
                        <span className="rounded-md px-1.5 py-0.5 text-[10px] font-semibold" style={{ backgroundColor: tone.bg, color: tone.fg }}>Week {idx + 1}</span>
                        <span className="flex-1" />
                        <button type="button" onClick={() => move(idx, -1)} disabled={idx === 0} className="rounded px-1.5 text-sm disabled:opacity-30" style={{ color: 'var(--text-secondary)' }} aria-label={`Move week ${idx + 1} up`}>↑</button>
                        <button type="button" onClick={() => move(idx, 1)} disabled={idx === cycle.length - 1} className="rounded px-1.5 text-sm disabled:opacity-30" style={{ color: 'var(--text-secondary)' }} aria-label={`Move week ${idx + 1} down`}>↓</button>
                        <button type="button" onClick={() => changeCycle(cycle.filter((_, i) => i !== idx))} className="rounded p-1" style={{ color: 'var(--color-danger)' }} aria-label={`Remove week ${idx + 1}`}>
                          <Icon name="delete" size={14} />
                        </button>
                      </div>
                      <SearchableSelect value={shiftId} options={options} onChange={(v) => changeCycle(cycle.map((id, i) => (i === idx ? Number(v) : id)))} />
                      {s && <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>{s.startTime}–{s.endTime}</span>}
                    </div>
                  );
                })}
                <button
                  type="button"
                  onClick={() => changeCycle([...cycle, shiftOptions[0]?.id ?? 0])}
                  disabled={shiftOptions.length === 0}
                  className="min-h-[44px] rounded-xl border border-dashed px-3 py-2 text-sm font-medium disabled:opacity-50"
                  style={{ borderColor: 'var(--border-main)', color: 'var(--primary)' }}
                >
                  + Add week
                </button>
              </div>
            </Section>

            <div className={grid2}>
              {c.field('anchorDate', { label: 'Week 1 starts on', help: 'Anchor date. The 7 days from this date are week 1; the cycle repeats after that.' })}
              {c.field('code', { label: 'Code' })}
              {c.field('description', { label: 'Description', full: true })}
            </div>

            <Section title="Next 6 weeks" why="Preview only. Week-offs and holidays follow each employee's own calendar.">
              {weeks.length === 0 ? (
                <p className="text-xs" style={{ color: 'var(--text-muted)' }}>Pick an anchor date and add weeks to see the preview.</p>
              ) : (
                <div className="grid grid-cols-[56px_repeat(7,minmax(0,1fr))] gap-1 text-center text-[10px] sm:text-[11px]">
                  <span />
                  {days.map((d, i) => <span key={i} className="py-1 font-medium" style={{ color: 'var(--text-muted)' }}>{d}</span>)}
                  {weeks.map((w) => {
                    const s = shiftOf(cycle[w.slot]);
                    const tone = SLOT_TONES[w.slot % SLOT_TONES.length];
                    return [
                      <span key={`h${w.start}`} className="py-1.5 text-right pr-1" style={{ color: 'var(--text-muted)' }}>{dm(w.start)}</span>,
                      ...Array.from({ length: 7 }, (_, d) => (
                        <span key={`${w.start}-${d}`} className="truncate rounded py-1.5 font-semibold" style={{ backgroundColor: tone.bg, color: tone.fg }} title={s ? `${s.code} ${s.name} ${s.startTime}–${s.endTime}` : undefined}>
                          {s?.code ?? '—'}
                        </span>
                      )),
                    ];
                  })}
                </div>
              )}
            </Section>
          </div>
        );
      }}
      side={(v) => <PlainWords items={words(v)} />}
    />
  );
}
