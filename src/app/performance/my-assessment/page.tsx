/**
 * My Assessment (employee self-assessment) — BRD §18.
 *
 * Lists the caller's own goal sets sitting at SELF_ASSESSMENT (or returned
 * back to that stage by the manager). For each KPI the employee enters the
 * actual achieved value, a 1-5 self-rating and a comment; Save Draft
 * autosaves without advancing, Submit requires every KPI filled in and
 * moves the set on to Manager Assessment.
 */

'use client';

import { useCallback, useEffect, useState } from 'react';
import { Alert, Button, EmptyState, PageHeader, SectionCard, Spinner, StatusBadge } from '@/components/ui';
import { MEASUREMENT_TYPE_OPTIONS, type MeasurementType } from '@/lib/performance/measurement';
import CompetencyRatings, {
  competencyDraftComplete, competencyPayload, initialCompetencyDraft, type CompetencyDraft, type GoalSetCompetencyRow,
} from '@/components/performance/CompetencyRatings';
import AppraisalEvidencePanel from '@/components/performance/AppraisalEvidencePanel';
import AppraisalLearningPanel from '@/components/learning/AppraisalLearningPanel';

interface GoalKpi {
  id: number;
  description: string;
  measurementType: MeasurementType;
  unit: string;
  target: string;
  weightage: string;
  actualValue: string | null;
  selfRating: string | null;
  employeeComments: string | null;
  /** Monthly KPI Entry values rolled up for this KPI (null when none entered). */
  trackedActual?: number | null;
  trackedMonths?: number;
  kpi: { id: number; code: string; name: string };
}
interface GoalKra {
  id: number;
  weightage: string;
  kraCode?: string | null;
  kraName?: string | null;
  kra: { id: number; code: string; name: string; category: string };
  kpis: GoalKpi[];
}
interface GoalSet {
  id: number;
  status: string;
  returnedByStage: string | null;
  returnRemark: string | null;
  cycle: { id: number; code: string; name: string; startDate: string; endDate: string };
  kras: GoalKra[];
  competencies?: GoalSetCompetencyRow[];
  competencyWeightPct?: string | null;
}

const TYPE_LABEL = new Map(MEASUREMENT_TYPE_OPTIONS.map((o) => [o.value, o.label]));

type Draft = Record<number, { actualValue: string; selfRating: string; employeeComments: string }>;

