/**
 * JD Master — HR Masters. List/filter/search, add/edit with dependent
 * designation dropdown, tags, file upload, version history, bulk upload,
 * export of the current filtered list, and usageCount-aware archive/delete.
 */

'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  Button,
  ConfirmDialog,
  DataTable,
  KPICard,
  KPIGrid,
  PageHeader,
  SearchableSelect,
  SectionCard,
  useToast,
  type Column,
} from '@/components/ui';
import MasterGroupTabs from '@/components/masters/MasterGroupTabs';
import Icon from '@/components/layout/NavIcons';
import { useModuleStats } from '@/hooks/useModuleStats';
import { formatDate } from '@/lib/format-date';

interface OrgOption {
  id: number;
  name: string;
  code: string;
}

interface JobDescriptionRow {
  id: number;
  jdCode: string;
  departmentId: number;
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

const inputClass = 'form-control';

export default function JdMasterPage() {
  const toast = useToast();
  const { stats, refetch: refetchStats } = useModuleStats('jd-master');
  const [records, setRecords] = useState<JobDescriptionRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState({ page: 1, limit: 20, total: 0, totalPages: 0 });
  const [draftDepartmentId, setDraftDepartmentId] = useState<string | number | ''>('');
  const [draftDesignationId, setDraftDesignationId] = useState<string | number | ''>('');
  const [departmentId, setDepartmentId] = useState<string | number | ''>('');
  const [designationId, setDesignationId] = useState<string | number | ''>('');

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
    const params = new URLSearchParams({ page: String(page), limit: '20' });
    if (debouncedSearch) params.set('search', debouncedSearch);
    if (departmentId) params.set('departmentId', String(departmentId));
    if (designationId) params.set('designationId', String(designationId));
    return params;
  }, [page, debouncedSearch, departmentId, designationId]);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/masters/jd-master?${queryParams()}`);
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? 'Failed to fetch JD list');
      setRecords(Array.isArray(json.data) ? json.data : []);
      setPagination(json.pagination ?? { page: 1, limit: 20, total: 0, totalPages: 0 });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setLoading(false);
    }
  }, [queryParams, toast]);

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

  const handleExport = async () => {
    const params = queryParams();
    params.delete('page');
    params.delete('limit');
    const res = await fetch(`/api/masters/jd-master/export?${params}`);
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
    URL.revokeObjectURL(url);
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
    { key: 'department', label: 'Department', render: (row) => row.department?.name ?? '—' },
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
        eyebrow="HR Masters"
        title="JD Master"
        description="Job descriptions per department + designation — the document a job posting is raised against. Every edit keeps a version snapshot."
        actions={
          <>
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
  const [departmentId, setDepartmentId] = useState<string | number | ''>(editing?.departmentId ?? '');
  const [designationId, setDesignationId] = useState<string | number | ''>(editing?.designationId ?? '');
  const [title, setTitle] = useState(editing?.title ?? '');
  const [description, setDescription] = useState(editing?.description ?? '');
  const [minExperienceYears, setMinExperienceYears] = useState(
    editing?.minExperienceYears != null ? String(editing.minExperienceYears) : ''
  );
  const [maxExperienceYears, setMaxExperienceYears] = useState(
    editing?.maxExperienceYears != null ? String(editing.maxExperienceYears) : ''
  );
  const [salaryPackage, setSalaryPackage] = useState(editing?.salaryPackage ?? '');
  const [file, setFile] = useState<File | null>(null);
  const [fileSkipped, setFileSkipped] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [pendingDuplicate, setPendingDuplicate] = useState<string | null>(null);

  const deptOptions = departments.map((d) => ({ label: `${d.code} — ${d.name}`, value: d.id }));
  const designationOptions = designations.map((d) => ({ label: `${d.code} — ${d.name}`, value: d.id }));

  const submit = async (acknowledgeDuplicate = false) => {
    const nextErrors: Record<string, string> = {};
    if (!departmentId) nextErrors.departmentId = 'Department is required';
    if (!designationId) nextErrors.designationId = 'Designation is required';
    if (!title.trim()) nextErrors.title = 'Title is required';
    if (!description.trim()) nextErrors.description = 'Description is required';
    const minExp = minExperienceYears === '' ? null : Number(minExperienceYears);
    const maxExp = maxExperienceYears === '' ? null : Number(maxExperienceYears);
    if (minExp != null && Number.isNaN(minExp)) nextErrors.minExperienceYears = 'Enter a valid number';
    if (maxExp != null && Number.isNaN(maxExp)) nextErrors.maxExperienceYears = 'Enter a valid number';
    if (minExp != null && maxExp != null && minExp > maxExp) {
      nextErrors.minExperienceYears = 'Min experience cannot exceed max experience';
    }
    if (Object.keys(nextErrors).length) {
      setErrors(nextErrors);
      return;
    }
    if (!file && !editing?.jdFileUrl) setFileSkipped(true);

    setSubmitting(true);
    try {
      const form = new FormData();
      form.set('departmentId', String(departmentId));
      form.set('designationId', String(designationId));
      form.set('title', title.trim());
      form.set('description', description.trim());
      form.set('minExperienceYears', minExperienceYears);
      form.set('maxExperienceYears', maxExperienceYears);
      form.set('salaryPackage', salaryPackage.trim());
      if (acknowledgeDuplicate) form.set('acknowledgeDuplicate', 'true');
      if (file) form.set('file', file);

      const url = editing ? `/api/masters/jd-master/${editing.id}` : '/api/masters/jd-master';
      const res = await fetch(url, { method: editing ? 'PATCH' : 'POST', body: form });
      const json = await res.json();
      if (res.status === 409 && json.duplicateWarning) {
        setPendingDuplicate(json.message ?? 'A JD already exists for this Department + Designation — continue anyway?');
        return;
      }
      if (!res.ok) throw new Error(json.error ?? 'Save failed');
      onSaved(editing ? `Updated ${json.jdCode}` : `Created ${json.jdCode}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm" onClick={onClose}>
      <div
        className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl shadow-2xl"
        style={{ backgroundColor: 'var(--bg-card)', border: '1px solid var(--border-main)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b px-5 py-4" style={{ borderColor: 'var(--border-main)' }}>
          <h2 className="text-base font-bold" style={{ color: 'var(--text-primary)' }}>
            {editing ? 'Edit JD' : 'Add JD'}
          </h2>
          <button type="button" onClick={onClose} className="leading-none hover:opacity-70" style={{ color: 'var(--text-muted)' }} aria-label="Close">
            <Icon name="close" size={18} />
          </button>
        </div>
        <form
          className="space-y-4 px-5 py-4"
          onSubmit={(e) => {
            e.preventDefault();
            submit(false);
          }}
        >
          <label className="flex flex-col gap-1">
            <FieldLabel required>Department</FieldLabel>
            <SearchableSelect
              value={departmentId}
              options={deptOptions}
              onChange={(v) => {
                setDepartmentId(v);
                setDesignationId('');
              }}
              error={Boolean(errors.departmentId)}
            />
            {errors.departmentId && <span className="form-error mt-0">{errors.departmentId}</span>}
          </label>
          <label className="flex flex-col gap-1">
            <FieldLabel required>Designation</FieldLabel>
            <SearchableSelect
              value={designationId}
              options={designationOptions}
              onChange={setDesignationId}
              disabled={!departmentId}
              error={Boolean(errors.designationId)}
              placeholder={departmentId ? '—' : 'Select a department first'}
            />
            {errors.designationId && <span className="form-error mt-0">{errors.designationId}</span>}
          </label>
          <label className="flex flex-col gap-1">
            <FieldLabel required>Title</FieldLabel>
            <input className={inputClass} value={title} onChange={(e) => setTitle(e.target.value)} />
            {errors.title && <span className="form-error mt-0">{errors.title}</span>}
          </label>
          <label className="flex flex-col gap-1">
            <FieldLabel required>Description</FieldLabel>
            <textarea className={inputClass} rows={5} value={description} onChange={(e) => setDescription(e.target.value)} />
            {errors.description && <span className="form-error mt-0">{errors.description}</span>}
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="flex flex-col gap-1">
              <FieldLabel>Min experience (years)</FieldLabel>
              <input
                type="number"
                min={0}
                max={60}
                step="0.5"
                className={inputClass}
                value={minExperienceYears}
                onChange={(e) => setMinExperienceYears(e.target.value)}
                placeholder="e.g. 2"
              />
              {errors.minExperienceYears && <span className="form-error mt-0">{errors.minExperienceYears}</span>}
            </label>
            <label className="flex flex-col gap-1">
              <FieldLabel>Max experience (years)</FieldLabel>
              <input
                type="number"
                min={0}
                max={60}
                step="0.5"
                className={inputClass}
                value={maxExperienceYears}
                onChange={(e) => setMaxExperienceYears(e.target.value)}
                placeholder="e.g. 5"
              />
              {errors.maxExperienceYears && <span className="form-error mt-0">{errors.maxExperienceYears}</span>}
            </label>
          </div>
          <label className="flex flex-col gap-1">
            <FieldLabel>Salary package</FieldLabel>
            <input className={inputClass} value={salaryPackage} onChange={(e) => setSalaryPackage(e.target.value)} placeholder="e.g. 4–6 LPA" />
          </label>
          <div className="flex flex-col gap-2">
            <FieldLabel>JD document (PDF / Word)</FieldLabel>
            <p className="text-xs font-normal" style={{ color: 'var(--text-muted)' }}>
              Upload the full job description: title, description, roles, work, and skills. Download a blank PDF if you need a template.
            </p>
            <a href="/api/masters/jd-master/sample-pdf" className="w-fit text-xs font-semibold hover:underline" style={{ color: 'var(--primary)' }}>
              Download JD document template (PDF)
            </a>
            <FilePicker
              accept=".pdf,.doc,.docx,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
              fileName={file?.name ?? (editing?.jdFileUrl ? 'A file is already attached' : null)}
              hint="PDF, .doc or .docx — max 10 MB"
              onChange={(next) => {
                setFile(next);
                setFileSkipped(false);
              }}
            />
            {fileSkipped && !file && (
              <span className="text-xs font-normal" style={{ color: 'var(--color-warning-text, var(--warning))' }}>
                No file attached — recommended, but you can save without one.
              </span>
            )}
          </div>
          {pendingDuplicate && (
            <div
              className="rounded-xl px-3 py-2 text-sm"
              style={{
                backgroundColor: 'var(--warning-soft)',
                color: 'var(--color-warning-text, var(--warning))',
                border: '1px solid color-mix(in srgb, var(--warning) 35%, transparent)',
              }}
            >
              <p>{pendingDuplicate}</p>
              <Button
                variant="primary"
                size="sm"
                className="mt-2"
                onClick={() => {
                  setPendingDuplicate(null);
                  submit(true);
                }}
              >
                Continue anyway
              </Button>
            </div>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={onClose} className="form-btn-cancel">
              Cancel
            </button>
            <button type="submit" disabled={submitting} className="form-btn-save disabled:opacity-50">
              {submitting ? 'Saving...' : editing ? 'Update' : 'Create'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

function ViewDrawer({
  record,
  tab,
  snapshot,
  onTab,
  onSnapshot,
  onClose,
  onDelete,
}: {
  record: JobDescriptionRow;
  tab: 'details' | 'versions';
  snapshot: JdVersion | null;
  onTab: (t: 'details' | 'versions') => void;
  onSnapshot: (v: JdVersion | null) => void;
  onClose: () => void;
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

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/50 backdrop-blur-sm" onClick={onClose}>
      <aside
        className="h-full w-full max-w-3xl overflow-y-auto shadow-2xl"
        style={{ backgroundColor: 'var(--bg-card)', borderLeft: '1px solid var(--border-main)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b px-5 py-4" style={{ borderColor: 'var(--border-main)' }}>
          <div>
            <h2 className="text-base font-bold" style={{ color: 'var(--text-primary)' }}>
              {record.jdCode}
            </h2>
            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
              {record.department?.name} · {record.designation?.name}
            </p>
          </div>
          <button type="button" onClick={onClose} className="leading-none hover:opacity-70" style={{ color: 'var(--text-muted)' }} aria-label="Close">
            <Icon name="close" size={18} />
          </button>
        </div>
        <div className="flex gap-2 px-5 pt-3">
          {(['details', 'versions'] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => {
                onTab(t);
                if (t === 'details') onSnapshot(null);
              }}
              className="rounded-lg px-3 py-1.5 text-xs font-semibold transition"
              style={
                tab === t
                  ? { backgroundColor: 'var(--primary)', color: 'var(--primary-foreground, #fff)' }
                  : { backgroundColor: 'var(--bg-subtle)', color: 'var(--text-secondary)' }
              }
            >
              {t === 'versions' ? 'Version History' : 'Details'}
            </button>
          ))}
        </div>
        {tab === 'details' ? (
          <div className="space-y-3 px-5 py-4 text-sm">
            {snapshot && (
              <div
                className="rounded-xl px-3 py-2 text-xs"
                style={{
                  backgroundColor: 'var(--info-soft)',
                  color: 'var(--color-info-text, var(--info))',
                  border: '1px solid color-mix(in srgb, var(--info) 35%, transparent)',
                }}
              >
                Viewing the snapshot saved on {formatDate(snapshot.editedAt)}. Switch to Details to see the current version.
              </div>
            )}
            <Row label="JD Code" value={record.jdCode} />
            <Row label="Department" value={record.department?.name} />
            <Row label="Designation" value={record.designation?.name} />
            <Row label="Title" value={shown.title} />
            <JdDocumentPreview url={shown.jdFileUrl} ext={shown.jdFileExt} />
            <div>
              <div className="mb-1 text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
                Description
              </div>
              <p className="whitespace-pre-wrap" style={{ color: 'var(--text-primary)' }}>
                {shown.description}
              </p>
            </div>
            <Row
              label="Experience required"
              value={experienceLabel(
                snapshot?.minExperienceYears ?? record.minExperienceYears,
                snapshot?.maxExperienceYears ?? record.maxExperienceYears
              )}
            />
            <Row label="Salary package" value={snapshot?.salaryPackage ?? record.salaryPackage} />
            <Row label="Created By" value={record.createdBy?.email ?? '—'} />
            <Row label="Created Date" value={formatDate(record.createdAt)} />
            <div>
              <div className="mb-2 text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
                Used in {postingCount} job posting{postingCount === 1 ? '' : 's'}
              </div>
              {postingCount === 0 ? (
                <p style={{ color: 'var(--text-muted)' }}>Not attached to any job posting yet.</p>
              ) : (
                <ul className="space-y-1">
                  {record.jobPostings!.map((p) => (
                    <li key={p.id}>
                      <Link href={`/recruitment/job-postings`} className="hover:underline" style={{ color: 'var(--primary)' }}>
                        {p.title}
                      </Link>
                      <span className="ml-2 text-xs" style={{ color: 'var(--text-muted)' }}>
                        {p.status} · {formatDate(p.createdAt)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div className="pt-2">
              <Button variant="danger" size="sm" onClick={onDelete} leftIcon={<Icon name="delete" size={14} />}>
                Delete
              </Button>
            </div>
          </div>
        ) : (
          <div className="space-y-2 px-5 py-4">
            {(record.versions?.length ?? 0) === 0 ? (
              <p className="text-sm" style={{ color: 'var(--text-muted)' }}>
                No previous versions yet. Snapshots are saved on every edit.
              </p>
            ) : (
              record.versions!.map((v) => (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => {
                    onSnapshot(v);
                    onTab('details');
                  }}
                  className="w-full rounded-xl border px-3 py-2 text-left text-sm transition hover:bg-[var(--bg-hover)]"
                  style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}
                >
                  <div className="font-medium" style={{ color: 'var(--text-primary)' }}>
                    {v.title}
                  </div>
                  <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
                    {v.editedBy?.email ?? 'Unknown'} · {formatDate(v.editedAt)}
                  </div>
                </button>
              ))
            )}
          </div>
        )}
      </aside>
    </div>
  );
}

function JdDocumentPreview({ url, ext }: { url: string | null; ext?: string | null }) {
  if (!url) {
    return (
      <div>
        <div className="mb-1 text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
          JD document
        </div>
        <p style={{ color: 'var(--text-muted)' }}>No file attached</p>
      </div>
    );
  }
  const kind = (ext ?? '').toLowerCase();
  const src = kind === '.docx' || kind === '.doc' ? `${url}?preview=1` : url;
  return (
    <div>
      <div className="mb-2 flex items-center justify-between gap-2">
        <div className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
          JD document
        </div>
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

function Row({ label, value }: { label: string; value?: string | null }) {
  return (
    <div>
      <div className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
        {label}
      </div>
      <div style={{ color: 'var(--text-primary)' }}>{value || '—'}</div>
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
  const [downloading, setDownloading] = useState<'csv' | 'pdf' | 'zip' | null>(null);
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
    URL.revokeObjectURL(href);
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
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm" onClick={onClose}>
      <div
        className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl shadow-2xl"
        style={{ backgroundColor: 'var(--bg-card)', border: '1px solid var(--border-main)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b px-5 py-4" style={{ borderColor: 'var(--border-main)' }}>
          <h2 className="text-base font-bold" style={{ color: 'var(--text-primary)' }}>
            Bulk Upload JDs
          </h2>
          <button type="button" onClick={onClose} className="leading-none hover:opacity-70" style={{ color: 'var(--text-muted)' }} aria-label="Close">
            <Icon name="close" size={18} />
          </button>
        </div>
        <div className="space-y-4 px-5 py-4 text-sm">
          <ol className="space-y-3" style={{ color: 'var(--text-muted)' }}>
            <li>
              <span className="font-medium" style={{ color: 'var(--text-primary)' }}>
                1. Download templates
              </span>
              <p className="mt-1">
                CSV maps Department, Designation, Title, and a <em>JD File</em> column. Sample PDFs are bundled, so
                uploading the sample CSV (or the ZIP pack) attaches the document to each JD.
              </p>
              <div className="mt-2 flex flex-wrap gap-2">
                <Button variant="primary" size="sm" onClick={downloadSampleCsv} disabled={downloading !== null} loading={downloading === 'csv'}>
                  Download sample CSV
                </Button>
                <Button variant="secondary" size="sm" onClick={downloadSampleZip} disabled={downloading !== null} loading={downloading === 'zip'}>
                  Download CSV + PDFs (ZIP)
                </Button>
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
          <div className="flex justify-end gap-2 pt-1">
            <button type="button" onClick={summary ? onDone : onClose} className="form-btn-cancel">
              {summary ? 'Close' : 'Cancel'}
            </button>
            {!summary && (
              <button type="button" onClick={upload} disabled={uploading} className="form-btn-save disabled:opacity-50">
                {uploading ? 'Uploading...' : 'Upload'}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
