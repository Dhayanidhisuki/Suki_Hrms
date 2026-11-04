'use client';

import { useState, useEffect } from 'react';
import { usePersistedState } from '@/hooks/usePersistedState';
import { Alert, Button, ConfirmDialog, DataTable, FormModal, KPICard, KPIGrid, PageHeader, PreviewButton, SearchableSelect, SectionCard, StatusBadge, StatusPillTabs, statusTone } from '@/components/ui';
import type { ButtonVariant, Column, FieldDef } from '@/components/ui';
import { useStatusTabs } from '@/hooks/useStatusTabs';
import { empId } from '@/lib/employeeId';

interface TrainingPlan {
  id: number;
  year: string;
  title: string | null;
  departmentId: number | null;
  status: string;
}

interface TrainingProgram {
  id: number;
  code: string | null;
  name: string;
}

interface Competency {
  id: number;
  name: string;
}

interface Trainer {
  id: number;
  name: string;
}

interface TrainingPlanLine {
  id: number;
  plannedMonth: number;
  trainingPlan: { id: number; year: string; title: string | null };
  trainingProgram: { id: number; name: string };
  competency: { id: number; name: string } | null;
  trainerId: number | null;
  participantCount: number | null;
  estimatedCost: number | null;
  priority: string;
  isMandatory: boolean;
  status: string;
  traineeCategory: string | null;
  mentorType: string | null;
  mentorEmployeeId: number | null;
  externalMentorName: string | null;
  trainerType: string | null;
  targetDepartments: string | null;
  schedulePeriod: string | null;
  monthFrom: number | null;
  monthTo: number | null;
  remarks: string | null;
  postponedTo: string | null;
}

interface EmployeeOption {
  id: number;
  firstName: string;
  lastName: string;
  employeeCode: string;
  oldEmployeeCode: string | null;
}

