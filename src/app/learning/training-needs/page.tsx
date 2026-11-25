'use client';

import { useState, useEffect } from 'react';
import { usePersistedState } from '@/hooks/usePersistedState';
import { usePageSize } from '@/hooks/usePageSize';
import { saveError, Alert, Button, DataTable, FormModal, ConfirmDialog, KPICard, KPIGrid, PageHeader, StatusBadge, StatusPillTabs } from '@/components/ui';
import type { BadgeTone, Column, FieldDef } from '@/components/ui';
import SearchableSelect from '@/components/ui/SearchableSelect';
import { useStatusTabs } from '@/hooks/useStatusTabs';
import ResetFiltersButton from '@/components/ui/ResetFiltersButton';
import { useEmployeeDirectory } from '@/hooks/useEmployeeDirectory';
import { empId } from '@/lib/employeeId';
import { useWaitingManagers, WaitingManagerNote } from '@/components/approvals/WaitingManager';

interface TrainingNeed {
  id: number;
  employeeId: number;
  competencyId: number | null;
  trainingProgramId: number | null;
  source: string;
  reason: string | null;
  priority: string;
  status: string;
  tnaReference: string | null;
  tnaYear: number | null;
  category: string | null;
  skillId: number | null;
  currentLevelId: number | null;
  requiredLevelId: number | null;
  gapLevel: string | null;
  businessImpact: string | null;
  isMandatory: boolean;
  proposedMethod: string | null;
  proposedTrainer: string | null;
  targetDate: string | null;
  estimatedCost: number | string | null;
  managerRemarks: string | null;
  createdAt: string;
}

