'use client';

/**
 * Audit Trail viewer (BRD §45) — read-only per-record history for all
 * Learning entities, backed by /api/platform/audit (platform.audit.view).
 */

import { useMemo, useState } from 'react';
import { Alert, Button, DataTable, KPICard, KPIGrid, PageHeader, PeriodFilter, SearchableSelect, StatusBadge, StatusPillTabs } from '@/components/ui';
import type { BadgeTone, Column } from '@/components/ui';
import { useTableFilters, type FilterDef } from '@/hooks/useTableFilters';
import { useReportPeriod } from '@/hooks/useReportPeriod';
import { usePersistedState } from '@/hooks/usePersistedState';

interface AuditRow {
  id: number;
  entityType: string;
  entityId: number | null;
  entityRef: string | null;
  action: string;
  actorUserId: number | null;
  actorEmpId: number | null;
  actorSource: string;
  changedFields: string | null;
  remark: string | null;
  ipAddress: string | null;
  beforeJson: string | null;
  afterJson: string | null;
  createdAt: string;
}

const ENTITY_TYPES = [
  'TrainingProgram', 'TrainingPlan', 'TrainingPlanLine', 'MonthlyTrainingPlan', 'TrainingSchedule',
  'TrainingNeedRequest', 'TrainingNomination', 'TrainingAttendance', 'TrainingFeedback',
  'Assessment', 'AssessmentAttempt', 'QuestionBank', 'TrainingEffectiveness', 'TrainingCertificate',
  'TrainingBudget', 'TrainingCostItem', 'ExternalTraining', 'InductionAssignment', 'OjtAssignment',
  'TrainingChecklist', 'TrainingPolicy', 'TrainingDocument', 'IndividualDevelopmentPlan',
  'EmployeeCompetency', 'EmployeeSkillLevel', 'TrainingMentor', 'TrainingResource',
  'TrainingProvider', 'CertificationMaster',
];

const ACTION_TONE: Record<string, BadgeTone> = {
  CREATE: 'success', UPDATE: 'info', DELETE: 'danger', SUBMIT: 'accent',
  APPROVE: 'success', REJECT: 'danger', RETURN: 'warning', CANCEL: 'neutral',
  GRADE: 'info', PROMOTE: 'success', RESOLVE: 'success', VIEW: 'neutral',
};