interface ApiResponse {
  data: TrainingPlanLine[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
}

const months = Array.from({ length: 12 }, (_, i) => ({ label: new Date(0, i).toLocaleString('default', { month: 'long' }), value: i + 1 }));
const statuses = ['DRAFT', 'SUBMITTED', 'APPROVED', 'SCHEDULED'];
const priorities = ['LOW', 'MEDIUM', 'HIGH'];
// Plan-line list is server-paged: pills carry no counts, `status` goes to the API.
const getLineStatus = (l: TrainingPlanLine) => l.status;
const traineeCategories = ['STAFF', 'WORKER'];
const mentorTypes = ['INTERNAL', 'EXTERNAL'];
const schedulePeriods = [
  { label: 'Quarterly', value: 'QUARTERLY' },
  { label: 'Half-Yearly', value: 'HALF_YEARLY' },
  { label: 'Yearly', value: 'YEARLY' },
  { label: 'Month-wise (From–To)', value: 'MONTH_WISE' },
];

const PRIORITY_TONE: Record<string, 'success' | 'warning' | 'danger'> = {
  LOW: 'success',
  MEDIUM: 'warning',
  HIGH: 'danger',
};

export default function TrainingPlanPage() {

  const [records, setRecords] = useState<TrainingPlanLine[]>([]);
  const [plans, setPlans] = useState<TrainingPlan[]>([]);
  const [programs, setPrograms] = useState<TrainingProgram[]>([]);
  const [competencies, setCompetencies] = useState<Competency[]>([]);
  const [trainers, setTrainers] = useState<Trainer[]>([]);
  const [employees, setEmployees] = useState<EmployeeOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [year, setYear] = usePersistedState('year', new Date().getFullYear().toString());
  const [month, setMonth] = usePersistedState('month', '');
  const tabs = useStatusTabs<TrainingPlanLine>([], getLineStatus, { statuses, hideCounts: true });
  const status = tabs.value.toUpperCase();
  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState({ page: 1, limit: 20, total: 0, totalPages: 0 });

  const [planModalOpen, setPlanModalOpen] = useState(false);
  const [lineModalOpen, setLineModalOpen] = useState(false);
  const [editingLine, setEditingLine] = useState<TrainingPlanLine | null>(null);
  const [refresh, setRefresh] = useState(0);
  const [deleteTarget, setDeleteTarget] = useState<TrainingPlanLine | null>(null);
  // §14 REJECT/RETURN collect an optional reason — gated by ConfirmDialog
  // instead of window.prompt.
  const [actionConfirm, setActionConfirm] = useState<{ planId: number; action: string; label: string } | null>(null);
  const [actionReason, setActionReason] = useState('');

  useEffect(() => {
    const loadOptions = async () => {
      const [plansRes, programsRes, compRes, trainersRes, employeesRes] = await Promise.all([
        fetch('/api/training-plans?limit=100'),
        fetch('/api/training-programs'),
        fetch('/api/competencies?limit=100'),
        fetch('/api/trainers'),
        fetch('/api/employees?limit=500'),
      ]);
      if (plansRes.ok) setPlans((await plansRes.json()).data);
      if (programsRes.ok) setPrograms(await programsRes.json());
      if (compRes.ok) setCompetencies((await compRes.json()).data);
      if (trainersRes.ok) setTrainers(await trainersRes.json());
      if (employeesRes.ok) {
        const ej = await employeesRes.json();
        setEmployees(Array.isArray(ej) ? ej : ej.data ?? []);
      }
    };
    void loadOptions();
  }, [refresh]);

  useEffect(() => {
    let mounted = true;
    const load = async () => {
      setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams({ page: String(page), limit: '20' });
        if (year) params.set('year', year);
        if (month) params.set('month', month);
        if (status) params.set('status', status);
        const res = await fetch(`/api/training-plan-lines?${params}`);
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
  }, [page, year, month, status, refresh]);

  const handleAddPlan = async (values: Record<string, string | number | boolean>) => {
    const payload = {
      ...values,
      status: (values.status as string)?.toUpperCase() ?? 'DRAFT',
    };
    const res = await fetch('/api/training-plans', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error ?? 'Save failed');
    }
    setRefresh((n) => n + 1);
    setPlanModalOpen(false);
  };

  const handleSaveLine = async (values: Record<string, string | number | boolean>) => {
    const numOrNull = (v: unknown) => (v ? Number(v) : null);
    const payload = {
      ...values,
      competencyId: numOrNull(values.competencyId),
      trainerId: numOrNull(values.trainerId),
      mentorEmployeeId: numOrNull(values.mentorEmployeeId),
      monthFrom: numOrNull(values.monthFrom),
      monthTo: numOrNull(values.monthTo),
      postponedTo: values.postponedTo || null,
      status: (values.status as string)?.toUpperCase() ?? 'DRAFT',
      priority: (values.priority as string)?.toUpperCase() ?? 'MEDIUM',
    };

    const url = editingLine ? `/api/training-plan-lines/${editingLine.id}` : '/api/training-plan-lines';
    const method = editingLine ? 'PUT' : 'POST';

    const res = await fetch(url, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });

    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error ?? 'Save failed');
    }

    setRefresh((n) => n + 1);
    setLineModalOpen(false);
    setEditingLine(null);
  };

  const handleDelete = async (row: TrainingPlanLine) => {
    const res = await fetch(`/api/training-plan-lines/${row.id}`, { method: 'DELETE' });
    if (!res.ok) {
      const err = await res.json();
      setError(err.error ?? 'Delete failed');
      return;
    }
    setRefresh((n) => n + 1);
  };

  const planFields: FieldDef[] = [
    { name: 'year', label: 'Year', type: 'text', required: true, defaultValue: year },
    { name: 'departmentId', label: 'Department ID', type: 'number' },
    { name: 'title', label: 'Title', type: 'text' },
    { name: 'totalEstimatedCost', label: 'Total Estimated Cost', type: 'number' },
    { name: 'totalApprovedBudget', label: 'Total Approved Budget', type: 'number' },
    { name: 'status', label: 'Status', type: 'select', options: statuses.map((s) => ({ label: s, value: s })), defaultValue: 'DRAFT' },
  ];

  const lineFields: FieldDef[] = [
    { name: 'trainingPlanId', label: 'Training Plan', type: 'select', required: true, options: plans.map((p) => ({ label: `${p.year} — ${p.title || 'Plan'}`, value: p.id })) },
    { name: 'plannedMonth', label: 'Month', type: 'select', required: true, options: months.map((m) => ({ label: m.label, value: m.value })) },
    { name: 'competencyId', label: 'Competency (optional)', type: 'select', options: [{ label: '— None —', value: 0 }, ...competencies.map((c) => ({ label: c.name, value: c.id }))] },
    { name: 'trainingProgramId', label: 'Training Program', type: 'select', required: true, options: programs.map((p) => ({ label: p.name, value: p.id })) },
    { name: 'trainerId', label: 'Trainer (optional)', type: 'select', options: [{ label: '— None —', value: 0 }, ...trainers.map((t) => ({ label: t.name, value: t.id }))] },
    { name: 'trainerType', label: 'Trainer Type (e.g. Competency Based)', type: 'text' },
    { name: 'traineeCategory', label: 'Trainee Category', type: 'select', options: [{ label: '— Select —', value: '' }, ...traineeCategories.map((c) => ({ label: c === 'STAFF' ? 'Staff' : 'Worker', value: c }))] },
    { name: 'targetDepartments', label: 'Departments / Trainees (manual)', type: 'textarea', placeholder: 'e.g. 1. MED  2. Production  3. Quality' },
    { name: 'mentorType', label: 'Mentor Type', type: 'select', options: [{ label: '— None —', value: '' }, ...mentorTypes.map((m) => ({ label: m === 'INTERNAL' ? 'Internal' : 'External', value: m }))] },
    { name: 'mentorEmployeeId', label: 'Internal Mentor (employee)', type: 'select', options: [{ label: '— Select employee —', value: 0 }, ...employees.map((e) => ({ label: `${e.firstName} ${e.lastName} (${empId(e)})`, value: e.id }))], helpText: 'Used when Mentor Type = Internal' },
    { name: 'externalMentorName', label: 'External Mentor Name', type: 'text', placeholder: 'Type mentor name manually', helpText: 'Used when Mentor Type = External' },
    { name: 'schedulePeriod', label: 'Schedule Period', type: 'select', options: [{ label: '— Select —', value: '' }, ...schedulePeriods] },
    { name: 'monthFrom', label: 'From Month (month-wise)', type: 'select', options: [{ label: '—', value: '' }, ...months.map((m) => ({ label: m.label, value: m.value }))] },
    { name: 'monthTo', label: 'To Month (month-wise)', type: 'select', options: [{ label: '—', value: '' }, ...months.map((m) => ({ label: m.label, value: m.value }))] },
    { name: 'postponedTo', label: 'Postponed To (date)', type: 'date' },
    { name: 'remarks', label: 'Remarks', type: 'textarea' },
    { name: 'participantCount', label: 'Participants', type: 'number' },
    { name: 'estimatedCost', label: 'Estimated Cost', type: 'number' },
    { name: 'priority', label: 'Priority', type: 'select', options: priorities.map((p) => ({ label: p, value: p })), defaultValue: 'MEDIUM' },
    { name: 'isMandatory', label: 'Mandatory', type: 'checkbox', defaultValue: false },
    { name: 'status', label: 'Status', type: 'select', options: statuses.map((s) => ({ label: s, value: s })), defaultValue: 'DRAFT' },
  ];

  const lineInitialValues = editingLine
    ? {
        trainingPlanId: editingLine.trainingPlan.id,
        plannedMonth: editingLine.plannedMonth,
        competencyId: editingLine.competency?.id ?? 0,
        trainingProgramId: editingLine.trainingProgram.id,
        trainerId: editingLine.trainerId ?? 0,
        trainerType: editingLine.trainerType ?? '',
        traineeCategory: editingLine.traineeCategory ?? '',
        targetDepartments: editingLine.targetDepartments ?? '',
        mentorType: editingLine.mentorType ?? '',
        mentorEmployeeId: editingLine.mentorEmployeeId ?? 0,
        externalMentorName: editingLine.externalMentorName ?? '',
        schedulePeriod: editingLine.schedulePeriod ?? '',
        monthFrom: editingLine.monthFrom ?? '',
        monthTo: editingLine.monthTo ?? '',
        postponedTo: editingLine.postponedTo ? editingLine.postponedTo.slice(0, 10) : '',
        remarks: editingLine.remarks ?? '',
        participantCount: editingLine.participantCount ?? '',
        estimatedCost: editingLine.estimatedCost ?? '',
        priority: editingLine.priority,
        isMandatory: editingLine.isMandatory,
        status: editingLine.status,
      }
    : { status: 'DRAFT', priority: 'MEDIUM', isMandatory: false };

  const columns: Column<TrainingPlanLine>[] = [
    { key: 'planYear', label: 'Year', render: (row) => row.trainingPlan.year },
    { key: 'planTitle', label: 'Plan', render: (row) => row.trainingPlan.title || '—' },
    { key: 'plannedMonth', label: 'Month', render: (row) => months[row.plannedMonth - 1]?.label || row.plannedMonth },
    { key: 'trainingProgram', label: 'Program', render: (row) => row.trainingProgram.name },
    { key: 'competency', label: 'Competency', render: (row) => row.competency?.name || '—' },
    { key: 'participantCount', label: 'Participants', render: (row) => row.participantCount ?? '—' },
    { key: 'estimatedCost', label: 'Est. Cost', render: (row) => (row.estimatedCost != null ? `₹${row.estimatedCost}` : '—') },
    { key: 'priority', label: 'Priority', render: (row) => <StatusBadge tone={PRIORITY_TONE[row.priority] ?? 'neutral'}>{row.priority}</StatusBadge> },
    { key: 'status', label: 'Status', render: (row) => <StatusBadge tone={statusTone(row.status)}>{row.status}</StatusBadge> },
  ];

  // §14: annual plan approval workflow (SUBMIT/APPROVE/REJECT/RETURN/RESUBMIT/CANCEL).
  const planAction = async (planId: number, action: string, reason?: string) => {
    const res = await fetch(`/api/training-plans/${planId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, reason }),
    });
    if (!res.ok) {
      setError((await res.json()).error ?? `${action} failed`);
      return;
    }
    setRefresh((n) => n + 1);
  };

  const planButtons = (p: TrainingPlan): { action: string; label: string; variant: ButtonVariant }[] => {
    switch (p.status) {
      case 'DRAFT': return [{ action: 'SUBMIT', label: 'Submit', variant: 'primary' }];
      case 'RETURNED': return [{ action: 'RESUBMIT', label: 'Resubmit', variant: 'primary' }];
      case 'SUBMITTED':
      case 'UNDER_REVIEW':
        return [
          { action: 'APPROVE', label: 'Approve', variant: 'success' },
          { action: 'RETURN', label: 'Return', variant: 'secondary' },
          { action: 'REJECT', label: 'Reject', variant: 'danger' },
        ];
      case 'APPROVED': return [{ action: 'CANCEL', label: 'Cancel', variant: 'danger' }];
      default: return [];
    }
  };

  // REJECT/RETURN were the actions that asked for a reason — the same ones
  // now gated by the reason ConfirmDialog; everything else fires directly.
  const runPlanAction = (planId: number, b: { action: string; label: string }) => {
    if (['REJECT', 'RETURN'].includes(b.action)) {
      setActionReason('');
      setActionConfirm({ planId, action: b.action, label: b.label });
    } else {
      void planAction(planId, b.action);
    }
  };

  const kpis = {
    planned: records.length,
    pending: records.filter((r) => r.status === 'DRAFT' || r.status === 'SUBMITTED').length,
    approved: records.filter((r) => r.status === 'APPROVED' || r.status === 'SCHEDULED').length,
    cost: records.reduce((sum, r) => sum + (r.estimatedCost || 0), 0),
  };

  const visiblePlans = plans.filter((p) => !year || p.year === year);

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Learning"
        title="Training Plan"
        description="Annual training plan lines with the approval workflow."
        actions={
          <>
            <Button variant="secondary" onClick={() => setPlanModalOpen(true)}>
              + Add Plan
            </Button>
            <Button variant="primary" onClick={() => { setEditingLine(null); setLineModalOpen(true); }}>
              + Add Line
            </Button>
          </>
        }
      />

      <KPIGrid columns={4}>
        <KPICard label="Planned Programs" value={kpis.planned} tone="info" />
        <KPICard label="Pending Approvals" value={kpis.pending} tone="warning" />
        <KPICard label="Approved / Scheduled" value={kpis.approved} tone="success" />
        <KPICard label="Estimated Cost" value={`₹${kpis.cost.toLocaleString()}`} tone="info" />
      </KPIGrid>

      {visiblePlans.length > 0 && (
        <SectionCard title="Plan Approval" count={visiblePlans.length}>
          <div className="space-y-2">
            {visiblePlans.map((p) => (
              <div key={p.id} className="flex flex-wrap items-center justify-between gap-2 text-sm" style={{ color: 'var(--text-primary)' }}>
                <span>
                  {p.title ?? `Plan #${p.id}`} <em className="text-xs" style={{ color: 'var(--text-muted)' }}>({p.year})</em>
                  <StatusBadge tone={statusTone(p.status)} className="ml-2">{p.status}</StatusBadge>
                </span>
                <span className="flex flex-wrap items-center gap-1.5">
                  <PreviewButton
                    size="xs"
                    source={`/api/training-plans/${p.id}/export-excel`}
                    title={`Training calendar — ${p.title ?? `Plan #${p.id}`}`}
                    fileName={`training-calendar-${p.year}.xlsx`}
                  />
                  <a
                    href={`/api/training-plans/${p.id}/export-excel`}
                    className="inline-flex items-center rounded-lg px-2.5 py-1 text-xs font-semibold text-white transition hover:opacity-90"
                    style={{ backgroundColor: 'var(--color-success)' }}
                    title="Download annual training calendar (reference Excel format)"
                  >
                    Calendar Excel
                  </a>
                  {planButtons(p).map((b) => (
                    <Button
                      key={b.action}
                      size="xs"
                      variant={b.variant}
                      onClick={() => runPlanAction(p.id, b)}
                      style={b.action === 'RETURN' ? { color: 'var(--color-warning)' } : undefined}
                    >
                      {b.label}
                    </Button>
                  ))}
                </span>
              </div>
            ))}
          </div>
        </SectionCard>
      )}

      {error && <Alert tone="danger">{error}</Alert>}

      <StatusPillTabs items={tabs.items} value={tabs.value} onChange={(v) => { tabs.setValue(v); setPage(1); }} className="mb-3" />
      <DataTable
        variant="card"
        columns={columns}
        data={records}
        pagination={pagination}
        loading={loading}
        onPageChange={setPage}
        onEdit={(row) => { setEditingLine(row); setLineModalOpen(true); }}
        onDelete={(row) => setDeleteTarget(row)}
        emptyMessage={tabs.value ? `No ${tabs.value} plan lines.` : 'No plan lines yet.'}
        filters={
          <>
            <input
              type="text"
              value={year}
              onChange={(e) => { setYear(e.target.value); setPage(1); }}
              placeholder="Year"
              className="form-control w-28"
            />
            <div className="w-40">
              <SearchableSelect
                value={month}
                options={months.map((m) => ({ label: m.label, value: m.value }))}
                onChange={(v) => { setMonth(String(v)); setPage(1); }}
                placeholder="All months"
              />
            </div>
          </>
        }
      />

      <FormModal
        title="Add Training Plan"
        fields={planFields}
        initialValues={{}}
        isOpen={planModalOpen}
        onClose={() => setPlanModalOpen(false)}
        onSubmit={handleAddPlan}
        submitLabel="Create Plan"
      />

      <FormModal
        title={editingLine ? 'Edit Plan Line' : 'Add Plan Line'}
        fields={lineFields}
        initialValues={lineInitialValues}
        isOpen={lineModalOpen}
        onClose={() => { setLineModalOpen(false); setEditingLine(null); }}
        onSubmit={handleSaveLine}
        submitLabel={editingLine ? 'Update' : 'Create'}
        layout="two-column"
      />

      <ConfirmDialog
        title="Delete Plan Line"
        message="Delete this training plan line?"
        isOpen={deleteTarget !== null}
        onConfirm={() => { if (deleteTarget) void handleDelete(deleteTarget); }}
        onClose={() => setDeleteTarget(null)}
      />

      <ConfirmDialog
        title={actionConfirm ? `${actionConfirm.label} Plan` : ''}
        message={
          <span className="block">
            {actionConfirm?.action === 'REJECT' ? 'Reject' : 'Return'} this training plan? You can note a reason below (optional).
            <textarea
              value={actionReason}
              onChange={(e) => setActionReason(e.target.value)}
              rows={2}
              placeholder="Reason (optional)"
              className="form-control mt-2"
            />
          </span>
        }
        confirmLabel={actionConfirm?.label ?? 'Confirm'}
        isOpen={actionConfirm !== null}
        onConfirm={() => { if (actionConfirm) void planAction(actionConfirm.planId, actionConfirm.action, actionReason); }}
        onClose={() => setActionConfirm(null)}
      />
    </div>
  );
}
