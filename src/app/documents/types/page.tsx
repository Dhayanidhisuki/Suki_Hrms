'use client';

import { useCallback, useEffect, useState } from 'react';
import { Alert, Button, DataTable, Field, OverlayModal, PageHeader, StatusBadge, StatusFilterTabs, type Column } from '@/components/ui';
import { useStatusTabs } from '@/hooks/useStatusTabs';
import { useTableFilters, type FilterDef } from '@/hooks/useTableFilters';
import { DOCUMENT_CATEGORIES, DOCUMENT_CLASSES, OWNER_ENTITY_TYPES } from '@/lib/platform/document/rules';
import {
  BUSINESS_CATEGORY_LABELS,
  DOCUMENT_BUSINESS_CATEGORIES,
  DOCUMENT_UPLOAD_MODES,
  describeCompanyUploadPolicy,
} from '@/lib/platform/document/categories';
import { readApiError } from '@/components/documents/types';

interface DocType {
  id: number;
  code: string;
  name: string;
  category: string;
  businessCategory: string;
  uploadMode: string;
  appliesToEntity: string;
  documentClass: string;
  verificationRequired: boolean;
  verifierRole: string | null;
  expiryRequired: boolean;
  allowedFileTypes: string;
  maxFileSizeMb: number;
  maxFileCount: number;
  mandatoryFlag: boolean;
  applicableDepartment: string | null;
  applicableDesignation: string | null;
  applicableEmploymentType: string | null;
  isActive: boolean;
}

const TYPE_STATUSES = ['active', 'inactive'];
const TYPE_TONES = { active: 'success', inactive: 'neutral' } as const;
const getTypeStatus = (r: DocType) => (r.isActive ? 'active' : 'inactive');

const TYPE_FILTERS: FilterDef<DocType>[] = [
  { key: 'bucket', label: 'Buckets', get: (r) => r.businessCategory, format: (v) => BUSINESS_CATEGORY_LABELS[v as keyof typeof BUSINESS_CATEGORY_LABELS] ?? v, width: 'w-52' },
  { key: 'uploadMode', label: 'Uploaders', get: (r) => r.uploadMode, format: (v) => (v === 'HR_ONLY' ? 'HR only' : 'Employee + HR verify'), width: 'w-48' },
  { key: 'owner', label: 'Owners', get: (r) => r.appliesToEntity },
];

const emptyForm = {
  code: '',
  name: '',
  category: 'IDENTITY',
  businessCategory: 'EMPLOYEE',
  uploadMode: 'EMPLOYEE_WITH_HR_VERIFICATION',
  appliesToEntity: 'EMPLOYEE',
  documentClass: 'INTERNAL',
  verificationRequired: true,
  verifierRole: 'hr-admin',
  expiryRequired: false,
  allowedFileTypes: 'pdf,jpg,png',
  maxFileSizeMb: 5,
  maxFileCount: 1,
  mandatoryFlag: false,
  applicableDepartment: '',
  applicableDesignation: '',
  applicableEmploymentType: '',
  isActive: true,
};

