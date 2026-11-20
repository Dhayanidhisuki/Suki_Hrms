/**
 * Config-driven CRUD page for the Recruitment masters (Interview Level/Type/
 * Criteria/Score/Panel, Document Type, Email/Offer Template, Approval Matrix,
 * Recruitment Status).
 *
 * These tables don't share SimpleMasterPage's {code,name} shape — each API
 * validates its own field names (levelCode, sequenceNo, interviewTypeId, ...) —
 * so the form fields here use the real column names and the table reads the
 * same keys. Lookup selects (department, designation, interview type, ...) are
 * loaded once and passed to `fields` / `columns` as option lists.
 */

'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { usePersistedState } from '@/hooks/usePersistedState';
import { usePageSize } from '@/hooks/usePageSize';
import {
  Button,
  ConfirmDialog,
  DataTable,
  FormModal,
  PageHeader,
  PreviewButton,
  StatusPillTabs,
  useToast,
  type Column,
  type FieldDef,
  type FieldOption,
  type FieldValue,
} from '@/components/ui';
import MasterGroupTabs from '@/components/masters/MasterGroupTabs';
import { codeField, AUTO_CODE_HELP, AUTO_CODE_PLACEHOLDER } from '@/components/ui/codeField';
import { useStatusTabs } from '@/hooks/useStatusTabs';
import { useMastersPermissions } from '@/hooks/useMastersPermissions';
import { handleExport, exportBlob, type ExportOptions } from '@/lib/export-utils';

export type LookupKey = 'employeeType' | 'department' | 'designation' | 'designationLevel' | 'grade' | 'site' | 'interviewType' | 'interviewLevel' | 'interviewCriteria' | 'employee' | 'recruitmentStatus';
export type LookupMap = Record<LookupKey, FieldOption[]>;

export type MasterRow = { id: number; isActive: boolean } & Record<string, unknown>;

const EMPTY_LOOKUPS: LookupMap = {
  employeeType: [], department: [], designation: [], designationLevel: [], grade: [], site: [],
  interviewType: [], interviewLevel: [], interviewCriteria: [], employee: [], recruitmentStatus: [],
};

async function fetchJson(url: string): Promise<unknown> {
  try {
    const res = await fetch(url);
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  }
}

const rows = (j: unknown): Record<string, unknown>[] => {
  if (Array.isArray(j)) return j as Record<string, unknown>[];
  const d = (j as { data?: unknown } | null)?.data;
  return Array.isArray(d) ? (d as Record<string, unknown>[]) : [];
};

const LOADERS: Record<LookupKey, () => Promise<FieldOption[]>> = {
  // By name: offers and these masters store employment type as text.
  employeeType: async () => rows(await fetchJson('/api/org-options?table=EmployeeType')).map((r) => ({ value: String(r.name), label: String(r.name) })),
  department: async () => rows(await fetchJson('/api/org-options?table=Department')).map((r) => ({ value: Number(r.id), label: String(r.name) })),
  designation: async () => rows(await fetchJson('/api/org-options?table=Designation')).map((r) => ({ value: Number(r.id), label: String(r.name) })),
  designationLevel: async () => rows(await fetchJson('/api/masters/designation-levels?limit=500')).filter((r) => r.isActive).map((r) => ({ value: Number(r.id), label: String(r.levelName) })),
  grade: async () => rows(await fetchJson('/api/org-options?table=Grade')).map((r) => ({ value: Number(r.id), label: String(r.name) })),
  site: async () => rows(await fetchJson('/api/masters/sites?limit=500')).map((r) => ({ value: Number(r.id), label: String(r.name) })),
  interviewType: async () => rows(await fetchJson('/api/masters/interview-types?limit=500')).filter((r) => r.isActive).map((r) => ({ value: Number(r.id), label: String(r.typeName) })),
  interviewLevel: async () => rows(await fetchJson('/api/masters/interview-levels?limit=500')).filter((r) => r.isActive).map((r) => ({ value: Number(r.id), label: `${r.levelCode} — ${r.levelName}` })),
  interviewCriteria: async () => rows(await fetchJson('/api/masters/interview-criteria?limit=500')).filter((r) => r.isActive).map((r) => ({ value: Number(r.id), label: String(r.criteriaName) })),
  employee: async () =>
    rows(await fetchJson('/api/employees?limit=500')).map((r) => ({
      value: Number(r.id),
      label: `${r.oldEmployeeCode || r.employeeCode || ''} ${r.firstName ?? ''} ${r.lastName ?? ''}`.trim(),
    })),
  // Keyed by statusCode (not id) — SLA Config matches a candidate's current status by code.
  recruitmentStatus: async () =>
    rows(await fetchJson('/api/masters/recruitment-status?limit=500'))
      .filter((r) => r.isActive && !r.isTerminal)
      .map((r) => ({ value: String(r.statusCode), label: `${r.statusName} (${r.statusCode})` })),
};

