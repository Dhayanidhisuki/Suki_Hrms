/**
 * HR Finalisation — BRD §22. HR reviews the computed score/rating (self +
 * manager + reviewer ratings already in, weighted up from each KPI's
 * achievement %), may override the final rating band, and closes the cycle
 * for that employee. The underlying score itself is never hand-edited here —
 * only which configured band it maps to.
 */

'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, Button, DataTable, EmptyState, FormModal, PageHeader, SearchableSelect, SectionCard, Spinner, StatusBadge, type Column, useConfirm } from '@/components/ui';
import { useTableFilters, type FilterDef } from '@/hooks/useTableFilters';
import { useEmployeeDirectory } from '@/hooks/useEmployeeDirectory';
import { employeeOrgFilters } from '@/hooks/employeeOrgFilters';
import { empId } from '@/lib/employeeId';
import AppraisalLearningPanel from '@/components/learning/AppraisalLearningPanel';
import AppraisalEvidencePanel from '@/components/performance/AppraisalEvidencePanel';
import AppraisalPdfButton from '@/components/performance/AppraisalPdfButton';
import { confirmOverdueTraining, isOverdueTraining } from '@/components/performance/OverdueTraining';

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
interface CompetencyRow { id: number; name: string; weightage: string; selfRating: string | null; managerRating: string | null; reviewerRating: string | null }
interface Projection { goalSetId: number; status: string; score: number | null; kpiScorePct: number | null; competencyScorePct: number | null; attendanceScorePct?: number | null; feedbackScorePct?: number | null; learningScorePct?: number | null; ratingScaleId: number | null }
interface CalibrationBand { id: number; grade: string; label: string; guidelinePct: number | null; count: number; pct: number; offGuideline: boolean }
interface Calibration { total: number; unrated: number; smallGroup: boolean; bands: CalibrationBand[]; projections: Projection[] }
interface GoalSet {
  id: number;
  status: string;
  overallAchievementPct: string | null;
  overallScore: string | null;
  ratingScaleId: number | null;
  ratingScale: RatingScale | null;
  cycle: { id: number; code: string; name: string; startDate?: string; endDate?: string };
  employee: { id: number; employeeCode: string; oldEmployeeCode: string | null; firstName: string; lastName: string } | null;
  kras: GoalKra[];
  competencies?: CompetencyRow[];
  kpiWeightPct?: string | null;
  competencyWeightPct?: string | null;
  attendanceWeightPct?: string | null;
  feedbackWeightPct?: string | null;
  learningWeightPct?: string | null;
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
  const { confirm } = useConfirm();
  const [returning, setReturning] = useState(false);
  const [calibration, setCalibration] = useState<Calibration | null>(null);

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
      const [res, scaleRes, calRes] = await Promise.all([
        fetch('/api/performance/goal-assignment?status=HR_FINALIZATION'),
        fetch('/api/performance/rating-scales'),
        fetch('/api/performance/calibration'),
      ]);
      if (calRes.ok) setCalibration(await calRes.json());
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

