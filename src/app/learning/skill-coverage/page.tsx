/**
 * Skill Coverage — cross-training view (manufacturing practice: at least 3
 * people qualified per critical operation and at least 1 who can train).
 * Per skill: how many are qualified, how many can train, how many are still
 * learning — with single-point-of-failure and no-trainer flags.
 */

'use client';

import { useCallback, useEffect, useState } from 'react';
import { Alert, DataTable, PageHeader, StatusBadge, type Column, type BadgeTone } from '@/components/ui';

interface Row {
  skillId: number; code: string | null; name: string; category: string | null; required: boolean;
  rated: number; qualified: number; trainers: number; learning: number; flags: string[];
}
interface Resp { rows: Row[]; summary: { skills: number; atTarget: number; singlePoint: number; noTrainer: number } }

const FLAG: Record<string, { label: string; tone: BadgeTone }> = {
  NOBODY_QUALIFIED: { label: 'Nobody qualified', tone: 'danger' },
  SINGLE_POINT: { label: 'Single point of failure', tone: 'danger' },
  BELOW_TARGET: { label: 'Below target', tone: 'warning' },
  NO_TRAINER: { label: 'No trainer', tone: 'warning' },
};

export default function SkillCoveragePage() {
  const [departments, setDepartments] = useState<Array<{ id: number; name: string }>>([]);
  const [departmentId, setDepartmentId] = useState('');
  const [qualifiedLevel, setQualifiedLevel] = useState('3');
  const [trainerLevel, setTrainerLevel] = useState('4');
  const [target, setTarget] = useState('3');
  const [data, setData] = useState<Resp | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      const res = await fetch('/api/masters/departments?limit=500');
      if (res.ok) setDepartments((await res.json()).data ?? []);
    })();
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({ qualifiedLevel, trainerLevel, target, ...(departmentId ? { departmentId } : {}) });
      const res = await fetch(`/api/learning-automation/coverage?${qs}`);
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error ?? 'Failed to load coverage');
      setData(body);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load coverage');
    } finally {
      setLoading(false);
    }
  }, [departmentId, qualifiedLevel, trainerLevel, target]);

  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void load(); }, [load]);

  const t = Number(target) || 3;
  const columns: Column<Row>[] = [
    {
      key: 'name', label: 'Skill', render: (r) => (
        <div className="leading-tight">
          <div className="font-medium">{r.name}{r.required && <StatusBadge tone="accent" className="ml-2">Required</StatusBadge>}</div>
          <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>{[r.code, r.category].filter(Boolean).join(' · ')}</div>
        </div>
      ),
    },
    {
      key: 'qualified', label: `Qualified (≥ L${qualifiedLevel})`, render: (r) => (
        <div className="flex items-center gap-2">
          <div className="h-2 w-24 overflow-hidden rounded" style={{ backgroundColor: 'var(--bg-subtle)' }}>
            <div className="h-full" style={{ width: `${Math.min(100, (r.qualified / t) * 100)}%`, backgroundColor: r.qualified >= t ? 'var(--color-success)' : r.qualified <= 1 ? 'var(--color-danger)' : 'var(--color-warning)' }} />
          </div>
          <span className="tabular-nums text-sm">{r.qualified} / {t}</span>
        </div>
      ),
    },
    { key: 'trainers', label: `Can train (≥ L${trainerLevel})`, render: (r) => <span className="tabular-nums">{r.trainers}</span> },
    { key: 'learning', label: 'Still learning', render: (r) => <span className="tabular-nums">{r.learning}</span> },
    {
      key: 'flags', label: 'Risk', render: (r) => r.flags.length === 0
        ? <StatusBadge tone="success" dot>Covered</StatusBadge>
        : <div className="flex flex-wrap gap-1">{r.flags.map((f) => <StatusBadge key={f} tone={FLAG[f]?.tone ?? 'neutral'}>{FLAG[f]?.label ?? f}</StatusBadge>)}</div>,
    },
  ];

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Learning"
        title="Skill Coverage"
        description="Cross-training view: how many people are qualified for each skill against the target, who can train, and where one absence stops the work."
      />
      {error && <Alert tone="danger" onDismiss={() => setError(null)}>{error}</Alert>}

      <div className="flex flex-wrap items-end gap-3">
        <label className="block text-xs">
          <span className="mb-1 block" style={{ color: 'var(--text-muted)' }}>Department</span>
          <select className="form-control w-56" value={departmentId} onChange={(e) => setDepartmentId(e.target.value)}>
            <option value="">All departments</option>
            {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select>
        </label>
        {[
          { label: 'Qualified from level', value: qualifiedLevel, set: setQualifiedLevel },
          { label: 'Trainer from level', value: trainerLevel, set: setTrainerLevel },
          { label: 'Target qualified people', value: target, set: setTarget },
        ].map((f) => (
          <label key={f.label} className="block text-xs">
            <span className="mb-1 block" style={{ color: 'var(--text-muted)' }}>{f.label}</span>
            <input type="number" min={1} max={10} className="form-control w-28" value={f.value} onChange={(e) => f.set(e.target.value)} />
          </label>
        ))}
      </div>

      {data && (
        <div className="grid gap-3 sm:grid-cols-4">
          {[
            { label: 'Skills tracked', value: data.summary.skills },
            { label: `At target (${t}+ qualified)`, value: data.summary.atTarget },
            { label: 'Single point of failure', value: data.summary.singlePoint },
            { label: 'No in-house trainer', value: data.summary.noTrainer },
          ].map((x) => (
            <div key={x.label} className="rounded-xl border p-3" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}>
              <div className="text-xs" style={{ color: 'var(--text-muted)' }}>{x.label}</div>
              <div className="mt-1 text-xl font-semibold tabular-nums">{x.value}</div>
            </div>
          ))}
        </div>
      )}

      <DataTable
        variant="card"
        columns={columns}
        data={data?.rows ?? []}
        rowKey={(r) => r.skillId}
        loading={loading}
        emptyMessage="No skills rated yet. Import a skill library (Learning → Industry Setup) and rate people in the Skill Matrix."
      />
    </div>
  );
}
