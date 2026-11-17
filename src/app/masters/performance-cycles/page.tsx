/**
 * Performance Cycles — BRD §7.
 *
 * The cycle window, the goal-setting window, a Draft/Active/Closed status,
 * and the assessment settings: which approval chain the cycle uses, how many
 * days employees get for self-assessment, and the achievement % cap.
 * Starting an assessment copies the chain and deadline onto the goal set, so
 * editing them later only affects assessments started afterwards.
 *
 * Goals can only be assigned inside an ACTIVE cycle, and BRD §41 bounds every
 * KPI's dates to the cycle window.
 */

'use client';

import MasterGroupTabs from '@/components/masters/MasterGroupTabs';
import { usePersistedState } from '@/hooks/usePersistedState';
import { useCallback, useEffect, useState } from 'react';
import {
  Alert, Button, ConfirmDialog, DataTable, FormModal, PageHeader, SectionCard, StatusBadge,
  type Column, type FieldDef,
} from '@/components/ui';
import { codeField } from '@/components/ui/codeField';

interface Cycle {
  id: number;
  code: string;
  name: string;
  cycleType: 'ANNUAL' | 'HALF_YEARLY' | 'QUARTERLY';
  startDate: string;
  endDate: string;
  goalSettingStart: string;
  goalSettingEnd: string;
  status: 'DRAFT' | 'ACTIVE' | 'CLOSED';
  chainType: string;
  selfAssessmentDeadlineDays: number;
  achievementCapMinPct: string | number;
  achievementCapMaxPct: string | number;
  _count: { goalSets: number };
}

const STATUS_TONE = { DRAFT: 'neutral', ACTIVE: 'success', CLOSED: 'danger' } as const;
const CHAIN_LABEL: Record<string, string> = {
  SELF_MANAGER: 'Self → Manager',
  SELF_MANAGER_HR: 'Self → Manager → HR',
  SELF_MANAGER_REVIEWER_HR: 'Self → Manager → Reviewer → HR',
};

const fields: FieldDef[] = [
  // Read-only on Edit. On Add it is swapped for the optional codeField (addFields below).
  { name: 'code', label: 'Cycle Code', type: 'text', disabled: true, helpText: 'Generated automatically' },
  { name: 'name', label: 'Cycle Name', type: 'text', required: true, placeholder: 'e.g. FY 2026–27 Annual Performance Review' },
  {
    name: 'cycleType', label: 'Cycle Type', type: 'select', required: true, defaultValue: 'ANNUAL',
    options: [
      { label: 'Annual', value: 'ANNUAL' },
      { label: 'Half-yearly', value: 'HALF_YEARLY' },
      { label: 'Quarterly', value: 'QUARTERLY' },
    ],
  },
  { name: 'startDate', label: 'Cycle Start', type: 'date', required: true },
  { name: 'endDate', label: 'Cycle End', type: 'date', required: true },
  { name: 'goalSettingStart', label: 'Goal Setting Start', type: 'date', required: true, helpText: 'Must fall inside the cycle window' },
  { name: 'goalSettingEnd', label: 'Goal Setting End', type: 'date', required: true },
  {
    name: 'status', label: 'Status', type: 'select', required: true, defaultValue: 'DRAFT',
    options: [
      { label: 'Draft', value: 'DRAFT' },
      { label: 'Active', value: 'ACTIVE' },
      { label: 'Closed', value: 'CLOSED' },
    ],
    helpText: 'Goals can only be assigned while the cycle is Active',
  },
  {
    name: 'chainType', label: 'Assessment Approval Chain', type: 'select', required: true, defaultValue: 'SELF_MANAGER_HR',
    options: Object.entries(CHAIN_LABEL).map(([value, label]) => ({ value, label })),
    helpText: 'Reviewer = the employee\'s second reporting manager',
  },
  {
    name: 'selfAssessmentDeadlineDays', label: 'Self-Assessment Days', type: 'number', required: true, defaultValue: 7,
    helpText: 'After this many days the manager may skip the self-assessment (0 = straight away)',
  },
  { name: 'achievementCapMinPct', label: 'Achievement Cap Min %', type: 'number', required: true, defaultValue: 0 },
  {
    name: 'achievementCapMaxPct', label: 'Achievement Cap Max %', type: 'number', required: true, defaultValue: 120,
    helpText: 'Each KPI\'s achievement % is limited to this range before weighting',
  },
];

// Add form: a typed code is kept, a blank one is assigned by the server on save (PC001…).
const addFields: FieldDef[] = fields.map((f) => (f.name === 'code' ? codeField({ label: 'Cycle Code' }) : f));