  const finalize = async (acknowledgeOverdueTraining = false) => {
    if (!opening) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/performance/goal-assignment/${opening.id}/hr-finalize`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...(overrideScaleId ? { ratingScaleId: Number(overrideScaleId) } : {}),
          ...(acknowledgeOverdueTraining ? { acknowledgeOverdueTraining: true } : {}),
        }),
      });
      const payload = await res.json().catch(() => ({}));
      if (res.status === 409 && isOverdueTraining(payload)) {
        setBusy(false);
        if (await confirmOverdueTraining(confirm, payload)) await finalize(true);
        return;
      }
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

  // HR → Manager send-back (Q2): the manager corrects and resubmits; the set
  // comes back here once the chain is done again.
  const sendBack = async (remark: string) => {
    if (!opening) return;
    const res = await fetch(`/api/performance/goal-assignment/${opening.id}/return`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ remark }),
    });
    const payload = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(payload.error ?? 'Failed to send back');
    setReturning(false);
    setOpening(null);
    setNotice('Sent back to the manager for revision.');
    await load();
  };

  const projectionOf = useCallback((id: number) => calibration?.projections.find((p) => p.goalSetId === id) ?? null, [calibration]);
  const bandOf = useCallback((id: number | null) => (id == null ? null : scales.find((s) => s.id === id) ?? null), [scales]);

  const columns: Column<GoalSet>[] = useMemo(() => [
    { key: 'employee', label: 'Employee', render: (r) => r.employee ? `${empId(r.employee)} —${r.employee.firstName} ${r.employee.lastName}` : '—' },
    { key: 'cycle', label: 'Cycle', render: (r) => r.cycle.code },
    {
      key: 'projected',
      label: 'Projected score',
      render: (r) => {
        const p = projectionOf(r.id);
        const band = bandOf(p?.ratingScaleId ?? null);
        if (!p || p.score == null) return <span style={{ color: 'var(--text-muted)' }}>—</span>;
        return <span className="tabular-nums">{p.score}%{band ? ` · ${band.grade}` : ''}</span>;
      },
    },
    { key: 'status', label: 'Status', render: () => <StatusBadge tone="accent" dot>HR Finalisation</StatusBadge> },
  ], [projectionOf, bandOf]);

  return (
    <div className="space-y-4">
      <PageHeader eyebrow="Performance" title="HR Finalisation" description="Confirm the final score and rating band for assessments that have completed the rating chain." />
      {notice && <Alert tone="success" onDismiss={() => setNotice(null)}>{notice}</Alert>}
      {error && <Alert tone="danger" onDismiss={() => setError(null)}>{error}</Alert>}

      {opening ? (
        <SectionCard
          title={opening.employee ? `${empId(opening.employee)} —${opening.employee.firstName} ${opening.employee.lastName}` : 'Assessment'}
          description={`${opening.cycle.code} — ${opening.cycle.name}`}
          actions={<div className="flex items-center gap-2"><AppraisalPdfButton goalSetId={opening.id} /><Button variant="ghost" onClick={() => setOpening(null)}>Back to list</Button></div>}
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

          {opening.employee && <div className="mt-3"><AppraisalEvidencePanel goalSetId={opening.id} employeeId={opening.employee.id} /></div>}
          {opening.employee && <div className="mt-3"><AppraisalLearningPanel employeeId={opening.employee.id} from={opening.cycle.startDate} to={opening.cycle.endDate} /></div>}

          {(() => {
            const p = projectionOf(opening.id);
            if (!p) return null;
            const kw = Number(opening.kpiWeightPct ?? 100);
            const cw = Number(opening.competencyWeightPct ?? 0);
            const aw = Number(opening.attendanceWeightPct ?? 0);
            const fw = Number(opening.feedbackWeightPct ?? 0);
            const lw = Number(opening.learningWeightPct ?? 0);
            const band = bandOf(p.ratingScaleId);
            return (
              <div className="mt-4 grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
                {[
                  { label: `KPI score (${kw}%)`, value: p.kpiScorePct != null ? `${p.kpiScorePct}%` : '—' },
                  { label: `Competency score (${cw}%)`, value: cw > 0 && p.competencyScorePct != null ? `${p.competencyScorePct}%` : 'not used' },
                  ...(aw > 0 ? [{ label: `Attendance & conduct (${aw}%)`, value: p.attendanceScorePct != null ? `${p.attendanceScorePct}%` : 'no data — left out' }] : []),
                  ...(fw > 0 ? [{ label: `360 feedback (${fw}%)`, value: p.feedbackScorePct != null ? `${p.feedbackScorePct}%` : 'too few answers — left out' }] : []),
                  ...(lw > 0 ? [{ label: `Learning (${lw}%)`, value: p.learningScorePct != null ? `${p.learningScorePct}%` : 'nothing to measure — left out' }] : []),
                  { label: 'Final score', value: p.score != null ? `${p.score}%` : '—' },
                  { label: 'Grade (auto)', value: band ? `${band.grade} — ${band.label}` : 'no band' },
                ].map((t) => (
                  <div key={t.label} className="rounded-lg border p-2.5" style={{ borderColor: 'var(--border-main)' }}>
                    <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>{t.label}</div>
                    <div className="mt-0.5 font-semibold tabular-nums">{t.value}</div>
                  </div>
                ))}
              </div>
            );
          })()}

          {(opening.competencies?.length ?? 0) > 0 && (
            <div className="mt-4 overflow-x-auto rounded-lg border" style={{ borderColor: 'var(--border-main)' }}>
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left" style={{ color: 'var(--text-muted)' }}>
                    <th className="px-2.5 py-2 font-medium">Competency</th>
                    <th className="px-2.5 py-2 font-medium">Weight</th>
                    <th className="px-2.5 py-2 font-medium">Self / Manager / Reviewer</th>
                  </tr>
                </thead>
                <tbody>
                  {opening.competencies!.map((c) => (
                    <tr key={c.id} className="border-t" style={{ borderColor: 'var(--border-main)' }}>
                      <td className="px-2.5 py-2">{c.name}</td>
                      <td className="px-2.5 py-2 tabular-nums">{Number(c.weightage)}%</td>
                      <td className="px-2.5 py-2 tabular-nums">{c.selfRating ?? '—'} / {c.managerRating ?? '—'} / {c.reviewerRating ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {scales.length === 0 && (
            <div className="mt-4">
              <Alert tone="warning">No rating bands are set up, so the score cannot be mapped to a grade. Add them under Masters → Performance Setup → Rating Scale.</Alert>
            </div>
          )}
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
            <div className="flex flex-wrap gap-2">
              <Button variant="primary" onClick={() => void finalize()} disabled={busy}>{busy ? 'Finalising…' : 'Finalise'}</Button>
              <Button variant="danger" onClick={() => setReturning(true)} disabled={busy}>Send back to manager</Button>
            </div>
          </div>
        </SectionCard>
      ) : loading ? (
        <div className="flex justify-center p-8"><Spinner /></div>
      ) : rows.length === 0 ? (
        <EmptyState title="Nothing awaiting finalisation" description="Assessments land here once the self, manager and (if configured) reviewer stages are all submitted." />
      ) : (
        <>
          {calibration && calibration.total > 0 && (
            <SectionCard
              title="Calibration — rating distribution"
              description={`${calibration.total} employee(s) in this cycle: finalised as given, waiting ones as projected from their current score.`}
            >
              {calibration.smallGroup && (
                <p className="mb-2 text-xs" style={{ color: 'var(--text-muted)' }}>
                  Fewer than 15 people — a distribution guideline is not meaningful yet, so treat it as information only.
                </p>
              )}
              <div className="space-y-1.5">
                {calibration.bands.map((b) => (
                  <div key={b.id} className="grid grid-cols-[4rem_1fr_7rem] items-center gap-2 text-sm">
                    <div className="font-medium">{b.grade}</div>
                    <div className="relative h-4 overflow-hidden rounded" style={{ backgroundColor: 'var(--bg-subtle)' }}>
                      <div className="h-full rounded" style={{ width: `${Math.min(b.pct, 100)}%`, backgroundColor: b.offGuideline && !calibration.smallGroup ? 'var(--color-warning)' : 'var(--primary)' }} />
                      {b.guidelinePct != null && (
                        <div className="absolute top-0 h-full w-0.5" title={`Guideline ${b.guidelinePct}%`} style={{ left: `${Math.min(b.guidelinePct, 100)}%`, backgroundColor: 'var(--text-primary)' }} />
                      )}
                    </div>
                    <div className="text-xs tabular-nums" style={{ color: 'var(--text-muted)' }}>
                      {b.count} · {b.pct}%{b.guidelinePct != null ? ` (guide ${b.guidelinePct}%)` : ''}
                    </div>
                  </div>
                ))}
              </div>
              {calibration.bands.some((b) => b.offGuideline) && !calibration.smallGroup && (
                <div className="mt-2"><Alert tone="warning">Some bands are more than 10 points off the guideline — review those ratings, or override the band when finalising.</Alert></div>
              )}
            </SectionCard>
          )}
          <DataTable variant="card" columns={columns} data={f.filtered} filters={f.controls} onRowClick={open} emptyMessage="Nothing awaiting finalisation." />
        </>
      )}

      <FormModal
        isOpen={returning}
        onClose={() => setReturning(false)}
        title="Send back to manager"
        fields={[{ name: 'remark', label: 'Remark', type: 'textarea', required: true, placeholder: 'Min 10 characters — tells the manager what to fix' }]}
        onSubmit={async (v) => { await sendBack(String(v.remark)); }}
        submitLabel="Send Back"
      />
    </div>
  );
}
