/**
 * JD Master — HR Masters. List/filter/search, add/edit with dependent
 * designation dropdown, tags, file upload, version history, bulk upload,
 * export of the current filtered list, and usageCount-aware archive/delete.
 */

'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { usePersistedState } from '@/hooks/usePersistedState';
import { usePageSize } from '@/hooks/usePageSize';
import Link from 'next/link';
import {
  Button,
  ConfirmDialog,
  DataTable,
  FormModal,
  KPICard,
  KPIGrid,
  OverlayModal,
  PageHeader,
  PreviewButton,
  SearchableSelect,
  SectionCard,
  StatusBadge,
  statusTone,
  CodePill,
  useToast,
  type BadgeTone,
  type Column,
  type FieldDef,
  type FieldValue,
} from '@/components/ui';
import MasterGroupTabs from '@/components/masters/MasterGroupTabs';
import Icon, { type IconName } from '@/components/layout/NavIcons';
import { useModuleStats } from '@/hooks/useModuleStats';
import { formatDate } from '@/lib/format-date';
import ResetFiltersButton from '@/components/ui/ResetFiltersButton';
import { codeField } from '@/components/ui/codeField';
import * as XLSX from 'xlsx';
import { downloadTemplateWithDropdowns, type DropdownRule } from '@/lib/templateDownload';

interface OrgOption {
  id: number;
  name: string;
  code: string;
}

interface JobDescriptionRow {
  id: number;
  jdCode: string;
  departmentId: number;
  subDepartmentId: number | null;
  designationId: number;
  title: string;
  description: string;
  jdFileUrl: string | null;
  jdFileExt?: string | null;
  minExperienceYears: number | null;
  maxExperienceYears: number | null;
  salaryPackage: string | null;
  status: 'Draft' | 'Active' | 'Archived' | string;
  tags: string[];
  createdAt: string;
  updatedAt: string;
  usageCount: number;
  department: { id: number; name: string; code: string };
  subDepartment: { id: number; name: string; code: string } | null;
  designation: { id: number; name: string; code: string };
  createdBy: { id: number; email: string } | null;
  versions?: {
    id: number;
    title: string;
    description: string;
    jdFileUrl: string | null;
    jdFileExt?: string | null;
    minExperienceYears?: number | null;
    maxExperienceYears?: number | null;
    salaryPackage?: string | null;
    editedAt: string;
    editedBy: { id: number; email: string } | null;
  }[];
  jobPostings?: { id: number; title: string; status: string; createdAt: string }[];
}

type JdVersion = NonNullable<JobDescriptionRow['versions']>[number];

