'use client';

/**
 * One list for every Recruitment Setup section, driven by its SectionConfig:
 * `table`, `ordered` (drag or Move up/down), `chips` and `keyed` (one row per
 * entry of another list). Inline edits save on blur, toggles on click; both
 * are optimistic with a small Saved tick (see useSetupData).
 */

import { useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Alert, Button, EmptyState, StatusPillTabs, TableSkeleton, useToast, type FieldOption } from '@/components/ui';
import { MasterSearchInput } from '@/components/ui/MasterTableCard';
import { richCell } from '@/components/ui/RichTables';
import Icon from '@/components/layout/NavIcons';
import { SLA_GROUP_ORDER } from './config';
import type { KeyedRow, ListColumn, OptionMap, Row, SectionConfig } from './types';
import type { SectionState } from './useSetupData';

export interface MasterListProps {
  section: SectionConfig;
  state: SectionState;
  options: OptionMap;
  saved: Record<string, boolean>;
  canEdit: boolean;
  onRetry: () => void;
  onUpdate: (row: Row, patch: Record<string, unknown>, request?: { url: string; method: string; body: unknown }) => Promise<boolean>;
  onCreate: (values: Record<string, unknown>) => Promise<Row>;
  onRemove: (row: Row) => Promise<boolean>;
  onReorder: (ids: number[]) => Promise<boolean>;
  /** Open the drawer: a row to edit, or null + prefill to add. */
  onOpen: (row: Row | null, initial?: Record<string, unknown>) => void;
}

// ─── small pieces ───────────────────────────────────────────────────────────

export function SavedTick({ show }: { show: boolean }) {
  return (
    <span
      aria-live="polite"
      className={`inline-flex items-center gap-0.5 text-[11px] font-medium transition-opacity ${show ? 'opacity-100' : 'opacity-0'}`}
      style={{ color: 'var(--color-success)' }}
    >
      {show && (<><Icon name="check" className="h-3 w-3" />Saved</>)}
    </span>
  );
}

/** Pluto's tutorial markers on the first row's cells (see RecruitmentSetup's tour steps). */
const TOUR_CELL: Record<string, string> = { isActive: 'setup-active', mandatory: 'setup-required', requiredStage: 'setup-required' };

function Toggle({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className="relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] focus-visible:ring-offset-1 disabled:cursor-not-allowed disabled:opacity-50"
      style={{ background: checked ? 'var(--primary)' : 'var(--border-main)' }}
    >
      <span className="inline-block h-4 w-4 rounded-full bg-white shadow transition-transform" style={{ transform: `translateX(${checked ? 18 : 2}px)` }} />
    </button>
  );
}

const inputCls = 'form-control !h-8 !py-1 !text-[13px]';
/** Inline text / number: reads as plain text until hovered or focused, so a list doesn't look like a form. */
const quietCls = `${inputCls} !border-transparent !bg-transparent !shadow-none hover:!border-[var(--border-main)] focus:!border-[var(--primary)] focus:!bg-[var(--bg-card)]`;

