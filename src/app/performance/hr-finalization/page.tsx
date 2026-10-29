/**
 * HR Finalisation — BRD §22. HR reviews the computed score/rating (self +
 * manager + reviewer ratings already in, weighted up from each KPI's
 * achievement %), may override the final rating band, and closes the cycle
 * for that employee. The underlying score itself is never hand-edited here —
 * only which configured band it maps to.
 */

'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, Button, DataTable, EmptyState, PageHeader, SearchableSelect, SectionCard, Spinner, StatusBadge, type Column } from '@/components/ui';
import { useTableFilters, type FilterDef } from '@/hooks/useTableFilters';
import { useEmployeeDirectory } from '@/hooks/useEmployeeDirectory';
import { employeeOrgFilters } from '@/hooks/employeeOrgFilters';
import { empId } from '@/lib/employeeId';

interface GoalKpi {
  id: number;
  weightage: string;
  actualValue: string | null;
  achievementPct: string | null;
  weightedScore: string | null;
  selfRating: string | null;
  managerRating: string | null;
  reviewerRating: string | null;
  kpi: { code: string; name: string };
}
interface GoalKra { id: number; weightage: string; kraCode?: string | null; kraName?: string | null; kra: { code: string; name: string }; kpis: GoalKpi[] }
interface RatingScale { id: number; code: string; label: string; grade: string; minScore: string; maxScore: string }
interface GoalSet {
  id: number;
  status: string;
  overallAchievementPct: string | null;
  overallScore: string | null;
  ratingScaleId: number | null;
  ratingScale: RatingScale | null;
  cycle: { id: number; code: string; name: string };
  employee: { id: number; employeeCode: string; oldEmployeeCode: string | null; firstName: string; lastName: string } | null;
  kras: GoalKra[];
}