interface ApiResponse {
  data: TrainingNeed[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
}

const STATUS_TONE: Record<string, BadgeTone> = {
  APPROVED: 'success',
  RESOLVED: 'success',
  REJECTED: 'danger',
  RETURNED: 'warning',
};

// TNA lifecycle. The list is server-paged, so the pills carry no counts and
// the selected status goes to the API as `status`.
const NEED_STATUSES = ['DRAFT', 'SUBMITTED', 'PENDING', 'RETURNED', 'APPROVED', 'REJECTED', 'PLANNED', 'RESOLVED'];
const getNeedStatus = (n: TrainingNeed) => n.status;
// The API accepts `source`, `priority`, `tnaYear` and `programId`; all go server-side.
const PRIORITY_OPTIONS = [{ value: 'LOW', label: 'Low' }, { value: 'MEDIUM', label: 'Medium' }, { value: 'HIGH', label: 'High' }];

const fields: FieldDef[] = [
  { name: 'employeeId', label: 'Employee ID', type: 'number', required: true, placeholder: 'e.g. 101' },
  { name: 'competencyId', label: 'Competency ID', type: 'number', placeholder: 'Optional' },
  { name: 'trainingProgramId', label: 'Training Program ID', type: 'number', placeholder: 'Optional' },
  // §8: source options mirror TNA_SOURCES in @/lib/validations/learning.
  { name: 'source', label: 'Source', type: 'select', options: [
    { value: 'SKILL_GAP', label: 'Skill Gap' },
    { value: 'COMPETENCY_GAP', label: 'Competency Gap' },
    { value: 'PERFORMANCE', label: 'Performance' },
    { value: 'MANAGER_RECOMMENDATION', label: 'Manager Recommendation' },
    { value: 'EMPLOYEE_REQUEST', label: 'Employee Request' },
    { value: 'MANDATORY', label: 'Mandatory' },
    { value: 'NEW_JOINING', label: 'New Joining' },
    { value: 'PROMOTION', label: 'Promotion' },
    { value: 'TRANSFER', label: 'Transfer' },
    { value: 'BUSINESS_REQUIREMENT', label: 'Business Requirement' },
    { value: 'CAREER_DEVELOPMENT', label: 'Career Development' },
    { value: 'AUDIT_FINDING', label: 'Audit Finding' },
    { value: 'CUSTOMER_REQUIREMENT', label: 'Customer Requirement' },
    { value: 'LEGAL_REGULATORY', label: 'Legal / Regulatory' },
    { value: 'SUCCESSION_PLANNING', label: 'Succession Planning' },
    { value: 'REFRESHER', label: 'Refresher' },
    // legacy values still accepted by the API
    { value: 'EMPLOYEE', label: 'Employee (legacy)' },
    { value: 'GAP', label: 'Gap (legacy)' },
    { value: 'MANAGER', label: 'Manager (legacy)' },
    { value: 'SYSTEM', label: 'System (legacy)' },
    { value: 'OTHER', label: 'Other' },
  ], defaultValue: 'SKILL_GAP' },
  { name: 'priority', label: 'Priority', type: 'select', options: [
    { value: 'LOW', label: 'Low' },
    { value: 'MEDIUM', label: 'Medium' },
    { value: 'HIGH', label: 'High' },
  ], defaultValue: 'MEDIUM' },
  { name: 'reason', label: 'Reason', type: 'textarea', placeholder: 'Why is this training needed?' },
  // §7.2 extended TNA attributes (all optional).
  { name: 'tnaYear', label: 'TNA Year', type: 'number', placeholder: 'e.g. 2026' },
  { name: 'category', label: 'Category', type: 'text', placeholder: 'e.g. Technical' },
  { name: 'skillId', label: 'Skill ID', type: 'number', placeholder: 'Optional' },
  { name: 'currentLevelId', label: 'Current Level ID', type: 'number', placeholder: 'Proficiency now' },
  { name: 'requiredLevelId', label: 'Required Level ID', type: 'number', placeholder: 'Proficiency needed' },
  { name: 'gapLevel', label: 'Gap Level', type: 'select', options: [
    { value: 'LOW', label: 'Low' },
    { value: 'MEDIUM', label: 'Medium' },
    { value: 'HIGH', label: 'High' },
    { value: 'CRITICAL', label: 'Critical' },
  ] },
  { name: 'isMandatory', label: 'Mandatory', type: 'checkbox' },
  { name: 'businessImpact', label: 'Business Impact', type: 'textarea' },
  { name: 'proposedMethod', label: 'Proposed Method', type: 'text', placeholder: 'e.g. Classroom / Online' },
  { name: 'proposedTrainer', label: 'Proposed Trainer', type: 'text' },
  { name: 'targetDate', label: 'Target Date', type: 'date' },
  { name: 'estimatedCost', label: 'Estimated Cost', type: 'number' },
  { name: 'managerRemarks', label: 'Manager Remarks', type: 'textarea' },
];

const SOURCE_OPTIONS = (fields.find((f) => f.name === 'source')?.options ?? []).map((o) => ({ value: String(o.value), label: o.label }));
const THIS_YEAR = new Date().getFullYear();
const YEAR_OPTIONS = Array.from({ length: 6 }, (_, i) => String(THIS_YEAR + 1 - i)).map((y) => ({ value: y, label: y }));

export default function TrainingNeedsPage() {
  const [records, setRecords] = useState<TrainingNeed[]>([]);
  const waiting = useWaitingManagers('TRAINING', records);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = usePersistedState('search', '');
  const tabs = useStatusTabs<TrainingNeed>([], getNeedStatus, { statuses: NEED_STATUSES, hideCounts: true });
  const statusFilter = tabs.value.toUpperCase();
  const [priorityFilter, setPriorityFilter] = usePersistedState('priorityFilter', '');
  const [sourceFilter, setSourceFilter] = useState('');
  const [programFilter, setProgramFilter] = useState('');
  const [yearFilter, setYearFilter] = usePersistedState('yearFilter', '');
  const [programs, setPrograms] = useState<{ value: string; label: string }[]>([]);
  const [page, setPage] = useState(1);
  const pager = usePageSize(20);
  const [pagination, setPagination] = useState({ page: 1, limit: pager.limit, total: 0, totalPages: 0 });
  const [refresh, setRefresh] = useState(0);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [initialValues, setInitialValues] = useState<Record<string, string | number | boolean | undefined>>({});
  const [deleteId, setDeleteId] = useState<number | null>(null);

  // Needs carry only an employee id — show the person (name · Emp ID) instead.
  const directory = useEmployeeDirectory();
  const employeeLabel = (id: number) => {
    const e = directory.byId.get(id);
    return e ? `${e.name} · ${empId(e)}` : directory.loading ? '…' : `#${id}`;
  };
  const programLabel = (id: number | null) => (id == null ? '—' : programs.find((p) => p.value === String(id))?.label ?? `#${id}`);

  // The form picks the employee and program by name instead of typing an internal number.
  const employeeOptions = [...directory.byId.values()]
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((e) => ({ value: e.id, label: `${e.name} · ${empId(e)}${e.department ? ` — ${e.department}` : ''}` }));
  const formFields: FieldDef[] = fields.map((f) => {
    if (f.name === 'employeeId') return { ...f, label: 'Employee', type: 'select', placeholder: 'Choose an employee', options: employeeOptions };
    if (f.name === 'trainingProgramId') return { ...f, label: 'Training Program', type: 'select', placeholder: 'Optional', options: programs.map((p) => ({ value: Number(p.value), label: p.label })) };
    return f;
  });

  useEffect(() => {
    fetch('/api/training-programs')
      .then((r) => (r.ok ? r.json() : []))
      .then((list: { id: number; name: string }[]) => setPrograms(Array.isArray(list) ? list.map((p) => ({ value: String(p.id), label: p.name })) : []))
      .catch(() => setPrograms([]));
  }, []);

  useEffect(() => {
    let mounted = true;
    const load = async () => {
      setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams({ page: String(page), limit: String(pager.limit), ...(search ? { search } : {}), ...(statusFilter ? { status: statusFilter } : {}), ...(priorityFilter ? { priority: priorityFilter } : {}), ...(sourceFilter ? { source: sourceFilter } : {}), ...(programFilter ? { programId: programFilter } : {}), ...(yearFilter ? { tnaYear: yearFilter } : {}) });
        const res = await fetch(`/api/training-needs?${params}`);
        if (!res.ok) throw new Error('Failed to fetch');
        const json: ApiResponse = await res.json();
        if (!mounted) return;
        setRecords(json.data);
        setPagination(json.pagination);
      } catch (err) {
        if (!mounted) return;
        setError(err instanceof Error ? err.message : 'Unknown error');
      } finally {
        if (!mounted) return;
        setLoading(false);
      }
    };
    void load();
    return () => { mounted = false; };
  }, [page, pager.limit, search, statusFilter, priorityFilter, sourceFilter, programFilter, yearFilter, refresh]);

