'use client';

import { useState, useEffect, useMemo } from 'react';
import { useTableFilters, monthKey, formatMonthKey, type FilterDef } from '@/hooks/useTableFilters';
import { useEmployeeDirectory } from '@/hooks/useEmployeeDirectory';
import { employeeOrgFilters } from '@/hooks/employeeOrgFilters';
import { empId } from '@/lib/employeeId';
import { saveError, Alert, Button, DataTable, FormModal, ConfirmDialog, KPICard, KPIGrid, PageHeader, SectionCard, StatusBadge } from '@/components/ui';
import type { BadgeTone, Column, FieldDef } from '@/components/ui';

interface Effectiveness {
  id: number;
  trainingScheduleId: number;
  employeeId: number;
  preScore: number | null;
  postScore: number | null;
  scoreImprovement: number | null;
  level1Reaction: number | null;
  level2Learning: number | null;
  level3Behavior: number | null;
  level4Results: number | null;
  effectivenessRating: string | null;
  evaluationDate: string | null;
  remarks: string | null;
}

interface Employee { id: number; firstName: string; lastName: string | null; employeeCode: string; oldEmployeeCode: string | null }
interface Schedule { id: number; title: string | null; scheduledDate: string | null; trainingProgram?: { name: string } | null }

const RATING_TONE: Record<string, BadgeTone> = {
  EXCELLENT: 'success',
  GOOD: 'info',
  AVERAGE: 'warning',
  POOR: 'danger',
};

