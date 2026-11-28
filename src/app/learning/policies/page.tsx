'use client';

import { useState, useEffect } from 'react';
import { saveError, Alert, Button, DataTable, FormModal, ConfirmDialog, KPICard, KPIGrid, PageHeader, StatusFilterTabs } from '@/components/ui';
import type { Column, FieldDef } from '@/components/ui';
import { useStatusTabs } from '@/hooks/useStatusTabs';

interface Policy {
  id: number;
  name: string;
  minAttendancePercent: number | null;
  assessmentRequired: boolean;
  feedbackRequired: boolean;
  nominationCutoffDays: number | null;
  externalBudgetCap: string | number | null;
  mandatoryTrainingGraceDays: number | null;
  effectiveFrom: string | null;
  effectiveTo: string | null;
  remarks: string | null;
  reimbursementRules: string | null;
  cancellationRules: string | null;
  minTrainingHoursPerYear: number | null;
  employeeObligations: string | null;
  isActive: boolean;
}

const fields: FieldDef[] = [
  { name: 'name', label: 'Policy Name', type: 'text', required: true },
  { name: 'minAttendancePercent', label: 'Min Attendance % to Complete', type: 'number', min: 0, max: 100, info: 'When a session is closed, anyone who attended less than this share of it is marked Incomplete instead of Completed, e.g. 75. Leave empty to have no minimum.' },
  { name: 'assessmentRequired', label: 'Assessment Required', type: 'checkbox', helpText: 'Training cannot close without an assessment', info: 'When ticked, a session cannot be closed until every person marked present has submitted its assessment.' },
  { name: 'feedbackRequired', label: 'Feedback Required', type: 'checkbox', helpText: 'Feedback form mandatory after training', info: 'When ticked, a session cannot be closed until every person marked present has given feedback.' },
  { name: 'nominationCutoffDays', label: 'Nomination Cutoff (days before)', type: 'number', info: 'Nominations are blocked when fewer than this many days are left before the session, e.g. 3. A learning admin can still override. Leave empty or 0 for no cutoff.' },
  { name: 'externalBudgetCap', label: 'External Training Budget Cap (₹)', type: 'number', helpText: 'Costs above this require escalation', info: 'An external training whose PO amount is above this figure is stopped and needs a learning admin to override, e.g. 50000. Leave empty for no cap.' },
  { name: 'mandatoryTrainingGraceDays', label: 'Mandatory Training Grace Days', type: 'number', info: 'Days allowed after a mandatory session date before it shows as overdue in the employee\'s My Trainings, e.g. 7. Leave empty to never flag overdue.' },
  { name: 'minTrainingHoursPerYear', label: 'Min Training Hours / Year', type: 'number', helpText: 'Minimum hours each employee must complete annually', info: 'Shown to each employee in My Trainings against the hours they completed this calendar year, e.g. 24. Leave empty if there is no yearly target.' },
  { name: 'reimbursementRules', label: 'Reimbursement Rules', type: 'textarea', helpText: 'e.g. 80% on pass, travel at actuals', info: 'Written rules for reference only; the system does not calculate reimbursements from this text.' },
  { name: 'cancellationRules', label: 'Cancellation Rules', type: 'textarea', helpText: 'Penalties / notice period for no-shows', info: 'Written rules for reference only, e.g. inform 2 days before or the fee is recovered.' },
  { name: 'employeeObligations', label: 'Employee Obligations', type: 'textarea', helpText: 'Bond / service agreement terms', info: 'Written terms for reference only, e.g. stay 1 year after a paid external course or repay the fee.' },
  { name: 'effectiveFrom', label: 'Effective From', type: 'date', info: 'The date this policy started, for your records. The rules apply from the day it is saved, whatever this date says.' },
  { name: 'effectiveTo', label: 'Effective To', type: 'date', info: 'The date this policy ended, for your records. It does not switch the policy off; delete it or add a newer one for that. Leave empty if it is current.' },
  { name: 'remarks', label: 'Remarks', type: 'textarea' },
];

// Active / Inactive on `isActive`, filtered client-side with counts (replaces
// DataTable's built-in native select).
const ACTIVE_STATUSES = ['ACTIVE', 'INACTIVE'];
const ACTIVE_TONES = { inactive: 'neutral' } as const;
const getPolicyStatus = (r: Policy) => (r.isActive ? 'ACTIVE' : 'INACTIVE');