export default function PerformanceCyclesPage() {
  const [rows, setRows] = useState<Cycle[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = usePersistedState('status', '');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [initialValues, setInitialValues] = useState<Record<string, string | number | boolean | undefined>>({});
  const [deleteId, setDeleteId] = useState<number | null>(null);

  const fetchData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/masters/performance-cycles?${new URLSearchParams(status ? { status } : {})}`);
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? 'Failed to load cycles');
      setRows((await res.json()).data ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setLoading(false);
    }
  }, [status]);

  // This page loads its data in an effect, the pattern every list screen in
  // this app uses. react-hooks/set-state-in-effect flags any setState
  // reachable from an effect — including one that only runs after an await —
  // so it cannot be satisfied by reordering; only moving data loading out of
  // effects entirely would clear it, which is a repo-wide change.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void fetchData(); }, [fetchData]);

  const handleAdd = () => {
    setEditingId(null);
    setInitialValues({
      code: '', status: 'DRAFT', cycleType: 'ANNUAL',
      chainType: 'SELF_MANAGER_HR', selfAssessmentDeadlineDays: 7, achievementCapMinPct: 0, achievementCapMaxPct: 120,
    });
    setModalOpen(true);
  };

  const handleEdit = (row: Cycle) => {
    setEditingId(row.id);
    setInitialValues({
      code: row.code,
      name: row.name,
      cycleType: row.cycleType,
      startDate: row.startDate.slice(0, 10),
      endDate: row.endDate.slice(0, 10),
      goalSettingStart: row.goalSettingStart.slice(0, 10),
      goalSettingEnd: row.goalSettingEnd.slice(0, 10),
      status: row.status,
      chainType: row.chainType,
      selfAssessmentDeadlineDays: row.selfAssessmentDeadlineDays,
      achievementCapMinPct: Number(row.achievementCapMinPct),
      achievementCapMaxPct: Number(row.achievementCapMaxPct),
    });
    setModalOpen(true);
  };

  const handleSubmit = async (values: Record<string, string | number | boolean>) => {
    const res = await fetch(editingId ? `/api/masters/performance-cycles/${editingId}` : '/api/masters/performance-cycles', {
      method: editingId ? 'PUT' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(values),
    });
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? 'Save failed');
    setModalOpen(false);
    await fetchData();
  };

  const columns: Column<Cycle>[] = [
    { key: 'code', label: 'Code', className: 'font-medium' },
    {
      key: 'name',
      label: 'Cycle',
      render: (row) => (
        <div className="leading-tight">
          <div className="font-medium">{row.name}</div>
          <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>{row.cycleType.replace('_', '-')}</div>
        </div>
      ),
    },
    {
      key: 'window',
      label: 'Cycle window',
      render: (row) => <span className="text-xs tabular-nums">{row.startDate.slice(0, 10)} → {row.endDate.slice(0, 10)}</span>,
    },
    {
      key: 'goalWindow',
      label: 'Goal setting',
      render: (row) => <span className="text-xs tabular-nums">{row.goalSettingStart.slice(0, 10)} → {row.goalSettingEnd.slice(0, 10)}</span>,
    },
    {
      key: 'chain',
      label: 'Assessment',
      render: (row) => (
        <div className="leading-tight text-xs">
          <div>{CHAIN_LABEL[row.chainType] ?? row.chainType}</div>
          <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
            {row.selfAssessmentDeadlineDays} days self · cap {Number(row.achievementCapMinPct)}–{Number(row.achievementCapMaxPct)}%
          </div>
        </div>
      ),
    },
    { key: 'goalSets', label: 'Goal sets', render: (row) => <span className="tabular-nums">{row._count.goalSets}</span> },
    {
      key: 'status',
      label: 'Status',
      render: (row) => <StatusBadge tone={STATUS_TONE[row.status]} dot>{row.status.charAt(0) + row.status.slice(1).toLowerCase()}</StatusBadge>,
    },
  ];

  return (
    <div className="space-y-4">
      <MasterGroupTabs groupLabel="Performance" />
      <PageHeader
        eyebrow="Performance Masters"
        title="Performance Cycles"
        description="The appraisal period goals are assigned against. BRD §7."
        actions={<Button variant="primary" onClick={handleAdd}>+ Add Cycle</Button>}
      />
      <SectionCard title="Cycles" count={loading ? undefined : rows.length} flush>
        {error && <div className="p-3"><Alert tone="danger" onDismiss={() => setError(null)}>{error}</Alert></div>}
        <DataTable
          variant="card"
          columns={columns}
          data={rows}
          loading={loading}
          filters={
            <select
              className="rounded-lg border px-3 py-2 text-sm focus:outline-none focus:ring-2"
              style={{ backgroundColor: 'var(--bg-app)', color: 'var(--text-primary)', borderColor: 'var(--border-main)' }}
              value={status}
              onChange={(e) => setStatus(e.target.value)}
            >
              <option value="">All statuses</option>
              <option value="DRAFT">Draft</option>
              <option value="ACTIVE">Active</option>
              <option value="CLOSED">Closed</option>
            </select>
          }
          onEdit={handleEdit}
          onDelete={(row) => setDeleteId(row.id)}
          emptyMessage="No performance cycles yet."
        />
      </SectionCard>
      <FormModal
        title={editingId ? 'Edit Cycle' : 'Add Cycle'}
        fields={editingId ? fields : addFields}
        initialValues={initialValues}
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        onSubmit={handleSubmit}
        submitLabel={editingId ? 'Update' : 'Create'}
        layout="two-column"
      />
      <ConfirmDialog
        isOpen={deleteId != null}
        title="Delete Cycle"
        message="This cannot be undone. A cycle that already has assigned goals cannot be deleted — close it instead."
        onConfirm={async () => {
          if (deleteId != null) {
            const res = await fetch(`/api/masters/performance-cycles/${deleteId}`, { method: 'DELETE' });
            if (!res.ok) setError((await res.json().catch(() => ({}))).error ?? 'Delete failed');
            else await fetchData();
          }
          setDeleteId(null);
        }}
        onClose={() => setDeleteId(null)}
      />
    </div>
  );
}
