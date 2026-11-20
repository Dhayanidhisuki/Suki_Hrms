/**
 * Manpower Requisition (BRD §2/§3) — a department raises a hiring request with
 * a unique MRF number; it is approved through the Recruitment Approval Matrix
 * and then converted to a Job Opening.
 *
 * Draft / Rejected → edit, submit, cancel
 * Pending Approval → follow the approval trail, cancel
 * Approved         → create the Job Opening
 */

'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { usePersistedState } from '@/hooks/usePersistedState';
import { usePageSize } from '@/hooks/usePageSize';
import { useEmployeeTypes } from '@/components/recruitment/useEmployeeTypes';
import { useRecruitmentAccess } from '@/components/recruitment/useRecruitmentAccess';
import {
  Button,
  ConfirmDialog,
  DataTable,
  FormModal,
  OverlayModal,
  PageHeader,
  StatusBadge,
  StatusFilterTabs,
  statusTone,
  useToast,
  type Column,
  type FieldDef,
  type FieldOption,
  type FieldValue,
} from '@/components/ui';
import { useStatusTabs } from '@/hooks/useStatusTabs';
import { formatDate } from '@/lib/format-date';
import { useDepartmentDesignations } from '@/components/recruitment/useDepartmentDesignations';

interface Requisition {
  id: number;
  requisitionNo: string;
  title: string;
  departmentId: number;
  designationId: number;
  vacancies: number;
  employmentType: string | null;
  locationId: number | null;
  recruitmentType: string;
  requiredByDate: string | null;
  justification: string | null;
  minExperienceYears: number | null;
  maxExperienceYears: number | null;
  minSalary: number | null;
  maxSalary: number | null;
  status: string;
  rejectionReason: string | null;
  department: { name: string };
  designation: { name: string };
  location: { name: string } | null;
  jobOpenings: { id: number; jobCode: string | null; title: string }[];
  approvalStep: { level: number; of: number; dueAt: string | null; approver: string; general: boolean } | null;
}

interface Step {
  id: number;
  level: number;
  approverType: string;
  approverName: string | null;
  mandatory: boolean;
  general?: boolean;
  status: string;
  decidedAt: string | null;
  remarks: string | null;
}

interface Preview {
  fallback: boolean;
  levels: { level: number; mandatory: boolean; approver: string; general: boolean; people: string[] }[];
}

const STATUSES = ['Draft', 'Pending Approval', 'Approved', 'Rejected', 'Opened', 'Cancelled'];
const TONES = { Draft: 'neutral', 'Pending Approval': 'warning', Approved: 'success', Rejected: 'danger', Opened: 'success', Cancelled: 'neutral' } as const;
const getStatus = (r: Requisition) => r.status;

const REC_TYPES = [{ label: 'New position', value: 'New' }, { label: 'Replacement', value: 'Replacement' }];

const dateOnly = (v: string | null) => (v ? v.slice(0, 10) : '');

