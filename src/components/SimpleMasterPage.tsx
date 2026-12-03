/**
 * Reusable generic CRUD page for Pattern A simple master tables.
 * Used by: Designation, EmployeeType, Category, Unit, Grade, Level,
 * LeaveMaster, LoanType, AssetMaster.
 */

'use client';

import { useState, useEffect, useCallback, type ReactNode } from 'react';
import { Boxes, CircleCheck, Eye, EyeOff } from 'lucide-react';
import { DataTable, FormModal, ConfirmDialog, useToast, StatusPillTabs, Button, PreviewButton, type Column, type FieldDef, type FieldValue, KPICard, KPIGrid, type KPITone } from '@/components/ui';
import MasterGroupTabs from '@/components/masters/MasterGroupTabs';
import { useColumnFilters, type FilterColumn } from '@/components/MasterFilterColumns';
import { useStatusTabs } from '@/hooks/useStatusTabs';
import Icon, { type IconName } from '@/components/layout/NavIcons';
import { useMastersPermissions } from '@/hooks/useMastersPermissions';
import { useModuleStats } from '@/hooks/useModuleStats';
import type { MasterGroup } from '@/lib/rbac-masters';
import { handleExport, exportBlob, type ExportOptions } from '@/lib/export-utils';
import { codeField, AUTO_CODE_HELP } from '@/components/ui/codeField';
import { usePageSize } from '@/hooks/usePageSize';

/** One KPI card, computed client-side from the loaded rows — see `kpis`. */
export interface MasterKpi {
  label: string;
  value: string | number;
  tone?: 'default' | 'success' | 'warning' | 'danger';
  icon?: IconName;
  /** Short unit text after the value, e.g. "26" + "short" — for a count that only reads clearly with its word. */
  suffix?: string;
}

const KPI_TONE: Record<NonNullable<MasterKpi['tone']>, KPITone> = {
  default: 'info',
  success: 'success',
  warning: 'warning',
  danger: 'danger',
};

export interface SimpleMaster {
  id: number;
  code: string;
  name: string;
  description: string | null;
  isActive: boolean;
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
  /** Extra columns/relations returned by masters that extend the simple shape (e.g. Grade.designation). */
  [extra: string]: unknown;
}

