/**
 * Reusable slab/rate CRUD page for Pattern E tables.
 * Handles versioned records with effectiveFrom/effectiveTo columns,
 * app-layer overlap validation error display, and deactivation (not soft-delete).
 */

'use client';

import { useState, useEffect, useCallback, type ReactNode } from 'react';
import { DataTable, FormModal, ConfirmDialog, useToast, StatusPillTabs, type Column, type FieldDef, type FieldValue, type RepeaterRow, KPICard, KPIGrid, type KPITone } from '@/components/ui';
import Icon, { type IconName } from '@/components/layout/NavIcons';
import { useMastersPermissions } from '@/hooks/useMastersPermissions';
import { useStatusTabs } from '@/hooks/useStatusTabs';
import { useColumnFilters, type FilterColumn } from '@/components/MasterFilterColumns';
import type { MasterGroup } from '@/lib/rbac-masters';
import { usePageSize } from '@/hooks/usePageSize';
import { WithSide } from '@/components/masters-ui/SideCards';

/** One KPI card, computed client-side from the loaded rows — see `kpis`. */
export interface MasterKpi {
  label: string;
  value: string | number;
  tone?: 'default' | 'success' | 'warning' | 'danger';
  icon?: IconName;
}

const KPI_TONE: Record<NonNullable<MasterKpi['tone']>, KPITone> = {
  default: 'info',
  success: 'success',
  warning: 'warning',
  danger: 'danger',
};

export interface SlabRecord {
  id: number;
  code: string;
  effectiveFrom: string;
  effectiveTo: string | null;
  isActive: boolean;
  [key: string]: unknown;
}