export default function RequisitionsPage() {
  const toast = useToast();
  const [records, setRecords] = useState<Requisition[]>([]);
  const tabs = useStatusTabs(records, getStatus, { statuses: STATUSES, tones: TONES, includeUnknown: false, hideCounts: true });
  const status = STATUSES.find((s) => s.toLowerCase() === tabs.value) ?? '';
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = usePersistedState('search', '');
  const [page, setPage] = useState(1);
  const pager = usePageSize(20);
  const [pagination, setPagination] = useState({ page: 1, limit: pager.limit, total: 0, totalPages: 0 });

  const [departments, setDepartments] = useState<FieldOption[]>([]);
  // Designations follow the chosen department (see /api/recruitment/designation-options).
  const [formDept, setFormDept] = useState<string | number | ''>('');
  const desig = useDepartmentDesignations(formDept);
  const [sites, setSites] = useState<FieldOption[]>([]);
  const employeeTypes = useEmployeeTypes();

  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [initialValues, setInitialValues] = useState<Record<string, FieldValue | undefined>>({});
  const [cancelRow, setCancelRow] = useState<Requisition | null>(null);
  const [submitRow, setSubmitRow] = useState<Requisition | null>(null);
  const { can } = useRecruitmentAccess();
  const [trailRow, setTrailRow] = useState<Requisition | null>(null);
  const [trail, setTrail] = useState<Step[]>([]);
  const [preview, setPreview] = useState<Preview | null>(null);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ page: String(page), limit: String(pager.limit), ...(search ? { search } : {}), ...(status ? { status } : {}) });
      const res = await fetch(`/api/recruitment/requisitions?${params}`);
      if (!res.ok) throw new Error('Failed to fetch requisitions');
      const json = await res.json();
      setRecords(json.data);
      setPagination(json.pagination);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed to fetch');
    } finally {
      setLoading(false);
    }
  }, [page, pager.limit, search, status, toast]);

  useEffect(() => { void fetchData(); }, [fetchData]);

  useEffect(() => {
    const opts = (j: unknown): FieldOption[] =>
      (Array.isArray(j) ? j : (j as { data?: unknown[] } | null)?.data ?? []).map((r) => {
        const row = r as { id: number; name: string };
        return { value: row.id, label: row.name };
      });
    Promise.all([
      fetch('/api/org-options?table=Department').then((r) => (r.ok ? r.json() : [])),
      fetch('/api/masters/sites?limit=500').then((r) => (r.ok ? r.json() : [])),
    ]).then(([d, s]) => { setDepartments(opts(d)); setSites(opts(s)); });
  }, []);

  const fields = useMemo<FieldDef[]>(() => [
    { name: 'title', label: 'Position Title', type: 'text', required: true, span: 'full', placeholder: 'e.g. Senior Software Developer', maxLength: 200 },
    { name: 'departmentId', label: 'Department', type: 'select', required: true, options: departments },
    { name: 'designationId', label: 'Designation', type: 'select', required: true, options: desig.options, typeToSearch: true },
    ...(desig.narrowed || desig.showAll
      ? [{ name: 'showAllDesignations', label: `Show all designations (not only this department's)`, type: 'checkbox' as const }]
      : []),
    { name: 'vacancies', label: 'Number of Vacancies', type: 'number', required: true, min: 1, defaultValue: 1 },
    { name: 'recruitmentType', label: 'Recruitment Type', type: 'select', required: true, options: REC_TYPES, defaultValue: 'New' },
    { name: 'employmentType', label: 'Employee Type', type: 'select', options: employeeTypes },
    { name: 'locationId', label: 'Plant / Location', type: 'select', options: sites },
    { name: 'requiredByDate', label: 'Required By', type: 'date' },
    { name: 'minExperienceYears', label: 'Min Experience (years)', type: 'number', min: 0 },
    { name: 'maxExperienceYears', label: 'Max Experience (years)', type: 'number', min: 0 },
    { name: 'minSalary', label: 'Budgeted Salary — Min', type: 'number', min: 0, helpText: 'Used to pick the approval levels from the Approval Matrix' },
    { name: 'maxSalary', label: 'Budgeted Salary — Max', type: 'number', min: 0 },
    { name: 'justification', label: 'Justification', type: 'textarea', span: 'full', helpText: 'Why is this position needed?' },
  ], [departments, desig.options, desig.narrowed, desig.showAll, sites, employeeTypes]);

  const onFieldChange = (name: string, value: string | number | boolean) => {
    if (name === 'departmentId') {
      setFormDept(value as string | number);
      return { designationId: '', showAllDesignations: false };
    }
    if (name === 'showAllDesignations') desig.setShowAll(Boolean(value));
  };

  const openAdd = () => {
    setEditingId(null);
    setFormDept('');
    setInitialValues({ vacancies: 1, recruitmentType: 'New' });
    setFormOpen(true);
  };

  const openEdit = (r: Requisition) => {
    setEditingId(r.id);
    setFormDept(r.departmentId);
    setInitialValues({
      title: r.title,
      departmentId: r.departmentId,
      designationId: r.designationId,
      vacancies: r.vacancies,
      recruitmentType: r.recruitmentType,
      employmentType: r.employmentType ?? '',
      locationId: r.locationId ?? '',
      requiredByDate: dateOnly(r.requiredByDate),
      minExperienceYears: r.minExperienceYears ?? '',
      maxExperienceYears: r.maxExperienceYears ?? '',
      minSalary: r.minSalary ?? '',
      maxSalary: r.maxSalary ?? '',
      justification: r.justification ?? '',
    });
    setFormOpen(true);
  };

  const save = async (values: Record<string, string | number | boolean>) => {
    const payload: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(values)) {
      if (k === 'showAllDesignations') continue; // UI-only switch
      payload[k] = v === '' ? null : v;
    }
    const res = await fetch(editingId ? `/api/recruitment/requisitions/${editingId}` : '/api/recruitment/requisitions', {
      method: editingId ? 'PUT' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      const detail = json?.details?.fieldErrors
        ? Object.entries(json.details.fieldErrors as Record<string, string[]>).map(([f, m]) => `${f}: ${m.join(', ')}`).join('; ')
        : '';
      throw new Error([json.error ?? 'Save failed', detail].filter(Boolean).join(' — '));
    }
    toast.success(editingId ? 'Requisition updated.' : `Requisition ${json.requisitionNo} saved as a draft — submit it for approval.`);
    void fetchData();
  };

  const submit = async (r: Requisition) => {
    const res = await fetch(`/api/recruitment/requisitions/${r.id}/submit`, { method: 'POST' });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) { toast.error(json.error ?? 'Submit failed'); return; }
    const who = json.awaiting?.label ? ` Waiting for ${json.awaiting.label}.` : '';
    toast.success(
      json.approved
        ? `${r.requisitionNo} approved. No approval needed, so the job opening can be created now.`
        : json.usedFallback
        ? `Submitted. No Approval Matrix rule matched, so it needs one general approval.${who}`
        : `Submitted for approval (${json.steps} level${json.steps === 1 ? '' : 's'}).${who}`,
    );
    void fetchData();
  };

  const askSubmit = async (r: Requisition) => {
    setPreview(null);
    setSubmitRow(r);
    try {
      const res = await fetch(`/api/recruitment/requisitions/${r.id}/approval-preview`);
      if (res.ok) setPreview(await res.json());
    } catch { /* the confirmation still works without the preview */ }
  };

  const cancel = async (r: Requisition) => {
    const res = await fetch(`/api/recruitment/requisitions/${r.id}`, { method: 'DELETE' });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) { toast.error(json.error ?? 'Cancel failed'); return; }
    toast.success('Requisition cancelled.');
    void fetchData();
  };

  const createOpening = async (r: Requisition) => {
    const res = await fetch('/api/recruitment/job-postings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ requisitionId: r.id }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) { toast.error(json.error ?? 'Could not create the job opening'); return; }
    toast.success(`Job opening ${json.jobCode} created.`);
    void fetchData();
  };

  const showTrail = async (r: Requisition) => {
    setTrailRow(r);
    setTrail([]);
    const res = await fetch(`/api/recruitment/requisitions/${r.id}`);
    if (res.ok) setTrail((await res.json()).approvals ?? []);
  };

  const columns: Column<Requisition>[] = [
    { key: 'requisitionNo', label: 'Requisition No.', className: 'font-medium' },
    { key: 'title', label: 'Position' },
    { key: 'department', label: 'Department', render: (r) => r.department.name },
    { key: 'designation', label: 'Designation', render: (r) => r.designation.name },
    { key: 'vacancies', label: 'Vacancies' },
    { key: 'requiredByDate', label: 'Required By', render: (r) => (r.requiredByDate ? formatDate(r.requiredByDate) : '—') },
    {
      key: 'status', label: 'Status',
      render: (r) => (
        <div className="space-y-0.5">
          <StatusBadge tone={statusTone(r.status)} dot>{r.status}</StatusBadge>
          {r.status === 'Pending Approval' && r.approvalStep && (
            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
              Level {r.approvalStep.level} of {r.approvalStep.of} · with {r.approvalStep.approver}
            </p>
          )}
          {r.status === 'Rejected' && r.rejectionReason && (
            <p className="max-w-[220px] text-xs" style={{ color: 'var(--color-danger-text)' }}>{r.rejectionReason}</p>
          )}
          {r.jobOpenings[0]?.jobCode && <p className="text-xs" style={{ color: 'var(--text-muted)' }}>{r.jobOpenings[0].jobCode}</p>}
        </div>
      ),
    },
  ];

  const editable = (r: Requisition) => r.status === 'Draft' || r.status === 'Rejected';

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Recruitment"
        title="Hiring Requests"
        description="Raise a hiring request. It is approved through the Recruitment Approval Matrix, then HR creates the job opening."
        actions={<Button type="button" variant="primary" onClick={openAdd}>+ New Requisition</Button>}
      />
      <StatusFilterTabs tabs={{ ...tabs, setValue: (v) => { tabs.setValue(v); setPage(1); } }} className="mb-0" />
      <DataTable
        variant="card"
        columns={columns}
        data={records}
        pagination={pagination}
        loading={loading}
        searchValue={search}
        onSearchChange={(v) => { setSearch(v); setPage(1); }}
        onPageChange={setPage}
        pageSize={pager.pageSize}
        onPageSizeChange={(n) => { pager.setPageSize(n); setPage(1); }}
        onEdit={(r) => (editable(r) ? openEdit(r) : void showTrail(r))}
        renderRowActions={(r) => (
          <div className="flex items-center gap-2">
            {editable(r) && <button type="button" className="text-xs font-medium hover:underline" style={{ color: 'var(--primary)' }} onClick={() => void askSubmit(r)}>Submit</button>}
            {r.status !== 'Draft' && <button type="button" className="text-xs font-medium hover:underline" style={{ color: 'var(--primary)' }} onClick={() => void showTrail(r)}>Trail</button>}
            {r.status === 'Approved' && r.jobOpenings.length === 0 && (
              <button type="button" className="text-xs font-medium hover:underline" style={{ color: 'var(--primary)' }} onClick={() => void createOpening(r)}>Create Job Opening</button>
            )}
            {r.status !== 'Cancelled' && r.status !== 'Opened' && (
              <button type="button" className="text-xs font-medium hover:underline" style={{ color: 'var(--color-danger-text)' }} onClick={() => setCancelRow(r)}>Cancel</button>
            )}
          </div>
        )}
        emptyMessage={status ? `No ${status.toLowerCase()} requisitions.` : 'No requisitions yet — raise one with “New Requisition”.'}
      />

      <FormModal
        title={editingId ? 'Edit Hiring Request' : 'New Hiring Request'}
        fields={fields}
        initialValues={initialValues}
        onFieldChange={onFieldChange}
        isOpen={formOpen}
        onClose={() => setFormOpen(false)}
        onSubmit={save}
        submitLabel={editingId ? 'Update' : 'Save Draft'}
        layout="two-column"
        size="lg"
      />

      <ConfirmDialog
        title={can.skipApprovals ? 'Approve hiring request' : 'Submit for approval'}
        message={can.skipApprovals ? `Approve ${submitRow?.requisitionNo ?? ''} now? No approval is needed for Admin.` : (
          <span className="block space-y-2">
            <span className="block">Submit {submitRow?.requisitionNo ?? ''} for approval? You will not be able to edit it while it is pending.</span>
            {preview && (
              <span className="block rounded-lg border p-3 text-left text-xs" style={{ borderColor: 'var(--border-main)' }}>
                <span className="mb-1 block font-medium" style={{ color: 'var(--text-primary)' }}>It will go to</span>
                <span className="block space-y-0.5" style={{ color: 'var(--text-muted)' }}>
                  {preview.levels.map((l) => (
                    <span key={l.level} className="block">
                      Level {l.level}{l.mandatory ? '' : ' (optional)'}: {l.approver}
                      {l.general && l.people.length > 0 ? ` — ${l.people.join(', ')}` : ''}
                    </span>
                  ))}
                </span>
                {preview.fallback && (
                  <span className="mt-1.5 block" style={{ color: 'var(--color-warning)' }}>
                    No Recruitment rule in the Approval Matrix matches this requisition, so any of these people can decide it.
                    Add a rule under Masters → Recruitment Approval to name the approver.
                  </span>
                )}
                {preview.levels.some((l) => l.general && l.people.length === 0) && (
                  <span className="mt-1.5 block" style={{ color: 'var(--color-danger-text)' }}>
                    Nobody is currently able to approve this — add a Recruitment rule to the Approval Matrix first.
                  </span>
                )}
              </span>
            )}
          </span>
        )}
        confirmLabel={can.skipApprovals ? 'Approve' : 'Submit'}
        isOpen={submitRow !== null}
        onConfirm={async () => { if (submitRow) await submit(submitRow); setSubmitRow(null); setPreview(null); }}
        onClose={() => { setSubmitRow(null); setPreview(null); }}
      />
      <ConfirmDialog
        title="Cancel requisition"
        message={`Cancel ${cancelRow?.requisitionNo ?? ''}? Any open approval steps are closed.`}
        confirmLabel="Cancel requisition"
        isOpen={cancelRow !== null}
        onConfirm={async () => { if (cancelRow) await cancel(cancelRow); setCancelRow(null); }}
        onClose={() => setCancelRow(null)}
      />

      {trailRow && (
        <OverlayModal
          open
          title={`Approval trail — ${trailRow.requisitionNo}`}
          onClose={() => setTrailRow(null)}
          size="md"
          footer={<div className="flex w-full justify-end"><Button type="button" onClick={() => setTrailRow(null)}>Close</Button></div>}
        >
          <div className="space-y-2 pb-2 text-sm" style={{ color: 'var(--text-primary)' }}>
            {trailRow.justification && <p style={{ color: 'var(--text-muted)' }}>{trailRow.justification}</p>}
            {trail.length === 0 ? (
              <p style={{ color: 'var(--text-muted)' }}>No approval steps recorded.</p>
            ) : (
              <ul className="space-y-2">
                {trail.map((s) => (
                  <li key={s.id} className="flex items-start justify-between gap-3 rounded-lg border p-3" style={{ borderColor: 'var(--border-main)' }}>
                    <div>
                      <p className="font-medium">Level {s.level}{s.mandatory ? '' : ' (optional)'}</p>
                      <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                        {s.approverName ?? (s.approverType === 'Employee' ? 'Specific approver' : `${s.approverType} approval`)}
                        {s.general ? ' · no matrix rule matched' : ''}
                        {s.decidedAt ? ` · ${formatDate(s.decidedAt)}` : ''}
                      </p>
                      {s.remarks && <p className="mt-1 text-xs">{s.remarks}</p>}
                    </div>
                    <StatusBadge tone={statusTone(s.status)} dot>{s.status}</StatusBadge>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </OverlayModal>
      )}
    </div>
  );
}