interface ApiResponse {
  data: SimpleMaster[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
}

const descriptionField: FieldDef = { name: 'description', label: 'Description', type: 'textarea', placeholder: 'Optional' };
const activeField: FieldDef = { name: 'isActive', label: 'Active', type: 'checkbox', defaultValue: true };

const MASTER_STATUSES = ['active', 'inactive'];
const MASTER_STATUS_TONES = { active: 'success', inactive: 'neutral' } as const;
const getMasterStatus = (r: SimpleMaster) => (r.isActive ? 'active' : 'inactive');
// Server-paged fallback: the hook must not filter the one loaded page itself.
const NO_SERVER_COUNTS: Record<string, number> = {};

interface SimpleMasterPageProps {
  title: string;
  /** Sidebar group whose pages are shown as a tab strip above the header (e.g. 'Interview Config'). */
  groupTabs?: string;
  apiPath: string;
  /** Which masters permission group this table belongs to (org/statutory/shift/dropdown/definition — see src/lib/rbac-masters.ts's PATH_TO_GROUP, keyed by apiPath). Gates Add/Edit/Delete: an HR Viewer role (view-only in this group) never sees them. */
  mastersGroup: MasterGroup;
  addLabel?: string;
  /** Icon for the KPI cards (Total/Active share it; the third card takes its own). */
  icon?: ReactNode;
  /** Module name for the server-driven /api/stats/<module> KPI row (Total/Active + optional extraStat). Mutually exclusive with `kpis`. */
  statsModule?: string;
  /**
   * A third KPI card driven by data the caller already has (e.g. mapped
   * designations, mapped workforce). Optional because it means something
   * different per master and cannot be derived generically the way
   * Total/Active can.
   */
  extraStat?: { label: string; value: string | number; icon?: ReactNode; subtitle?: string };
  /**
   * Render as a section inside a larger page (smaller heading) instead of a
   * standalone page with an h1 — used by the combined Employee Masters tabs.
   */
  embedded?: boolean;
  /** Extra form fields shown before Code (e.g. a parent-master select). */
  extraFields?: FieldDef[];
  /** Extra table columns shown after Name. */
  extraColumns?: Column<SimpleMaster>[];
  /** Extra initial form values when editing a row (for the extraFields). */
  extraInitialValues?: (row: SimpleMaster) => Record<string, FieldValue | undefined>;
  /**
   * The code is fixed once assigned: shown disabled (for reference) on Edit.
   * On Add every master works the same with or without this flag — the admin
   * may type a code or leave it blank for the API to generate one.
   */
  autoCode?: boolean;
  /**
   * Computes KPI cards from the currently loaded rows — client-side, no
   * extra fetch. Omit (or return an empty array) for no KPI row at all,
   * which is the default: a repeated Total/Active pair on every master
   * wasn't information, just noise. Opt in only where a number actually
   * means something for that master.
   */
  kpis?: (rows: SimpleMaster[]) => MasterKpi[];
  /** Custom label for the Code column/field. Defaults to "Code". */
  codeLabel?: string;
  /** Custom label for the Name column/field. Defaults to "Name". */
  nameLabel?: string;
  codePlaceholder?: string;
  namePlaceholder?: string;
  /** Fields rendered after Name and before Description, in both modes — the
   * record's own details (headcount, GST no., address). `extraFields` stays
   * the lookup slot before Code. */
  detailFields?: FieldDef[];
  /** Last word on the request body — turn '' into null for optional
   * columns, inject a scoping FK, etc. Receives the values after the
   * default description→null. */
  transformPayload?: (values: Record<string, unknown>) => Record<string, unknown>;
  /** Extra query-string params on the list fetch (e.g. a parent-master scope). */
  queryParams?: Record<string, string>;
  /** Initial values for the Add form beyond `isActive: true` (e.g. the
   * scoped parent pre-selected). */
  addDefaults?: Record<string, FieldValue | undefined>;
  /** One-line description rendered under the title, matching the masters page pattern. */
  subtitle?: ReactNode;
  /** Override the default soft-delete confirm copy. */
  deleteDialog?: { title: string; message: string; confirmLabel?: string };
  /** Bump to make the table refetch — for a caller-owned side panel that
   * changes something the rows display (e.g. per-project assignment counts). */
  refreshKey?: number;
  /**
   * Columns for the "Export" CSV button — `value` reads straight off the
   * loaded row, no rendering, since a CSV cell can't hold the JSX a table
   * `render` can. Omit to fall back to Code/Name/Description/Status.
   */
  exportColumns?: { label: string; value: (row: SimpleMaster) => string | number }[];
  /**
   * Categorical filters next to the status pills: one "All <label>" select per
   * entry, listing the distinct values the loaded rows show in that column
   * (`key` = a column key from `extraColumns`, matched on what the column
   * displays). Client-side, so only offered when the whole list is loaded;
   * hidden in the server-paged fallback. Omit for none.
   */
  filterColumns?: FilterColumn[];
  /**
   * Adds an eye button to each row's Actions that flips the record between
   * Active and Inactive in one click, without opening the edit form. The
   * update is sent through the same PUT as the form (name, description,
   * extraInitialValues and transformPayload included).
   */
  quickToggleActive?: boolean;
  /**
   * Opt-in: show Add / Edit / Delete whatever the login's masters permission
   * — for a page whose own server check grants the edit (the ESS Asset Desk's
   * asset managers). The API still decides every change.
   */
  editable?: boolean;
}

export default function SimpleMasterPage({
  title,
  groupTabs,
  apiPath,
  mastersGroup,
  addLabel,
  subtitle,
  icon,
  statsModule,
  extraStat,
  embedded = false,
  extraFields = [],
  extraColumns = [],
  refreshKey,
  extraInitialValues,
  autoCode = false,
  kpis,
  codeLabel = 'Code',
  nameLabel = 'Name',
  codePlaceholder,
  namePlaceholder = 'e.g. Manager',
  detailFields = [],
  transformPayload,
  queryParams,
  addDefaults,
  deleteDialog,
  exportColumns,
  filterColumns,
  quickToggleActive = false,
  editable = false,
}: SimpleMasterPageProps) {
  const [records, setRecords] = useState<SimpleMaster[]>([]);
  const [loading, setLoading] = useState(true);
  const toast = useToast();
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  // Rows per page for the server-paged fallback only; the whole-list mode
  // uses DataTable's own client-side picker.
  const pager = usePageSize(20);
  const [pagination, setPagination] = useState({ page: 1, limit: pager.limit, total: 0, totalPages: 0 });
  // null = not yet determined. Every current master comfortably fits in one
  // 500-row fetch (the largest today is 45 rows) — client-side sort/search/
  // status-filter only give correct results against the whole dataset, so
  // this is tried first; the server-paged fallback below only kicks in if a
  // master ever legitimately exceeds it.
  const [fitsOnOnePage, setFitsOnOnePage] = useState<boolean | null>(null);

  // Whole list loaded -> filter client-side with live counts. Server-paged
  // fallback -> the status goes to the API (filtering one page client-side
  // would only hide rows from the page you happen to be on and misreport
  // counts), so the pills carry no counts and the hook must not filter.
  const tabs = useStatusTabs(records, getMasterStatus, {
    statuses: MASTER_STATUSES,
    tones: MASTER_STATUS_TONES,
    includeUnknown: false,
    hideCounts: fitsOnOnePage !== true,
    serverCounts: fitsOnOnePage === false ? NO_SERVER_COUNTS : undefined,
  });
  // Only meaningful (and only a fetch dependency) in the fallback, so picking a
  // tab never refetches while the full list is already in memory.
  const serverStatus = fitsOnOnePage === false ? tabs.value : '';

  const codeAddField = codeField({ label: codeLabel, helpText: codePlaceholder ? `${codePlaceholder}. ${AUTO_CODE_HELP}` : AUTO_CODE_HELP });
  const codeEditField: FieldDef = { name: 'code', label: codeLabel, type: 'text', required: true, placeholder: codePlaceholder ?? 'e.g. MGR' };
  const autoCodeField: FieldDef = { name: 'code', label: codeLabel, type: 'text', disabled: true, helpText: 'Generated automatically' };
  const nameField: FieldDef = { name: 'name', label: nameLabel, type: 'text', required: true, placeholder: namePlaceholder };

  const { masters, loading: permsLoading, error: permsError } = useMastersPermissions();
  const canEdit = editable || (permsLoading || permsError ? false : (masters?.[mastersGroup] ?? false));
  // useModuleStats skips the request for an empty module, so pages without
  // statsModule no longer fire a 404 to /api/stats/.
  const { stats, refetch: refetchStats } = useModuleStats(statsModule || '');

  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [initialValues, setInitialValues] = useState<Record<string, FieldValue | undefined>>({});
  const [deleteId, setDeleteId] = useState<number | null>(null);

  // Serialised so a caller passing a fresh object literal each render
  // doesn't recreate fetchData (and refetch) on every render.
  const scopeQuery = queryParams ? new URLSearchParams(queryParams).toString() : '';

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const bulkParams = new URLSearchParams(scopeQuery);
      bulkParams.set('page', '1');
      bulkParams.set('limit', '500');
      const res = await fetch(`${apiPath}?${bulkParams}`);
      if (!res.ok) throw new Error('Failed to fetch');
      const json: ApiResponse = await res.json();
      if (json.pagination.totalPages <= 1) {
        setRecords(json.data);
        setPagination(json.pagination);
        setFitsOnOnePage(true);
        return;
      }
      // Fallback: more records exist than one fetch covers. Client-side
      // sort/search/filter would silently miss rows, so fall back to the
      // original server-paged fetch instead of showing wrong results.
      setFitsOnOnePage(false);
      const params = new URLSearchParams(scopeQuery);
      params.set('page', String(page));
      params.set('limit', String(pager.limit));
      if (search) params.set('search', search);
      if (serverStatus) params.set('status', serverStatus);
      const res2 = await fetch(`${apiPath}?${params}`);
      if (!res2.ok) throw new Error('Failed to fetch');
      const json2: ApiResponse = await res2.json();
      setRecords(json2.data);
      setPagination(json2.pagination);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setLoading(false);
    }
  }, [apiPath, page, pager.limit, search, serverStatus, scopeQuery, toast]);

  useEffect(() => {
    fetchData();
  }, [fetchData, refreshKey]);

  const handleAdd = () => {
    setEditingId(null);
    setInitialValues({ isActive: true, ...(addDefaults ?? {}) });
    setModalOpen(true);
  };

  const handleEdit = (row: SimpleMaster) => {
    setEditingId(row.id);
    setInitialValues({
      code: row.code,
      name: row.name,
      description: row.description ?? '',
      isActive: row.isActive,
      ...(extraInitialValues ? extraInitialValues(row) : {}),
    });
    setModalOpen(true);
  };

  const handleSubmit = async (values: Record<string, string | number | boolean>) => {
    // Defense in depth — the server rejects via checkMasterPermission
    // regardless; this just avoids a confusing error toast if a stale UI
    // state somehow lets a read-only user reach submit.
    if (!canEdit) throw new Error('You do not have permission to edit this.');
    const base: Record<string, unknown> = { ...values, description: values.description || null };
    const payload = transformPayload ? transformPayload(base) : base;
    const url = editingId ? `${apiPath}/${editingId}` : apiPath;
    const method = editingId ? 'PUT' : 'POST';
    const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error ?? 'Save failed');
    }
    fetchData();
    if (statsModule) void refetchStats();
    toast.success(editingId ? 'Updated successfully.' : 'Created successfully.');
  };

  // Eye button: Active ⇄ Inactive without the form. Same payload shape the
  // form sends, so a master with a required parent field still validates.
  const handleToggleActive = async (row: SimpleMaster) => {
    if (!canEdit) return;
    const base: Record<string, unknown> = {
      code: row.code,
      name: row.name,
      description: row.description || null,
      ...(extraInitialValues ? extraInitialValues(row) : {}),
      isActive: !row.isActive,
    };
    const payload = transformPayload ? transformPayload(base) : base;
    const res = await fetch(`${apiPath}/${row.id}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      toast.error(err.error ?? 'Could not change the status');
      return;
    }
    toast.success(row.isActive ? `${row.name} is now inactive` : `${row.name} is now active`);
    fetchData();
    if (statsModule) void refetchStats();
  };

  const handleDelete = async (id: number) => {
    if (!canEdit) return;
    const res = await fetch(`${apiPath}/${id}`, { method: 'DELETE' });
    if (!res.ok) {
      const err = await res.json();
      toast.error(err.error ?? 'Delete failed');
      return;
    }
    fetchData();
    if (statsModule) void refetchStats();
    toast.success('Deleted successfully.');
  };

  const { filtered: visibleRows, control: filterControls } = useColumnFilters(tabs.filtered, filterColumns, extraColumns, fitsOnOnePage === true);

  const kpiCards = kpis?.(records) ?? [];
  const kpiColumns = kpiCards.length >= 4 ? 4 : kpiCards.length === 3 ? 3 : 2;

  // Shared by Export and Preview, so the preview is exactly the file Export saves.
  const exportOptions = (): ExportOptions => {
    const cols = exportColumns ?? [
      { label: codeLabel, value: (row: SimpleMaster) => row.code },
      { label: nameLabel, value: (row: SimpleMaster) => row.name },
      { label: 'Description', value: (row: SimpleMaster) => row.description ?? '' },
      { label: 'Status', value: (row: SimpleMaster) => (row.isActive ? 'Active' : 'Inactive') },
    ];
    return {
      filename: title.toLowerCase().replace(/\s+/g, '-'),
      data: visibleRows.map((row) => Object.fromEntries(cols.map((c) => [c.label, c.value(row)]))),
      format: 'csv',
      title,
    };
  };
  const handleExportClick = () => handleExport(exportOptions());
  const exportFileName = `${title.toLowerCase().replace(/\s+/g, '-')}.csv`;

  const columns: Column<SimpleMaster>[] = [
    { key: 'code', label: codeLabel, sortable: true, className: 'font-medium' },
    { key: 'name', label: nameLabel },
    ...extraColumns,
    { key: 'description', label: 'Description', render: (row) => row.description ?? '—' },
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

  return (
    <div className="space-y-4">
      {groupTabs && !embedded && <MasterGroupTabs groupLabel={groupTabs} />}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          {embedded ? (
            <h2 className="text-base font-semibold" style={{ color: 'var(--text-primary)' }}>
              {title}
            </h2>
          ) : (
            <h1 className="text-xl font-semibold" style={{ color: 'var(--text-primary)' }}>
              {title}
            </h1>
          )}
          {subtitle && (
            <p className="mt-1 text-sm" style={{ color: 'var(--text-muted)' }}>
              {subtitle}
            </p>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <PreviewButton
            source={() => exportBlob(exportOptions()).then((f) => f.blob)}
            title={`${title} — export`}
            fileName={exportFileName}
            size="md"
            disabled={visibleRows.length === 0}
          />
          <Button variant="secondary" size="md" leftIcon={<Icon name="download" />} onClick={handleExportClick} disabled={visibleRows.length === 0}>
            Export
          </Button>
          {canEdit && (
            <button
              onClick={handleAdd}
              className="shrink-0 rounded-lg px-4 py-2 text-sm font-medium text-white transition hover:opacity-90"
              style={{ backgroundColor: 'var(--primary)' }}
            >
              + {addLabel ?? `Add ${title.replace(/s$/, '')}`}
            </button>
          )}
        </div>
      </div>

      {/* KPI Cards — statsModule fetches server-side counts; kpis computes
          them from loaded rows. Mutually exclusive per page. */}
      {statsModule && (
        <KPIGrid columns={extraStat ? 3 : 2}>
          <KPICard
            label={`Total ${title}`}
            value={stats.total}
            tone="info"
            icon={icon ?? <Boxes />}
          />
          <KPICard
            label="Active"
            value={stats.active ?? 0}
            tone="success"
            icon={<CircleCheck />}
            subtitle={
              stats.total > 0
                ? `${(((stats.active ?? 0) / stats.total) * 100).toFixed(0)}% active`
                : undefined
            }
          />
          {extraStat && (
            <KPICard
              label={extraStat.label}
              value={extraStat.value}
              tone="accent"
              icon={extraStat.icon}
              subtitle={extraStat.subtitle}
            />
          )}
        </KPIGrid>
      )}

      {kpiCards.length > 0 && (
        <KPIGrid columns={kpiColumns}>
          {kpiCards.map((k) => (
            <KPICard
              key={k.label}
              label={k.label}
              value={k.value}
              suffix={k.suffix}
              tone={KPI_TONE[k.tone ?? 'default']}
              icon={k.icon ? <Icon name={k.icon} /> : undefined}
            />
          ))}
        </KPIGrid>
      )}

      <DataTable
        columns={columns}
        data={visibleRows}
        pagination={pagination}
        loading={loading}
        filtersLead
        filters={
          <div className="flex flex-wrap items-center gap-2">
            <StatusPillTabs
              items={tabs.items}
              value={tabs.value}
              onChange={(v) => {
                tabs.setValue(v);
                setPage(1);
              }}
              idPrefix={`${apiPath}-status`}
            />
            {filterControls}
          </div>
        }
        searchValue={search}
        onSearchChange={(v) => {
          setSearch(v);
          setPage(1);
        }}
        onPageChange={setPage}
        pageSize={fitsOnOnePage === false ? pager.pageSize : undefined}
        onPageSizeChange={
          fitsOnOnePage === false
            ? (n) => {
                pager.setPageSize(n);
                setPage(1);
              }
            : undefined
        }
        renderRowActions={
          canEdit && quickToggleActive
            ? (row) => (
                <button
                  type="button"
                  onClick={() => void handleToggleActive(row)}
                  title={row.isActive ? 'Make inactive' : 'Make active'}
                  aria-label={row.isActive ? 'Make inactive' : 'Make active'}
                  className="inline-flex h-6 w-6 items-center justify-center rounded-lg transition-colors hover:bg-[var(--bg-hover)]"
                  style={{ color: row.isActive ? 'var(--color-success)' : 'var(--text-muted)' }}
                >
                  {row.isActive ? <Eye size={15} strokeWidth={2} /> : <EyeOff size={15} strokeWidth={2} />}
                </button>
              )
            : undefined
        }
        onEdit={canEdit ? handleEdit : undefined}
        onDelete={canEdit ? (row) => setDeleteId(row.id) : undefined}
        clientPaging={fitsOnOnePage === true}
        clientPageSize={20}
      />

      <FormModal
        title={editingId ? `Edit ${title.replace(/s$/, '')}` : `Add ${title.replace(/s$/, '')}`}
        fields={
          autoCode
            ? [editingId ? autoCodeField : codeAddField, nameField, ...detailFields, descriptionField, ...extraFields, activeField]
            : [...extraFields, editingId ? codeEditField : codeAddField, nameField, ...detailFields, descriptionField, activeField]
        }
        initialValues={initialValues}
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        onSubmit={handleSubmit}
        submitLabel={editingId ? 'Update' : 'Create'}
        layout="two-column"
      />

      <ConfirmDialog
        title={deleteDialog?.title ?? `Delete ${title.replace(/s$/, '')}`}
        message={deleteDialog?.message ?? `Are you sure you want to soft-delete this ${title.replace(/s$/, '').toLowerCase()}? It will be marked inactive and hidden from lists.`}
        confirmLabel={deleteDialog?.confirmLabel}
        isOpen={deleteId !== null}
        onConfirm={() => deleteId && handleDelete(deleteId)}
        onClose={() => setDeleteId(null)}
      />
    </div>
  );
}
