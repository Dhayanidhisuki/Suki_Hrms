/**
 * Performance — Cycle Overview.
 *
 * Landing page for the module: the active cycle's goal-setting and
 * assessment status counts, sets that need attention (returned goals, stale
 * acceptances, sent-back assessments, overdue self-assessments), the results
 * of completed assessments (average achievement, rating band split), and
 * recent cycles with which template(s) they used.
 */

'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert, DataTable, EmptyState, ModuleKpiRow, PageHeader, SectionCard, Spinner, StatusBadge, Button,
  type Column, type BadgeTone, type ModuleKpiItem,
} from '@/components/ui';
import { useTableFilters, type FilterDef } from '@/hooks/useTableFilters';
import { useEmployeeDirectory } from '@/hooks/useEmployeeDirectory';
import { employeeOrgFilters } from '@/hooks/employeeOrgFilters';
import { empId } from '@/lib/employeeId';

interface CycleSummary {
  id: number; code: string; name: string; cycleType: string;
  startDate: string; endDate: string; goalSettingStart: string; goalSettingEnd: string;
  status: 'DRAFT' | 'ACTIVE' | 'CLOSED';
}
interface FunnelEntry { status: string; _count: { _all: number } }
interface NeedsActionRow {
  id: number; employeeId: number; cycleId: number; templateId: number | null;
  status: 'RETURNED' | 'PENDING_ACCEPTANCE' | 'ASSESSMENT_RETURNED' | 'SELF_ASSESSMENT';
  submittedAt: string | null; returnedAt: string | null; employeeRemark: string | null;
  selfAssessmentDueAt?: string | null; returnedToStage?: string | null; returnRemark?: string | null;
  pendingSince?: string | null;
  employee: { id: number; employeeCode: string; oldEmployeeCode: string | null; firstName: string; lastName: string } | null;
  template: { id: number; code: string; name: string } | null;
  reissuable: boolean;
}
interface RecentCycle extends CycleSummary {
  templatesUsed: Array<{ id: number; code: string; name: string }>;
}
interface OverviewResponse {
  activeCycles: CycleSummary[];
  funnel: FunnelEntry[];
  needsAction: NeedsActionRow[];
  results?: {
    completed: number;
    averageAchievementPct: number | null;
    bands: Array<{ ratingScaleId: number | null; grade: string | null; label: string | null; count: number }>;
  };
  staleThresholdDays: number;
  recentCycles: RecentCycle[];
  scope: { isHr: boolean };
}

const FUNNEL_ORDER: Array<{ status: string; label: string; badge: NonNullable<ModuleKpiItem['badge']>['type'] }> = [
  { status: 'DRAFT', label: 'Draft', badge: 'neutral' },
  { status: 'PENDING_ACCEPTANCE', label: 'Pending Acceptance', badge: 'warning' },
  { status: 'ACCEPTED', label: 'Accepted', badge: 'success' },
  { status: 'RETURNED', label: 'Returned', badge: 'danger' },
];

/** Assessment-phase statuses, one tile each, in the order a set moves through them. */
const ASSESSMENT_ORDER: Array<{ status: string; label: string; badge: NonNullable<ModuleKpiItem['badge']>['type'] }> = [
  { status: 'SELF_ASSESSMENT', label: 'Self-Assessment', badge: 'warning' },
  { status: 'MANAGER_ASSESSMENT', label: 'Manager', badge: 'info' },
  { status: 'REVIEWER_ASSESSMENT', label: 'Reviewer', badge: 'info' },
  { status: 'HR_FINALIZATION', label: 'HR Finalisation', badge: 'info' },
  { status: 'ASSESSMENT_RETURNED', label: 'Sent Back', badge: 'danger' },
];
// COMPLETED is shown in the Results card, with the average and band split.
const STAGE_LABEL: Record<string, string> = {
  SELF_ASSESSMENT: 'the employee',
  MANAGER_ASSESSMENT: 'the manager',
  REVIEWER_ASSESSMENT: 'the reviewer',
};

const CYCLE_STATUS_TONE: Record<CycleSummary['status'], BadgeTone> = {
  DRAFT: 'neutral',
  ACTIVE: 'success',
  CLOSED: 'info',
};

const NEEDS_ACTION_TONE: Record<NeedsActionRow['status'], BadgeTone> = {
  RETURNED: 'danger',
  PENDING_ACCEPTANCE: 'warning',
  ASSESSMENT_RETURNED: 'danger',
  SELF_ASSESSMENT: 'warning',
};
const NEEDS_ACTION_LABEL: Record<NeedsActionRow['status'], string> = {
  RETURNED: 'Goals Returned',
  PENDING_ACCEPTANCE: 'Pending Acceptance',
  ASSESSMENT_RETURNED: 'Assessment Sent Back',
  SELF_ASSESSMENT: 'Self-Assessment Overdue',
};

const fullName = (e: NeedsActionRow['employee']) => (e ? `${empId(e)} — ${e.firstName} ${e.lastName}` : 'Unknown employee');