export default function EffectivenessPage() {
  const [records, setRecords] = useState<Effectiveness[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [schedules, setSchedules] = useState<Schedule[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refresh, setRefresh] = useState(0);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [initialValues, setInitialValues] = useState<Record<string, string | number | boolean | undefined>>({});
  const [deleteId, setDeleteId] = useState<number | null>(null);

  const dir = useEmployeeDirectory();
  const filterDefs = useMemo<FilterDef<Effectiveness>[]>(
    () => [
      { key: 'month', label: 'Months', get: (r) => monthKey(r.evaluationDate), format: formatMonthKey, sort: 'desc' },
      { key: 'rating', label: 'Ratings', get: (r) => r.effectivenessRating },
      { key: 'program', label: 'Programs', get: (r) => schedules.find((x) => x.id === r.trainingScheduleId)?.trainingProgram?.name, width: 'w-52' },
      ...employeeOrgFilters<Effectiveness>(dir, (r) => dir.byId.get(r.employeeId), ['department', 'designation']),
    ],
    [dir, schedules],
  );
  const f = useTableFilters(records, filterDefs);

  const empLabel = (e: Employee) => `${e.firstName} ${e.lastName ?? ''} (${empId(e)})`.trim();
  const empName = (id: number) => { const e = employees.find((x) => x.id === id); return e ? empLabel(e) : `#${id}`; };
  const schedName = (id: number) => {
    const s = schedules.find((x) => x.id === id);
    return s ? `${s.trainingProgram?.name ?? s.title ?? `#${s.id}`} (${s.scheduledDate ? s.scheduledDate.slice(0, 10) : '—'})` : `#${id}`;
  };

  useEffect(() => {
    let mounted = true;
    const load = async () => {
      setLoading(true);
      setError(null);
      try {
        const [eRes, empRes, sRes] = await Promise.all([
          fetch('/api/training-effectiveness'),
          fetch('/api/employees?limit=500'),
          fetch('/api/training-schedules?limit=200'),
        ]);
        const [eJson, empJson, sJson] = await Promise.all([eRes.json(), empRes.json(), sRes.json()]);
        if (!mounted) return;
        setRecords(Array.isArray(eJson) ? eJson : eJson.data ?? []);
        setEmployees(Array.isArray(empJson) ? empJson : empJson.data ?? []);
        setSchedules(Array.isArray(sJson) ? sJson : sJson.data ?? []);
      } catch (err) {
        if (mounted) setError(err instanceof Error ? err.message : 'Failed to load');
      } finally {
        if (mounted) setLoading(false);
      }
    };
    void load();
    return () => { mounted = false; };
  }, [refresh]);

  const fields: FieldDef[] = [
    {
      name: 'trainingScheduleId', label: 'Training Schedule', type: 'select', required: true,
      options: schedules.map((s) => ({
        label: `${s.trainingProgram?.name ?? s.title ?? `Schedule #${s.id}`} — ${s.scheduledDate ? s.scheduledDate.slice(0, 10) : 'unscheduled'}`,
        value: s.id,
      })),
    },
    { name: 'employeeId', label: 'Employee', type: 'select', required: true, options: employees.map((e) => ({ label: empLabel(e), value: e.id })) },
    { name: 'preScore', label: 'Pre-Training Score (%)', type: 'number', min: 0, max: 100 },
    { name: 'postScore', label: 'Post-Training Score (%)', type: 'number', min: 0, max: 100 },
    { name: 'level1Reaction', label: 'L1 Reaction (1–5)', type: 'number', min: 1, max: 5 },
    { name: 'level2Learning', label: 'L2 Learning (%)', type: 'number', min: 0, max: 100 },
    { name: 'level3Behavior', label: 'L3 Behavior (1–5)', type: 'number', min: 1, max: 5 },
    { name: 'level4Results', label: 'L4 Results (1–5)', type: 'number', min: 1, max: 5 },
    { name: 'evaluationDate', label: 'Evaluation Date', type: 'date' },
    { name: 'remarks', label: 'Remarks', type: 'textarea' },
  ];

  const handleSubmit = async (values: Record<string, string | number | boolean>) => {
    const url = editingId ? `/api/training-effectiveness/${editingId}` : '/api/training-effectiveness';
    const res = await fetch(url, {
      method: editingId ? 'PUT' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(values),
    });
    if (!res.ok) throw saveError(await res.json().catch(() => null), 'Save failed');
    setRefresh((n) => n + 1);
  };

  const handleDelete = async (id: number) => {
    const res = await fetch(`/api/training-effectiveness/${id}`, { method: 'DELETE' });
    if (!res.ok) {
      setError((await res.json()).error ?? 'Delete failed');
      return;
    }
    setRefresh((n) => n + 1);
  };

  const columns: Column<Effectiveness>[] = [
    { key: 'employeeId', label: 'Employee', render: (r) => empName(r.employeeId) },
    { key: 'trainingScheduleId', label: 'Training', render: (r) => schedName(r.trainingScheduleId) },
    { key: 'preScore', label: 'Pre %', render: (r) => r.preScore ?? '—' },
    { key: 'postScore', label: 'Post %', render: (r) => r.postScore ?? '—' },
    { key: 'scoreImprovement', label: 'Improvement', render: (r) => (r.scoreImprovement != null ? `${r.scoreImprovement > 0 ? '+' : ''}${r.scoreImprovement}` : '—') },
    {
      key: 'effectivenessRating', label: 'Rating',
      render: (r) => r.effectivenessRating ? (
        <StatusBadge tone={RATING_TONE[r.effectivenessRating] ?? 'neutral'}>{r.effectivenessRating}</StatusBadge>
      ) : '—',
    },
  ];

  const rated = records.filter((r) => r.effectivenessRating);

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Learning"
        title="Training Effectiveness"
        description="Post-training evaluations — pre/post score lift and the Kirkpatrick L1–L4 ratings."
        actions={
          <Button
            variant="primary"
            onClick={() => { setEditingId(null); setInitialValues({}); setModalOpen(true); }}
          >
            + Evaluate
          </Button>
        }
      />

      <KPIGrid columns={4}>
        <KPICard label="Evaluations" value={records.length} tone="info" />
        <KPICard label="Excellent / Good" value={rated.filter((r) => r.effectivenessRating === 'EXCELLENT' || r.effectivenessRating === 'GOOD').length} tone="success" />
        <KPICard label="Average" value={rated.filter((r) => r.effectivenessRating === 'AVERAGE').length} tone="warning" />
        <KPICard label="Poor" value={rated.filter((r) => r.effectivenessRating === 'POOR').length} tone="danger" />
      </KPIGrid>

      {error && <Alert tone="danger">{error}</Alert>}

      <SectionCard title="Evaluations" count={loading ? undefined : f.filtered.length} flush>
        <DataTable
          variant="card"
          columns={columns}
          data={f.filtered}
          loading={loading}
          filters={f.controls}
          onEdit={(r) => {
            setEditingId(r.id);
            setInitialValues({
              trainingScheduleId: r.trainingScheduleId,
              employeeId: r.employeeId,
              preScore: r.preScore ?? undefined,
              postScore: r.postScore ?? undefined,
              level1Reaction: r.level1Reaction ?? undefined,
              level2Learning: r.level2Learning ?? undefined,
              level3Behavior: r.level3Behavior ?? undefined,
              level4Results: r.level4Results ?? undefined,
              evaluationDate: r.evaluationDate ? r.evaluationDate.slice(0, 10) : '',
              remarks: r.remarks ?? '',
            });
            setModalOpen(true);
          }}
          onDelete={(r) => setDeleteId(r.id)}
        />
      </SectionCard>

      <FormModal title={editingId ? 'Edit Evaluation' : 'New Evaluation'} fields={fields} initialValues={initialValues}
        isOpen={modalOpen} onClose={() => setModalOpen(false)} onSubmit={handleSubmit}
        submitLabel={editingId ? 'Update' : 'Create'} />

      <ConfirmDialog title="Delete Evaluation" message="Delete this effectiveness evaluation?"
        isOpen={deleteId !== null} onConfirm={() => deleteId && handleDelete(deleteId)} onClose={() => setDeleteId(null)} />
    </div>
  );
}
