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
import { Alert, Button, DataTable, EmptyState, FormModal, PageHeader, SectionCard, Spinner, StatusBadge, StatusFilterTabs, type Column } from '@/components/ui';
import { useStatusTabs } from '@/hooks/useStatusTabs';
import { useTableFilters, type FilterDef } from '@/hooks/useTableFilters';
import { useEmployeeDirectory } from '@/hooks/useEmployeeDirectory';
import { employeeOrgFilters } from '@/hooks/employeeOrgFilters';
import { ASSESSMENT_STATUS_LABEL, ASSESSMENT_STATUS_TONE } from '@/lib/performance/assessmentWorkflow';
import { MEASUREMENT_TYPE_OPTIONS, type MeasurementType } from '@/lib/performance/measurement';
import { empId } from '@/lib/employeeId';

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
  kpi: { id: number; code: string; name: string };
}
interface GoalKra { id: number; weightage: string; kraCode?: string | null; kraName?: string | null; kra: { code: string; name: string }; kpis: GoalKpi[] }
interface GoalSet {
  id: number;
  employeeId: number;
  status: string;
  returnedToStage: string | null;
  returnRemark: string | null;
  cycle: { id: number; code: string; name: string };
  employee: { id: number; employeeCode: string; oldEmployeeCode: string | null; firstName: string; lastName: string } | null;
  kras: GoalKra[];
}

const TYPE_LABEL = new Map(MEASUREMENT_TYPE_OPTIONS.map((o) => [o.value, o.label]));
const RELEVANT = new Set(['MANAGER_ASSESSMENT', 'REVIEWER_ASSESSMENT', 'ASSESSMENT_RETURNED']);

const TEAM_STATUSES = ['MANAGER_ASSESSMENT', 'REVIEWER_ASSESSMENT', 'ASSESSMENT_RETURNED'];
const TEAM_TAB_LABELS = { ASSESSMENT_RETURNED: 'Returned' };
const TEAM_TAB_TONES = { assessment_returned: 'danger' } as const;
const getGoalSetStatus = (r: GoalSet) => r.status;

type Draft = Record<number, { actualValue: string; rating: string; comments: string }>;

export default function TeamAssessmentPage() {
  const [rows, setRows] = useState<GoalSet[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [opening, setOpening] = useState<GoalSet | null>(null);
  const [draft, setDraft] = useState<Draft>({});
  const [busy, setBusy] = useState(false);
  const [returning, setReturning] = useState<GoalSet | null>(null);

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
      const list: GoalSet[] = ((await res.json()).data ?? []).filter((r: GoalSet) => RELEVANT.has(r.status));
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
        actualValue: kpi.actualValue ?? '',
        rating: (isManagerStage ? kpi.managerRating : kpi.reviewerRating) ?? '',
        comments: (isManagerStage ? kpi.managerComments : kpi.reviewerComments) ?? '',
      };
    }
    setDraft(d);
    setOpening(row);
    setError(null);
  };

  const submit = async (row: GoalSet, doSubmit: boolean) => {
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
        body: JSON.stringify({ kpis, submit: doSubmit }),
      });
      const payload = await res.json().catch(() => ({}));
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

  const columns: Column<GoalSet>[] = useMemo(() => [
    { key: 'employee', label: 'Employee', render: (r) => r.employee ? `${empId(r.employee)} —${r.employee.firstName} ${r.employee.lastName}` : '—' },
    { key: 'cycle', label: 'Cycle', render: (r) => r.cycle.code },
    { key: 'stage', label: 'Your Action', render: (r) => stageFor(r) === 'REVIEWER_ASSESSMENT' ? 'Reviewer rating' : stageFor(r) ? 'Manager rating' : 'Waiting on employee' },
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
          actions={<Button variant="ghost" onClick={() => setOpening(null)}>Back to list</Button>}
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
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            <Button variant="primary" onClick={() => void submit(opening, true)} disabled={busy}>{busy ? 'Submitting…' : 'Submit'}</Button>
            <Button variant="secondary" onClick={() => void submit(opening, false)} disabled={busy}>Save Draft</Button>
            <Button variant="danger" onClick={() => setReturning(opening)} disabled={busy}>Send Back</Button>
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
            onRowClick={open}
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
