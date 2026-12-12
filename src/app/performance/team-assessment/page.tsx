/**
 * Team Assessment — the Manager (L1) and Reviewer (L2) stages of BRD §19-§20
 * in one screen. The list is whatever the backend already scopes to this
 * actor's reports; which action is available on a given row is decided by
 * that row's own status (MANAGER_ASSESSMENT vs REVIEWER_ASSESSMENT), not by
 * a client-side guess at the viewer's level — the API enforces the real
 * check (isLevel1ManagerFor / isLevel2ManagerFor) either way.
 */

'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, Button, DataTable, EmptyState, FormModal, PageHeader, SectionCard, Spinner, StatusBadge, StatusFilterTabs, type Column, useConfirm } from '@/components/ui';
import { useStatusTabs } from '@/hooks/useStatusTabs';
import { useTableFilters, type FilterDef } from '@/hooks/useTableFilters';
import { useEmployeeDirectory } from '@/hooks/useEmployeeDirectory';
import { employeeOrgFilters } from '@/hooks/employeeOrgFilters';
import { ASSESSMENT_STATUS_LABEL, ASSESSMENT_STATUS_TONE } from '@/lib/performance/assessmentWorkflow';
import { MEASUREMENT_TYPE_OPTIONS, type MeasurementType } from '@/lib/performance/measurement';
import { empId } from '@/lib/employeeId';
import AppraisalLearningPanel from '@/components/learning/AppraisalLearningPanel';
import AppraisalEvidencePanel from '@/components/performance/AppraisalEvidencePanel';
import AppraisalPdfButton from '@/components/performance/AppraisalPdfButton';
import { confirmOverdueTraining, isOverdueTraining } from '@/components/performance/OverdueTraining';
import { fetchCurrentUser } from '@/lib/currentUser';
import CompetencyRatings, {
  competencyDraftComplete, competencyPayload, initialCompetencyDraft, type CompetencyDraft, type GoalSetCompetencyRow,
} from '@/components/performance/CompetencyRatings';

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
  managerRating: string | null;
  managerComments: string | null;
  reviewerRating: string | null;
  reviewerComments: string | null;
  trackedActual?: number | null;
  trackedMonths?: number;
  kpi: { id: number; code: string; name: string };
}
interface GoalKra { id: number; weightage: string; kraCode?: string | null; kraName?: string | null; kra: { code: string; name: string }; kpis: GoalKpi[] }
interface GoalSet {
  id: number;
  employeeId: number;
  status: string;
  returnedToStage: string | null;
  returnRemark: string | null;
  selfAssessmentDueAt?: string | null;
  cycle: { id: number; code: string; name: string; startDate?: string; endDate?: string };
  employee: { id: number; employeeCode: string; oldEmployeeCode: string | null; firstName: string; lastName: string } | null;
  kras: GoalKra[];
  competencies?: GoalSetCompetencyRow[];
  competencyWeightPct?: string | null;
}

const TYPE_LABEL = new Map(MEASUREMENT_TYPE_OPTIONS.map((o) => [o.value, o.label]));
// SELF_ASSESSMENT rows are listed too, so a manager can see who has not
// submitted yet and skip the self stage once its deadline has passed (Q3).
const RELEVANT = new Set(['SELF_ASSESSMENT', 'MANAGER_ASSESSMENT', 'REVIEWER_ASSESSMENT', 'ASSESSMENT_RETURNED']);

const TEAM_STATUSES = ['SELF_ASSESSMENT', 'MANAGER_ASSESSMENT', 'REVIEWER_ASSESSMENT', 'ASSESSMENT_RETURNED'];
const TEAM_TAB_LABELS = { SELF_ASSESSMENT: 'Waiting on Employee', ASSESSMENT_RETURNED: 'Returned' };
const TEAM_TAB_TONES = { self_assessment: 'warning', assessment_returned: 'danger' } as const;
const isOverdue = (r: { status: string; selfAssessmentDueAt?: string | null }) =>
  r.status === 'SELF_ASSESSMENT' && !!r.selfAssessmentDueAt && new Date(r.selfAssessmentDueAt) <= new Date();
const getGoalSetStatus = (r: GoalSet) => r.status;

type Draft = Record<number, { actualValue: string; rating: string; comments: string }>;

