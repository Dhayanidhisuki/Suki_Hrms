'use client';

/** Online-course evaluations by HR or the reporting manager — Learning → Results and ESS → Team Learning. */

import { useEffect, useState } from 'react';
import { saveError, Alert, Button, DataTable, FormModal, SectionCard, StatusBadge, type Column, type FieldDef } from '@/components/ui';

/** The manager's section: its average raises the level (4+) or asks for retraining (below 3). */
export const MANAGER_FIELDS: FieldDef[] = [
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

/** Completed online courses with the manager's evaluation of each. `teamOnly` limits the list to the caller's direct reports. */
export default function OnlineEvaluations({ teamOnly = false }: { teamOnly?: boolean }) {
  const [rows, setRows] = useState<OnlineRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [editing, setEditing] = useState<OnlineRow | null>(null);
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    let mounted = true;
    void (async () => {
      const res = await fetch(teamOnly ? '/api/training-effectiveness/online?team=1' : '/api/training-effectiveness/online');
      const body = await res.json().catch(() => ({}));
      if (!mounted) return;
      if (!res.ok) { setError(body.error ?? 'Could not load online courses'); setRows([]); return; }
      setRows(body.data ?? []);
    })();
    return () => { mounted = false; };
  }, [refresh, teamOnly]);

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