/** Local calendar day as YYYY-MM-DD — effectiveFrom/To are date-only values, so compare as strings. */
function todayKey(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Version state of a slab row, derived from isActive + the effective window. */
export function getSlabStatus(r: SlabRecord): 'current' | 'upcoming' | 'expired' | 'inactive' {
  if (!r.isActive) return 'inactive';
  const today = todayKey();
  if (r.effectiveFrom && String(r.effectiveFrom).slice(0, 10) > today) return 'upcoming';
  if (r.effectiveTo && String(r.effectiveTo).slice(0, 10) < today) return 'expired';
  return 'current';
}

const SLAB_STATUSES = ['current', 'upcoming', 'expired', 'inactive'];
const SLAB_TONES = { current: 'success', upcoming: 'default', expired: 'neutral', inactive: 'danger' } as const;
// A master whose rows carry no effective dates is just Active / Inactive.
const PLAIN_STATUSES = ['current', 'inactive'];
const PLAIN_LABELS = { current: 'Active' };
// Server-paged fallback: the hook must not filter the one loaded page itself.
const NO_SERVER_COUNTS: Record<string, number> = {};

interface ApiResponse<T extends SlabRecord> {
  data: T[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
}

interface SlabPageProps<T extends SlabRecord> {
  title: string;
  apiPath: string;
  /** Which masters permission group this table belongs to (org/statutory/shift/dropdown/definition — see src/lib/rbac-masters.ts's PATH_TO_GROUP, keyed by apiPath). Gates Add/Edit/Delete/renderRowActions: an HR Viewer role (view-only in this group) never sees them. */
  mastersGroup: MasterGroup;
  /** Either a static field list, or a function of (isEditing, records) — for
   * a field that should only auto-generate on Add and stay stable/editable
   * on Edit (e.g. an auto-generated Code that shouldn't silently rename an
   * existing record just because another field changed, and needs the
   * current record list to pick the next number). */
  fields: FieldDef[] | ((isEditing: boolean, records: T[]) => FieldDef[]);
  columns: Column<T>[];
  itemLabel: string;
  /**
   * Computes KPI cards from the currently loaded rows — client-side, no
   * extra fetch. Omit (or return an empty array) for no KPI row, which is
   * the default: a repeated Total/Active pair on every master wasn't
   * information, just noise. Opt in only where a number actually means
   * something for that master.
   */
  kpis?: (rows: T[]) => MasterKpi[];
  /** Extra per-row action(s) (e.g. an Active/Inactive toggle) rendered
   * before Edit/Delete — called with the row and a refetch callback. */
  renderRowActions?: (row: T, refetch: () => void) => ReactNode;
  /** Override the default "Deactivate" confirm dialog copy — for a page
   * whose Delete really deletes rather than soft-deactivating. */
  deleteDialog?: { title: string; message: string; confirmLabel: string };
  /**
   * Categorical filters next to the status pills: one "All <label>" select per
   * entry, listing the distinct values the loaded rows show in that column
   * (`key` = a column key from `columns`, matched on what the column displays).
   * Client-side, so only offered when the whole list is loaded. Omit for none.
   */
  filterColumns?: FilterColumn[];
  /**
   * Opt-in (Masters redesign 2026-11-28): a card above the table built from
   * the rows in force today, e.g. "Current PF rate". `ctx.changeFrom(row)`
   * opens "New rate from a date" — see saveReplacement. Omit = page unchanged.
   */
  summary?: (current: T[], ctx: { canEdit: boolean; changeFrom: (row: T) => void; all: T[] }) => ReactNode;
  /** Opt-in right-hand column (plain words, try it), given today's rows. */
  side?: (current: T[], all: T[]) => ReactNode;
  /** Heading over the table when a summary is shown, e.g. "History". */
  tableTitle?: string;
  /**
   * Aligned layout (Bonus page, 2026-12-04): the title row spans the page, so
   * the side panel starts level with the first card, and the table title sits
   * in the table's own toolbar. Off = as before.
   */
  alignedHeader?: boolean;
}

/** YYYY-MM-DD minus one day, as YYYY-MM-DD (date-only, no time zone). */
function dayBefore(ymd: string): string {
  const d = new Date(ymd.slice(0, 10) + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

export default function SlabPage<T extends SlabRecord>({
  title,
  apiPath,
  mastersGroup,
  fields: fieldsProp,
  columns,
  itemLabel,
  kpis,
  renderRowActions,
  deleteDialog,
  filterColumns,
  summary,
  side,
  tableTitle,
  alignedHeader = false,
}: SlabPageProps<T>) {
  const [records, setRecords] = useState<T[]>([]);
  const [loading, setLoading] = useState(true);
  const toast = useToast();
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  // Rows per page for the server-paged fallback only (whole-list mode uses DataTable's own picker).
  const pager = usePageSize(20);
  const [pagination, setPagination] = useState({ page: 1, limit: pager.limit, total: 0, totalPages: 0 });
  // null = not yet determined. Same fetch-all-first approach as SimpleMasterPage —
  // client-side sort/search/status-filter only give correct results against
  // the whole dataset.
  const [fitsOnOnePage, setFitsOnOnePage] = useState<boolean | null>(null);

  // Current / Upcoming / Expired / Inactive pills with counts — only once the
  // whole list is in memory (the same condition the old built-in select had).
  const hasDates = records.some((r) => !!r.effectiveFrom);
  const tabs = useStatusTabs(records, getSlabStatus, {
    statuses: hasDates ? SLAB_STATUSES : PLAIN_STATUSES,
    labels: hasDates ? undefined : PLAIN_LABELS,
    tones: SLAB_TONES,
    includeUnknown: false,
    initial: 'current',
    serverCounts: fitsOnOnePage === true ? undefined : NO_SERVER_COUNTS,
  });
  const { filtered: visibleRows, control: filterControls } = useColumnFilters(tabs.filtered, filterColumns, columns, fitsOnOnePage === true);

  const { masters, loading: permsLoading, error: permsError } = useMastersPermissions();
  const canEdit = permsLoading || permsError ? false : (masters?.[mastersGroup] ?? false);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [initialValues, setInitialValues] = useState<Record<string, FieldValue | undefined>>({});
  const [deleteId, setDeleteId] = useState<number | null>(null);

  const resolveFields = (isEditing: boolean) => (typeof fieldsProp === 'function' ? fieldsProp(isEditing, records) : fieldsProp);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const bulkParams = new URLSearchParams({ page: '1', limit: '500' });
      const res = await fetch(`${apiPath}?${bulkParams}`);
      if (!res.ok) throw new Error('Failed to fetch');
      const json: ApiResponse<T> = await res.json();
      if (json.pagination.totalPages <= 1) {
        setRecords(json.data); setPagination(json.pagination);
        setFitsOnOnePage(true);
        return;
      }
      // Fallback: more records exist than one fetch covers — use the
      // original server-paged fetch instead of showing wrong results.
      setFitsOnOnePage(false);
      const params = new URLSearchParams({ page: String(page), limit: String(pager.limit), ...(search ? { search } : {}) });
      const res2 = await fetch(`${apiPath}?${params}`);
      if (!res2.ok) throw new Error('Failed to fetch');
      const json2: ApiResponse<T> = await res2.json();
      setRecords(json2.data); setPagination(json2.pagination);
    } catch (err) { toast.error(err instanceof Error ? err.message : 'Unknown error'); }
    finally { setLoading(false); }
  }, [apiPath, page, pager.limit, search, toast]);

  useEffect(() => { fetchData(); }, [fetchData]);

  const handleAdd = () => { setReplacing(null); setEditingId(null); setInitialValues({ isActive: true }); setModalOpen(true); };
  const rowToValues = (row: T, fieldList: FieldDef[]) => {
    const vals: Record<string, FieldValue | undefined> = {};
    for (const f of fieldList) {
      const raw = row[f.name];
      if (f.type === 'repeater') {
        // The API returns child rows with their own id/FK/relation objects —
        // keep only the columns the repeater edits so nothing extra is resent.
        const names = (f.repeaterConfig?.columns ?? []).map((c) => c.name);
        vals[f.name] = Array.isArray(raw)
          ? (raw as Record<string, unknown>[]).map(
              (r) => Object.fromEntries(names.filter((n) => r[n] !== undefined && r[n] !== null).map((n) => [n, r[n]])) as RepeaterRow,
            )
          : [];
        continue;
      }
      let v = raw !== undefined && raw !== null ? (raw as string | number | boolean) : (f.defaultValue ?? '');
      // <input type="date"> only accepts a bare YYYY-MM-DD — the API returns
      // a full ISO datetime, which the browser silently rejects (renders blank).
      if (f.type === 'date' && typeof v === 'string' && v) v = v.slice(0, 10);
      vals[f.name] = v;
    }
    return vals;
  };
  // "New rate from a date": the row being replaced (null = ordinary Add/Edit).
  const [replacing, setReplacing] = useState<T | null>(null);
  const handleEdit = (row: T) => {
    setReplacing(null);
    setEditingId(row.id);
    setInitialValues(rowToValues(row, resolveFields(true)));
    setModalOpen(true);
  };
  const handleChangeFrom = (row: T) => {
    if (!canEdit) return;
    const vals = rowToValues(row, resolveFields(false));
    // A new record: fresh code (auto), new dates, active.
    vals.code = '';
    vals.effectiveFrom = '';
    vals.effectiveTo = '';
    vals.isActive = true;
    setEditingId(null);
    setReplacing(row);
    setInitialValues(vals);
    setModalOpen(true);
  };

  const handleSubmit = async (values: Record<string, string | number | boolean>) => {
    // Defense in depth — the server rejects via checkMasterPermission
    // regardless; this just avoids a confusing error toast if a stale UI
    // state somehow lets a read-only user reach submit.
    if (!canEdit) throw new Error('You do not have permission to edit this.');
    const payload = toPayload(values, resolveFields(editingId !== null));
    if (replacing && editingId === null) {
      await saveReplacement(payload, replacing);
      return;
    }
    const url = editingId ? `${apiPath}/${editingId}` : apiPath;
    const method = editingId ? 'PUT' : 'POST';
    const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
    if (!res.ok) { const err = await res.json(); throw new Error(err.error ?? 'Save failed'); }
    fetchData();
    toast.success(editingId ? 'Updated successfully.' : 'Created successfully.');
  };

  /** Same shaping the form always did before sending: empty optional → null, blank repeater rows dropped. */
  const toPayload = (values: Record<string, unknown>, fieldList: FieldDef[]) => {
    const payload: Record<string, unknown> = { ...values };
    // Convert empty strings to null for optional fields
    for (const f of fieldList) {
      if (f.type === 'repeater') {
        // A "+ Add row" the user never filled in shouldn't fail validation
        // server-side — drop rows where every visible column is still empty.
        const visible = (f.repeaterConfig?.columns ?? []).filter((c) => !c.hidden).map((c) => c.name);
        const rows = Array.isArray(payload[f.name]) ? (payload[f.name] as RepeaterRow[]) : [];
        payload[f.name] = rows.filter((r) => visible.some((n) => r[n] !== undefined && r[n] !== null && r[n] !== ''));
        continue;
      }
      if (!f.required && payload[f.name] === '') payload[f.name] = null;
    }
    return payload;
  };

  /**
   * "New rate from a date" = the two saves HR did by hand before, in order:
   * 1) end the old row the day before the new date (an ordinary Edit/PUT),
   * 2) add the new row (an ordinary Add/POST).
   * Step 1 goes first because the server refuses overlapping dates. If step 2
   * fails, step 1 is put back so nothing is left half-done.
   */
  const saveReplacement = async (payload: Record<string, unknown>, old: T) => {
    const newFrom = String(payload.effectiveFrom ?? '').slice(0, 10);
    const oldFrom = String(old.effectiveFrom ?? '').slice(0, 10);
    if (!newFrom) throw new Error('Pick the date the new rate starts.');
    if (newFrom <= oldFrom) throw new Error(`The new rate must start after ${oldFrom}, when the current one started.`);
    const editFields = resolveFields(true);
    const oldPayload = toPayload(rowToValues(old, editFields) as Record<string, unknown>, editFields);
    const put = (body: Record<string, unknown>) =>
      fetch(`${apiPath}/${old.id}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const r1 = await put({ ...oldPayload, effectiveTo: dayBefore(newFrom) });
    if (!r1.ok) { const err = await r1.json().catch(() => ({})); throw new Error(err.error ?? 'Could not end the current rate'); }
    const r2 = await fetch(apiPath, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
    if (!r2.ok) {
      const err = await r2.json().catch(() => ({}));
      const back = await put(oldPayload);
      fetchData();
      throw new Error((err.error ?? 'Save failed') + (back.ok ? ' — the current rate was left as it was.' : ' — and the current rate could not be put back; please check its end date.'));
    }
    setReplacing(null);
    fetchData();
    toast.success(`New ${itemLabel.toLowerCase()} saved from ${newFrom}; the old one ends ${dayBefore(newFrom)}.`);
  };

  const handleDelete = async (id: number) => {
    if (!canEdit) return;
    const res = await fetch(`${apiPath}/${id}`, { method: 'DELETE' });
    if (!res.ok) { const err = await res.json(); toast.error(err.error ?? 'Deactivate failed'); return; }
    fetchData();
    const body = await res.json().catch(() => null);
    toast.success(`${body?.message ?? 'Deactivated'} successfully.`);
  };

  // Add standard columns: effectiveFrom, effectiveTo, status
  const allColumns: Column<T>[] = [
    ...columns,
    {
      key: 'effectiveFrom',
      label: 'Effective From',
      render: (row: T) => new Date(row.effectiveFrom).toLocaleDateString(),
      className: 'whitespace-nowrap',
    },
    {
      key: 'effectiveTo',
      label: 'Effective To',
      render: (row: T) => row.effectiveTo ? new Date(row.effectiveTo).toLocaleDateString() : 'Current',
      className: 'whitespace-nowrap',
    },
    {
      key: 'isActive',
      label: 'Status',
      render: (row: T) => (
        <span className="px-2 py-0.5 text-xs font-medium rounded-full"
          style={{ backgroundColor: row.isActive ? 'var(--color-success-bg)' : 'var(--color-danger-bg)', color: row.isActive ? 'var(--color-success-text)' : 'var(--color-danger-text)' }}>
          {row.isActive ? 'Active' : 'Inactive'}
        </span>
      ),
    },
  ];

  const kpiCards = kpis?.(records) ?? [];
  const currentRows = records.filter((r) => getSlabStatus(r) === 'current');

  const header = (
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-semibold" style={{ color: 'var(--text-primary)' }}>{title}</h1>
        {canEdit && (
          <button onClick={handleAdd} className="rounded-lg px-4 py-2 text-sm font-medium text-white transition hover:opacity-90"
            style={{ backgroundColor: 'var(--primary)' }}>+ Add {itemLabel}</button>
        )}
      </div>
  );
  // The table title moves into the toolbar only where the toolbar is shown (whole list loaded).
  const titleInToolbar = alignedHeader && Boolean(summary && tableTitle) && fitsOnOnePage === true;

  const body = (
    <WithSide side={side?.(currentRows, records)}>
    <div className="space-y-4">
      {!alignedHeader && header}

      {kpiCards.length > 0 && (
        <KPIGrid columns={2}>
          {kpiCards.map((k) => (
            <KPICard key={k.label} label={k.label} value={k.value} tone={KPI_TONE[k.tone ?? 'default']} icon={k.icon ? <Icon name={k.icon} /> : undefined} />
          ))}
        </KPIGrid>
      )}

      {summary?.(currentRows, { canEdit, changeFrom: handleChangeFrom, all: records })}
      {summary && tableTitle && !titleInToolbar && (
        <h2 className="pt-1 text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>{tableTitle}</h2>
      )}

      <DataTable columns={allColumns} data={visibleRows} pagination={pagination} loading={loading}
        filtersLead={fitsOnOnePage === true}
        filters={fitsOnOnePage === true ? (
          <div className="flex flex-wrap items-center gap-2">
            {titleInToolbar && <h2 className="mr-2 text-base font-semibold" style={{ color: 'var(--text-primary)' }}>{tableTitle}</h2>}
            <StatusPillTabs items={tabs.items} value={tabs.value} onChange={tabs.setValue} idPrefix={`${apiPath}-status`} />
            {filterControls}
          </div>
        ) : undefined}
        searchValue={search} onSearchChange={(v) => { setSearch(v); setPage(1); }} onPageChange={setPage}
        pageSize={fitsOnOnePage === false ? pager.pageSize : undefined}
        onPageSizeChange={fitsOnOnePage === false ? (n) => { pager.setPageSize(n); setPage(1); } : undefined}
        onEdit={canEdit ? handleEdit : undefined} onDelete={canEdit ? (row) => setDeleteId(row.id) : undefined}
        renderRowActions={canEdit && renderRowActions ? (row) => renderRowActions(row, fetchData) : undefined}
        clientPaging={fitsOnOnePage === true} clientPageSize={20} />
      <FormModal title={editingId ? `Edit ${itemLabel}` : replacing ? `New ${itemLabel} from a date` : `Add ${itemLabel}`} fields={resolveFields(editingId !== null)}
        initialValues={initialValues} isOpen={modalOpen} onClose={() => { setModalOpen(false); setReplacing(null); }}
        onSubmit={handleSubmit} submitLabel={editingId ? 'Update' : replacing ? 'Save new rate' : 'Create'} layout="two-column" />
      <ConfirmDialog
        title={deleteDialog?.title ?? `Deactivate ${itemLabel}`}
        message={deleteDialog?.message ?? `Are you sure you want to deactivate this ${itemLabel.toLowerCase()}? This will set it as inactive.`}
        confirmLabel={deleteDialog?.confirmLabel ?? 'Deactivate'}
        isOpen={deleteId !== null} onConfirm={() => deleteId && handleDelete(deleteId)} onClose={() => setDeleteId(null)} />
    </div>
    </WithSide>
  );

  if (!alignedHeader) return body;
  return (
    <div className="space-y-4">
      {header}
      {body}
    </div>
  );
}
