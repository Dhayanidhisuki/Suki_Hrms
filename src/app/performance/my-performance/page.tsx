/**
 * My Performance — read-only report card of the caller's own completed
 * assessments: final score, rating band, and the per-KPI breakdown with
 * every stage's rating and comments.
 */

'use client';

import AppraisalPdfButton from '@/components/performance/AppraisalPdfButton';
import { useCallback, useEffect, useState } from 'react';
import { Alert, EmptyState, PageHeader, SectionCard, Spinner, StatusBadge } from '@/components/ui';

interface GoalKpi {
  id: number;
  actualValue: string | null;
  achievementPct: string | null;
  selfRating: string | null;
  employeeComments: string | null;
  managerRating: string | null;
  managerComments: string | null;
  reviewerRating: string | null;
  reviewerComments: string | null;
  target: string;
  unit: string;
  kpi: { code: string; name: string };
}
interface GoalKra { id: number; weightage: string; kraCode?: string | null; kraName?: string | null; kra: { code: string; name: string }; kpis: GoalKpi[] }
const pct = (v: string | number | null | undefined) => (v != null ? `${Number(v).toFixed(1)}%` : '—');
interface RatingScale { label: string; grade: string }
interface GoalSet {
  id: number;
  status: string;
  overallAchievementPct: string | null;
  overallScore: string | null;
  kpiScorePct?: string | null;
  competencyScorePct?: string | null;
  kpiWeightPct?: string | null;
  competencyWeightPct?: string | null;
  attendanceWeightPct?: string | null;
  attendanceScorePct?: string | null;
  feedbackWeightPct?: string | null;
  feedbackScorePct?: string | null;
  learningWeightPct?: string | null;
  learningScorePct?: string | null;
  competencies?: Array<{ id: number; name: string; weightage: string; selfRating: string | null; managerRating: string | null; reviewerRating: string | null }>;
  ratingScale: RatingScale | null;
  cycle: { id: number; code: string; name: string; startDate: string; endDate: string };
  kras: GoalKra[];
}