export default function HrFinalizationPage() {
  const [rows, setRows] = useState<GoalSet[]>([]);
  const [scales, setScales] = useState<RatingScale[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [opening, setOpening] = useState<GoalSet | null>(null);
  const [overrideScaleId, setOverrideScaleId] = useState('');
  const [busy, setBusy] = useState(false);

  const dir = useEmployeeDirectory();
  const filterDefs = useMemo<FilterDef<GoalSet>[]>(
    () => [
      { key: 'cycle', label: 'Cycles', get: (r) => r.cycle.code, sort: 'desc', width: 'w-40' },
      ...employeeOrgFilters<GoalSet>(dir, (r) => (r.employee ? dir.byId.get(r.employee.id) : undefined)),
    ],
    [dir],
  );
  const f = useTableFilters(rows, filterDefs);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [res, scaleRes] = await Promise.all([
        fetch('/api/performance/goal-assignment?status=HR_FINALIZATION'),
        fetch('/api/performance/rating-scales'),
      ]);
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? 'Failed to load');
      const list: Array<{ id: number }> = (await res.json()).data ?? [];
      const details = await Promise.all(list.map(async (r) => {
        const d = await fetch(`/api/performance/goal-assignment/${r.id}`);
        return d.ok ? ((await d.json()) as GoalSet) : null;
      }));
      setRows(details.filter((d): d is GoalSet => d != null));
      if (scaleRes.ok) setScales((await scaleRes.json()).data ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setLoading(false);
    }
  }, []);

  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void load(); }, [load]);

  const open = (row: GoalSet) => {
    setOpening(row);
    setOverrideScaleId('');
    setError(null);
  };

  const finalize = async () => {
    if (!opening) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/performance/goal-assignment/${opening.id}/hr-finalize`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(overrideScaleId ? { ratingScaleId: Number(overrideScaleId) } : {}),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload.error ?? 'Failed to finalise');
      setNotice('Assessment finalised.');
      setOpening(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to finalise');
    } finally {
      setBusy(false);
    }
  };

  const columns: Column<GoalSet>[] = useMemo(() => [
    { key: 'employee', label: 'Employee', render: (r) => r.employee ? `${empId(r.employee)} —${r.employee.firstName} ${r.employee.lastName}` : '—' },
    { key: 'cycle', label: 'Cycle', render: (r) => r.cycle.code },
    { key: 'status', label: 'Status', render: () => <StatusBadge tone="accent" dot>HR Finalisation</StatusBadge> },
  ], []);

  return (
    <div className="space-y-4">
      <PageHeader eyebrow="Performance" title="HR Finalisation" description="Confirm the final score and rating band for assessments that have completed the rating chain." />
      {notice && <Alert tone="success" onDismiss={() => setNotice(null)}>{notice}</Alert>}
      {error && <Alert tone="danger" onDismiss={() => setError(null)}>{error}</Alert>}

      {opening ? (
        <SectionCard
          title={opening.employee ? `${empId(opening.employee)} —${opening.employee.firstName} ${opening.employee.lastName}` : 'Assessment'}
          description={`${opening.cycle.code} — ${opening.cycle.name}`}
          actions={<Button variant="ghost" onClick={() => setOpening(null)}>Back to list</Button>}
        >
          <div className="overflow-x-auto rounded-lg border" style={{ borderColor: 'var(--border-main)' }}>
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left" style={{ color: 'var(--text-muted)' }}>
                  <th className="px-2.5 py-2 font-medium">KPI</th>
                  <th className="px-2.5 py-2 font-medium">Actual</th>
                  <th className="px-2.5 py-2 font-medium">Achievement %</th>
                  <th className="px-2.5 py-2 font-medium">Weighted</th>
                  <th className="px-2.5 py-2 font-medium">Self / Manager / Reviewer</th>
                </tr>
              </thead>
              <tbody>
                {opening.kras.flatMap((kra) => kra.kpis.map((kpi) => (
                  <tr key={kpi.id} className="border-t" style={{ borderColor: 'var(--border-main)' }}>
                    <td className="px-2.5 py-2">{kpi.kpi.code} — {kpi.kpi.name}</td>
                    <td className="px-2.5 py-2 tabular-nums">{kpi.actualValue ?? '—'}</td>
                    <td className="px-2.5 py-2 tabular-nums">{kpi.achievementPct ?? '—'}</td>
                    <td className="px-2.5 py-2 tabular-nums">{kpi.weightedScore ?? '—'}</td>
                    <td className="px-2.5 py-2 tabular-nums">{kpi.selfRating ?? '—'} / {kpi.managerRating ?? '—'} / {kpi.reviewerRating ?? '—'}</td>
                  </tr>
                )))}
              </tbody>
            </table>
          </div>

          <div className="mt-4 grid gap-3 sm:grid-cols-2 sm:items-end">
            <label className="block text-xs">
              <span className="mb-1 block" style={{ color: 'var(--text-muted)' }}>Override rating band (optional — auto-resolved otherwise)</span>
              <SearchableSelect
                value={overrideScaleId}
                options={scales.map((s) => ({ value: s.id, label: `${s.grade} — ${s.label} (${s.minScore}-${s.maxScore})` }))}
                onChange={(v) => setOverrideScaleId(String(v))}
                placeholder="Auto-resolve from score"
              />
            </label>
            <Button variant="primary" onClick={() => void finalize()} disabled={busy}>{busy ? 'Finalising…' : 'Finalise'}</Button>
          </div>
        </SectionCard>
      ) : loading ? (
        <div className="flex justify-center p-8"><Spinner /></div>
      ) : rows.length === 0 ? (
        <EmptyState title="Nothing awaiting finalisation" description="Assessments land here once the self, manager and (if configured) reviewer stages are all submitted." />
      ) : (
        <DataTable variant="card" columns={columns} data={f.filtered} filters={f.controls} onRowClick={open} emptyMessage="Nothing awaiting finalisation." />
      )}
    </div>
  );
}