export default function DocumentTypesPage() {
  const [rows, setRows] = useState<DocType[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<DocType | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);
  // Same dropdowns as Masters > Joining Documents: department, designation, employment type; plus the verifying role.
  const [deptOptions, setDeptOptions] = useState<{ label: string; value: string }[]>([]);
  const [desigOptions, setDesigOptions] = useState<{ label: string; value: string }[]>([]);
  const [roleOptions, setRoleOptions] = useState<{ label: string; value: string }[]>([]);

  useEffect(() => {
    const names = (rows: { name?: string; designationName?: string }[], key: 'name' | 'designationName') =>
      [...new Set(rows.map((r) => String(r[key] ?? '').trim()).filter(Boolean))].sort().map((v) => ({ label: v, value: v }));
    void Promise.all([
      fetch('/api/masters/departments?limit=500').then((r) => (r.ok ? r.json() : null)).catch(() => null),
      fetch('/api/masters/designations?limit=500').then((r) => (r.ok ? r.json() : null)).catch(() => null),
      fetch('/api/admin/roles?limit=500').then((r) => (r.ok ? r.json() : null)).catch(() => null),
    ]).then(([d, g, r]) => {
      setDeptOptions(names(d?.data ?? [], 'name'));
      setDesigOptions(names(g?.data ?? [], 'name'));
      setRoleOptions(((r?.data ?? []) as { name: string; code: string }[]).map((x) => ({ label: x.name, value: x.code })));
    });
  }, []);

  const tabs = useStatusTabs(rows, getTypeStatus, { statuses: TYPE_STATUSES, tones: TYPE_TONES });
  const f = useTableFilters(tabs.filtered, TYPE_FILTERS);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/platform/document/types?includeInactive=1');
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? 'Failed to load types');
      setRows(json.data ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load types');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  function openCreate() {
    setEditing(null);
    setForm(emptyForm);
    setOpen(true);
  }

  function openEdit(row: DocType) {
    setEditing(row);
    setForm({
      code: row.code,
      name: row.name,
      category: row.category,
      businessCategory: row.businessCategory,
      uploadMode: row.uploadMode,
      appliesToEntity: row.appliesToEntity,
      documentClass: row.documentClass,
      verificationRequired: row.verificationRequired,
      verifierRole: row.verifierRole ?? 'hr-admin',
      expiryRequired: row.expiryRequired,
      allowedFileTypes: row.allowedFileTypes,
      maxFileSizeMb: row.maxFileSizeMb,
      maxFileCount: row.maxFileCount ?? 1,
      mandatoryFlag: row.mandatoryFlag ?? false,
      applicableDepartment: row.applicableDepartment ?? '',
      applicableDesignation: row.applicableDesignation ?? '',
      applicableEmploymentType: row.applicableEmploymentType ?? '',
      isActive: row.isActive,
    });
    setOpen(true);
  }

  async function save() {
    setSaving(true);
    setError(null);
    try {
      const body = {
        ...form,
        maxFileSizeMb: Number(form.maxFileSizeMb),
        maxFileCount: Number(form.maxFileCount) || 1,
        // Blank = applies to everyone.
        applicableDepartment: form.applicableDepartment.trim() || null,
        applicableDesignation: form.applicableDesignation.trim() || null,
        applicableEmploymentType: form.applicableEmploymentType.trim() || null,
        verifierRole: form.verificationRequired ? form.verifierRole : null,
      };
      const res = editing
        ? await fetch(`/api/platform/document/types/${editing.id}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
          })
        : await fetch('/api/platform/document/types', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
          });
      if (!res.ok) throw new Error(await readApiError(res));
      setOpen(false);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  }

  const [importing, setImporting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  async function importJoining() {
    setImporting(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch('/api/platform/document/types/import-joining', { method: 'POST' });
      if (!res.ok) throw new Error(await readApiError(res));
      const j = await res.json();
      setNotice(j.addedCount > 0 ? 'Added ' + j.addedCount + ' type(s) from Joining Documents: ' + j.added.join(', ') + '.' : 'Nothing new. All ' + j.alreadyThere + ' Joining Documents types are already here.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Import failed');
    } finally {
      setImporting(false);
    }
  }

  const yesNo = (v: boolean) => <StatusBadge tone={v ? 'success' : 'neutral'}>{v ? 'Yes' : 'No'}</StatusBadge>;
  const columns: Column<DocType>[] = [
    { key: 'code', label: 'Code', className: 'font-medium' },
    { key: 'name', label: 'Document' },
    { key: 'category', label: 'Category', render: (r) => r.category.charAt(0) + r.category.slice(1).toLowerCase() },
    { key: 'applicableDepartment', label: 'Department', render: (r) => r.applicableDepartment || 'All' },
    { key: 'applicableDesignation', label: 'Designation', render: (r) => r.applicableDesignation || 'All' },
    { key: 'mandatoryFlag', label: 'Mandatory', render: (r) => yesNo(!!r.mandatoryFlag) },
    { key: 'verificationRequired', label: 'Verification', render: (r) => yesNo(r.verificationRequired) },
    { key: 'maxFileSizeMb', label: 'Max Size', render: (r) => r.maxFileSizeMb + ' MB' },
    { key: 'uploadMode', label: 'Who uploads', render: (r) => (r.uploadMode === 'HR_ONLY' ? 'HR only' : 'Employee + HR verify') },
    { key: 'appliesToEntity', label: 'Owner' },
    {
      key: 'isActive',
      label: 'Status',
      render: (r) => <StatusBadge tone={r.isActive ? 'success' : 'neutral'}>{r.isActive ? 'Active' : 'Inactive'}</StatusBadge>,
    },
  ];

  const set = <K extends keyof typeof emptyForm>(key: K, value: (typeof emptyForm)[K]) => setForm((f) => ({ ...f, [key]: value }));
  // A saved value that is not one of the dropdown names (e.g. a comma list) stays selectable.
  const withCurrent = (options: { label: string; value: string }[], current: string) =>
    current && !options.some((o) => o.value === current) ? [...options, { label: current, value: current }] : options;
  const EMPLOYMENT_TYPES = ['Permanent', 'Contract', 'Trainee', 'Intern', 'Consultant', 'Probationary'].map((c) => ({ label: c, value: c }));

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Documents"
        title="Document types"
        description="The same setup as Masters > Joining Documents: what is required, from whom, and how it is verified. Employees never see HR-only types."
        actions={
          <div className="flex gap-2">
            <Button variant="secondary" loading={importing} onClick={() => void importJoining()}>Import from Joining Documents</Button>
            <Button variant="primary" onClick={openCreate}>Add type</Button>
          </div>
        }
      />
      {rows.length > 0 && (
        <Alert tone="info">
          Company upload policy:{' '}
          <strong>
            {describeCompanyUploadPolicy(rows.filter((r) => r.isActive).map((r) => r.uploadMode)).label}
          </strong>
        </Alert>
      )}
      {error && <Alert tone="danger">{error}</Alert>}
      {notice && <Alert tone="success">{notice}</Alert>}
      <StatusFilterTabs tabs={tabs} className="" />
      <DataTable
        variant="card"
        columns={columns}
        data={f.filtered}
        filters={f.controls}
        loading={loading}
        emptyMessage={tabs.value ? 'No ' + tabs.value + ' document types.' : 'No document types. Seed types or add one.'}
        onEdit={openEdit}
        rowKey={(r) => r.id}
      />

      <OverlayModal
        open={open}
        title={editing ? 'Edit document type' : 'Add document type'}
        onClose={() => setOpen(false)}
        size="lg"
        footer={
          <div className="flex w-full justify-end gap-2">
            <Button variant="secondary" onClick={() => setOpen(false)}>Cancel</Button>
            <Button variant="primary" loading={saving} onClick={() => void save()}>Save</Button>
          </div>
        }
      >
        <div className="grid grid-cols-1 gap-3 pb-2 sm:grid-cols-2">
          <Field def={{ name: 'code', label: 'Document Code', type: 'text', required: true, disabled: !!editing, placeholder: 'e.g. AADHAAR' }} value={form.code} onChange={(v) => set('code', String(v).toUpperCase())} />
          <Field def={{ name: 'name', label: 'Document Name', type: 'text', required: true, placeholder: 'e.g. Aadhaar Card' }} value={form.name} onChange={(v) => set('name', String(v))} />
          <Field
            def={{ name: 'category', label: 'Category', type: 'select', required: true, options: DOCUMENT_CATEGORIES.map((c) => ({ value: c, label: c.charAt(0) + c.slice(1).toLowerCase() })) }}
            value={form.category}
            onChange={(v) => set('category', String(v))}
          />
          <Field
            def={{ name: 'applicableDepartment', label: 'Applicable Department', type: 'select', helpText: 'Leave blank for all', options: withCurrent(deptOptions, form.applicableDepartment) }}
            value={form.applicableDepartment}
            onChange={(v) => set('applicableDepartment', String(v ?? ''))}
          />
          <Field
            def={{ name: 'applicableDesignation', label: 'Applicable Designation', type: 'select', helpText: 'Leave blank for all', options: withCurrent(desigOptions, form.applicableDesignation) }}
            value={form.applicableDesignation}
            onChange={(v) => set('applicableDesignation', String(v ?? ''))}
          />
          <Field
            def={{ name: 'applicableEmploymentType', label: 'Applicable Employment Type', type: 'select', options: withCurrent(EMPLOYMENT_TYPES, form.applicableEmploymentType) }}
            value={form.applicableEmploymentType}
            onChange={(v) => set('applicableEmploymentType', String(v ?? ''))}
          />
          <Field def={{ name: 'allowedFileTypes', label: 'Allowed File Types', type: 'text', placeholder: 'pdf,jpg,png' }} value={form.allowedFileTypes} onChange={(v) => set('allowedFileTypes', String(v))} />
          <Field def={{ name: 'maxFileSizeMb', label: 'Maximum File Size (MB)', type: 'number', min: 1, max: 25 }} value={form.maxFileSizeMb} onChange={(v) => set('maxFileSizeMb', Number(v))} />
          <Field def={{ name: 'mandatoryFlag', label: 'Mandatory', type: 'checkbox', helpText: 'The employee must provide it' }} value={form.mandatoryFlag} onChange={(v) => set('mandatoryFlag', Boolean(v))} />
          <Field def={{ name: 'multipleFiles', label: 'Multiple files allowed', type: 'checkbox' }} value={form.maxFileCount > 1} onChange={(v) => set('maxFileCount', v ? Math.max(form.maxFileCount, 5) : 1)} />
          <Field def={{ name: 'expiryRequired', label: 'Expiry date required', type: 'checkbox', helpText: 'e.g. passport, driving licence' }} value={form.expiryRequired} onChange={(v) => set('expiryRequired', Boolean(v))} />
          <Field def={{ name: 'isActive', label: 'Active', type: 'checkbox' }} value={form.isActive} onChange={(v) => set('isActive', Boolean(v))} />

          <div className="sm:col-span-2 mt-1 border-t pt-3" style={{ borderColor: 'var(--border-main)' }}>
            <p className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>Verification (approval)</p>
            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>When on, an uploaded file waits for the chosen role to verify it. When off, it is accepted as soon as it is uploaded.</p>
          </div>
          <Field def={{ name: 'verificationRequired', label: 'Verification required', type: 'checkbox' }} value={form.verificationRequired} onChange={(v) => set('verificationRequired', Boolean(v))} />
          {form.verificationRequired && (
            <Field
              def={{ name: 'verifierRole', label: 'Verified by (role)', type: 'select', options: withCurrent(roleOptions, form.verifierRole) }}
              value={form.verifierRole}
              onChange={(v) => set('verifierRole', String(v ?? ''))}
            />
          )}

          <div className="sm:col-span-2 mt-1 border-t pt-3" style={{ borderColor: 'var(--border-main)' }}>
            <p className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>Where it lives in the Documents module</p>
          </div>
          <Field
            def={{ name: 'businessCategory', label: 'Repository bucket', type: 'select', options: DOCUMENT_BUSINESS_CATEGORIES.map((c) => ({ value: c, label: BUSINESS_CATEGORY_LABELS[c] })) }}
            value={form.businessCategory}
            onChange={(v) => set('businessCategory', String(v))}
          />
          <Field
            def={{ name: 'uploadMode', label: 'Who uploads', type: 'select', options: DOCUMENT_UPLOAD_MODES.map((m) => ({ value: m, label: m === 'HR_ONLY' ? 'HR only' : 'Employee + HR verify' })) }}
            value={form.uploadMode}
            onChange={(v) => set('uploadMode', String(v))}
          />
          <Field
            def={{ name: 'appliesToEntity', label: 'Applies to', type: 'select', options: OWNER_ENTITY_TYPES.map((c) => ({ value: c, label: c })) }}
            value={form.appliesToEntity}
            onChange={(v) => set('appliesToEntity', String(v))}
          />
          <Field
            def={{ name: 'documentClass', label: 'Confidentiality class', type: 'select', options: DOCUMENT_CLASSES.map((c) => ({ value: c, label: c })) }}
            value={form.documentClass}
            onChange={(v) => set('documentClass', String(v))}
          />
        </div>
      </OverlayModal>
    </div>
  );
}
