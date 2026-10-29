/**
 * Performance — Cycle Overview.
 *
 * Landing page for the module: the active cycle's assignment funnel, sets
 * that need attention, and recent cycles with which template(s) they used.
 * Built only from data that exists today — no score/rating/calibration UI,
 * since the assessment module (BRD §18-§22) hasn't been built yet.
 */

'use client';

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
  status: 'RETURNED' | 'PENDING_ACCEPTANCE';
  submittedAt: string | null; returnedAt: string | null; employeeRemark: string | null;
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

/** Assessment-phase statuses, rolled into one "In Assessment" tile so the
 *  funnel tiles add up to the total number of goal sets. */
const ASSESSMENT_STATUSES = ['SELF_ASSESSMENT', 'MANAGER_ASSESSMENT', 'REVIEWER_ASSESSMENT', 'HR_FINALIZATION', 'ASSESSMENT_RETURNED'];

const CYCLE_STATUS_TONE: Record<CycleSummary['status'], BadgeTone> = {
  DRAFT: 'neutral',
  ACTIVE: 'success',
  CLOSED: 'info',
};

const NEEDS_ACTION_TONE: Record<NeedsActionRow['status'], BadgeTone> = {
  RETURNED: 'danger',
  PENDING_ACCEPTANCE: 'warning',
};
const NEEDS_ACTION_LABEL: Record<NeedsActionRow['status'], string> = {
  RETURNED: 'Returned',
  PENDING_ACCEPTANCE: 'Pending Acceptance',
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
  const funnelStatuses = [...FUNNEL_ORDER];
  const inAssessment = ASSESSMENT_STATUSES.reduce((sum, st) => sum + (countByStatus.get(st) ?? 0), 0);
  countByStatus.set('IN_ASSESSMENT', inAssessment);
  funnelStatuses.push({ status: 'IN_ASSESSMENT', label: 'In Assessment', badge: 'info' });
  if (countByStatus.has('COMPLETED')) funnelStatuses.push({ status: 'COMPLETED', label: 'Completed', badge: 'success' });
  const funnelItems: ModuleKpiItem[] = funnelStatuses.map((f) => ({
    id: f.status,
    label: f.label,
    value: countByStatus.get(f.status) ?? 0,
    badge: { label: f.label, type: f.badge },
  }));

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

          <SectionCard title="Assignment status">
            {activeCount === 1 ? (
              <ModuleKpiRow items={funnelItems} columns={funnelItems.length === 5 ? 5 : 4} />
            ) : (
              <EmptyState title="No status to show" description="Assignment status needs exactly one Active cycle." compact />
            )}
          </SectionCard>

          <SectionCard
            title="Needs Action"
            description={`Returned goal sets and pending approvals older than ${data.staleThresholdDays} days`}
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