function daysSince(iso: string | null): number | null {
  if (!iso) return null;
  return Math.floor((Date.now() - new Date(iso).getTime()) / (24 * 60 * 60 * 1000));
}

export default function PerformanceCycleOverviewPage() {
  const [data, setData] = useState<OverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busyRowId, setBusyRowId] = useState<number | null>(null);

  const dir = useEmployeeDirectory();
  const needsActionDefs = useMemo<FilterDef<NeedsActionRow>[]>(
    () => [
      { key: 'status', label: 'Statuses', get: (r) => r.status, format: (v) => NEEDS_ACTION_LABEL[v as NeedsActionRow['status']] ?? v, width: 'w-44' },
      ...employeeOrgFilters<NeedsActionRow>(dir, (r) => dir.byId.get(r.employeeId), ['department', 'designation']),
    ],
    [dir],
  );
  const needsActionFilters = useTableFilters(data?.needsAction ?? [], needsActionDefs);

  const fetchOverview = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/performance/cycle-overview');
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error ?? 'Failed to load cycle overview');
      setData(body);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setLoading(false);
    }
  }, []);

  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void fetchOverview(); }, [fetchOverview]);

  const reissue = async (row: NeedsActionRow) => {
    if (row.templateId == null) return;
    setBusyRowId(row.id);
    setError(null);
    try {
      const res = await fetch('/api/performance/goal-assignment', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cycleId: row.cycleId, templateId: row.templateId, employeeIds: [row.employeeId] }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error([body.error, ...(body.details ?? [])].filter(Boolean).join(' · '));
      setNotice(`Re-issued goals for ${fullName(row.employee)}.`);
      await fetchOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Re-issue failed');
    } finally {
      setBusyRowId(null);
    }
  };

  const activeCount = data?.activeCycles.length ?? 0;
  const activeCycle = activeCount === 1 ? data!.activeCycles[0] : null;

  const countByStatus = new Map((data?.funnel ?? []).map((f) => [f.status, f._count._all]));
  const toItems = (order: typeof FUNNEL_ORDER): ModuleKpiItem[] => order.map((f) => ({
    id: f.status,
    label: f.label,
    value: countByStatus.get(f.status) ?? 0,
    badge: { label: f.label, type: f.badge },
  }));
  const funnelItems = toItems(FUNNEL_ORDER);
  const assessmentItems = toItems(ASSESSMENT_ORDER);
  const results = data?.results;

  const needsActionColumns: Column<NeedsActionRow>[] = [
    { key: 'employee', label: 'Employee', render: (r) => fullName(r.employee) },
    {
      key: 'status',
      label: 'Status',
      render: (r) => <StatusBadge tone={NEEDS_ACTION_TONE[r.status]} dot>{NEEDS_ACTION_LABEL[r.status]}</StatusBadge>,
    },
    {
      key: 'when',
      label: 'Since',
      render: (r) => {
        if (r.status === 'SELF_ASSESSMENT') {
          const late = daysSince(r.selfAssessmentDueAt ?? null);
          return late == null ? '—' : `due ${late}d ago`;
        }
        const days = daysSince(r.status === 'RETURNED' ? r.returnedAt : (r.pendingSince ?? r.submittedAt));
        return days == null ? '—' : `${days}d ago`;
      },
    },
    {
      key: 'template',
      label: 'Template',
      render: (r) => (r.template ? `${r.template.code} — ${r.template.name}` : '—'),
    },
  ];

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Performance"
        title="Cycle Overview"
        description={
          activeCycle
            ? `${activeCycle.name} (${activeCycle.code}) — ${activeCycle.startDate.slice(0, 10)} to ${activeCycle.endDate.slice(0, 10)}`
            : 'Rollout status for the active performance cycle.'
        }
      />

      {notice && <Alert tone="success" onDismiss={() => setNotice(null)}>{notice}</Alert>}
      {error && <Alert tone="danger" onDismiss={() => setError(null)}>{error}</Alert>}

      {loading ? (
        <div className="flex justify-center p-8"><Spinner /></div>
      ) : !data ? null : (
        <>
          {activeCount === 0 && (
            <Alert tone="warning">No performance cycle is currently Active. Assignment status cannot be shown until one is activated.</Alert>
          )}
          {activeCount > 1 && (
            <Alert tone="danger">
              {activeCount} cycles are marked Active at once ({data.activeCycles.map((c) => c.code).join(', ')}). This is a
              data issue — goal assignment and the status below need exactly one Active cycle. Contact an administrator.
            </Alert>
          )}
          {activeCycle && (
            <SectionCard
              title={activeCycle.name}
              description={`${activeCycle.code} · ${activeCycle.cycleType} · ${activeCycle.startDate.slice(0, 10)} – ${activeCycle.endDate.slice(0, 10)}`}
              actions={<StatusBadge tone="success" dot>Active</StatusBadge>}
            >
              <p className="text-sm" style={{ color: 'var(--text-muted)' }}>
                Goal setting window: {activeCycle.goalSettingStart.slice(0, 10)} – {activeCycle.goalSettingEnd.slice(0, 10)}
              </p>
            </SectionCard>
          )}

          <SectionCard title="Goal setting">
            {activeCount === 1 ? (
              <ModuleKpiRow items={funnelItems} columns={4} />
            ) : (
              <EmptyState title="No status to show" description="Assignment status needs exactly one Active cycle." compact />
            )}
          </SectionCard>

          {activeCount === 1 && (
            <SectionCard title="Assessment" description="Where each goal set is in the rating chain">
              <ModuleKpiRow items={assessmentItems} columns={5} />
            </SectionCard>
          )}

          {activeCount === 1 && results && (
            <SectionCard
              title="Results"
              description={`${results.completed} completed assessment${results.completed === 1 ? '' : 's'}${results.averageAchievementPct != null ? ` · average achievement ${results.averageAchievementPct}%` : ''}`}
            >
              {results.completed === 0 && (
                <p className="text-sm" style={{ color: 'var(--text-muted)' }}>No completed assessments in this cycle yet.</p>
              )}
              <div className="flex flex-wrap gap-2">
                {results.bands.map((b) => (
                  <div
                    key={b.ratingScaleId ?? 'none'}
                    className="rounded-lg border px-3 py-2 text-sm"
                    style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-subtle)' }}
                  >
                    <div className="font-semibold">{b.grade ? `${b.grade} — ${b.label}` : 'No band'}</div>
                    <div className="tabular-nums" style={{ color: 'var(--text-muted)' }}>
                      {b.count} employee{b.count === 1 ? '' : 's'}
                    </div>
                  </div>
                ))}
              </div>
            </SectionCard>
          )}

          <SectionCard
            title="Needs Action"
            description={`Returned goals, acceptances pending over ${data.staleThresholdDays} days, sent-back assessments and overdue self-assessments`}
            count={needsActionFilters.filtered.length}
          >
            {activeCount === 1 ? (
              <DataTable
                variant="card"
                columns={needsActionColumns}
                data={needsActionFilters.filtered}
                filters={needsActionFilters.controls}
                emptyMessage="Nothing needs action right now."
                renderRowActions={(row) => {
                  if (row.status === 'RETURNED') {
                    if (!row.reissuable) {
                      return <span title="No template on record — cannot auto re-issue" style={{ color: 'var(--text-muted)' }}>—</span>;
                    }
                    return (
                      <Button variant="primary" size="sm" disabled={busyRowId === row.id} onClick={() => void reissue(row)}>
                        {busyRowId === row.id ? 'Re-issuing…' : 'Re-issue from template'}
                      </Button>
                    );
                  }
                  if (row.status === 'SELF_ASSESSMENT') {
                    return (
                      <Link href="/performance/team-assessment" className="text-sm font-medium" style={{ color: 'var(--primary)' }}>
                        Skip in Team Assessment →
                      </Link>
                    );
                  }
                  if (row.status === 'ASSESSMENT_RETURNED') {
                    return (
                      <span style={{ color: 'var(--text-muted)' }} title={row.returnRemark ?? undefined}>
                        Waiting on {STAGE_LABEL[row.returnedToStage ?? ''] ?? 'resubmission'}
                      </span>
                    );
                  }
                  const days = daysSince(row.submittedAt);
                  return <span style={{ color: 'var(--text-muted)' }}>Awaiting employee{days != null ? ` — sent ${days}d ago` : ''}</span>;
                }}
              />
            ) : (
              <EmptyState title="No status to show" description="Needs-action needs exactly one Active cycle." compact />
            )}
          </SectionCard>

          <SectionCard title="Cycles" description="Recent performance cycles and which template(s) they used" flush>
            <div className="overflow-x-auto">
              <table className="min-w-full text-sm">
                <thead>
                  <tr style={{ backgroundColor: 'var(--bg-hover)' }}>
                    <th className="px-4 py-3 text-left font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>Cycle</th>
                    <th className="px-4 py-3 text-left font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>Type</th>
                    <th className="px-4 py-3 text-left font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>Window</th>
                    <th className="px-4 py-3 text-left font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>Status</th>
                    <th className="px-4 py-3 text-left font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>Template(s) used</th>
                  </tr>
                </thead>
                <tbody style={{ color: 'var(--text-primary)' }}>
                  {data.recentCycles.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-4 py-6">
                        <EmptyState title="No cycles yet" compact />
                      </td>
                    </tr>
                  ) : (
                    data.recentCycles.map((c) => (
                      <tr key={c.id} style={{ borderTop: '1px solid var(--border-main)' }}>
                        <td className="px-4 py-3">{c.code} — {c.name}</td>
                        <td className="px-4 py-3">{c.cycleType}</td>
                        <td className="px-4 py-3 tabular-nums">{c.startDate.slice(0, 10)} – {c.endDate.slice(0, 10)}</td>
                        <td className="px-4 py-3"><StatusBadge tone={CYCLE_STATUS_TONE[c.status]}>{c.status}</StatusBadge></td>
                        <td className="px-4 py-3">
                          {c.templatesUsed.length ? c.templatesUsed.map((t) => t.code).join(', ') : '—'}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </SectionCard>
        </>
      )}
    </div>
  );
}