export default function PoliciesPage() {
  const [records, setRecords] = useState<Policy[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refresh, setRefresh] = useState(0);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [initialValues, setInitialValues] = useState<Record<string, string | number | boolean | undefined>>({});
  const [deleteId, setDeleteId] = useState<number | null>(null);

  const tabs = useStatusTabs(records, getPolicyStatus, { statuses: ACTIVE_STATUSES, tones: ACTIVE_TONES });

  useEffect(() => {
    let mounted = true;
    const load = async () => {
      setLoading(true);
      setError(null);
      try {
        const res = await fetch('/api/training-policies');
        if (!res.ok) throw new Error('Failed to fetch');
        const json = await res.json();
        if (mounted) setRecords(Array.isArray(json) ? json : json.data ?? []);
      } catch (err) {
        if (mounted) setError(err instanceof Error ? err.message : 'Unknown error');
      } finally {
        if (mounted) setLoading(false);
      }
    };
    void load();
    return () => { mounted = false; };
  }, [refresh]);

  const handleSubmit = async (values: Record<string, string | number | boolean>) => {
    const url = editingId ? `/api/training-policies/${editingId}` : '/api/training-policies';
    const res = await fetch(url, {
      method: editingId ? 'PUT' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(values),
    });
    if (!res.ok) throw saveError(await res.json().catch(() => null), 'Save failed');
    setRefresh((n) => n + 1);
  };

  const handleDelete = async (id: number) => {
    const res = await fetch(`/api/training-policies/${id}`, { method: 'DELETE' });
    if (!res.ok) {
      setError((await res.json()).error ?? 'Delete failed');
      return;
    }
    setRefresh((n) => n + 1);
  };

  const columns: Column<Policy>[] = [
    { key: 'name', label: 'Policy', sortable: true },
    { key: 'minAttendancePercent', label: 'Min Attendance', render: (r) => (r.minAttendancePercent != null ? `${r.minAttendancePercent}%` : '—') },
    { key: 'assessmentRequired', label: 'Assessment', render: (r) => (r.assessmentRequired ? 'Required' : 'Optional') },
    { key: 'feedbackRequired', label: 'Feedback', render: (r) => (r.feedbackRequired ? 'Required' : 'Optional') },
    { key: 'nominationCutoffDays', label: 'Nomination Cutoff', render: (r) => (r.nominationCutoffDays != null ? `${r.nominationCutoffDays}d` : '—') },
    { key: 'externalBudgetCap', label: 'Budget Cap', render: (r) => (r.externalBudgetCap != null ? `₹${Number(r.externalBudgetCap).toLocaleString('en-IN')}` : '—') },
    { key: 'effectiveFrom', label: 'Effective', render: (r) => (r.effectiveFrom ? `${r.effectiveFrom.slice(0, 10)} → ${r.effectiveTo ? r.effectiveTo.slice(0, 10) : 'open'}` : '—') },
  ];

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Masters · Learning"
        title="Training Policies"
        description="Attendance, assessment and budget-cap rules that govern every training program. Only the newest policy is applied; older ones are kept for record."
        actions={
          <Button
            variant="primary"
            onClick={() => { setEditingId(null); setInitialValues({ feedbackRequired: true }); setModalOpen(true); }}
          >
            + Add Policy
          </Button>
        }
      />

      <KPIGrid columns={3}>
        <KPICard label="Policies" value={records.length} tone="info" />
        <KPICard label="Active" value={records.filter((r) => r.isActive).length} tone="success" />
        <KPICard label="Assessment-Mandatory" value={records.filter((r) => r.assessmentRequired).length} tone="warning" />
      </KPIGrid>

      {error && <Alert tone="danger">{error}</Alert>}

      <StatusFilterTabs tabs={tabs} />
      <DataTable
        variant="card"
        clientPaging
        columns={columns}
        data={tabs.filtered}
        loading={loading}
        emptyMessage={tabs.value ? `No ${tabs.value} policies.` : 'No policies found.'}
        onEdit={(r) => {
          setEditingId(r.id);
          setInitialValues({
            name: r.name,
            minAttendancePercent: r.minAttendancePercent ?? undefined,
            assessmentRequired: r.assessmentRequired,
            feedbackRequired: r.feedbackRequired,
            nominationCutoffDays: r.nominationCutoffDays ?? undefined,
            externalBudgetCap: r.externalBudgetCap != null ? Number(r.externalBudgetCap) : undefined,
            mandatoryTrainingGraceDays: r.mandatoryTrainingGraceDays ?? undefined,
            minTrainingHoursPerYear: r.minTrainingHoursPerYear ?? undefined,
            reimbursementRules: r.reimbursementRules ?? '',
            cancellationRules: r.cancellationRules ?? '',
            employeeObligations: r.employeeObligations ?? '',
            effectiveFrom: r.effectiveFrom ? r.effectiveFrom.slice(0, 10) : '',
            effectiveTo: r.effectiveTo ? r.effectiveTo.slice(0, 10) : '',
            remarks: r.remarks ?? '',
          });
          setModalOpen(true);
        }}
        onDelete={(r) => setDeleteId(r.id)}
      />

      <FormModal title={editingId ? 'Edit Policy' : 'Add Policy'} fields={fields} initialValues={initialValues}
        isOpen={modalOpen} onClose={() => setModalOpen(false)} onSubmit={handleSubmit}
        submitLabel={editingId ? 'Update' : 'Create'} layout="two-column" />

      <ConfirmDialog title="Delete Policy" message="Delete this training policy?"
        isOpen={deleteId !== null} onConfirm={() => deleteId && handleDelete(deleteId)} onClose={() => setDeleteId(null)} />
    </div>
  );
}