/** One inline-editable cell. Commits on blur (text/number) or change (toggle/select). */
function Cell({
  col, row, options, saved, canEdit, rowLabel, onCommit, query,
}: {
  col: ListColumn; row: Row; options: OptionMap; saved: boolean; canEdit: boolean; rowLabel: string;
  /** Search text, highlighted in read-only cells. */
  query?: string;
  onCommit: (value: unknown) => Promise<boolean>;
}) {
  const current = col.value ? col.value(row) : row[col.key];
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const label = `${col.label} for ${rowLabel}`;

  // Read-only cells get the Reports look: department / type chips, code pills, interviewer with photo.
  if (!col.editor) {
    const content = col.render ? col.render(row, options) : String(current ?? '—');
    return <>{richCell(col.key, col.label, false, content, query, row)}</>;
  }

  if (col.editor === 'toggle') {
    return (
      <span className="inline-flex items-center gap-2">
        <Toggle checked={Boolean(current)} label={label} disabled={!canEdit} onChange={(v) => void onCommit(v)} />
        {col.toggleLabels && (
          <span className="text-xs font-medium" style={{ color: current ? 'var(--text-primary)' : 'var(--text-muted)' }} aria-hidden="true">
            {current ? col.toggleLabels[0] : col.toggleLabels[1]}
          </span>
        )}
        <SavedTick show={saved} />
      </span>
    );
  }

  if (col.editor === 'select') {
    const opts: FieldOption[] = options[col.options ?? ''] ?? [];
    const known = opts.some((o) => String(o.value) === String(current));
    return (
      <span className="flex items-center gap-2">
        <select
          aria-label={label}
          className={inputCls}
          disabled={!canEdit}
          value={current === null || current === undefined ? '' : String(current)}
          onChange={(e) => {
            const o = opts.find((x) => String(x.value) === e.target.value);
            void onCommit(o ? o.value : e.target.value);
          }}
        >
          {!known && <option value={current === null || current === undefined ? '' : String(current)}>{current ? `Unknown (${String(current)})` : 'Select'}</option>}
          {opts.map((o) => <option key={String(o.value)} value={String(o.value)}>{o.label}</option>)}
        </select>
        <SavedTick show={saved} />
      </span>
    );
  }

  const shown = draft ?? (current === null || current === undefined ? '' : String(current));
  const commit = async () => {
    if (draft === null) return;
    const raw = draft.trim();
    const value = col.editor === 'number' ? (raw === '' ? null : Number(raw)) : raw;
    const msg = col.validate?.(col.editor === 'number' ? raw : value, row) ?? null;
    if (msg) { setError(msg); return; }
    setError(null);
    if (String(value ?? '') === String(current ?? '')) { setDraft(null); return; }
    const ok = await onCommit(value);
    setDraft(null);
    if (!ok) setError(null);
  };
  const id = `cell-${row.id}-${col.key}`;
  return (
    <span className="flex flex-col gap-0.5">
      <span className="flex items-center gap-2">
        <input
          id={id}
          aria-label={label}
          aria-invalid={!!error}
          aria-describedby={error ? `${id}-err` : undefined}
          type={col.editor === 'number' ? 'number' : 'text'}
          inputMode={col.editor === 'number' ? 'numeric' : undefined}
          min={col.min}
          max={col.max}
          placeholder={col.placeholder}
          disabled={!canEdit}
          className={`${quietCls} ${col.editor === 'number' ? 'w-20 tabular-nums' : 'w-full font-medium'} ${error ? '!border-[var(--color-danger)]' : ''}`}
          value={shown}
          onChange={(e) => { setDraft(e.target.value); if (error) setError(null); }}
          onBlur={() => void commit()}
          onKeyDown={(e) => {
            if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
            if (e.key === 'Escape') { setDraft(null); setError(null); }
          }}
        />
        {col.suffix && <span className="text-xs" style={{ color: 'var(--text-muted)' }}>{col.suffix}</span>}
        <SavedTick show={saved} />
      </span>
      {error && <span id={`${id}-err`} className="text-[11px]" style={{ color: 'var(--color-danger)' }}>{error}</span>}
    </span>
  );
}