// Entity type + record id already go to the API (latest 100); the period, Action and Source slice what came back.
const AUDIT_FILTERS: FilterDef<AuditRow>[] = [
  { key: 'action', label: 'Actions', get: (r) => r.action, width: 'w-40' },
  { key: 'source', label: 'Sources', get: (r) => r.actorSource, width: 'w-40' },
  { key: 'actor', label: 'Actors', get: (r) => (r.actorUserId ? `User #${r.actorUserId}` : r.actorSource), width: 'w-40' },
];
const DATE_SCOPES = [{ value: 'period', label: 'In period' }, { value: 'all', label: 'All loaded' }];
const APPROVAL_ACTIONS = new Set(['SUBMIT', 'APPROVE', 'REJECT', 'RETURN']);
/** An instant as the viewer's local calendar day ("YYYY-MM-DD"). */
const localDay = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export default function AuditTrailPage() {
  const [rows, setRows] = useState<AuditRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [entityType, setEntityType] = useState('TrainingSchedule');
  const [entityId, setEntityId] = useState('');
  const [expanded, setExpanded] = useState<number | null>(null);
  const { period, setPeriod, from: periodFrom, to: periodTo, label: periodText } = useReportPeriod();
  const [dateScope, setDateScope] = usePersistedState<'period' | 'all'>('dateScope', 'period');
  const inPeriod = useMemo(
    () => (dateScope === 'all' ? rows : rows.filter((r) => { const d = localDay(r.createdAt); return d >= periodFrom && d <= periodTo; })),
    [rows, dateScope, periodFrom, periodTo],
  );
  const f = useTableFilters(inPeriod, AUDIT_FILTERS);
  const kpi = useMemo(() => {
    const list = f.filtered;
    return {
      total: list.length,
      creates: list.filter((r) => r.action === 'CREATE').length,
      updates: list.filter((r) => r.action === 'UPDATE').length,
      deletes: list.filter((r) => r.action === 'DELETE' || r.action === 'CANCEL').length,
      approvals: list.filter((r) => APPROVAL_ACTIONS.has(r.action)).length,
      records: new Set(list.map((r) => r.entityId)).size,
    };
  }, [f.filtered]);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ entityType, limit: '100' });
      if (entityId) params.set('entityId', entityId);
      const res = await fetch(`/api/platform/audit?${params}`);
      if (!res.ok) throw new Error((await res.json()).error ?? 'Failed to fetch');
      const json = await res.json();
      setRows(json.data ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load');
    } finally {
      setLoading(false);
    }
  };

  const columns: Column<AuditRow>[] = [
    { key: 'createdAt', label: 'When', render: (r) => new Date(r.createdAt).toLocaleString() },
    { key: 'entityId', label: 'Record', render: (r) => `#${r.entityId ?? '—'}${r.entityRef ? ` (${r.entityRef})` : ''}` },
    {
      key: 'action', label: 'Action', render: (r) => (
        <StatusBadge tone={ACTION_TONE[r.action] ?? 'neutral'}>{r.action}</StatusBadge>
      ),
    },
    { key: 'actor', label: 'Actor', render: (r) => r.actorUserId ? `User #${r.actorUserId}` : r.actorSource },
    { key: 'changedFields', label: 'Changed Fields', render: (r) => r.changedFields ?? '—' },
    { key: 'remark', label: 'Remark', render: (r) => r.remark ?? '—' },
    {
      key: 'diff', label: 'Diff', render: (r) => (
        <Button size="xs" variant="primary" onClick={() => setExpanded(expanded === r.id ? null : r.id)}>
          {expanded === r.id ? 'Hide' : 'View'}
        </Button>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Learning"
        title="Audit Trail"
        description="Per-record history for every Learning entity — pick an entity type and search."
      />

      <KPIGrid columns={4}>
        <KPICard label="Events" value={kpi.total} tone="info" subtitle={`${kpi.records} record${kpi.records === 1 ? '' : 's'} · ${dateScope === 'period' ? periodText : 'all loaded'}`} />
        <KPICard label="Created" value={kpi.creates} tone="success" subtitle="CREATE" />
        <KPICard label="Updated" value={kpi.updates} tone="accent" subtitle={`${kpi.approvals} submit / approve / reject / return`} />
        <KPICard label="Deleted / cancelled" value={kpi.deletes} tone="danger" subtitle="DELETE, CANCEL" />
      </KPIGrid>

      {error && <Alert tone="danger">{error}</Alert>}

      <div className="flex flex-wrap items-center gap-3">
        <StatusPillTabs items={DATE_SCOPES} value={dateScope} onChange={(v) => setDateScope(v as 'period' | 'all')} idPrefix="audit-date-scope" />
        <PeriodFilter value={period} onChange={setPeriod} disabled={dateScope === 'all'} />
        <span className="text-xs" style={{ color: 'var(--text-muted)' }}>Search loads the latest 100 entries; the period narrows them by event date.</span>
      </div>

      <DataTable
        variant="card"
        clientPaging
        columns={columns}
        data={f.filtered}
        loading={loading}
        emptyMessage={rows.length === 0 ? 'No audit entries — pick an entity and search.' : 'No entries in this period or for these filters.'}
        filters={
          <>
            <div className="w-56">
              <SearchableSelect
                value={entityType}
                options={ENTITY_TYPES.map((t) => ({ value: t, label: t }))}
                onChange={(v) => { if (v !== '') setEntityType(String(v)); }}
                placeholder="Entity type"
              />
            </div>
            <input
              value={entityId}
              onChange={(e) => setEntityId(e.target.value)}
              placeholder="Record ID (optional)"
              type="number"
              className="form-control w-44"
            />
            <Button variant="primary" size="sm" onClick={() => void load()} loading={loading}>
              Search
            </Button>
            {f.controls}
          </>
        }
      />

      {expanded !== null && (() => {
        const r = rows.find((x) => x.id === expanded);
        if (!r) return null;
        return (
          <div className="rounded-xl border p-4" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}>
            <h2 className="mb-2 text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>Entry #{r.id} — before/after</h2>
            <DiffView row={r} />
          </div>
        );
      })()}
    </div>
  );
}

function DiffView({ row }: { row: AuditRow }) {
  let before: Record<string, unknown> = {};
  let after: Record<string, unknown> = {};
  try { before = row.beforeJson ? JSON.parse(row.beforeJson) : {}; } catch { /* ignore */ }
  try { after = row.afterJson ? JSON.parse(row.afterJson) : {}; } catch { /* ignore */ }
  const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])].filter((k) => !['updatedAt'].includes(k));
  if (keys.length === 0) return <p className="text-xs" style={{ color: 'var(--text-muted)' }}>No field-level detail recorded.</p>;
  return (
    <table className="w-full text-left text-xs">
      <thead>
        <tr style={{ color: 'var(--text-muted)' }}>
          <th className="py-1 font-medium">Field</th>
          <th className="py-1 font-medium">Before</th>
          <th className="py-1 font-medium">After</th>
        </tr>
      </thead>
      <tbody>
        {keys.map((k) => {
          const b = before[k] == null ? '—' : typeof before[k] === 'object' ? JSON.stringify(before[k]) : String(before[k]);
          const a = after[k] == null ? '—' : typeof after[k] === 'object' ? JSON.stringify(after[k]) : String(after[k]);
          const changed = b !== a;
          return (
            <tr key={k} className="border-t" style={{ borderColor: 'var(--border-main)', color: changed ? 'var(--text-primary)' : 'var(--text-muted)', fontWeight: changed ? 600 : 400 }}>
              <td className="py-1 pr-2">{k}</td>
              <td className="py-1 pr-2 max-w-64 truncate">{b}</td>
              <td className="py-1 max-w-64 truncate">{a}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
