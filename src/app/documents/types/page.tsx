'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Eye, EyeOff } from 'lucide-react';
import { Alert, Button, ConfirmDialog, DataTable, Field, OverlayModal, PageHeader, StatusBadge, StatusFilterTabs, type Column } from '@/components/ui';
import { useStatusTabs } from '@/hooks/useStatusTabs';
import { useTableFilters, type FilterDef } from '@/hooks/useTableFilters';
import { DOCUMENT_CATEGORIES } from '@/lib/platform/document/rules';
import { describeCompanyUploadPolicy } from '@/lib/platform/document/categories';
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

const titleCase = (v: string) => v.charAt(0) + v.slice(1).toLowerCase();
const yesNoText = (v: boolean | null | undefined) => (v ? 'Yes' : 'No');

// One filter per column the table shows, plus who the document belongs to (employee, candidate, …).
const TYPE_FILTERS: FilterDef<DocType>[] = [
  { key: 'category', label: 'Categories', get: (r) => r.category, format: titleCase },
  { key: 'department', label: 'Departments', get: (r) => r.applicableDepartment || 'All' },
  { key: 'designation', label: 'Designations', get: (r) => r.applicableDesignation || 'All' },
  { key: 'mandatory', label: 'Mandatory', get: (r) => yesNoText(r.mandatoryFlag) },
  { key: 'verification', label: 'Verification', get: (r) => yesNoText(r.verificationRequired) },
  { key: 'owner', label: 'Belongs to', get: (r) => r.appliesToEntity, format: titleCase },
];

/** Document codes are numbered automatically in this series, shared with Masters > Joining Documents. */
const CODE_PREFIX = 'DOC';