/** "Add …, press Enter" row with an optional remembered type/category picker. */
function InlineAddRow({
  section, options, rows, canEdit, onCreate,
}: { section: SectionConfig; options: OptionMap; rows: Row[]; canEdit: boolean; onCreate: (v: Record<string, unknown>) => Promise<Row> }) {
  const cfg = section.inlineAdd!;
  const pickerOpts = cfg.picker ? options[cfg.picker.options] ?? [] : [];
  const memoKey = `hrms.recruitmentSetup.lastPick.${section.key}`;
  const [text, setText] = useState('');
  const [pick, setPick] = useState<string>(() => {
    try { return window.localStorage.getItem(memoKey) ?? ''; } catch { return ''; }
  });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const id = `add-${section.key}`;

  const submit = async () => {
    const name = text.trim();
    if (!name) { setError(`Enter a ${section.noun} name`); return; }
    if (rows.some((r) => String(r[section.nameField] ?? '').trim().toLowerCase() === name.toLowerCase())) {
      setError(`“${name}” is already in the list`); return;
    }
    if (cfg.picker && !pick) { setError(`Choose a ${cfg.picker.label.toLowerCase()}`); return; }
    setBusy(true);
    setError(null);
    try {
      await onCreate({ [cfg.field]: name, ...(cfg.picker ? { [cfg.picker.field]: pick } : {}) });
      setText('');
      if (cfg.picker) { try { window.localStorage.setItem(memoKey, pick); } catch { /* private mode */ } }
      inputRef.current?.focus();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Save failed');
    } finally {
      setBusy(false);
    }
  };

  if (!canEdit) return null;
  return (
    <div className="flex flex-col gap-1" data-tour="setup-add">
      <div className="flex flex-wrap items-center gap-2">
        <label htmlFor={id} className="sr-only">{cfg.placeholder}</label>
        <input
          ref={inputRef}
          id={id}
          className={`${inputCls} min-w-[12rem] flex-1 ${error ? '!border-[var(--color-danger)]' : ''}`}
          placeholder={cfg.placeholder}
          value={text}
          maxLength={100}
          aria-invalid={!!error}
          aria-describedby={error ? `${id}-err` : undefined}
          onChange={(e) => { setText(e.target.value); if (error) setError(null); }}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void submit(); } }}
          disabled={busy}
        />
        {cfg.picker && (
          <select
            aria-label={cfg.picker.label}
            className={`${inputCls} w-40`}
            value={pick}
            onChange={(e) => { setPick(e.target.value); if (error) setError(null); }}
          >
            <option value="">{cfg.picker.label}…</option>
            {pickerOpts.map((o) => <option key={String(o.value)} value={String(o.value)}>{o.label}</option>)}
          </select>
        )}
        <Button size="sm" variant="secondary" loading={busy} onClick={() => void submit()}>
          Add {section.noun}
        </Button>
      </div>
      {error && <span id={`${id}-err`} role="alert" className="text-xs" style={{ color: 'var(--color-danger)' }}>{error}</span>}
    </div>
  );
}

function RowActions({ onEdit, label }: { onEdit: () => void; label: string }) {
  return (
    <button
      type="button"
      onClick={onEdit}
      aria-label={`Edit ${label}`}
      className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
    >
      <Icon name="edit" className="h-4 w-4" />
    </button>
  );
}

const th = 'px-3 py-2 text-left text-[11px] font-semibold uppercase tracking-wide';
const td = 'px-3 py-1.5 align-middle';

// ─── main ───────────────────────────────────────────────────────────────────