interface ApiResponse {
  data: JobDescriptionRow[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
}

function experienceLabel(min: number | null | undefined, max: number | null | undefined) {
  if (min == null && max == null) return '—';
  if (min != null && max != null) return `${min}–${max} yrs`;
  if (min != null) return `${min}+ yrs`;
  return `Up to ${max} yrs`;
}

function FilePicker({
  accept,
  fileName,
  hint,
  onChange,
}: {
  accept: string;
  fileName?: string | null;
  hint: string;
  onChange: (file: File | null) => void;
}) {
  return (
    <label
      className="relative flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed px-4 py-6 text-center transition hover:opacity-90"
      style={{
        borderColor: 'var(--primary)',
        backgroundColor: 'var(--primary-light)',
      }}
    >
      <span
        className="inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-sm font-semibold shadow-sm"
        style={{ backgroundColor: 'var(--primary)', color: 'var(--primary-foreground, #fff)' }}
      >
        <Icon name="export" size={14} />
        Choose file
      </span>
      <span className="text-xs font-medium" style={{ color: 'var(--text-primary)' }}>
        {fileName || 'No file selected'}
      </span>
      <span className="text-xs font-normal" style={{ color: 'var(--text-muted)' }}>
        {hint}
      </span>
      <input
        type="file"
        className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
        accept={accept}
        onChange={(e) => onChange(e.target.files?.[0] ?? null)}
      />
    </label>
  );
}

export default function JdMasterPage() {
  const toast = useToast();
  const { stats, refetch: refetchStats } = useModuleStats('jd-master');
  const [records, setRecords] = useState<JobDescriptionRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = usePersistedState('search', '');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [page, setPage] = useState(1);
  const pager = usePageSize(20);
  const [pagination, setPagination] = useState({ page: 1, limit: pager.limit, total: 0, totalPages: 0 });
  const [draftDepartmentId, setDraftDepartmentId] = useState<string | number | ''>('');
  const [draftDesignationId, setDraftDesignationId] = useState<string | number | ''>('');
  const [departmentId, setDepartmentId] = usePersistedState<string | number | ''>('departmentId', '');
  const [designationId, setDesignationId] = usePersistedState<string | number | ''>('designationId', '');

  const [departments, setDepartments] = useState<OrgOption[]>([]);
  const [designations, setDesignations] = useState<OrgOption[]>([]);

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<JobDescriptionRow | null>(null);
  const [viewing, setViewing] = useState<JobDescriptionRow | null>(null);
  const [viewTab, setViewTab] = useState<'details' | 'versions'>('details');
  const [snapshot, setSnapshot] = useState<JdVersion | null>(null);

  const [deleteRow, setDeleteRow] = useState<JobDescriptionRow | null>(null);
  const [bulkOpen, setBulkOpen] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search), 400);
    return () => clearTimeout(t);
  }, [search]);

  useEffect(() => {
    Promise.all([
      fetch('/api/org-options?table=Department').then((r) => r.json()),
      fetch('/api/org-options?table=Designation').then((r) => r.json()),
    ]).then(([depts, desigs]) => {
      setDepartments(Array.isArray(depts) ? depts : []);
      setDesignations(Array.isArray(desigs) ? desigs : []);
    });
  }, []);

  const queryParams = useCallback(() => {
    const params = new URLSearchParams({ page: String(page), limit: String(pager.limit) });
    if (debouncedSearch) params.set('search', debouncedSearch);
    if (departmentId) params.set('departmentId', String(departmentId));
    if (designationId) params.set('designationId', String(designationId));
    return params;
  }, [page, pager.limit, debouncedSearch, departmentId, designationId]);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/masters/jd-master?${queryParams()}`);
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? 'Failed to fetch JD list');
      setRecords(Array.isArray(json.data) ? json.data : []);
      setPagination(json.pagination ?? { page: 1, limit: pager.limit, total: 0, totalPages: 0 });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setLoading(false);
    }
  }, [queryParams, pager.limit, toast]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const deptOptions = useMemo(
    () => departments.map((d) => ({ label: `${d.code} — ${d.name}`, value: d.id })),
    [departments]
  );
  const designationOptions = useMemo(
    () => designations.map((d) => ({ label: `${d.code} — ${d.name}`, value: d.id })),
    [designations]
  );

  const applyFilters = () => {
    setDepartmentId(draftDepartmentId);
    setDesignationId(draftDepartmentId ? draftDesignationId : '');
    setPage(1);
  };

  const clearFilters = () => {
    setDraftDepartmentId('');
    setDraftDesignationId('');
    setDepartmentId('');
    setDesignationId('');
    setSearch('');
    setDebouncedSearch('');
    setPage(1);
  };

  const openAdd = () => {
    setEditing(null);
    setFormOpen(true);
  };
  const openEdit = (row: JobDescriptionRow) => {
    setEditing(row);
    setFormOpen(true);
  };
  const openView = async (row: JobDescriptionRow) => {
    setViewTab('details');
    setSnapshot(null);
    const res = await fetch(`/api/masters/jd-master/${row.id}`);
    if (res.ok) setViewing(await res.json());
    else setViewing(row);
  };

  const exportUrl = () => {
    const params = queryParams();
    params.delete('page');
    params.delete('limit');
    return `/api/masters/jd-master/export?${params}`;
  };

  const handleExport = async () => {
    const res = await fetch(exportUrl());
    if (!res.ok) {
      toast.error('Export failed');
      return;
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'jd-master.xlsx';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 60_000); // Safari cancels the download if revoked at once
  };

  const handleDelete = async (row: JobDescriptionRow) => {
    const res = await fetch(`/api/masters/jd-master/${row.id}`, { method: 'DELETE' });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      toast.error(json.error ?? 'Delete failed');
      return;
    }
    fetchData();
    refetchStats();
  };

  // Stats API reports `active` as "has a JD file" for this module, so the
  // gap between it and `total` is the "no document yet" count.
  const withFile = stats.active ?? 0;
  const missingFile = Math.max(0, (stats.total ?? 0) - withFile);

  const columns: Column<JobDescriptionRow>[] = [
    { key: 'jdCode', label: 'JD Code', className: 'font-medium' },
    { key: 'department', label: 'Department', render: (row) => (row.subDepartment ? `${row.department?.name ?? '—'} · ${row.subDepartment.name}` : row.department?.name ?? '—') },
    { key: 'designation', label: 'Designation', render: (row) => row.designation?.name ?? '—' },
    { key: 'title', label: 'Title' },
    {
      key: 'experience',
      label: 'Experience',
      render: (row) => experienceLabel(row.minExperienceYears, row.maxExperienceYears),
    },
    { key: 'salaryPackage', label: 'Salary Package', render: (row) => row.salaryPackage || '—' },
    {
      key: 'file',
      label: 'File',
      render: (row) =>
        row.jdFileUrl ? (
          <span className="inline-flex items-center gap-1">
            <PreviewButton variant="icon" source={row.jdFileUrl} title={`${row.jdCode} — ${row.title}`} fileName={`${row.jdCode}${row.jdFileExt ?? ''}`} />
            <a
              href={row.jdFileUrl}
              className="inline-flex items-center gap-1 text-xs font-semibold hover:underline"
              style={{ color: 'var(--primary)' }}
              target="_blank"
              rel="noreferrer"
            >
              <Icon name="document" size={14} />
              Download
            </a>
          </span>
        ) : (
          <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
            No file
          </span>
        ),
    },
    { key: 'createdAt', label: 'Created Date', render: (row) => formatDate(row.createdAt) },
  ];

  return (
    <div className="space-y-4">
      <MasterGroupTabs groupLabel="HR Masters" />
      <PageHeader
        eyebrow="Employee & Job"
        title="JD Master"
        description="Job descriptions per department + designation — the document a job posting is raised against. Every edit keeps a version snapshot."
        actions={
          <>
            <PreviewButton size="md" source={exportUrl()} title="JD Master export" fileName="jd-master.xlsx" />
            <Button variant="secondary" onClick={handleExport} leftIcon={<Icon name="export" size={16} />}>
              Export
            </Button>
            <Button variant="secondary" onClick={() => setBulkOpen(true)} leftIcon={<Icon name="document" size={16} />}>
              Bulk Upload
            </Button>
            <Button variant="primary" onClick={openAdd}>
              + Add JD
            </Button>
          </>
        }
      />

      <KPIGrid columns={2}>
        <KPICard label="With file" value={withFile} tone="success" icon={<Icon name="document" />} subtitle="JD document attached" />
        <KPICard
          label="Missing file"
          value={missingFile}
          tone={missingFile > 0 ? 'warning' : 'success'}
          icon={<Icon name="alert-circle" />}
          subtitle={missingFile > 0 ? 'no document attached yet' : 'every JD has a document'}
        />
      </KPIGrid>

      <SectionCard title="Job Descriptions" count={loading ? undefined : pagination.total} flush>
        <DataTable
          variant="card"
          columns={columns}
          data={records}
          pagination={pagination}
          loading={loading}
          searchValue={search}
          searchPlaceholder="Search JD code or title…"
          onSearchChange={(v) => {
            setSearch(v);
            setPage(1);
          }}
          onPageChange={setPage}
          pageSize={pager.pageSize}
          onPageSizeChange={(n) => {
            pager.setPageSize(n);
            setPage(1);
          }}
          onEdit={openEdit}
          emptyMessage="No job descriptions yet. Add one, or bulk upload a CSV."
          renderRowActions={(row) => (
            <button
              type="button"
              onClick={() => openView(row)}
              className="text-xs font-medium hover:underline"
              style={{ color: 'var(--primary)' }}
            >
              View
            </button>
          )}
          filters={
            <>
              <div className="min-w-[180px]">
                <SearchableSelect
                  value={draftDepartmentId}
                  options={deptOptions}
                  onChange={(v) => {
                    setDraftDepartmentId(v);
                    setDraftDesignationId('');
                  }}
                  placeholder="Department"
                />
              </div>
              <div className="min-w-[180px]">
                <SearchableSelect
                  value={draftDesignationId}
                  options={designationOptions}
                  onChange={setDraftDesignationId}
                  placeholder="Designation"
                  disabled={!draftDepartmentId}
                />
              </div>
              <Button variant="primary" size="sm" onClick={applyFilters} leftIcon={<Icon name="filter" size={14} />}>
                Apply
              </Button>
              <Button variant="ghost" size="sm" onClick={clearFilters}>
                Clear
              </Button>
              {(search !== '' || departmentId !== '' || designationId !== '') && (
                <ResetFiltersButton count={[(search !== ''), (departmentId !== ''), (designationId !== '')].filter(Boolean).length} onClick={() => { setSearch(''); setDepartmentId(''); setDesignationId(''); setPage(1); }} />
              )}
            </>
          }
        />
      </SectionCard>

      {formOpen && (
        <JdForm
          editing={editing}
          departments={departments}
          designations={designations}
          onClose={() => setFormOpen(false)}
          onSaved={(msg) => {
            setFormOpen(false);
            toast.success(msg);
            fetchData();
            refetchStats();
          }}
        />
      )}

      {viewing && (
        <ViewDrawer
          record={viewing}
          tab={viewTab}
          snapshot={snapshot}
          onTab={setViewTab}
          onSnapshot={setSnapshot}
          onClose={() => {
            setViewing(null);
            setSnapshot(null);
          }}
          onEdit={() => {
            const row = viewing;
            setViewing(null);
            setSnapshot(null);
            openEdit(row);
          }}
          onDelete={() => setDeleteRow(viewing)}
        />
      )}

      {bulkOpen && (
        <BulkUploadModal
          departments={departments}
          designations={designations}
          onClose={() => setBulkOpen(false)}
          onDone={() => {
            setBulkOpen(false);
            fetchData();
            refetchStats();
          }}
        />
      )}

      <ConfirmDialog
        title="Delete JD"
        message={
          deleteRow && deleteRow.usageCount > 0
            ? `This JD is linked to ${deleteRow.usageCount} active postings/employees — cannot delete`
            : 'Permanently hide this JD from the list? This cannot be undone from the UI.'
        }
        confirmLabel="Delete"
        isOpen={deleteRow !== null}
        onConfirm={() => deleteRow && handleDelete(deleteRow)}
        onClose={() => setDeleteRow(null)}
      />
    </div>
  );
}

function FieldLabel({ children, required }: { children: React.ReactNode; required?: boolean }) {
  return (
    <span className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>
      {children}
      {required && (
        <span className="ml-0.5" style={{ color: 'var(--color-danger)' }}>
          *
        </span>
      )}
    </span>
  );
}

/**
 * FormModal closes itself after a successful onSubmit. A duplicate warning
 * (409) must keep the dialog open with the values intact, so onSubmit throws
 * this — an Error with an empty message, which FormModal treats as "failed"
 * but renders nothing for — and the warning panel below the fields takes
 * over with its own "Continue anyway" button.
 */
class DuplicateHold extends Error {
  constructor() {
    super('');
    this.name = 'DuplicateHold';
  }
}

function JdForm({
  editing,
  departments,
  designations,
  onClose,
  onSaved,
}: {
  editing: JobDescriptionRow | null;
  departments: OrgOption[];
  designations: OrgOption[];
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const toast = useToast();
  const [file, setFile] = useState<File | null>(null);
  const [pendingDuplicate, setPendingDuplicate] = useState<string | null>(null);
  // The values the server flagged as a duplicate — "Continue anyway" resends
  // exactly these with acknowledgeDuplicate set, since FormModal doesn't
  // expose its live values outside its own submit.
  const [heldValues, setHeldValues] = useState<Record<string, FieldValue> | null>(null);
  const [acknowledging, setAcknowledging] = useState(false);
  // Sub-departments of the department picked in the form (the list follows the department).
  const [formDepartmentId, setFormDepartmentId] = useState<number | null>(editing?.departmentId ?? null);
  const [subDepartments, setSubDepartments] = useState<OrgOption[]>([]);
  useEffect(() => {
    if (!formDepartmentId) { setSubDepartments([]); return; }
    let live = true;
    fetch(`/api/masters/sub-departments?departmentId=${formDepartmentId}&status=active&limit=200`)
      .then((r) => (r.ok ? r.json() : { data: [] }))
      .then((j: { data?: OrgOption[] }) => { if (live) setSubDepartments(j.data ?? []); })
      .catch(() => { if (live) setSubDepartments([]); });
    return () => { live = false; };
  }, [formDepartmentId]);

  const fields = useMemo<FieldDef[]>(
    () => [
      // Add only (Edit has no code field): a typed JD Code is kept, a blank one is
      // assigned by the server (JD0001…).
      ...(editing ? [] : [codeField({ name: 'jdCode', label: 'JD Code' })]),
      {
        name: 'departmentId',
        label: 'Department',
        type: 'select',
        required: true,
        options: departments.map((d) => ({ label: `${d.code} — ${d.name}`, value: d.id })),
      },
      {
        name: 'subDepartmentId',
        label: 'Sub-department',
        type: 'select',
        options: [{ label: '— None —', value: '' }, ...subDepartments.map((s) => ({ label: `${s.code} — ${s.name}`, value: s.id }))],
        helpText: subDepartments.length ? 'Optional — e.g. a team within the department.' : 'This department has no sub-departments.',
        showIf: (v) => Boolean(v.departmentId),
      },
      {
        name: 'designationId',
        label: 'Designation',
        type: 'select',
        required: true,
        options: designations.map((d) => ({ label: `${d.code} — ${d.name}`, value: d.id })),
        // Dependent dropdown: appears once a department is chosen.
        showIf: (v) => Boolean(v.departmentId),
      },
      { name: 'title', label: 'Title', type: 'text', required: true, span: 'full' },
      { name: 'description', label: 'Description', type: 'textarea', required: true },
      { name: 'minExperienceYears', label: 'Min experience (years)', type: 'number', min: 0, max: 60, step: '0.5', placeholder: 'e.g. 2' },
      { name: 'maxExperienceYears', label: 'Max experience (years)', type: 'number', min: 0, max: 60, step: '0.5', placeholder: 'e.g. 5' },
      { name: 'salaryPackage', label: 'Salary package', type: 'text', placeholder: 'e.g. 4–6 LPA', span: 'full' },
    ],
    [departments, designations, subDepartments, editing]
  );

  // Memoized: FormModal re-seeds its values whenever this reference changes.
  const initialValues = useMemo<Record<string, FieldValue | undefined>>(
    () =>
      editing
        ? {
            departmentId: editing.departmentId,
            subDepartmentId: editing.subDepartmentId ?? '',
            designationId: editing.designationId,
            title: editing.title,
            description: editing.description,
            minExperienceYears: editing.minExperienceYears ?? '',
            maxExperienceYears: editing.maxExperienceYears ?? '',
            salaryPackage: editing.salaryPackage ?? '',
          }
        : { jdCode: '' },
    [editing]
  );

  const asText = (v: FieldValue | undefined) => (v === undefined || v === null ? '' : String(v));

  const save = async (values: Record<string, FieldValue>, acknowledgeDuplicate: boolean) => {
    const minRaw = asText(values.minExperienceYears);
    const maxRaw = asText(values.maxExperienceYears);
    const minExp = minRaw === '' ? null : Number(minRaw);
    const maxExp = maxRaw === '' ? null : Number(maxRaw);
    if ((minExp != null && Number.isNaN(minExp)) || (maxExp != null && Number.isNaN(maxExp))) {
      throw new Error('Enter a valid number for experience');
    }
    if (minExp != null && maxExp != null && minExp > maxExp) {
      throw new Error('Min experience cannot exceed max experience');
    }

    const form = new FormData();
    if (!editing && asText(values.jdCode).trim()) form.set('jdCode', asText(values.jdCode).trim());
    form.set('departmentId', asText(values.departmentId));
    form.set('subDepartmentId', asText(values.subDepartmentId));
    form.set('designationId', asText(values.designationId));
    form.set('title', asText(values.title).trim());
    form.set('description', asText(values.description).trim());
    form.set('minExperienceYears', minRaw);
    form.set('maxExperienceYears', maxRaw);
    form.set('salaryPackage', asText(values.salaryPackage).trim());
    if (acknowledgeDuplicate) form.set('acknowledgeDuplicate', 'true');
    if (file) form.set('file', file);

    const url = editing ? `/api/masters/jd-master/${editing.id}` : '/api/masters/jd-master';
    const res = await fetch(url, { method: editing ? 'PATCH' : 'POST', body: form });
    const json = await res.json();
    if (res.status === 409 && json.duplicateWarning) {
      setPendingDuplicate(json.message ?? 'A JD already exists for this Department + Designation — continue anyway?');
      setHeldValues(values);
      throw new DuplicateHold();
    }
    if (!res.ok) throw new Error(json.error ?? 'Save failed');
    onSaved(editing ? `Updated ${json.jdCode}` : `Created ${json.jdCode}`);
  };

  const continueAnyway = async () => {
    if (!heldValues) return;
    setPendingDuplicate(null);
    setAcknowledging(true);
    try {
      await save(heldValues, true);
    } catch (err) {
      if (!(err instanceof DuplicateHold)) toast.error(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setAcknowledging(false);
    }
  };

  return (
    <FormModal
      title={editing ? 'Edit JD' : 'Add JD'}
      fields={fields}
      initialValues={initialValues}
      isOpen
      onClose={onClose}
      onSubmit={(values) => save(values as Record<string, FieldValue>, false)}
      onFieldChange={(name, value) => {
        // A new department brings its own sub-departments; the old pick no longer fits.
        if (name !== 'departmentId') return;
        setFormDepartmentId(value ? Number(value) : null);
        return { subDepartmentId: '' };
      }}
      submitLabel={editing ? 'Update' : 'Create'}
      layout="two-column"
      size="lg"
      dirty={file !== null}
    >
      <div className="flex flex-col gap-2">
        <FieldLabel>JD document (PDF / Word)</FieldLabel>
        <p className="text-xs font-normal" style={{ color: 'var(--text-muted)' }}>
          Upload the full job description: title, description, roles, work, and skills. Download a blank PDF if you need a template.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <PreviewButton variant="chip" source="/api/masters/jd-master/sample-pdf" title="JD document template" fileName="jd-document-template.pdf" />
          <a href="/api/masters/jd-master/sample-pdf" className="w-fit text-xs font-semibold hover:underline" style={{ color: 'var(--primary)' }}>
            Download JD document template (PDF)
          </a>
        </div>
        <FilePicker
          accept=".pdf,.doc,.docx,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
          fileName={file?.name ?? (editing?.jdFileUrl ? 'A file is already attached' : null)}
          hint="PDF, .doc or .docx — max 10 MB"
          onChange={setFile}
        />
        {!file && editing?.jdFileUrl && (
          <PreviewButton
            variant="chip"
            className="w-fit"
            label="Preview attached file"
            source={editing.jdFileUrl}
            title={`${editing.jdCode} — ${editing.title}`}
            fileName={`${editing.jdCode}${editing.jdFileExt ?? ''}`}
          />
        )}
        {!file && !editing?.jdFileUrl && (
          <span className="form-hint mt-0">No file attached — recommended, but you can save without one.</span>
        )}
      </div>
      {pendingDuplicate && (
        <div
          className="rounded-xl px-3 py-2 text-sm"
          style={{
            backgroundColor: 'var(--color-warning-bg)',
            color: 'var(--color-warning-text, var(--color-warning))',
            border: '1px solid color-mix(in srgb, var(--color-warning) 35%, transparent)',
          }}
        >
          <p>{pendingDuplicate}</p>
          <Button variant="primary" size="sm" className="mt-2" onClick={continueAnyway} loading={acknowledging}>
            Continue anyway
          </Button>
        </div>
      )}
    </FormModal>
  );
}

const JD_STATUS_TONE: Record<string, BadgeTone> = { Active: 'success', Draft: 'warning', Archived: 'neutral' };

/**
 * Turns the plain-text description into blocks: a line ending in ":" becomes
 * a small heading, "-" / "*" / "•" / "1." lines become list items, anything
 * else is a paragraph. Purely presentational — the stored text is untouched.
 */
type DescBlock = { kind: 'heading'; text: string } | { kind: 'list'; items: string[] } | { kind: 'para'; text: string };
function parseDescription(text: string): DescBlock[] {
  const blocks: DescBlock[] = [];
  for (const raw of (text ?? '').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const bullet = line.match(/^(?:[-*•]|\d+[.)])\s+(.*)$/);
    if (bullet) {
      const last = blocks[blocks.length - 1];
      if (last?.kind === 'list') last.items.push(bullet[1]);
      else blocks.push({ kind: 'list', items: [bullet[1]] });
    } else if (line.endsWith(':') && line.length <= 60) {
      blocks.push({ kind: 'heading', text: line.slice(0, -1) });
    } else {
      blocks.push({ kind: 'para', text: line });
    }
  }
  return blocks;
}

function DescriptionBody({ text }: { text: string }) {
  const blocks = parseDescription(text);
  if (blocks.length === 0) return <p style={{ color: 'var(--text-muted)' }}>No description.</p>;
  return (
    <div className="space-y-3 text-sm leading-relaxed" style={{ color: 'var(--text-primary)' }}>
      {blocks.map((b, i) =>
        b.kind === 'heading' ? (
          <h4 key={i} className="pt-1 text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--text-secondary)' }}>
            {b.text}
          </h4>
        ) : b.kind === 'list' ? (
          <ul key={i} className="space-y-1.5">
            {b.items.map((it, j) => (
              <li key={j} className="flex gap-2">
                <span className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: 'var(--primary)' }} />
                <span>{it}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p key={i}>{b.text}</p>
        )
      )}
    </div>
  );
}

function Fact({ icon, label, value }: { icon: IconName; label: string; value?: string | null }) {
  return (
    <div className="flex min-w-0 items-start gap-3 rounded-xl border px-3 py-2.5" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}>
      <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg" style={{ backgroundColor: 'var(--primary-light)', color: 'var(--primary)' }}>
        <Icon name={icon} size={16} />
      </span>
      <div className="min-w-0">
        <div className="text-[11px] font-medium uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>
          {label}
        </div>
        <div className="truncate text-sm font-semibold" style={{ color: value ? 'var(--text-primary)' : 'var(--text-muted)' }} title={value ?? undefined}>
          {value || '—'}
        </div>
      </div>
    </div>
  );
}

function DrawerSection({ title, right, children }: { title: string; right?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="rounded-2xl border p-4" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}>
      <div className="mb-3 flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
          {title}
        </h3>
        {right}
      </div>
      {children}
    </section>
  );
}

function ViewDrawer({
  record,
  tab,
  snapshot,
  onTab,
  onSnapshot,
  onClose,
  onEdit,
  onDelete,
}: {
  record: JobDescriptionRow;
  tab: 'details' | 'versions';
  snapshot: JdVersion | null;
  onTab: (t: 'details' | 'versions') => void;
  onSnapshot: (v: JdVersion | null) => void;
  onClose: () => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const shown = snapshot
    ? {
        title: snapshot.title,
        description: snapshot.description,
        jdFileUrl: snapshot.jdFileUrl,
        jdFileExt: snapshot.jdFileExt ?? null,
      }
    : {
        title: record.title,
        description: record.description,
        jdFileUrl: record.jdFileUrl,
        jdFileExt: record.jdFileExt ?? null,
      };

  const postingCount = record.jobPostings?.length ?? 0;
  const versionCount = record.versions?.length ?? 0;
  const experience = experienceLabel(
    snapshot?.minExperienceYears ?? record.minExperienceYears,
    snapshot?.maxExperienceYears ?? record.maxExperienceYears
  );
  const salary = snapshot?.salaryPackage ?? record.salaryPackage;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/50 backdrop-blur-sm" onClick={onClose}>
      <aside
        role="dialog"
        aria-modal="true"
        aria-label={`Job description ${record.jdCode}`}
        className="flex h-full w-full max-w-3xl flex-col shadow-2xl"
        style={{ backgroundColor: 'var(--bg-page, var(--bg-subtle))', borderLeft: '1px solid var(--border-main)' }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="border-b px-5 pb-0 pt-4" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}>
          <div className="flex items-start justify-between gap-4">
            <div className="flex min-w-0 items-start gap-3">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl" style={{ backgroundColor: 'var(--primary-light)', color: 'var(--primary)' }}>
                <Icon name="recruitment" size={20} />
              </span>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <CodePill value={record.jdCode} />
                  <StatusBadge tone={JD_STATUS_TONE[record.status] ?? 'neutral'} dot>
                    {record.status}
                  </StatusBadge>
                </div>
                <h2 className="mt-1 text-lg font-bold leading-snug" style={{ color: 'var(--text-primary)' }}>
                  {shown.title}
                </h2>
                <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                  {record.department?.name}
                  {record.subDepartment ? ` › ${record.subDepartment.name}` : ''} · {record.designation?.name}
                </p>
                {record.tags?.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {record.tags.map((t) => (
                      <StatusBadge key={t} tone="accent">
                        #{t}
                      </StatusBadge>
                    ))}
                  </div>
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 leading-none transition hover:bg-[var(--bg-hover)]"
              style={{ color: 'var(--text-muted)' }}
              aria-label="Close"
            >
              <Icon name="close" size={18} />
            </button>
          </div>

          {/* Tabs */}
          <div className="mt-4 flex gap-5" role="tablist">
            {(['details', 'versions'] as const).map((t) => {
              const active = tab === t;
              return (
                <button
                  key={t}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => {
                    onTab(t);
                    if (t === 'details') onSnapshot(null);
                  }}
                  className="-mb-px inline-flex items-center gap-1.5 border-b-2 pb-2.5 text-sm font-semibold transition"
                  style={{ borderColor: active ? 'var(--primary)' : 'transparent', color: active ? 'var(--primary)' : 'var(--text-secondary)' }}
                >
                  {t === 'versions' ? 'Version History' : 'Details'}
                  {t === 'versions' && (
                    <span className="rounded-full px-1.5 text-[11px]" style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-muted)' }}>
                      {versionCount}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4">
          {tab === 'details' ? (
            <div className="space-y-4">
              {snapshot && (
                <div
                  className="flex items-center justify-between gap-3 rounded-xl px-3 py-2 text-xs"
                  style={{
                    backgroundColor: 'var(--color-info-bg)',
                    color: 'var(--color-info-text, var(--color-info))',
                    border: '1px solid color-mix(in srgb, var(--color-info) 35%, transparent)',
                  }}
                >
                  <span>Viewing the snapshot saved on {formatDate(snapshot.editedAt)}.</span>
                  <button type="button" className="font-semibold hover:underline" onClick={() => onSnapshot(null)}>
                    Back to current
                  </button>
                </div>
              )}

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <Fact icon="department" label="Department" value={record.department?.name} />
                <Fact icon="tree" label="Sub-department" value={record.subDepartment?.name} />
                <Fact icon="profile" label="Designation" value={record.designation?.name} />
                <Fact icon="clock" label="Experience" value={experience === '—' ? null : experience} />
                <Fact icon="currency" label="Salary package" value={salary} />
                <Fact icon="recruitment" label="Job postings" value={`${postingCount} linked`} />
              </div>

              <DrawerSection title="Job description">
                <DescriptionBody text={shown.description} />
              </DrawerSection>

              <DrawerSection title="JD document">
                <JdDocumentPreview url={shown.jdFileUrl} ext={shown.jdFileExt} />
              </DrawerSection>

              <DrawerSection title={`Used in ${postingCount} job posting${postingCount === 1 ? '' : 's'}`}>
                {postingCount === 0 ? (
                  <p className="text-sm" style={{ color: 'var(--text-muted)' }}>
                    Not attached to any job posting yet.
                  </p>
                ) : (
                  <ul className="divide-y text-sm" style={{ borderColor: 'var(--border-main)' }}>
                    {record.jobPostings!.map((p) => (
                      <li key={p.id} className="flex items-center justify-between gap-3 py-2" style={{ borderColor: 'var(--border-main)' }}>
                        <Link href={`/recruitment/job-postings`} className="truncate font-medium hover:underline" style={{ color: 'var(--primary)' }}>
                          {p.title}
                        </Link>
                        <span className="flex shrink-0 items-center gap-2 text-xs" style={{ color: 'var(--text-muted)' }}>
                          <StatusBadge tone={statusTone(p.status)}>{p.status}</StatusBadge>
                          {formatDate(p.createdAt)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </DrawerSection>

              <div className="flex flex-wrap gap-x-6 gap-y-1 px-1 text-xs" style={{ color: 'var(--text-muted)' }}>
                <span>
                  Created by <strong style={{ color: 'var(--text-secondary)' }}>{record.createdBy?.email ?? '—'}</strong>
                </span>
                <span>
                  on <strong style={{ color: 'var(--text-secondary)' }}>{formatDate(record.createdAt)}</strong>
                </span>
                {record.updatedAt && record.updatedAt !== record.createdAt && (
                  <span>
                    Last updated <strong style={{ color: 'var(--text-secondary)' }}>{formatDate(record.updatedAt)}</strong>
                  </span>
                )}
              </div>
            </div>
          ) : versionCount === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed px-6 py-12 text-center" style={{ borderColor: 'var(--border-main)' }}>
              <span className="mb-3 flex h-10 w-10 items-center justify-center rounded-full" style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-muted)' }}>
                <Icon name="clock" size={18} />
              </span>
              <p className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                No previous versions yet
              </p>
              <p className="mt-1 text-xs" style={{ color: 'var(--text-muted)' }}>
                A snapshot is saved every time this JD is edited.
              </p>
            </div>
          ) : (
            <ol className="relative space-y-3 border-l pl-5" style={{ borderColor: 'var(--border-main)' }}>
              {record.versions!.map((v) => (
                <li key={v.id} className="relative">
                  <span className="absolute -left-[26px] top-3 h-2.5 w-2.5 rounded-full border-2" style={{ borderColor: 'var(--primary)', backgroundColor: 'var(--bg-card)' }} />
                  <button
                    type="button"
                    onClick={() => {
                      onSnapshot(v);
                      onTab('details');
                    }}
                    className="w-full rounded-xl border px-3 py-2.5 text-left text-sm transition hover:bg-[var(--bg-hover)]"
                    style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate font-medium" style={{ color: 'var(--text-primary)' }}>
                        {v.title}
                      </span>
                      <span className="shrink-0 text-xs font-semibold" style={{ color: 'var(--primary)' }}>
                        View
                      </span>
                    </div>
                    <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
                      {v.editedBy?.email ?? 'Unknown'} · {formatDate(v.editedAt)}
                    </div>
                  </button>
                </li>
              ))}
            </ol>
          )}
        </div>

        {/* Footer actions */}
        <div className="flex items-center justify-between gap-2 border-t px-5 py-3" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}>
          <Button variant="danger" size="sm" onClick={onDelete} leftIcon={<Icon name="delete" size={14} />}>
            Delete
          </Button>
          <div className="flex gap-2">
            <Button variant="secondary" size="sm" onClick={onClose}>
              Close
            </Button>
            <Button size="sm" onClick={onEdit} leftIcon={<Icon name="edit" size={14} />}>
              Edit
            </Button>
          </div>
        </div>
      </aside>
    </div>
  );
}

function JdDocumentPreview({ url, ext }: { url: string | null; ext?: string | null }) {
  if (!url) {
    return (
      <div className="flex items-center gap-2 text-sm" style={{ color: 'var(--text-muted)' }}>
        <Icon name="attachment" size={16} />
        No file attached
      </div>
    );
  }
  const kind = (ext ?? '').toLowerCase();
  const src = kind === '.docx' || kind === '.doc' ? `${url}?preview=1` : url;
  return (
    <div>
      <div className="mb-2 flex items-center justify-end gap-2">
        <a href={url} className="inline-flex items-center gap-1 text-xs font-semibold hover:underline" style={{ color: 'var(--primary)' }}>
          <Icon name="document" size={14} />
          Download
        </a>
      </div>
      {/* key resets the "loading" state whenever a version snapshot swaps the src */}
      <PreviewFrame key={src} src={src} downloadUrl={url} />
    </div>
  );
}

/**
 * The document itself stays on a white page (a PDF/Word page is white paper,
 * and a dark iframe background would make transparent-background documents
 * unreadable). Only the frame around it is themed — same as a PDF viewer in
 * dark mode. Iframes don't reliably report load failures (a 404 still fires
 * onLoad), so instead of trying to detect one, the escape-hatch links are
 * always shown beneath the frame.
 */
function PreviewFrame({ src, downloadUrl }: { src: string; downloadUrl: string }) {
  const [loaded, setLoaded] = useState(false);
  return (
    <div className="rounded-xl border p-3" style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-main)' }}>
      <div className="relative">
        {!loaded && (
          <div className="absolute inset-0 flex items-center justify-center text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
            Loading preview…
          </div>
        )}
        <iframe
          title="Job description document"
          src={src}
          onLoad={() => setLoaded(true)}
          className="w-full rounded-lg"
          style={{ height: '70vh', border: '1px solid var(--border-main)', backgroundColor: '#fff', opacity: loaded ? 1 : 0 }}
        />
      </div>
      <p className="mt-2 text-[11px]" style={{ color: 'var(--text-muted)' }}>
        Preview not showing?{' '}
        <a href={src} target="_blank" rel="noreferrer" className="font-semibold hover:underline" style={{ color: 'var(--primary)' }}>
          Open in new tab
        </a>
        {' · '}
        <a href={downloadUrl} className="font-semibold hover:underline" style={{ color: 'var(--primary)' }}>
          Download
        </a>
      </p>
    </div>
  );
}

function BulkUploadModal({
  departments,
  designations,
  onClose,
  onDone,
}: {
  departments: OrgOption[];
  designations: OrgOption[];
  onClose: () => void;
  onDone: () => void;
}) {
  const toast = useToast();
  const [file, setFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [downloading, setDownloading] = useState<'csv' | 'pdf' | 'zip' | 'xlsx' | null>(null);
  const [summary, setSummary] = useState<{
    successCount: number;
    attachedFileCount?: number;
    failedRows: { row: number; reason: string }[];
  } | null>(null);

  const downloadBlob = async (url: string, filename: string) => {
    const res = await fetch(url);
    if (!res.ok) throw new Error('Could not download file');
    const blob = await res.blob();
    const href = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = href;
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(href), 60_000); // Safari cancels the download if revoked at once
  };

  // Excel template (2026-11-20): Department and Designation are drop-downs of
  // the masters loaded on this page. The importer reads the first sheet.
  const excelTemplate = () => {
    const wb = XLSX.utils.book_new();
    const sheet = XLSX.utils.aoa_to_sheet([
      ['Department', 'Sub Department', 'Designation', 'Title', 'Description', 'Min Experience', 'Max Experience', 'Salary Package', 'Tags', 'JD File'],
      [departments[0]?.name ?? '', '', designations[0]?.name ?? '', 'Job title', 'What the role does', 1, 3, '', '', ''],
    ]);
    sheet['!cols'] = [{ wch: 24 }, { wch: 20 }, { wch: 26 }, { wch: 24 }, { wch: 60 }, { wch: 14 }, { wch: 14 }, { wch: 16 }, { wch: 24 }, { wch: 22 }];
    XLSX.utils.book_append_sheet(wb, sheet, 'JDs');
    return wb;
  };
  const excelDropdowns = (): DropdownRule[] => [
    { sheet: 'JDs', header: 'Department', values: departments.map((d) => d.name), toRow: 501 },
    { sheet: 'JDs', header: 'Designation', values: designations.map((d) => d.name), toRow: 501 },
  ];
  const downloadExcelTemplate = async () => {
    setDownloading('xlsx');
    try {
      await downloadTemplateWithDropdowns(excelTemplate(), 'jd-master-template.xlsx', excelDropdowns());
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Download failed');
    } finally {
      setDownloading(null);
    }
  };

  const downloadSampleCsv = async () => {
    setDownloading('csv');
    try {
      await downloadBlob('/templates/jd-master-sample.csv', 'jd-master-sample.csv');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Download failed');
    } finally {
      setDownloading(null);
    }
  };

  const downloadSampleZip = async () => {
    setDownloading('zip');
    try {
      await downloadBlob('/templates/jd-master-test-pack.zip', 'jd-master-test-pack.zip');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Download failed');
    } finally {
      setDownloading(null);
    }
  };

  const downloadSamplePdf = async () => {
    setDownloading('pdf');
    try {
      await downloadBlob('/api/masters/jd-master/sample-pdf', 'jd-document-template.pdf');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Download failed');
    } finally {
      setDownloading(null);
    }
  };

  const upload = async () => {
    if (!file) {
      toast.warning('Choose a CSV, Excel, or ZIP (CSV + JD PDFs) first');
      return;
    }
    setUploading(true);
    try {
      const form = new FormData();
      form.set('file', file);
      const res = await fetch('/api/masters/jd-master/bulk-upload', { method: 'POST', body: form });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? 'Upload failed');
      setSummary(json);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setUploading(false);
    }
  };

  return (
    <OverlayModal
      open
      title="Bulk Upload JDs"
      subtitle="Create many JDs at once from a CSV, Excel file, or a ZIP of CSV + documents."
      size="md"
      onClose={onClose}
      footer={
        <div className="ml-auto flex items-center gap-2">
          <button type="button" onClick={summary ? onDone : onClose} className="form-btn-cancel">
            {summary ? 'Close' : 'Cancel'}
          </button>
          {!summary && (
            <button type="button" onClick={upload} disabled={uploading} className="form-btn-save disabled:opacity-50">
              {uploading ? 'Uploading...' : 'Upload'}
            </button>
          )}
        </div>
      }
    >
      <div className="space-y-4 pb-4 text-sm">
        <ol className="space-y-3" style={{ color: 'var(--text-muted)' }}>
          <li>
            <span className="font-medium" style={{ color: 'var(--text-primary)' }}>
              1. Download templates
            </span>
            <p className="mt-1">
              CSV maps Department, Designation, Title, and a <em>JD File</em> column. An optional <em>Sub-department</em> column (code or name, within that department) sets the team. Sample PDFs are bundled, so
              uploading the sample CSV (or the ZIP pack) attaches the document to each JD.
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              <Button variant="primary" size="sm" onClick={downloadExcelTemplate} disabled={downloading !== null} loading={downloading === 'xlsx'}>
                Excel template (drop-downs)
              </Button>
              <PreviewButton source="/templates/jd-master-sample.csv" title="JD Master — sample CSV" fileName="jd-master-sample.csv" />
              <Button variant="secondary" size="sm" onClick={downloadSampleCsv} disabled={downloading !== null} loading={downloading === 'csv'}>
                Download sample CSV
              </Button>
              <Button variant="secondary" size="sm" onClick={downloadSampleZip} disabled={downloading !== null} loading={downloading === 'zip'}>
                Download CSV + PDFs (ZIP)
              </Button>
              <PreviewButton source="/api/masters/jd-master/sample-pdf" title="Blank JD PDF template" fileName="jd-document-template.pdf" />
              <Button variant="secondary" size="sm" onClick={downloadSamplePdf} disabled={downloading !== null} loading={downloading === 'pdf'}>
                Blank JD PDF template
              </Button>
            </div>
          </li>
          <li>
            <span className="font-medium" style={{ color: 'var(--text-primary)' }}>
              2. Choose file
            </span>
            <p className="mt-1">
              Upload the sample CSV, an Excel file, or a ZIP that contains the CSV plus PDF/Word JD files. Use department/designation <em>name</em> exactly as in masters.
            </p>
            <div className="mt-2">
              <FilePicker
                accept=".xlsx,.xls,.csv,.zip"
                fileName={file?.name}
                hint="CSV, Excel, or ZIP of CSV + JD PDFs"
                onChange={(next) => {
                  setFile(next);
                  setSummary(null);
                }}
              />
            </div>
          </li>
          <li>
            <span className="font-medium" style={{ color: 'var(--text-primary)' }}>
              3. Upload
            </span>
            <p className="mt-1">Each valid row gets a new JD code. Unknown department/designation rows are reported, not imported.</p>
          </li>
        </ol>
        {(departments.length > 0 || designations.length > 0) && (
          <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
            Masters loaded: {departments.length} departments, {designations.length} designations.
          </p>
        )}
        {summary && (
          <div className="rounded-xl border px-3 py-2" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-subtle)', color: 'var(--text-primary)' }}>
            <p>
              Created {summary.successCount} JD{summary.successCount === 1 ? '' : 's'}
              {typeof summary.attachedFileCount === 'number'
                ? `, attached ${summary.attachedFileCount} file${summary.attachedFileCount === 1 ? '' : 's'}`
                : ''}
              . Failed {summary.failedRows.length} row
              {summary.failedRows.length === 1 ? '' : 's'}.
            </p>
            {summary.failedRows.length > 0 && (
              <ul className="mt-2 max-h-40 overflow-y-auto text-xs" style={{ color: 'var(--color-danger-text)' }}>
                {summary.failedRows.map((f) => (
                  <li key={`${f.row}-${f.reason}`}>
                    Row {f.row}: {f.reason}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
    </OverlayModal>
  );
}