export const labelOf = (opts: FieldOption[], id: unknown): string => {
  if (id === null || id === undefined || id === '') return '—';
  return opts.find((o) => String(o.value) === String(id))?.label ?? '—';
};

export const yesNo = (v: unknown) => (v ? 'Yes' : 'No');

interface Props {
  title: string;
  subtitle?: string;
  groupTabs?: string;
  apiPath: string;
  /** Singular noun for button/dialog copy, e.g. "Interview Level". */
  noun: string;
  /** Lookups the form/columns need. */
  lookups?: LookupKey[];
  /** Form fields, in order. `name` must be the API's real column name. */
  fields: (lookups: LookupMap) => FieldDef[];
  /** Table columns (Status is appended automatically). */
  columns: (lookups: LookupMap) => Column<MasterRow>[];
  /** Search placeholder is the API's own `search` param — no client filter. */
  defaults?: Record<string, FieldValue>;
  /** Cross-field checks that throw an Error (shown in the form). */
  validate?: (values: Record<string, string | number | boolean>) => void;
  /** Fields that hold dates (ISO from the API is trimmed to yyyy-mm-dd for the input). */
  dateFields?: string[];
  /** Whether the table has isActive/soft-delete — recruitment-status & score-config hard-delete. */
  hardDelete?: boolean;
  /**
   * Name of the master's code field when the server can generate it (TYP001 …).
   * Optional on Add — typed, or left blank for the next in sequence — and
   * read-only on Edit.
   */
  autoCode?: string;
}

const STATUSES = ['active', 'inactive'];
const TONES = { active: 'success', inactive: 'neutral' } as const;
const getStatus = (r: MasterRow) => (r.isActive ? 'active' : 'inactive');