export default function TeamAssessmentPage() {
  const [rows, setRows] = useState<GoalSet[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [opening, setOpening] = useState<GoalSet | null>(null);
  const [draft, setDraft] = useState<Draft>({});
  const [compDraft, setCompDraft] = useState<CompetencyDraft>({});
  const [busy, setBusy] = useState(false);
  const [returning, setReturning] = useState<GoalSet | null>(null);
  const { confirm } = useConfirm();

  const tabs = useStatusTabs(rows, getGoalSetStatus, { statuses: TEAM_STATUSES, labels: TEAM_TAB_LABELS, tones: TEAM_TAB_TONES, includeUnknown: false });
  const dir = useEmployeeDirectory();
  const filterDefs = useMemo<FilterDef<GoalSet>[]>(
    () => [
      { key: 'cycle', label: 'Cycles', get: (r) => r.cycle.code, sort: 'desc', width: 'w-40' },
      ...employeeOrgFilters<GoalSet>(dir, (r) => dir.byId.get(r.employeeId), ['department', 'designation']),
    ],
    [dir],
  );
  const f = useTableFilters(tabs.filtered, filterDefs);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/performance/goal-assignment');
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? 'Failed to load');
      // The list API also returns the viewer's own goal set (it scopes to "me + my reports");
      // this screen is only for rating others, so drop it.
      const me = await fetchCurrentUser();
      const ownId = me?.employeeId ?? null;
      const list: GoalSet[] = ((await res.json()).data ?? []).filter((r: GoalSet) => RELEVANT.has(r.status) && r.employeeId !== ownId);
      const details = await Promise.all(list.map(async (r) => {
        const d = await fetch(`/api/performance/goal-assignment/${r.id}`);
        return d.ok ? ((await d.json()) as GoalSet) : null;
      }));
      setRows(details.filter((d): d is GoalSet => d != null));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setLoading(false);
    }
  }, []);

  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void load(); }, [load]);

  const stageFor = (row: GoalSet): 'MANAGER_ASSESSMENT' | 'REVIEWER_ASSESSMENT' | null => {
    if (row.status === 'MANAGER_ASSESSMENT') return 'MANAGER_ASSESSMENT';
    if (row.status === 'REVIEWER_ASSESSMENT') return 'REVIEWER_ASSESSMENT';
    if (row.status === 'ASSESSMENT_RETURNED' && row.returnedToStage === 'MANAGER_ASSESSMENT') return 'MANAGER_ASSESSMENT';
    return null; // returned to SELF_ASSESSMENT — waiting on the employee, nothing for this screen to do
  };

  const open = (row: GoalSet) => {
    const d: Draft = {};
    for (const kra of row.kras) for (const kpi of kra.kpis) {
      const isManagerStage = stageFor(row) === 'MANAGER_ASSESSMENT';
      d[kpi.id] = {
        // Self-assessed actual first, else the Monthly KPI Entry roll-up.
        actualValue: kpi.actualValue ?? (kpi.trackedActual != null ? String(kpi.trackedActual) : ''),
        rating: (isManagerStage ? kpi.managerRating : kpi.reviewerRating) ?? '',
        comments: (isManagerStage ? kpi.managerComments : kpi.reviewerComments) ?? '',
      };
    }
    setDraft(d);
    setCompDraft(initialCompetencyDraft(row.competencies, stageFor(row) === 'REVIEWER_ASSESSMENT' ? 'reviewer' : 'manager'));
    setOpening(row);
    setError(null);
  };

  const submit = async (row: GoalSet, doSubmit: boolean, acknowledgeOverdueTraining = false) => {
    const stage = stageFor(row);
    if (!stage) return;
    setBusy(true);
    setError(null);
    try {
      const endpoint = stage === 'MANAGER_ASSESSMENT' ? 'manager-assessment' : 'reviewer-assessment';
      const kpis = Object.entries(draft).map(([id, v]) =>
        stage === 'MANAGER_ASSESSMENT'
          ? { id: Number(id), actualValue: v.actualValue === '' ? null : Number(v.actualValue), managerRating: v.rating === '' ? null : Number(v.rating), managerComments: v.comments || null }
          : { id: Number(id), reviewerRating: v.rating === '' ? null : Number(v.rating), reviewerComments: v.comments || null }
      );
      const res = await fetch(`/api/performance/goal-assignment/${row.id}/${endpoint}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kpis, competencies: competencyPayload(compDraft), submit: doSubmit, ...(acknowledgeOverdueTraining ? { acknowledgeOverdueTraining: true } : {}) }),
      });
      const payload = await res.json().catch(() => ({}));
      // Self → Manager chain: the appraisal completes on this submit, so the overdue-training check applies.
      if (res.status === 409 && isOverdueTraining(payload)) {
        setBusy(false);
        if (await confirmOverdueTraining(confirm, payload)) await submit(row, doSubmit, true);
        return;
      }
      if (!res.ok) throw new Error(payload.error ?? 'Request failed');
      setNotice(doSubmit ? 'Assessment submitted.' : 'Draft saved.');
      setOpening(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Request failed');
    } finally {
      setBusy(false);
    }
  };

  const sendBack = async (remark: string) => {
    if (!returning) return;
    const res = await fetch(`/api/performance/goal-assignment/${returning.id}/return`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ remark }),
    });
    const payload = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(payload.error ?? 'Failed to return');
    setNotice('Sent back for revision.');
    setReturning(null);
    setOpening(null);
    await load();
  };

  const skipSelf = async (row: GoalSet) => {
    const ok = await confirm({
      title: 'Skip self-assessment',
      message: `The self-assessment deadline has passed. Move ${row.employee ? `${row.employee.firstName} ${row.employee.lastName}` : 'this employee'} straight to your manager rating? This is recorded as "self-assessment skipped".`,
      confirmLabel: 'Skip and rate now',
    });
    if (!ok) return;
    setError(null);
    const res = await fetch(`/api/performance/goal-assignment/${row.id}/skip-self-assessment`, { method: 'POST' });
    const payload = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(payload.error ?? 'Failed to skip self-assessment');
      return;
    }
    setNotice('Self-assessment skipped — the set is now in Manager Assessment.');
    await load();
  };

  const columns: Column<GoalSet>[] = useMemo(() => [
    { key: 'employee', label: 'Employee', render: (r) => r.employee ? `${empId(r.employee)} —${r.employee.firstName} ${r.employee.lastName}` : '—' },
    { key: 'cycle', label: 'Cycle', render: (r) => r.cycle.code },
    {
      key: 'stage',
      label: 'Your Action',
      render: (r) => {
        if (r.status === 'SELF_ASSESSMENT') {
          const due = r.selfAssessmentDueAt ? r.selfAssessmentDueAt.slice(0, 10) : '—';
          return isOverdue(r)
            ? <span style={{ color: 'var(--color-danger)' }}>Self-assessment overdue (due {due})</span>
            : `Waiting on employee (due ${due})`;
        }
        return stageFor(r) === 'REVIEWER_ASSESSMENT' ? 'Reviewer rating' : stageFor(r) ? 'Manager rating' : 'Waiting on employee';
      },
    },
    { key: 'status', label: 'Status', render: (r) => <StatusBadge tone={ASSESSMENT_STATUS_TONE[r.status] ?? 'neutral'} dot>{ASSESSMENT_STATUS_LABEL[r.status] ?? r.status}</StatusBadge> },
  ], []);

  return (
    <div className="space-y-4">
      <PageHeader eyebrow="Performance" title="Team Assessment" description="Rate each direct report's KPIs for the current cycle, or act as Level-2 reviewer where applicable." />
      {notice && <Alert tone="success" onDismiss={() => setNotice(null)}>{notice}</Alert>}
      {error && <Alert tone="danger" onDismiss={() => setError(null)}>{error}</Alert>}

      {opening ? (
        <SectionCard
          title={opening.employee ? `${empId(opening.employee)} —${opening.employee.firstName} ${opening.employee.lastName}` : 'Assessment'}
          description={`${opening.cycle.code} — ${opening.cycle.name}`}
          actions={<div className="flex items-center gap-2"><AppraisalPdfButton goalSetId={opening.id} /><Button variant="ghost" onClick={() => setOpening(null)}>Back to list</Button></div>}
        >
          {opening.status === 'ASSESSMENT_RETURNED' && opening.returnRemark && (
            <Alert tone="warning">Returned: &ldquo;{opening.returnRemark}&rdquo;</Alert>
          )}
          <div className="space-y-3">
            {opening.kras.map((kra) => (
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
                        <div className="mt-1 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                          Self: {kpi.actualValue ?? '—'} actual, rating {kpi.selfRating ?? '—'}
                          {kpi.employeeComments && <> — &ldquo;{kpi.employeeComments}&rdquo;</>}
                        </div>
                        {stageFor(opening) === 'REVIEWER_ASSESSMENT' && (
                          <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                            Manager: rating {kpi.managerRating ?? '—'}{kpi.managerComments && <> — &ldquo;{kpi.managerComments}&rdquo;</>}
                          </div>
                        )}
                      </div>
                      {stageFor(opening) === 'MANAGER_ASSESSMENT' && (
                        <label className="block text-xs">
                          <span className="mb-1 block" style={{ color: 'var(--text-muted)' }}>Actual (override)</span>
                          <input type="number" step="any" className="form-control" value={draft[kpi.id]?.actualValue ?? ''} onChange={(e) => setDraft((p) => ({ ...p, [kpi.id]: { ...p[kpi.id], actualValue: e.target.value } }))} />
                          {kpi.trackedActual != null && (
                            <span className="mt-0.5 block text-[10px]" style={{ color: 'var(--text-muted)' }}>
                              Monthly entries: {kpi.trackedActual} ({kpi.trackedMonths} month{kpi.trackedMonths === 1 ? '' : 's'})
                            </span>
                          )}
                        </label>
                      )}
                      <label className="block text-xs">
                        <span className="mb-1 block" style={{ color: 'var(--text-muted)' }}>{stageFor(opening) === 'REVIEWER_ASSESSMENT' ? 'Reviewer rating (1-5)' : 'Manager rating (1-5)'}</span>
                        <input type="number" step="any" min={1} max={5} className="form-control" value={draft[kpi.id]?.rating ?? ''} onChange={(e) => setDraft((p) => ({ ...p, [kpi.id]: { ...p[kpi.id], rating: e.target.value } }))} />
                      </label>
                      <label className="block text-xs">
                        <span className="mb-1 block" style={{ color: 'var(--text-muted)' }}>Comment</span>
                        <input className="form-control" value={draft[kpi.id]?.comments ?? ''} onChange={(e) => setDraft((p) => ({ ...p, [kpi.id]: { ...p[kpi.id], comments: e.target.value } }))} />
                      </label>
                    </div>
                  ))}
                </div>
              </div>
            ))}
            <AppraisalEvidencePanel goalSetId={opening.id} employeeId={opening.employeeId} />
            <AppraisalLearningPanel employeeId={opening.employeeId} from={opening.cycle.startDate} to={opening.cycle.endDate} />
            <CompetencyRatings
              rows={opening.competencies ?? []}
              stage={stageFor(opening) === 'REVIEWER_ASSESSMENT' ? 'reviewer' : 'manager'}
              draft={compDraft}
              onChange={setCompDraft}
              weightLabel={opening.competencyWeightPct != null ? `${Number(opening.competencyWeightPct)}% of final score` : undefined}
            />
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            <Button
              variant="primary"
              onClick={() => void submit(opening, true)}
              disabled={busy || !competencyDraftComplete(compDraft)}
              title={!competencyDraftComplete(compDraft) ? 'Rate every competency first' : undefined}
            >
              {busy ? 'Submitting…' : 'Submit'}
            </Button>
            <Button variant="secondary" onClick={() => void submit(opening, false)} disabled={busy}>Save Draft</Button>
            {opening.status !== 'ASSESSMENT_RETURNED' && (
              <Button variant="danger" onClick={() => setReturning(opening)} disabled={busy}>Send Back</Button>
            )}
          </div>
        </SectionCard>
      ) : loading ? (
        <div className="flex justify-center p-8"><Spinner /></div>
      ) : rows.length === 0 ? (
        <EmptyState title="Nothing awaiting your action" description="Your reports' assessments will appear here once they reach your stage." />
      ) : (
        <>
          <StatusFilterTabs tabs={tabs} />
          <DataTable
            variant="card"
            columns={columns}
            data={f.filtered}
            filters={f.controls}
            onRowClick={(r) => { if (stageFor(r)) open(r); }}
            renderRowActions={(r) => isOverdue(r) ? (
              <Button variant="secondary" size="sm" onClick={() => void skipSelf(r)}>Skip self-assessment</Button>
            ) : null}
            emptyMessage={tabs.value ? `No ${tabs.items.find((i) => i.value === tabs.value)?.label.toLowerCase() ?? ''} assessments` : 'Nothing awaiting your action.'}
          />
        </>
      )}

      <FormModal
        isOpen={returning !== null}
        onClose={() => setReturning(null)}
        title="Send back for revision"
        fields={[{ name: 'remark', label: 'Remark', type: 'textarea', required: true, placeholder: 'Min 10 characters — tells the recipient what to fix' }]}
        onSubmit={async (v) => { await sendBack(String(v.remark)); }}
        submitLabel="Send Back"
      />
    </div>
  );
}