  const handleAdd = () => {
    setEditingId(null);
    setInitialValues({ source: 'SKILL_GAP', priority: 'MEDIUM' });
    setModalOpen(true);
  };

  const handleEdit = (row: TrainingNeed) => {
    setEditingId(row.id);
    setInitialValues({
      employeeId: row.employeeId,
      competencyId: row.competencyId ?? '',
      trainingProgramId: row.trainingProgramId ?? '',
      source: row.source,
      priority: row.priority,
      reason: row.reason ?? '',
      tnaYear: row.tnaYear ?? '',
      category: row.category ?? '',
      skillId: row.skillId ?? '',
      currentLevelId: row.currentLevelId ?? '',
      requiredLevelId: row.requiredLevelId ?? '',
      gapLevel: row.gapLevel ?? '',
      isMandatory: row.isMandatory ?? false,
      businessImpact: row.businessImpact ?? '',
      proposedMethod: row.proposedMethod ?? '',
      proposedTrainer: row.proposedTrainer ?? '',
      targetDate: row.targetDate ? String(row.targetDate).slice(0, 10) : '',
      estimatedCost: row.estimatedCost ?? '',
      managerRemarks: row.managerRemarks ?? '',
    });
    setModalOpen(true);
  };

  const handleSubmit = async (values: Record<string, string | number | boolean>) => {
    const payload = {
      ...values,
      competencyId: values.competencyId || null,
      trainingProgramId: values.trainingProgramId || null,
      reason: values.reason || null,
    };
    const url = editingId ? `/api/training-needs/${editingId}` : '/api/training-needs';
    const method = editingId ? 'PUT' : 'POST';
    const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
    if (!res.ok) {
      const err = await res.json();
      throw saveError(err, 'Save failed');
    }
    setRefresh((n) => n + 1);
  };

  const handleDelete = async (id: number) => {
    const res = await fetch(`/api/training-needs/${id}`, { method: 'DELETE' });
    if (!res.ok) {
      const err = await res.json();
      setError(err.error ?? 'Delete failed');
      return;
    }
    setRefresh((n) => n + 1);
  };

