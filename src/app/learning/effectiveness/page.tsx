'use client';

import { Suspense, useState, useEffect, useMemo, useCallback } from 'react';
import { useSearchParams } from 'next/navigation';
import { useTableFilters, type FilterDef } from '@/hooks/useTableFilters';
import { useReportPeriod } from '@/hooks/useReportPeriod';
import { usePersistedState } from '@/hooks/usePersistedState';
import type { ReportPeriod } from '@/lib/reportPeriod';
import { useEmployeeDirectory } from '@/hooks/useEmployeeDirectory';
import { employeeOrgFilters } from '@/hooks/employeeOrgFilters';
import { empId } from '@/lib/employeeId';
import { saveError, Alert, Button, DataTable, FormModal, ConfirmDialog, InfoTip, KPICard, KPIGrid, PageHeader, PeriodFilter, SectionCard, StatusBadge } from '@/components/ui';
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
  applicationOfLearning: number | null;
  behavioralChange: number | null;
  skillImprovement: number | null;
  productivityImprovement: number | null;
  qualityImprovement: number | null;
}

/** The manager's section: its average raises the level (4+) or asks for retraining (below 3). */
const MANAGER_FIELDS: FieldDef[] = [
  { name: 'applicationOfLearning', label: 'Manager: Applies the Learning (1–5)', type: 'number', min: 1, max: 5, info: "The manager's five ratings decide what happens next: an average of 4 or more raises the level, below 3 asks for retraining." },
  { name: 'behavioralChange', label: 'Manager: Change in the Way They Work (1–5)', type: 'number', min: 1, max: 5 },
  { name: 'skillImprovement', label: 'Manager: Skill Improvement (1–5)', type: 'number', min: 1, max: 5 },
  { name: 'productivityImprovement', label: 'Manager: Productivity (1–5)', type: 'number', min: 1, max: 5 },
  { name: 'qualityImprovement', label: 'Manager: Quality of Work (1–5)', type: 'number', min: 1, max: 5 },
];

interface OnlineRow {
  enrollmentId: number;
  employee: string;
  employeeCode: string;
  course: string;
  completedAt: string | null;
  evaluation: (Record<string, number | null> & { remarks?: string | null }) | null;
  average: number | null;
  canEvaluate: boolean;
}

/** Completed online courses with the manager's evaluation of each. */
function OnlineEvaluations() {
  const [rows, setRows] = useState<OnlineRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [editing, setEditing] = useState<OnlineRow | null>(null);
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    let mounted = true;
    void (async () => {
      const res = await fetch('/api/training-effectiveness/online');
      const body = await res.json().catch(() => ({}));
      if (!mounted) return;
      if (!res.ok) { setError(body.error ?? 'Could not load online courses'); setRows([]); return; }
      setRows(body.data ?? []);
    })();
    return () => { mounted = false; };
  }, [refresh]);

  const submit = async (values: Record<string, string | number | boolean>) => {
    if (!editing) return;
    const res = await fetch('/api/training-effectiveness/online', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...values, enrollmentId: editing.enrollmentId }),
    });
    const body = await res.json().catch(() => null);
    if (!res.ok) throw saveError(body, 'Save failed');
    setNotice(
      body?.result === 'RAISED' ? 'Saved — the skill level went up.'
        : body?.result === 'SIGN_OFF' ? 'Saved — a practical sign-off is now waiting.'
          : body?.result === 'RETRAINING' ? 'Saved — a retraining need is waiting for approval.'
            : 'Evaluation saved.',
    );
    setRefresh((n) => n + 1);
  };

  const columns: Column<OnlineRow>[] = [
    { key: 'employee', label: 'Employee', render: (r) => `${r.employee}${r.employeeCode ? ` (${r.employeeCode})` : ''}` },
    { key: 'course', label: 'Course' },
    { key: 'completedAt', label: 'Completed', render: (r) => (r.completedAt ? r.completedAt.slice(0, 10) : '—') },
    {
      key: 'average', label: 'Manager average',
      render: (r) => (r.average == null ? <span style={{ color: 'var(--text-muted)' }}>Not evaluated</span>
        : <StatusBadge tone={r.average >= 4 ? 'success' : r.average < 3 ? 'danger' : 'warning'}>{`${Math.round(r.average * 10) / 10} / 5`}</StatusBadge>),
    },
    {
      key: 'actions', label: '',
      render: (r) => (r.canEvaluate
        ? <Button size="xs" variant={r.evaluation ? 'secondary' : 'primary'} onClick={() => setEditing(r)}>{r.evaluation ? 'Change' : 'Evaluate'}</Button>
        : null),
    },
  ];

  return (
    <>
      {notice && <Alert tone="success" onDismiss={() => setNotice(null)}>{notice}</Alert>}
      {error && <Alert tone="danger">{error}</Alert>}
      <SectionCard title="Online courses" count={rows?.length} description="Evaluate a completed course once the change can be seen on the job." flush>
        <DataTable variant="card" columns={columns} data={rows ?? []} rowKey={(r) => r.enrollmentId} loading={!rows} emptyMessage="No completed online courses yet." />
      </SectionCard>
      <FormModal
        title={editing ? `Evaluate — ${editing.employee}: ${editing.course}` : 'Evaluate'}
        fields={[...MANAGER_FIELDS, { name: 'remarks', label: 'Remarks', type: 'textarea' }]}
        initialValues={Object.fromEntries(
          Object.entries(editing?.evaluation ?? {}).flatMap(([k, v]) => (v != null && (k === 'remarks' || MANAGER_FIELDS.some((m) => m.name === k)) ? [[k, v as string | number]] : [])),
        )}
        isOpen={editing !== null}
        onClose={() => setEditing(null)}
        onSubmit={submit}
        submitLabel="Save"
      />
    </>
  );
}