export default function MasterList(props: MasterListProps) {
  const { section, state, options, saved, canEdit, onRetry, onUpdate, onCreate, onRemove, onReorder, onOpen } = props;
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<'all' | 'active' | 'inactive'>('all');
  const [dragId, setDragId] = useState<number | null>(null);
  const [overId, setOverId] = useState<number | null>(null);
  const [announce, setAnnounce] = useState('');
  const [showOff, setShowOff] = useState(false);
  const toast = useToast();

  const nameOf = (r: Row) => String(r[section.nameField] ?? '') || section.noun;
  const tick = (r: Row, f: string) => !!saved[`${section.key}:${r.id}:${f}`] || !!saved[`${section.key}:${r.id}:*`];

  const rows = useMemo(() => {
    let r = state.rows;
    if (section.layout === 'ordered' && section.orderField) {
      const f = section.orderField;
      r = [...r].sort((a, b) => Number(a[f] ?? 0) - Number(b[f] ?? 0) || a.id - b.id);
    }
    if (section.searchable) {
      const q = search.trim().toLowerCase();
      if (q) r = r.filter((x) => section.columns.some((c) => String(x[c.key] ?? '').toLowerCase().includes(q)));
      if (status !== 'all') r = r.filter((x) => (status === 'active' ? x.isActive : !x.isActive));
    }
    return r;
  }, [state.rows, section, search, status]);

  if (section.layout === 'custom') return <div data-tour="setup-list">{section.render?.({ canEdit, onChanged: onRetry })}</div>;
  if (state.loading) return <div aria-busy="true"><TableSkeleton rows={4} /></div>;
  if (state.error) {
    return (
      <Alert tone="danger">
        <span className="flex flex-wrap items-center gap-3">
          Couldn’t load {section.nounPlural}: {state.error}
          <Button size="xs" variant="secondary" onClick={onRetry}>Try again</Button>
        </span>
      </Alert>
    );
  }

  const commit = (r: Row, c: ListColumn) => (v: unknown) => {
    if (!c.save) return onUpdate(r, { [c.key]: v });
    const q = c.save(r, v);
    return onUpdate(r, q.patch, q);
  };

  // ── chips ──
  if (section.layout === 'chips') {
    return (
      <div className="flex flex-col gap-3" data-tour="setup-list">
        {state.rows.length === 0 ? (
          <EmptyState compact title={section.emptyState.title} description={section.emptyState.description} />
        ) : (
          <ul className="flex flex-wrap gap-2" aria-label={section.title}>
            {state.rows.map((r, ci) => (
              <li
                key={r.id}
                className="group inline-flex items-center gap-1 rounded-full border py-1 pl-3 pr-1 text-sm"
                style={{
                  borderColor: r.isActive ? 'var(--primary-subtle, var(--border-main))' : 'var(--border-main)',
                  background: r.isActive ? 'var(--bg-card)' : 'var(--bg-subtle)',
                  color: r.isActive ? 'var(--text-primary)' : 'var(--text-muted)',
                }}
              >
                <button type="button" onClick={() => onOpen(r)} className="font-medium hover:underline" aria-label={`Edit ${nameOf(r)}`}>
                  <span className={r.isActive ? '' : 'line-through'}>{nameOf(r)}</span>
                </button>
                {section.inlineAdd?.picker && <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>{String(r[section.inlineAdd.picker.field] ?? '')}</span>}
                {!r.isActive && <span className="rounded px-1 text-[10px] font-semibold uppercase" style={{ background: 'var(--bg-hover)' }}>Inactive</span>}
                <SavedTick show={tick(r, 'isActive')} />
                {canEdit && (
                  <>
                    <button
                      type="button"
                      data-tour={ci === 0 ? 'setup-active' : undefined}
                      onClick={() => void onUpdate(r, { isActive: !r.isActive })}
                      aria-label={r.isActive ? `Mark ${nameOf(r)} inactive` : `Mark ${nameOf(r)} active`}
                      title={r.isActive ? 'Mark inactive' : 'Mark active'}
                      className="inline-flex h-6 w-6 items-center justify-center rounded-full hover:bg-[var(--bg-hover)]"
                    >
                      <Icon name={r.isActive ? 'minus' : 'refresh'} className="h-3.5 w-3.5" />
                    </button>
                    {section.allowDelete && (
                      <button
                        type="button"
                        onClick={() => void onRemove(r)}
                        aria-label={`Remove ${nameOf(r)}`}
                        title="Remove"
                        className="inline-flex h-6 w-6 items-center justify-center rounded-full hover:bg-[var(--bg-hover)] hover:text-[var(--color-danger)]"
                      >
                        <Icon name="close" className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </>
                )}
              </li>
            ))}
          </ul>
        )}
        {section.inlineAdd && <InlineAddRow section={section} options={options} rows={state.rows} canEdit={canEdit} onCreate={onCreate} />}
      </div>
    );
  }

  // ── keyed (SLA) ──
  if (section.layout === 'keyed' && section.keyedRows) {
    const kr = section.keyedRows;
    const byKey = new Map(state.rows.map((r) => [String(r[kr.keyField]), r]));
    const known = new Set(state.keyed.map((k) => k.key));
    // Records whose key is no longer in the list still show, under Other.
    const orphans: KeyedRow[] = state.rows
      .filter((r) => !known.has(String(r[kr.keyField])))
      .map((r) => ({ key: String(r[kr.keyField]), label: String(r[section.nameField] ?? r[kr.keyField]), group: 'Other' }));
    const all = [...state.keyed, ...orphans];
    if (all.length === 0) return <EmptyState compact title={section.emptyState.title} description={section.emptyState.description} />;
    const groups = SLA_GROUP_ORDER.map((g) => ({ g, items: all.filter((k) => k.group === g) })).filter((x) => x.items.length);

    const commitKeyed = (k: KeyedRow, key: string) => async (v: unknown) => {
      const rec = byKey.get(k.key);
      const cleared = kr.clearDeactivates === key && (v === null || v === '');
      if (rec) {
        if (cleared) return onUpdate(rec, { isActive: false });
        return onUpdate(rec, { [key]: v, isActive: true });
      }
      if (cleared) return true;
      try {
        await onCreate({ ...kr.toRecord(k), [key]: v });
        return true;
      } catch (e) {
        toast.error(`Couldn't save ${section.noun}: ${(e as Error).message}`);
        return false;
      }
    };

    return (
      <div className="grid grid-cols-1 gap-3 xl:grid-cols-2" data-tour="setup-list">
        {groups.map(({ g, items }) => (
          <div key={g} className="overflow-x-auto rounded-xl border" style={{ borderColor: 'var(--border-main)' }}>
            <table className="w-full text-[13px]">
              <caption className="px-3 pb-1 pt-2 text-left text-xs font-semibold" style={{ color: 'var(--primary)' }}>{g}</caption>
              <thead style={{ color: 'var(--text-muted)' }}>
                <tr className="border-b" style={{ borderColor: 'var(--border-main)' }}>
                  <th className={`${th} !py-1.5`} scope="col">Status</th>
                  {section.columns.map((c) => <th key={c.key} scope="col" className={`${th} !py-1.5 ${c.width ?? ''} ${c.hideOnMobile ? 'hidden md:table-cell' : ''}`}>{c.label}</th>)}
                </tr>
              </thead>
              <tbody>
                {items.map((k) => {
                  const rec = byKey.get(k.key);
                  // A row with no record (or an inactive one) shows blank days.
                  const view: Row = rec
                    ? { ...rec, ...(rec.isActive ? {} : kr.clearDeactivates ? { [kr.clearDeactivates]: null } : {}) }
                    : ({ id: -1, isActive: false, [kr.keyField]: k.key } as Row);
                  return (
                    <tr key={k.key} className="border-b last:border-b-0" style={{ borderColor: 'var(--border-light, var(--border-main))' }}>
                      <td className="px-3 py-1.5 align-middle" title={k.key}>
                        <span style={{ color: 'var(--text-primary)' }}>{k.label}</span>
                      </td>
                      {section.columns.map((c) => (
                        <td key={c.key} className={`px-3 py-1.5 align-middle ${c.width ?? ''} ${c.hideOnMobile ? 'hidden md:table-cell' : ''}`}>
                          <Cell
                            key={`${k.key}-${rec?.id ?? 'new'}-${rec?.isActive ? 1 : 0}`}
                            col={c} row={{ ...view, id: rec?.id ?? -1 }} options={options} rowLabel={k.label}
                            canEdit={canEdit && (c.key === kr.clearDeactivates || !!rec?.isActive)}
                            saved={rec ? tick(rec, c.key) || tick(rec, 'isActive') : false}
                            onCommit={commitKeyed(k, c.key)}
                          />
                        </td>
                      ))}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ))}
      </div>
    );
  }

  // ── ordered + table ──
  const ordered = section.layout === 'ordered';
  const empty = state.rows.length === 0;

  // Ordered lists number and reorder only the active rows; switched-off ones fold away below.
  const liveRows = ordered ? rows.filter((r) => r.isActive) : rows;
  const offRows = ordered ? rows.filter((r) => !r.isActive) : [];

  const move = async (from: number, to: number) => {
    if (to < 0 || to >= liveRows.length || from === to) return;
    const ids = liveRows.map((r) => r.id);
    const [m] = ids.splice(from, 1);
    ids.splice(to, 0, m);
    const name = nameOf(liveRows[from]);
    // Switched-off rows keep their order, after the active ones.
    if (await onReorder([...ids, ...offRows.map((r) => r.id)])) setAnnounce(`${name} moved to position ${to + 1} of ${ids.length}`);
    window.setTimeout(() => document.getElementById(`handle-${section.key}-${m}`)?.focus(), 0);
  };

  const handleKeys = (i: number) => (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === 'ArrowUp') { e.preventDefault(); void move(i, i - 1); }
    if (e.key === 'ArrowDown') { e.preventDefault(); void move(i, i + 1); }
  };

  if (empty) {
    const starters = section.emptyState.starters ?? [];
    return (
      <div data-tour="setup-list">
        <EmptyState
          title={section.emptyState.title}
          description={section.emptyState.description}
          icon={<Icon name="recruitment" className="h-6 w-6" />}
          action={canEdit && (starters.length || (section.fields && !section.inlineAdd)) ? (
            <div className="flex flex-wrap justify-center gap-2" data-tour="setup-add">
              {starters.map((s) => (
                <Button key={s.label} size="sm" variant="secondary" onClick={() => void onCreate(s.values(options)).catch((e: Error) =>
                  toast.error(`Couldn't add ${s.label} ${section.noun}: ${e.message}`))}
                >
                  Add {s.label} round
                </Button>
              ))}
              {section.fields && !section.inlineAdd && (
                <Button size="sm" variant="primary" onClick={() => onOpen(null)}>{starters.length ? `Add custom ${section.noun}` : `Add ${section.noun}`}</Button>
              )}
            </div>
          ) : undefined}
        />
        {section.inlineAdd && <div className="mt-3"><InlineAddRow section={section} options={options} rows={state.rows} canEdit={canEdit} onCreate={onCreate} /></div>}
      </div>
    );
  }

  const renderRow = (r: Row, i: number, live: boolean) => (
              <tr
                key={r.id}
                className="border-b last:border-b-0 transition-colors"
                style={{
                  borderColor: 'var(--border-light, var(--border-main))',
                  background: overId === r.id && dragId !== r.id ? 'var(--primary-subtle, var(--bg-hover))' : dragId === r.id ? 'var(--bg-subtle)' : undefined,
                  opacity: r.isActive ? 1 : 0.75,
                }}
                draggable={ordered && live && canEdit}
                onDragStart={ordered && live ? (e) => { setDragId(r.id); e.dataTransfer.effectAllowed = 'move'; } : undefined}
                onDragOver={ordered && live ? (e) => { e.preventDefault(); setOverId(r.id); } : undefined}
                onDragEnd={ordered ? () => { setDragId(null); setOverId(null); } : undefined}
                onDrop={ordered && live ? (e) => {
                  e.preventDefault();
                  const from = liveRows.findIndex((x) => x.id === dragId);
                  setDragId(null); setOverId(null);
                  if (from >= 0) void move(from, i);
                } : undefined}
              >
                {ordered && (
                  <td className={td} data-tour={live && i === 0 ? 'setup-order' : undefined}>
                    {live ? (
                      <span className="flex items-center gap-1.5">
                        <button
                          id={`handle-${section.key}-${r.id}`}
                          type="button"
                          disabled={!canEdit}
                          onKeyDown={handleKeys(i)}
                          aria-label={`Reorder ${nameOf(r)}, position ${i + 1} of ${liveRows.length}. Press the up or down arrow to move.`}
                          title="Drag to reorder"
                          className="inline-flex h-7 w-5 cursor-grab items-center justify-center rounded text-[var(--text-muted)] opacity-60 hover:bg-[var(--bg-hover)] hover:opacity-100 active:cursor-grabbing"
                        >
                          <svg viewBox="0 0 10 16" className="h-4 w-2.5" aria-hidden="true" fill="currentColor"><circle cx="2" cy="2" r="1.4" /><circle cx="8" cy="2" r="1.4" /><circle cx="2" cy="8" r="1.4" /><circle cx="8" cy="8" r="1.4" /><circle cx="2" cy="14" r="1.4" /><circle cx="8" cy="14" r="1.4" /></svg>
                        </button>
                        <span
                          className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-bold tabular-nums"
                          style={{ background: 'var(--primary)', color: 'var(--text-on-primary, #fff)' }}
                          aria-hidden="true"
                        >
                          {i + 1}
                        </span>
                        {canEdit && (
                          <span className="flex flex-col">
                            <button type="button" aria-label={`Move ${nameOf(r)} up`} disabled={i === 0} onClick={() => void move(i, i - 1)} className="rounded leading-none text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-25">
                              <Icon name="arrow-up" className="h-3.5 w-3.5" />
                            </button>
                            <button type="button" aria-label={`Move ${nameOf(r)} down`} disabled={i === liveRows.length - 1} onClick={() => void move(i, i + 1)} className="rounded leading-none text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-25">
                              <Icon name="arrow-down" className="h-3.5 w-3.5" />
                            </button>
                          </span>
                        )}
                        <SavedTick show={!!section.orderField && tick(r, section.orderField)} />
                      </span>
                    ) : (
                      <span className="inline-flex h-6 items-center rounded-full px-2 text-[10.5px] font-semibold uppercase" style={{ background: 'var(--bg-subtle)', color: 'var(--text-muted)' }}>Off</span>
                    )}
                  </td>
                )}
                {section.columns.map((c) => (
                  <td key={c.key} data-tour={live && i === 0 ? TOUR_CELL[c.key] : undefined} className={`${td} ${c.width ?? ''} ${c.hideOnMobile ? 'hidden md:table-cell' : ''}`}>
                    <Cell col={c} row={r} options={options} canEdit={canEdit} rowLabel={nameOf(r)} saved={tick(r, c.key)} onCommit={commit(r, c)} query={search} />
                  </td>
                ))}
                {section.fields && <td className={`${td} text-right`}><RowActions label={nameOf(r)} onEdit={() => onOpen(r)} /></td>}
              </tr>
            
  );

  let filters: ReactNode = null;
  if (section.searchable) {
    const counts = { all: state.rows.length, active: state.rows.filter((r) => r.isActive).length, inactive: state.rows.filter((r) => !r.isActive).length };
    filters = (
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2" data-tour="setup-filter">
        <StatusPillTabs<'all' | 'active' | 'inactive'>
          items={[
            { value: 'all', label: 'All', count: counts.all },
            { value: 'active', label: 'Active', count: counts.active, tone: 'success' },
            { value: 'inactive', label: 'Inactive', count: counts.inactive, tone: 'neutral' },
          ]}
          value={status}
          onChange={setStatus}
          idPrefix={`status-${section.key}`}
        />
        <MasterSearchInput value={search} onChange={setSearch} placeholder={`Search ${section.nounPlural}`} widthClass="w-56" />
      </div>
    );
  }

  return (
    <div data-tour="setup-list">
      {filters}
      <p className="sr-only" aria-live="assertive">{announce}</p>
      <div className="overflow-x-auto">
        <table className="w-full text-[13px]">
          <thead style={{ color: 'var(--text-muted)' }}>
            <tr className="border-b" style={{ borderColor: 'var(--border-main)' }}>
              {ordered && <th className={`${th} w-36`} scope="col"><span className="sr-only">Order</span>#</th>}
              {section.columns.map((c) => <th key={c.key} scope="col" className={`${th} ${c.width ?? ''} ${c.hideOnMobile ? 'hidden md:table-cell' : ''}`}>{c.label}</th>)}
              {section.fields && <th className={`${th} w-12`} scope="col"><span className="sr-only">Actions</span></th>}
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr><td colSpan={section.columns.length + 2} className="px-3 py-6 text-center" style={{ color: 'var(--text-muted)' }}>No {section.nounPlural} match the search or filter.</td></tr>
            )}
            {ordered && rows.length > 0 && liveRows.length === 0 && (
              <tr><td colSpan={section.columns.length + 2} className="px-3 py-6 text-center" style={{ color: 'var(--text-muted)' }}>No {section.nounPlural} in use. Turn one on below, or add a new one.</td></tr>
            )}
            {liveRows.map((r, i) => renderRow(r, i, true))}
          </tbody>
        </table>
      </div>
      {offRows.length > 0 && (
        <div className="mt-3 rounded-xl border" data-tour="setup-off" style={{ borderColor: 'var(--border-main)', background: 'var(--bg-subtle)' }}>
          <button
            type="button"
            aria-expanded={showOff}
            onClick={() => setShowOff((v) => !v)}
            className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs font-semibold"
            style={{ color: 'var(--text-muted)' }}
          >
            <span className="transition-transform" style={{ transform: showOff ? 'none' : 'rotate(-90deg)' }}><Icon name="chevron-down" className="h-3.5 w-3.5" /></span>
            Switched off ({offRows.length}) — not used for new candidates. Turn one on to add it back to the order.
          </button>
          {showOff && (
            <div className="overflow-x-auto border-t" style={{ borderColor: 'var(--border-main)' }}>
              <table className="w-full text-[13px]">
                <tbody>{offRows.map((r, i) => renderRow(r, i, false))}</tbody>
              </table>
            </div>
          )}
        </div>
      )}
      {section.inlineAdd && (
        <div className="mt-3 border-t pt-3" style={{ borderColor: 'var(--border-main)' }}>
          <InlineAddRow section={section} options={options} rows={state.rows} canEdit={canEdit} onCreate={onCreate} />
        </div>
      )}
    </div>
  );
}