const emptyForm = {
  code: '',
  name: '',
  category: 'IDENTITY',
  businessCategory: 'EMPLOYEE',
  uploadMode: 'EMPLOYEE_WITH_HR_VERIFICATION',
  appliesToEntity: 'EMPLOYEE',
  documentClass: 'INTERNAL',
  verificationRequired: true,
  verifierRole: '',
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

  useEffect(() => {
    const names = (rows: { name?: string; designationName?: string }[], key: 'name' | 'designationName') =>
      [...new Set(rows.map((r) => String(r[key] ?? '').trim()).filter(Boolean))].sort().map((v) => ({ label: v, value: v }));
    void Promise.all([
      fetch('/api/masters/departments?limit=500').then((r) => (r.ok ? r.json() : null)).catch(() => null),
      fetch('/api/masters/designations?limit=500').then((r) => (r.ok ? r.json() : null)).catch(() => null),
    ]).then(([d, g]) => {
      setDeptOptions(names(d?.data ?? [], 'name'));
      setDesigOptions(names(g?.data ?? [], 'name'));
    });
  }, []);

  const tabs = useStatusTabs(rows, getTypeStatus, { statuses: TYPE_STATUSES, tones: TYPE_TONES });
  // A filter that could only ever offer one value ("All departments" when no type is limited to a department)
  // filters nothing, so it is left out until the data gives it a second value.
  const usefulFilters = TYPE_FILTERS.filter((d) => new Set(rows.map((r) => String(('get' in d ? d.get(r) : '') ?? ''))).size > 1);
  const f = useTableFilters(tabs.filtered, usefulFilters);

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

  async function openCreate() {
    setEditing(null);
    setForm({ ...emptyForm, code: nextCode([]) });
    setOpen(true);
    // The DOC series is shared with Masters > Joining Documents, so count its codes too —
    // otherwise a later import from there could meet a code already taken here.
    const masters = await fetch('/api/masters/document-types?limit=500')
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null);
    const masterCodes = ((masters?.data ?? []) as { documentCode?: string }[]).map((m) => String(m.documentCode ?? ''));
    setForm((f) => ({ ...f, code: nextCode(masterCodes) }));
  }

  /** Next code in the DOC series: highest DOCnnn here or in Joining Documents, plus one (DOC016, DOC017…). */
  function nextCode(extra: string[]): string {
    let max = 0;
    for (const c of [...rows.map((r) => r.code), ...extra]) {
      const m = /^DOC(\d+)$/i.exec(c.trim());
      if (m) max = Math.max(max, Number(m[1]));
    }
    return CODE_PREFIX + String(max + 1).padStart(3, '0');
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
      verifierRole: row.verifierRole ?? '',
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
        // Who verifies follows Masters > Approval Chain; the role here is only the fallback notification.
        verifierRole: form.verificationRequired ? form.verifierRole || 'hr-admin' : null,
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
  const [toggling, setToggling] = useState<number | null>(null);
  /** Eye icon: switch a type on or off without opening the form. */
  async function toggleActive(row: DocType) {
    setToggling(row.id);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/platform/document/types/${row.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isActive: !row.isActive }),
      });
      if (!res.ok) throw new Error(await readApiError(res));
      setNotice(`${row.name} is now ${row.isActive ? 'inactive' : 'active'}.`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not change the status');
    } finally {
      setToggling(null);
    }
  }

  const [deleting, setDeleting] = useState<DocType | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  async function confirmDelete() {
    if (!deleting) return;
    setDeleteBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/platform/document/types/${deleting.id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error(await readApiError(res));
      const j = await res.json();
      setNotice(
        j.deleted
          ? `${deleting.name} was deleted.`
          : `${deleting.name} is in use${j.documentCount ? ` by ${j.documentCount} filed document(s)` : ''}, so it was made inactive instead. Those documents are kept.`,
      );
      setDeleting(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete failed');
    } finally {
      setDeleteBusy(false);
    }
  }
  // ── Bulk actions on the ticked rows ──
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  // Only rows still in the filtered list count — a filter change never leaves hidden rows ticked.
  const selectedRows = f.filtered.filter((r) => selected.has(r.id));

  function toggleRow(row: DocType) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(row.id)) next.delete(row.id);
      else next.add(row.id);
      return next;
    });
  }
  /** Select all = every row matching the current filters and status tab, not just the page on screen. */
  function toggleAll(checked: boolean) {
    setSelected(checked ? new Set(f.filtered.map((r) => r.id)) : new Set());
  }

  async function bulkSetActive(active: boolean) {
    const targets = selectedRows.filter((r) => r.isActive !== active);
    if (targets.length === 0) {
      setNotice(`The selected types are already ${active ? 'active' : 'inactive'}.`);
      return;
    }
    setBulkBusy(true);
    setError(null);
    setNotice(null);
    let done = 0;
    let failed = 0;
    for (const row of targets) {
      const res = await fetch(`/api/platform/document/types/${row.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isActive: active }),
      }).catch(() => null);
      if (res?.ok) done += 1;
      else failed += 1;
    }
    setNotice(`${done} type(s) made ${active ? 'active' : 'inactive'}${failed ? `, ${failed} could not be changed` : ''}.`);
    setSelected(new Set());
    setBulkBusy(false);
    await load();
  }

  async function bulkDelete() {
    setBulkBusy(true);
    setError(null);
    setNotice(null);
    let deleted = 0;
    let kept = 0;
    let failed = 0;
    const holding: string[] = [];
    for (const row of selectedRows) {
      const res = await fetch(`/api/platform/document/types/${row.id}`, { method: 'DELETE' }).catch(() => null);
      if (!res?.ok) {
        failed += 1;
        continue;
      }
      const j = await res.json().catch(() => ({}));
      if (j.deleted) deleted += 1;
      else {
        kept += 1;
        holding.push(`${row.name} (${j.documentCount ?? 0} document${j.documentCount === 1 ? '' : 's'})`);
      }
    }
    setNotice(
      `${deleted} type(s) deleted` +
        (kept ? `. ${kept} could not be removed because documents are filed under them, so they were made inactive instead: ${holding.join(', ')}` : '') +
        (failed ? `, ${failed} could not be deleted` : '') +
        '.',
    );
    setSelected(new Set());
    setBulkBusy(false);
    await load();
  }

  async function importJoining() {
    setImporting(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch('/api/platform/document/types/import-joining', { method: 'POST' });
      if (!res.ok) throw new Error(await readApiError(res));
      const j = await res.json();
      const parts: string[] = [];
      if (j.addedCount > 0) parts.push('Added ' + j.addedCount + ' type(s) from Joining Documents: ' + j.added.join(', '));
      if (j.updatedCount > 0) parts.push('updated ' + j.updatedCount + ' to match Masters: ' + j.updated.join(', '));
      setNotice(parts.length ? parts.join('; ') + '.' : 'Already in step with Masters > Joining Documents.');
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
            <Button variant="primary" onClick={() => void openCreate()}>Add type</Button>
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
      {selectedRows.length > 0 && (
        <div
          className="flex flex-wrap items-center gap-2 rounded-xl border px-4 py-2.5"
          style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}
          role="toolbar"
          aria-label="Actions for the selected document types"
        >
          <span className="mr-2 text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
            {selectedRows.length} selected
          </span>
          <Button size="sm" variant="secondary" disabled={bulkBusy} onClick={() => void bulkSetActive(true)}>Activate</Button>
          <Button size="sm" variant="secondary" disabled={bulkBusy} onClick={() => void bulkSetActive(false)}>Deactivate</Button>
          <Button size="sm" variant="danger" disabled={bulkBusy} onClick={() => setBulkDeleteOpen(true)}>Delete</Button>
          <Button size="sm" variant="ghost" disabled={bulkBusy} onClick={() => setSelected(new Set())}>Clear</Button>
          {bulkBusy && <span className="text-xs" style={{ color: 'var(--text-muted)' }}>Working…</span>}
        </div>
      )}
      <DataTable
        selectedKeys={selected}
        onToggleRow={toggleRow}
        onToggleAll={toggleAll}
        variant="card"
        columns={columns}
        data={f.filtered}
        filters={f.controls}
        loading={loading}
        emptyMessage={tabs.value ? 'No ' + tabs.value + ' document types.' : 'No document types. Seed types or add one.'}
        onEdit={openEdit}
        onDelete={(r) => setDeleting(r)}
        renderRowActions={(r) => (
          <button
            type="button"
            onClick={() => void toggleActive(r)}
            disabled={toggling === r.id}
            title={r.isActive ? 'Deactivate' : 'Activate'}
            aria-label={r.isActive ? 'Deactivate' : 'Activate'}
            className="inline-flex h-6 w-6 items-center justify-center rounded-lg transition-colors hover:bg-[var(--bg-hover)] disabled:opacity-40"
            style={{ color: r.isActive ? 'var(--color-success)' : 'var(--text-muted)' }}
          >
            {r.isActive ? <Eye size={15} aria-hidden="true" /> : <EyeOff size={15} aria-hidden="true" />}
          </button>
        )}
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
          <Field
            def={{ name: 'code', label: 'Document Code', type: 'text', required: true, disabled: true, helpText: editing ? 'Codes cannot be changed' : 'Assigned automatically in sequence (e.g. DOC016)' }}
            value={form.code}
            onChange={() => undefined}
          />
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

          <Field
            def={{
              name: 'verificationRequired',
              label: 'Verification required',
              type: 'checkbox',
              helpText: 'When on, an uploaded file is verified by the approvers set on Masters > Approval Chain > Document Verification.',
            }}
            value={form.verificationRequired}
            onChange={(v) => set('verificationRequired', Boolean(v))}
          />
          {form.verificationRequired && (
            <div className="self-end pb-1 text-xs">
              <Link href="/masters/approval-chain" className="font-medium underline" style={{ color: 'var(--primary)' }}>
                Open Approval Chain to choose the approvers
              </Link>
            </div>
          )}
        </div>
      </OverlayModal>

      <ConfirmDialog
        isOpen={bulkDeleteOpen}
        title={`Delete ${selectedRows.length} document type(s)`}
        // Plain text: the dialog puts its message inside a paragraph, where a list or block is invalid HTML.
        message={
          `${selectedRows.slice(0, 8).map((r) => `${r.name} (${r.code})`).join(', ')}${selectedRows.length > 8 ? ` and ${selectedRows.length - 8} more` : ''}. ` +
          'Types nothing uses are deleted for good. A type that already has documents filed under it cannot be removed, so it is made inactive instead and its documents are kept.'
        }
        confirmLabel="Delete"
        onConfirm={() => void bulkDelete()}
        onClose={() => setBulkDeleteOpen(false)}
      />
      <ConfirmDialog
        isOpen={deleting !== null}
        title="Delete document type"
        message={
          deleting
            ? `Delete "${deleting.name}" (${deleting.code})? If documents are already filed under it, it is made inactive instead so they are kept.`
            : ''
        }
        confirmLabel={deleteBusy ? 'Deleting…' : 'Delete'}
        onConfirm={() => void confirmDelete()}
        onClose={() => (deleteBusy ? undefined : setDeleting(null))}
      />
    </div>
  );
}