interface Employee { id: number; firstName: string; lastName: string | null; employeeCode: string; oldEmployeeCode: string | null }
interface Schedule { id: number; title: string | null; scheduledDate: string | null; trainingProgram?: { name: string } | null }

const RATING_TONE: Record<string, BadgeTone> = {
  EXCELLENT: 'success',
  GOOD: 'info',
  AVERAGE: 'warning',
  POOR: 'danger',
};

// ── Period: Monthly / Weekly / Day, or All time ────────────────────────────
/** Calendar day ("YYYY-MM-DD") of a date-only value, or the local day of a timestamp. */
function dayKey(v: string | null | undefined): string {
  if (!v) return '';
  if (/^\d{4}-\d{2}-\d{2}(T00:00:00(\.000)?Z)?$/.test(v)) return v.slice(0, 10);
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? '' : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** "All time" pill + the shared PeriodFilter; picking a period turns All time off. */
function PeriodControl({ basis, allTime, setAllTime, period, setPeriod }: {
  basis: string; allTime: boolean; setAllTime: (v: boolean) => void; period: ReportPeriod; setPeriod: (p: ReportPeriod) => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      {basis && <span className="text-xs" style={{ color: 'var(--text-muted)' }}>{basis}</span>}
      <button
        type="button"
        aria-pressed={allTime}
        onClick={() => setAllTime(!allTime)}
        className={`inline-flex h-7 items-center whitespace-nowrap rounded-full border px-3 text-[11px] font-medium transition-colors ${
          allTime
            ? 'border-transparent bg-[var(--primary)] text-white shadow-sm'
            : 'border-[var(--border-main)] bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
        }`}
      >
        All time
      </button>
      <div className={allTime ? 'opacity-60' : undefined}>
        <PeriodFilter value={period} onChange={(p) => { setPeriod(p); setAllTime(false); }} />
      </div>
    </div>
  );
}

// useSearchParams needs a Suspense boundary for the static prerender.
export default function EffectivenessPage() {
  return (
    <Suspense fallback={null}>
      <EffectivenessContent />
    </Suspense>
  );
}

function EffectivenessContent() {
  const searchParams = useSearchParams();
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

  // Opened from a session's Evaluate panel (?scheduleId=&employeeId=): start a new evaluation for that person.
  // Done while rendering (not in an effect) so the form opens on the first paint.
  const query = searchParams.toString();
  const [handledQuery, setHandledQuery] = useState<string | null>(null);
  if (query !== handledQuery) {
    setHandledQuery(query);
    const scheduleId = Number(searchParams.get('scheduleId')) || 0;
    const employeeId = Number(searchParams.get('employeeId')) || 0;
    if (scheduleId > 0) {
      setEditingId(null);
      setInitialValues({ trainingScheduleId: scheduleId, ...(employeeId > 0 ? { employeeId } : {}) });
      setModalOpen(true);
    }
  }

  // Period by evaluation date (replaces the old Months dropdown).
  const { period, setPeriod, from, to } = useReportPeriod();
  const [allTime, setAllTime] = usePersistedState('allTime', true);
  const inPeriod = useCallback((v: string | null | undefined) => {
    if (allTime) return true;
    const k = dayKey(v);
    return !!k && k >= from && k <= to;
  }, [allTime, from, to]);
  const periodRows = useMemo(() => records.filter((r) => inPeriod(r.evaluationDate)), [records, inPeriod]);

  const dir = useEmployeeDirectory();
  const filterDefs = useMemo<FilterDef<Effectiveness>[]>(
    () => [
      { key: 'rating', label: 'Ratings', get: (r) => r.effectivenessRating },
      { key: 'program', label: 'Programs', get: (r) => schedules.find((x) => x.id === r.trainingScheduleId)?.trainingProgram?.name, width: 'w-52' },
      ...employeeOrgFilters<Effectiveness>(dir, (r) => dir.byId.get(r.employeeId), ['department', 'designation', 'employeeType']),
    ],
    [dir, schedules],
  );
  const f = useTableFilters(periodRows, filterDefs);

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
      info: 'The training session being evaluated. Pick the date the employee attended.',
    },
    { name: 'employeeId', label: 'Employee', type: 'select', required: true, options: employees.map((e) => ({ label: empLabel(e), value: e.id })) },
    { name: 'preScore', label: 'Pre-Training Score (%)', type: 'number', min: 0, max: 100, info: 'Test score before the training. Example: 40. With the post score, it gives the improvement and the rating.' },
    { name: 'postScore', label: 'Post-Training Score (%)', type: 'number', min: 0, max: 100, info: 'Test score after the training. Improvement = post − pre: 75+ points is Excellent, 50+ Good, 25+ Average, less is Poor.' },
    { name: 'level1Reaction', label: 'L1 Reaction (1–5)', type: 'number', min: 1, max: 5, info: 'Level 1 — did the employee find the training useful and well run? 1 = poor, 5 = excellent. Usually from their feedback form.' },
    { name: 'level2Learning', label: 'L2 Learning (%)', type: 'number', min: 0, max: 100, info: 'Level 2 — how much they learned, as a %. Example: 80 if they got 80% in the end-of-training test.' },
    { name: 'level3Behavior', label: 'L3 Behavior (1–5)', type: 'number', min: 1, max: 5, info: 'Level 3 — does the employee now work differently? Rated by the supervisor a few weeks later. Example: 4 if they now follow the new setup steps.' },
    { name: 'level4Results', label: 'L4 Results (1–5)', type: 'number', min: 1, max: 5, info: 'Level 4 — did work results improve? Example: fewer rejects or less downtime on their machine. Leave empty until results can be seen.' },
    ...MANAGER_FIELDS,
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

  const shown = f.filtered;
  const rated = shown.filter((r) => r.effectivenessRating);
  const lifts = shown.map((r) => r.scoreImprovement).filter((n): n is number => n != null);
  const avgLift = lifts.length ? Math.round((lifts.reduce((a, b) => a + b, 0) / lifts.length) * 10) / 10 : null;
  const pct = (n: number) => (rated.length ? `${Math.round((n / rated.length) * 100)}% of rated` : undefined);
  const good = rated.filter((r) => r.effectivenessRating === 'EXCELLENT' || r.effectivenessRating === 'GOOD').length;
  const average = rated.filter((r) => r.effectivenessRating === 'AVERAGE').length;
  const poor = rated.filter((r) => r.effectivenessRating === 'POOR').length;

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Learning"
        title="Training Effectiveness"
        description={<>Post-training evaluations — pre/post score lift and the Kirkpatrick L1–L4 ratings. Enter the scores after a session; the improvement and rating are worked out for you.<InfoTip text="L1 = how they liked it, L2 = what they learned, L3 = whether they work differently, L4 = whether results improved. Fill L3 and L4 later, once the change can be seen on the job." /></>}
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
        <KPICard label="Evaluations" value={shown.length} tone="info" subtitle={avgLift != null ? `Average lift ${avgLift > 0 ? '+' : ''}${avgLift} points` : undefined} />
        <KPICard label="Excellent / Good" value={good} tone="success" subtitle={pct(good)} />
        <KPICard label="Average" value={average} tone="warning" subtitle={pct(average)} />
        <KPICard label="Poor" value={poor} tone="danger" subtitle={pct(poor)} />
      </KPIGrid>

      {error && <Alert tone="danger">{error}</Alert>}

      <div className="flex flex-wrap items-center justify-end gap-2">
        <PeriodControl basis="Evaluated" allTime={allTime} setAllTime={setAllTime} period={period} setPeriod={setPeriod} />
      </div>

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
              applicationOfLearning: r.applicationOfLearning ?? undefined,
              behavioralChange: r.behavioralChange ?? undefined,
              skillImprovement: r.skillImprovement ?? undefined,
              productivityImprovement: r.productivityImprovement ?? undefined,
              qualityImprovement: r.qualityImprovement ?? undefined,
              evaluationDate: r.evaluationDate ? r.evaluationDate.slice(0, 10) : '',
              remarks: r.remarks ?? '',
            });
            setModalOpen(true);
          }}
          onDelete={(r) => setDeleteId(r.id)}
        />
      </SectionCard>

      <OnlineEvaluations />

      <FormModal title={editingId ? 'Edit Evaluation' : 'New Evaluation'} fields={fields} initialValues={initialValues}
        isOpen={modalOpen} onClose={() => setModalOpen(false)} onSubmit={handleSubmit}
        submitLabel={editingId ? 'Update' : 'Create'} />

      <ConfirmDialog title="Delete Evaluation" message="Delete this effectiveness evaluation?"
        isOpen={deleteId !== null} onConfirm={() => deleteId && handleDelete(deleteId)} onClose={() => setDeleteId(null)} />
    </div>
  );
}