export default function MyAssessmentPage() {
  const [sets, setSets] = useState<GoalSet[]>([]);
  const [drafts, setDrafts] = useState<Record<number, Draft>>({});
  const [compDrafts, setCompDrafts] = useState<Record<number, CompetencyDraft>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState<number | null>(null);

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
      const listRes = await fetch(`/api/performance/goal-assignment?employeeId=${me.employeeId}`);
      if (!listRes.ok) throw new Error((await listRes.json().catch(() => ({}))).error ?? 'Failed to load');
      const rows: Array<{ id: number; status: string; returnedToStage: string | null }> = (await listRes.json()).data ?? [];
      const relevant = rows.filter((r) => r.status === 'SELF_ASSESSMENT' || (r.status === 'ASSESSMENT_RETURNED' && r.returnedToStage === 'SELF_ASSESSMENT'));
      const details = await Promise.all(
        relevant.map(async (r) => {
          const res = await fetch(`/api/performance/goal-assignment/${r.id}`);
          return res.ok ? ((await res.json()) as GoalSet) : null;
        })
      );
      const loaded = details.filter((d): d is GoalSet => d != null);
      setSets(loaded);
      setDrafts((prev) => {
        const next = { ...prev };
        for (const set of loaded) {
          if (next[set.id]) continue;
          const d: Draft = {};
          for (const kra of set.kras) for (const kpi of kra.kpis) {
            // Pre-fill from Monthly KPI Entry when nothing has been typed yet.
            const tracked = kpi.trackedActual != null ? String(kpi.trackedActual) : '';
            d[kpi.id] = { actualValue: kpi.actualValue ?? tracked, selfRating: kpi.selfRating ?? '', employeeComments: kpi.employeeComments ?? '' };
          }
          next[set.id] = d;
        }
        return next;
      });
      setCompDrafts((prev) => {
        const next = { ...prev };
        for (const set of loaded) if (!next[set.id]) next[set.id] = initialCompetencyDraft(set.competencies, 'self');
        return next;
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setLoading(false);
    }
  }, []);

  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void load(); }, [load]);

  const setField = (setId: number, kpiId: number, field: keyof Draft[number], value: string) => {
    setDrafts((prev) => ({ ...prev, [setId]: { ...prev[setId], [kpiId]: { ...prev[setId]?.[kpiId], [field]: value } } }));
  };

  const save = async (set: GoalSet, submit: boolean) => {
    setBusy(set.id);
    setError(null);
    try {
      const draft = drafts[set.id] ?? {};
      const kpis = Object.entries(draft).map(([id, v]) => ({
        id: Number(id),
        actualValue: v.actualValue === '' ? null : Number(v.actualValue),
        selfRating: v.selfRating === '' ? null : Number(v.selfRating),
        employeeComments: v.employeeComments || null,
      }));
      const res = await fetch(`/api/performance/goal-assignment/${set.id}/self-assessment`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kpis, competencies: competencyPayload(compDrafts[set.id] ?? {}), submit }),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload.error ?? 'Request failed');
      setNotice(submit ? 'Self-assessment submitted to your manager.' : 'Draft saved.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Request failed');
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Performance"
        title="My Assessment"
        description="Enter what you actually achieved against each KPI, rate yourself, and submit for your manager's review."
      />

      {notice && <Alert tone="success" onDismiss={() => setNotice(null)}>{notice}</Alert>}
      {error && <Alert tone="danger" onDismiss={() => setError(null)}>{error}</Alert>}

      {loading ? (
        <div className="flex justify-center p-8"><Spinner /></div>
      ) : sets.length === 0 ? (
        <EmptyState title="Nothing awaiting your self-assessment" description="Once your manager starts the assessment for an active cycle, it will appear here." />
      ) : (
        sets.map((set) => {
          const draft = drafts[set.id] ?? {};
          const compDraft = compDrafts[set.id] ?? {};
          const complete = set.kras.every((k) => k.kpis.every((p) => draft[p.id]?.actualValue !== '' && draft[p.id]?.selfRating !== ''))
            && competencyDraftComplete(compDraft);
          return (
            <SectionCard
              key={set.id}
              title={`${set.cycle.code} — ${set.cycle.name}`}
              description={`${set.cycle.startDate.slice(0, 10)} → ${set.cycle.endDate.slice(0, 10)}`}
              actions={<StatusBadge tone="warning" dot>Self-Assessment</StatusBadge>}
            >
              {set.status === 'ASSESSMENT_RETURNED' && set.returnRemark && (
                <Alert tone="warning">Your manager sent this back: &ldquo;{set.returnRemark}&rdquo;</Alert>
              )}

              <div className="space-y-3">
                {set.kras.map((kra) => (
                  <div key={kra.id} className="rounded-lg border" style={{ borderColor: 'var(--border-main)' }}>
                    <div className="flex items-center justify-between gap-3 border-b p-2.5" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-subtle)' }}>
                      <div className="font-medium">{kra.kraCode ?? kra.kra.code} — {kra.kraName ?? kra.kra.name}</div>
                      <StatusBadge tone="accent">{Number(kra.weightage)}%</StatusBadge>
                    </div>
                    <div className="divide-y" style={{ borderColor: 'var(--border-main)' }}>
                      {kra.kpis.map((kpi) => (
                        <div key={kpi.id} className="grid gap-2 p-2.5 sm:grid-cols-5">
                          <div className="sm:col-span-2">
                            <div className="text-sm font-medium">{kpi.kpi.code} — {kpi.kpi.name}</div>
                            <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                              {TYPE_LABEL.get(kpi.measurementType) ?? kpi.measurementType} · Target {Number(kpi.target)} {kpi.unit}
                            </div>
                          </div>
                          <label className="block text-xs">
                            <span className="mb-1 block" style={{ color: 'var(--text-muted)' }}>Actual achieved</span>
                            <input type="number" step="any" className="form-control" value={draft[kpi.id]?.actualValue ?? ''} onChange={(e) => setField(set.id, kpi.id, 'actualValue', e.target.value)} />
                            {kpi.trackedActual != null && (
                              <span className="mt-0.5 block text-[10px]" style={{ color: 'var(--text-muted)' }}>
                                Monthly entries: {kpi.trackedActual} ({kpi.trackedMonths} month{kpi.trackedMonths === 1 ? '' : 's'})
                              </span>
                            )}
                          </label>
                          <label className="block text-xs">
                            <span className="mb-1 block" style={{ color: 'var(--text-muted)' }}>Self rating (1-5)</span>
                            <input type="number" step="any" min={1} max={5} className="form-control" value={draft[kpi.id]?.selfRating ?? ''} onChange={(e) => setField(set.id, kpi.id, 'selfRating', e.target.value)} />
                          </label>
                          <label className="block text-xs">
                            <span className="mb-1 block" style={{ color: 'var(--text-muted)' }}>Comment</span>
                            <input className="form-control" value={draft[kpi.id]?.employeeComments ?? ''} onChange={(e) => setField(set.id, kpi.id, 'employeeComments', e.target.value)} />
                          </label>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
                <CompetencyRatings
                  rows={set.competencies ?? []}
                  stage="self"
                  draft={compDraft}
                  onChange={(next) => setCompDrafts((prev) => ({ ...prev, [set.id]: next }))}
                  weightLabel={set.competencyWeightPct != null ? `${Number(set.competencyWeightPct)}% of final score` : undefined}
                />
                <div className="mt-3"><AppraisalEvidencePanel goalSetId={set.id} employeeId={0} /></div>
                <div className="mt-3"><AppraisalLearningPanel employeeId="self" from={set.cycle.startDate} to={set.cycle.endDate} /></div>
              </div>

              <div className="mt-4 flex flex-wrap gap-2">
                <Button variant="primary" onClick={() => void save(set, true)} disabled={busy === set.id || !complete} title={!complete ? 'Fill in actual + self-rating for every KPI and rate every competency first' : undefined}>
                  {busy === set.id ? 'Submitting…' : 'Submit'}
                </Button>
                <Button variant="secondary" onClick={() => void save(set, false)} disabled={busy === set.id}>Save Draft</Button>
              </div>
            </SectionCard>
          );
        })
      )}
    </div>
  );
}