export default function MyPerformancePage() {
  const [sets, setSets] = useState<GoalSet[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const meRes = await fetch('/api/auth/me');
      if (!meRes.ok) throw new Error('Could not load your profile');
      const me = await meRes.json();
      if (typeof me.employeeId !== 'number') {
        setSets([]);
        setError('No employee record is linked to this login.');
        return;
      }
      const listRes = await fetch(`/api/performance/goal-assignment?employeeId=${me.employeeId}&status=COMPLETED`);
      if (!listRes.ok) throw new Error((await listRes.json().catch(() => ({}))).error ?? 'Failed to load');
      const rows: Array<{ id: number }> = (await listRes.json()).data ?? [];
      const details = await Promise.all(rows.map(async (r) => {
        const res = await fetch(`/api/performance/goal-assignment/${r.id}`);
        return res.ok ? ((await res.json()) as GoalSet) : null;
      }));
      setSets(details.filter((d): d is GoalSet => d != null));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setLoading(false);
    }
  }, []);

  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void load(); }, [load]);

  return (
    <div className="space-y-4">
      <PageHeader eyebrow="Performance" title="My Performance" description="Your finalised results for each completed performance cycle." />
      {error && <Alert tone="danger" onDismiss={() => setError(null)}>{error}</Alert>}

      {loading ? (
        <div className="flex justify-center p-8"><Spinner /></div>
      ) : sets.length === 0 ? (
        <EmptyState title="No completed assessments yet" description="Your results will appear here once HR finalises a cycle." />
      ) : (
        sets.map((set) => (
          <SectionCard
            key={set.id}
            title={`${set.cycle.code} — ${set.cycle.name}`}
            description={`${set.cycle.startDate.slice(0, 10)} → ${set.cycle.endDate.slice(0, 10)}`}
            actions={
              <div className="flex items-center gap-2">
                {(set.overallScore ?? set.overallAchievementPct) != null && (
                  <StatusBadge tone="info">Final {Number(set.overallScore ?? set.overallAchievementPct).toFixed(1)}%</StatusBadge>
                )}
                {set.ratingScale && <StatusBadge tone="success" dot>{set.ratingScale.grade} — {set.ratingScale.label}</StatusBadge>}
                <AppraisalPdfButton goalSetId={set.id} fileName={`appraisal-${set.cycle.code}.pdf`} label="PDF" />
              </div>
            }
          >
            {[set.competencyWeightPct, set.attendanceWeightPct, set.feedbackWeightPct, set.learningWeightPct].some((w) => Number(w ?? 0) > 0) && (
              <div className="mb-3 grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
                {[
                  { label: `KPIs (${Number(set.kpiWeightPct ?? 100)}% of score)`, value: pct(set.kpiScorePct) },
                  ...([
                    ['Competencies', set.competencyWeightPct, set.competencyScorePct],
                    ['Attendance & conduct', set.attendanceWeightPct, set.attendanceScorePct],
                    ['360 feedback', set.feedbackWeightPct, set.feedbackScorePct],
                    ['Learning', set.learningWeightPct, set.learningScorePct],
                  ] as const).filter(([, w]) => Number(w ?? 0) > 0).map(([lbl, w, v]) => ({ label: `${lbl} (${Number(w)}% of score)`, value: v != null ? pct(v) : 'left out' })),
                  { label: 'Final score', value: pct(set.overallScore) },
                ].map((t) => (
                  <div key={t.label} className="rounded-lg border p-2.5" style={{ borderColor: 'var(--border-main)' }}>
                    <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>{t.label}</div>
                    <div className="mt-0.5 font-semibold tabular-nums">{t.value}</div>
                  </div>
                ))}
              </div>
            )}
            <div className="space-y-3">
              {(set.competencies?.length ?? 0) > 0 && (
                <div className="rounded-lg border" style={{ borderColor: 'var(--border-main)' }}>
                  <div className="border-b p-2.5 font-medium" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-subtle)' }}>Competencies &amp; behaviour</div>
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="text-left" style={{ color: 'var(--text-muted)' }}>
                        <th className="px-2.5 py-2 font-medium">Competency</th>
                        <th className="px-2.5 py-2 font-medium">Weight</th>
                        <th className="px-2.5 py-2 font-medium">Self / Manager / Reviewer</th>
                      </tr>
                    </thead>
                    <tbody>
                      {set.competencies!.map((c) => (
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
              {set.kras.map((kra) => (
                <div key={kra.id} className="rounded-lg border" style={{ borderColor: 'var(--border-main)' }}>
                  <div className="flex items-center justify-between gap-3 border-b p-2.5" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-subtle)' }}>
                    <div className="font-medium">{kra.kraCode ?? kra.kra.code} — {kra.kraName ?? kra.kra.name}</div>
                    <StatusBadge tone="accent">{Number(kra.weightage)}%</StatusBadge>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="text-left" style={{ color: 'var(--text-muted)' }}>
                          <th className="px-2.5 py-2 font-medium">KPI</th>
                          <th className="px-2.5 py-2 font-medium">Actual / Target</th>
                          <th className="px-2.5 py-2 font-medium">Achievement %</th>
                          <th className="px-2.5 py-2 font-medium">Self</th>
                          <th className="px-2.5 py-2 font-medium">Manager</th>
                          <th className="px-2.5 py-2 font-medium">Reviewer</th>
                        </tr>
                      </thead>
                      <tbody>
                        {kra.kpis.map((kpi) => (
                          <tr key={kpi.id} className="border-t align-top" style={{ borderColor: 'var(--border-main)' }}>
                            <td className="px-2.5 py-2">{kpi.kpi.code} — {kpi.kpi.name}</td>
                            <td className="px-2.5 py-2 tabular-nums">{kpi.actualValue ?? '—'} / {Number(kpi.target)} {kpi.unit}</td>
                            <td className="px-2.5 py-2 tabular-nums">{kpi.achievementPct ?? '—'}</td>
                            <td className="px-2.5 py-2 text-xs">{kpi.selfRating ?? '—'}{kpi.employeeComments && <div style={{ color: 'var(--text-muted)' }}>{kpi.employeeComments}</div>}</td>
                            <td className="px-2.5 py-2 text-xs">{kpi.managerRating ?? '—'}{kpi.managerComments && <div style={{ color: 'var(--text-muted)' }}>{kpi.managerComments}</div>}</td>
                            <td className="px-2.5 py-2 text-xs">{kpi.reviewerRating ?? '—'}{kpi.reviewerComments && <div style={{ color: 'var(--text-muted)' }}>{kpi.reviewerComments}</div>}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ))}
            </div>
          </SectionCard>
        ))
      )}
    </div>
  );
}