  const handleApprove = async (id: number, action: 'APPROVE' | 'REJECT' | 'RETURN' | 'RESUBMIT') => {
    const res = await fetch(`/api/training-needs/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action }) });
    if (!res.ok) {
      const err = await res.json();
      setError(err.error ?? 'Action failed');
      return;
    }
    setRefresh((n) => n + 1);
  };

  const columns: Column<TrainingNeed>[] = [
    { key: 'employeeId', label: 'Employee', render: (row) => <span className="font-medium">{employeeLabel(row.employeeId)}</span> },
    { key: 'trainingProgramId', label: 'Program', render: (row) => programLabel(row.trainingProgramId) },
    { key: 'source', label: 'Source' },
    { key: 'priority', label: 'Priority' },
    { key: 'reason', label: 'Reason', render: (row) => row.reason ?? '—' },
    {
      key: 'status',
      label: 'Status',
      render: (row) => (
        <div>
          <StatusBadge tone={STATUS_TONE[row.status] ?? 'warning'}>{row.status}</StatusBadge>
          <WaitingManagerNote row={waiting.get(row.id)} />
        </div>
      ),
    },
    {
      key: 'actions',
      label: 'Approve',
      render: (row) =>
        row.status === 'SUBMITTED' || row.status === 'DRAFT' || row.status === 'PENDING' ? (
          <div className="flex gap-1.5">
            <Button size="xs" variant="success" onClick={() => handleApprove(row.id, 'APPROVE')}>Approve</Button>
            <Button size="xs" variant="secondary" onClick={() => handleApprove(row.id, 'RETURN')} style={{ color: 'var(--color-warning)' }}>Return</Button>
            <Button size="xs" variant="danger" onClick={() => handleApprove(row.id, 'REJECT')}>Reject</Button>
          </div>
        ) : row.status === 'RETURNED' ? (
          <Button size="xs" variant="primary" onClick={() => handleApprove(row.id, 'RESUBMIT')}>Resubmit</Button>
        ) : '—',
    },
  ];

  const pending = records.filter((r) => r.status === 'DRAFT' || r.status === 'SUBMITTED').length;
  const approved = records.filter((r) => r.status === 'APPROVED').length;

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Learning"
        title="Training Need Analysis (TNA)"
        description="Raise and approve training needs captured from skill gaps, reviews and manager inputs."
        actions={
          <Button variant="primary" onClick={handleAdd}>
            + Raise Training Need
          </Button>
        }
      />

      <KPIGrid columns={3}>
        <KPICard label="Total Needs" value={pagination.total} tone="info" />
        <KPICard label="Pending Approval" value={pending} tone="warning" />
        <KPICard label="Approved" value={approved} tone="success" />
      </KPIGrid>

      {error && <Alert tone="danger">{error}</Alert>}

      <StatusPillTabs items={tabs.items} value={tabs.value} onChange={(v) => { tabs.setValue(v); setPage(1); }} className="mb-3" />
      <DataTable
        variant="card"
        columns={columns}
        data={records}
        pagination={pagination}
        loading={loading}
        onPageChange={setPage}
        pageSize={pager.pageSize}
        onPageSizeChange={(n) => { pager.setPageSize(n); setPage(1); }}
        onEdit={handleEdit}
        onDelete={(row) => setDeleteId(row.id)}
        searchValue={search}
        searchPlaceholder="Search reason..."
        onSearchChange={(v) => { setSearch(v); setPage(1); }}
        filters={
          <>
            <div className="w-44">
              <SearchableSelect value={priorityFilter} options={[{ value: '', label: 'All Priorities' }, ...PRIORITY_OPTIONS]} onChange={(v) => { setPriorityFilter(String(v)); setPage(1); }} placeholder="All Priorities" />
            </div>
            <div className="w-52">
              <SearchableSelect value={sourceFilter} options={[{ value: '', label: 'All Sources' }, ...SOURCE_OPTIONS]} onChange={(v) => { setSourceFilter(String(v)); setPage(1); }} placeholder="All Sources" />
            </div>
            <div className="w-52">
              <SearchableSelect value={programFilter} options={[{ value: '', label: 'All Programs' }, ...programs]} onChange={(v) => { setProgramFilter(String(v)); setPage(1); }} placeholder="All Programs" />
            </div>
            <div className="w-36">
              <SearchableSelect value={yearFilter} options={[{ value: '', label: 'All Years' }, ...YEAR_OPTIONS]} onChange={(v) => { setYearFilter(String(v)); setPage(1); }} placeholder="All Years" />
            </div>
            {(search !== '' || priorityFilter !== '' || yearFilter !== '') && (
              <ResetFiltersButton count={[(search !== ''), (priorityFilter !== ''), (yearFilter !== '')].filter(Boolean).length} onClick={() => { setSearch(''); setPriorityFilter(''); setYearFilter(''); setPage(1); }} />
            )}
          </>
        }
        emptyMessage={tabs.value ? `No ${tabs.value.replace(/_/g, ' ')} training needs.` : 'No training needs yet.'}
      />

      <FormModal
        title={editingId ? 'Edit Training Need' : 'Raise Training Need'}
        fields={formFields}
        initialValues={initialValues}
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        onSubmit={handleSubmit}
        submitLabel={editingId ? 'Update' : 'Create'}
        layout="two-column"
      />

      <ConfirmDialog
        title="Delete Training Need"
        message="Are you sure you want to delete this training need request?"
        isOpen={deleteId !== null}
        onConfirm={() => deleteId && handleDelete(deleteId)}
        onClose={() => setDeleteId(null)}
      />
    </div>
  );
}