export default function RecruitmentMasterPage({
  title, subtitle, groupTabs, apiPath, noun, lookups = [], fields, columns, defaults, validate, dateFields = [], hardDelete = false, autoCode,
}: Props) {
  const toast = useToast();
  const { masters, loading: permsLoading, error: permsError } = useMastersPermissions();
  const canEdit = permsLoading || permsError ? false : (masters?.definition ?? false);

  const [records, setRecords] = useState<MasterRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = usePersistedState('search', '');
  const [page, setPage] = useState(1);
  const pager = usePageSize(20);
  const [pagination, setPagination] = useState({ page: 1, limit: pager.limit, total: 0, totalPages: 0 });
  const [lk, setLk] = useState<LookupMap>(EMPTY_LOOKUPS);
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [initialValues, setInitialValues] = useState<Record<string, FieldValue | undefined>>({});
  const [deleteId, setDeleteId] = useState<number | null>(null);

  const tabs = useStatusTabs(records, getStatus, {
    statuses: STATUSES,
    tones: TONES,
    includeUnknown: false,
    hideCounts: true,
  });

  const lookupKey = lookups.join(',');
  useEffect(() => {
    let alive = true;
    const keys = (lookupKey ? lookupKey.split(',') : []) as LookupKey[];
    Promise.all(keys.map((k) => LOADERS[k]())).then((lists) => {
      if (!alive) return;
      const next = { ...EMPTY_LOOKUPS };
      keys.forEach((k, i) => { next[k] = lists[i]; });
      setLk(next);
    });
    return () => { alive = false; };
  }, [lookupKey]);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ page: String(page), limit: String(pager.limit) });
      if (search) params.set('search', search);
      const res = await fetch(`${apiPath}?${params}`);
      if (!res.ok) throw new Error('Failed to fetch');
      const json = await res.json();
      setRecords(json.data ?? []);
      setPagination(json.pagination ?? { page: 1, limit: pager.limit, total: 0, totalPages: 0 });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed to fetch');
    } finally {
      setLoading(false);
    }
  }, [apiPath, page, pager.limit, search, toast]);

  useEffect(() => { void fetchData(); }, [fetchData]);

  const allFields = useMemo(() => fields(lk), [fields, lk]);
  // The code is optional on Add (blank → the server generates one), and locked on Edit.
  const formFields = useMemo(
    () => (autoCode
      ? allFields.map((f) => (f.name !== autoCode ? f : editingId
        ? { ...f, required: false, disabled: true, placeholder: '', helpText: 'Generated automatically' }
        : codeField({ ...f, helpText: f.placeholder ? `${f.placeholder}. ${AUTO_CODE_HELP}` : AUTO_CODE_HELP, placeholder: AUTO_CODE_PLACEHOLDER })))
      : allFields),
    [allFields, autoCode, editingId],
  );
  const tableColumns = useMemo<Column<MasterRow>[]>(() => [
    ...columns(lk),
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
  ], [columns, lk]);

  const openAdd = () => {
    setEditingId(null);
    setInitialValues({ isActive: true, ...(defaults ?? {}) });
    setFormOpen(true);
  };

  const openEdit = (row: MasterRow) => {
    setEditingId(row.id);
    const v: Record<string, FieldValue | undefined> = {};
    for (const f of allFields) {
      const raw = row[f.name];
      if (raw === null || raw === undefined) v[f.name] = f.type === 'checkbox' ? false : '';
      else if (dateFields.includes(f.name)) v[f.name] = String(raw).slice(0, 10);
      else v[f.name] = raw as FieldValue;
    }
    v.isActive = row.isActive;
    setInitialValues(v);
    setFormOpen(true);
  };

  const submit = async (values: Record<string, string | number | boolean>) => {
    if (!canEdit) throw new Error('You do not have permission to edit this.');
    validate?.(values);
    const payload: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(values)) payload[k] = v === '' ? null : v;
    const res = await fetch(editingId ? `${apiPath}/${editingId}` : apiPath, {
      method: editingId ? 'PUT' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      const detail = err?.details?.fieldErrors
        ? Object.entries(err.details.fieldErrors as Record<string, string[]>).map(([f, m]) => `${f}: ${m.join(', ')}`).join('; ')
        : '';
      throw new Error([err.error ?? 'Save failed', detail].filter(Boolean).join(' — '));
    }
    const saved = (await res.json().catch(() => null)) as Record<string, unknown> | null;
    const code = autoCode && saved ? String(saved[autoCode] ?? '') : '';
    toast.success(editingId ? 'Updated successfully.' : code ? `Created successfully — code ${code}.` : 'Created successfully.');
    void fetchData();
  };

  const handleDelete = async (id: number) => {
    const res = await fetch(`${apiPath}/${id}`, { method: 'DELETE' });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      toast.error(err.error ?? 'Delete failed');
      return;
    }
    toast.success('Deleted successfully.');
    void fetchData();
  };

  // Shared by Export and Preview, so the preview is exactly the file Export saves.
  const exportOptions = (): ExportOptions => {
    const cols = tableColumns.filter((c) => c.key !== 'isActive');
    return {
      filename: title.toLowerCase().replace(/\s+/g, '-'),
      data: records.map((r) => ({
        ...Object.fromEntries(cols.map((c) => [c.label, String(r[c.key] ?? '')])),
        Status: r.isActive ? 'Active' : 'Inactive',
      })),
      format: 'csv',
      title,
    };
  };
  const onExport = () => handleExport(exportOptions());

  return (
    <div className="space-y-4">
      {groupTabs && <MasterGroupTabs groupLabel={groupTabs} />}
      <PageHeader
        title={title}
        description={subtitle}
        actions={
          <div className="flex items-center gap-2">
            <PreviewButton
              source={() => exportBlob(exportOptions()).then((f) => f.blob)}
              title={`${title} — export`}
              fileName={`${title.toLowerCase().replace(/\s+/g, '-')}.csv`}
              size="md"
              disabled={records.length === 0}
            />
            <Button variant="secondary" onClick={onExport} disabled={records.length === 0}>Export</Button>
            {canEdit && <Button variant="primary" onClick={openAdd}>+ Add {noun}</Button>}
          </div>
        }
      />
      <DataTable
        columns={tableColumns}
        data={tabs.filtered}
        pagination={pagination}
        loading={loading}
        filtersLead
        filters={
          <StatusPillTabs
            items={tabs.items}
            value={tabs.value}
            onChange={(v) => { tabs.setValue(v); setPage(1); }}
            idPrefix={`${apiPath}-status`}
          />
        }
        searchValue={search}
        onSearchChange={(v) => { setSearch(v); setPage(1); }}
        onPageChange={setPage}
        pageSize={pager.pageSize}
        onPageSizeChange={(n) => { pager.setPageSize(n); setPage(1); }}
        onEdit={canEdit ? openEdit : undefined}
        onDelete={canEdit ? (row) => setDeleteId(row.id) : undefined}
      />
      <FormModal
        title={editingId ? `Edit ${noun}` : `Add ${noun}`}
        fields={[...formFields, { name: 'isActive', label: 'Active', type: 'checkbox', defaultValue: true }]}
        initialValues={initialValues}
        isOpen={formOpen}
        onClose={() => setFormOpen(false)}
        onSubmit={submit}
        submitLabel={editingId ? 'Update' : 'Create'}
        layout="two-column"
        size="lg"
      />
      <ConfirmDialog
        title={`Delete ${noun}`}
        message={
          hardDelete
            ? `Delete this ${noun.toLowerCase()} permanently? This cannot be undone.`
            : `Are you sure you want to soft-delete this ${noun.toLowerCase()}? It will be marked inactive and hidden from lists.`
        }
        isOpen={deleteId !== null}
        onConfirm={() => { if (deleteId) void handleDelete(deleteId); setDeleteId(null); }}
        onClose={() => setDeleteId(null)}
      />
    </div>
  );
}
