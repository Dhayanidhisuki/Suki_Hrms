/**
 * Monthly KPI Entry — the reporting manager / HOD (or HR) records each team
 * member's actual for every KPI, month by month (BRD §35; KUN: monthly PMS
 * KPIs updated by HODs).
 *
 *  - The month score shown per person is the suggested PMS Individual %.
 *  - At assessment time the months entered here are rolled up (average / total
 *    / latest, per the KPI master's "Monthly Roll-up") and pre-filled as the
 *    actual on the self, manager and reviewer screens.
 */

'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert, Button, DataTable, EmptyState, FormModal, PageHeader, SectionCard, Spinner, StatusBadge, type Column, type BadgeTone,
} from '@/components/ui';
import { empId } from '@/lib/employeeId';
import { ASSESSMENT_STATUS_LABEL } from '@/lib/performance/assessmentWorkflow';

interface Kpi {
  id: number; code: string; name: string; unit: string; target: number; measurementType: string;
  aggregation: string; weightage: number; actual: number | null; remarks: string | null;
  pendingRevisionTarget?: number | null;
}
interface Kra { id: number; code: string | null; name: string | null; weightage: number; kpis: Kpi[] }
interface Row {
  goalSetId: number; employeeId: number; status: string; revisable?: boolean;
  employee: { id: number; employeeCode: string; oldEmployeeCode: string | null; firstName: string; lastName: string; department: string | null; designation: string | null } | null;
  scorePct: number | null; entered: number; total: number; kras: Kra[];
}
interface Resp {
  cycle: { id: number; code: string; name: string; status: string; startDate: string; endDate: string } | null;
  period: { year: number; month: number };
  inCycle: boolean;
  rows: Row[];
}

const DIRECTION: Record<string, string> = { HIGHER_IS_BETTER: 'higher is better', LOWER_IS_BETTER: 'lower is better', RATING_1_5: 'rating 1-5' };
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function scoreTone(pct: number | null): BadgeTone {
  if (pct == null) return 'neutral';
  if (pct >= 90) return 'success';
  if (pct >= 60) return 'info';
  if (pct >= 40) return 'warning';
  return 'danger';
}

const nameOf = (r: Row) => (r.employee ? `${empId(r.employee)} — ${r.employee.firstName} ${r.employee.lastName}` : `Employee #${r.employeeId}`);

export default function KpiTrackingPage() {
  const now = new Date();
  const [month, setMonth] = useState(`${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`);
  const [data, setData] = useState<Resp | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [opening, setOpening] = useState<Row | null>(null);
  const [draft, setDraft] = useState<Record<number, { actual: string; remarks: string }>>({});
  const [busy, setBusy] = useState(false);
  const [revising, setRevising] = useState<Kpi | null>(null);

  // Mid-cycle target change (BRD §36): the manager requests, HR approves under Performance → KPI Revisions.
  const requestRevision = async (values: Record<string, string | number | boolean>) => {
    if (!revising) return;
    const res = await fetch('/api/performance/kpi-revisions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        goalKpiId: revising.id,
        revisedTarget: Number(values.revisedTarget),
        revisionDate: String(values.revisionDate),
        reason: String(values.reason ?? ''),
      }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(body.error ?? 'Failed to request the revision');
    setRevising(null);
    setNotice('Target revision sent to HR for approval. The new target applies once HR approves it.');
    const fresh = await load();
    const again = fresh?.rows.find((r) => r.goalSetId === opening?.goalSetId);
    if (again) setOpening(again);
  };

  const [year, mon] = month.split('-').map(Number);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/performance/kpi-tracking?year=${year}&month=${mon}`);
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error ?? 'Failed to load');
      setData(body);
      return body as Resp;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load');
      return null;
    } finally {
      setLoading(false);
    }
  }, [year, mon]);

  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { setOpening(null); void load(); }, [load]);

  const open = (row: Row) => {
    const d: Record<number, { actual: string; remarks: string }> = {};
    for (const kra of row.kras) for (const k of kra.kpis) d[k.id] = { actual: k.actual != null ? String(k.actual) : '', remarks: k.remarks ?? '' };
    setDraft(d);
    setOpening(row);
    setNotice(null);
    setError(null);
  };

  const save = async (andNext: boolean) => {
    if (!opening) return;
    setBusy(true);
    setError(null);
    try {
      const entries = Object.entries(draft).map(([id, v]) => ({
        goalKpiId: Number(id),
        actualValue: v.actual.trim() === '' ? null : Number(v.actual),
        remarks: v.remarks,
      }));
      const res = await fetch('/api/performance/kpi-tracking', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ year, month: mon, entries }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error ?? 'Save failed');
      const score = body.scores?.[0]?.scorePct;
      setNotice(`Saved ${MONTHS[mon - 1]} ${year} for ${nameOf(opening)}${score != null ? ` — month score ${score}%` : ''}.`);
      const fresh = await load();
      if (andNext && fresh) {
        const idx = fresh.rows.findIndex((r) => r.goalSetId === opening.goalSetId);
        const next = fresh.rows.slice(idx + 1).find((r) => r.entered < r.total) ?? fresh.rows[idx + 1];
        if (next) open(next); else setOpening(null);
      } else {
        setOpening(null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setBusy(false);
    }
  };

  const rows = useMemo(() => data?.rows ?? [], [data]);
  const stats = useMemo(() => {
    const scored = rows.filter((r) => r.scorePct != null);
    return {
      team: rows.length,
      complete: rows.filter((r) => r.total > 0 && r.entered === r.total).length,
      avg: scored.length ? Math.round((scored.reduce((s, r) => s + (r.scorePct ?? 0), 0) / scored.length) * 10) / 10 : null,
    };
  }, [rows]);

  const columns: Column<Row>[] = useMemo(() => [
    {
      key: 'employee', label: 'Employee', render: (r) => (
        <div className="leading-tight">
          <div className="font-medium">{nameOf(r)}</div>
          <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>{[r.employee?.department, r.employee?.designation].filter(Boolean).join(' · ') || '—'}</div>
        </div>
      ),
    },
    {
      key: 'progress', label: 'KPIs entered', render: (r) => (
        <StatusBadge tone={r.entered === 0 ? 'neutral' : r.entered === r.total ? 'success' : 'warning'}>{r.entered} / {r.total}</StatusBadge>
      ),
    },
    {
      key: 'score', label: 'Month score', render: (r) => (
        r.scorePct == null ? <span style={{ color: 'var(--text-muted)' }}>—</span>
          : <StatusBadge tone={scoreTone(r.scorePct)} dot>{r.scorePct}%</StatusBadge>
      ),
    },
    { key: 'status', label: 'Goal status', render: (r) => ASSESSMENT_STATUS_LABEL[r.status] ?? (r.status === 'ACCEPTED' ? 'Goals accepted' : r.status) },
  ], []);

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Performance"
        title="Monthly KPI Entry"
        description="Record each team member's KPI actuals for the month. The month score is the suggested PMS Individual %, and the months add up into the actuals used at assessment."
        actions={
          <label className="flex items-center gap-2 text-sm">
            <span style={{ color: 'var(--text-muted)' }}>Month</span>
            <input type="month" className="form-control" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} />
          </label>
        }
      />
      {notice && <Alert tone="success" onDismiss={() => setNotice(null)}>{notice}</Alert>}
      {error && <Alert tone="danger" onDismiss={() => setError(null)}>{error}</Alert>}

      {loading && !data ? (
        <div className="flex justify-center p-8"><Spinner /></div>
      ) : !data?.cycle ? (
        <EmptyState title="No active performance cycle" description="Activate a cycle under Masters → Performance Setup first." />
      ) : opening ? (
        <SectionCard
          title={nameOf(opening)}
          description={`${MONTHS[mon - 1]} ${year} · ${data.cycle.code} — ${data.cycle.name}`}
          actions={<Button variant="ghost" onClick={() => setOpening(null)}>Back to list</Button>}
        >
          <div className="space-y-3">
            {opening.kras.map((kra) => (
              <div key={kra.id} className="rounded-lg border" style={{ borderColor: 'var(--border-main)' }}>
                <div className="flex items-center justify-between gap-3 border-b p-2.5" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-subtle)' }}>
                  <div className="font-medium">{kra.code} — {kra.name}</div>
                  <StatusBadge tone="accent">{kra.weightage}%</StatusBadge>
                </div>
                <div className="divide-y" style={{ borderColor: 'var(--border-main)' }}>
                  {kra.kpis.map((k) => (
                    <div key={k.id} className="grid gap-2 p-2.5 sm:grid-cols-6">
                      <div className="sm:col-span-3">
                        <div className="text-sm font-medium">{k.code} — {k.name}</div>
                        <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                          Target {k.target} {k.unit} · {DIRECTION[k.measurementType] ?? k.measurementType} · weight {k.weightage}%
                          {k.aggregation === 'SUM' && ' · counts toward a cycle total (not in the month score)'}
                        </div>
                        {k.pendingRevisionTarget != null ? (
                          <div className="mt-0.5 text-[11px]" style={{ color: 'var(--color-warning)' }}>Target change to {k.pendingRevisionTarget} waiting for HR approval</div>
                        ) : opening.revisable ? (
                          <button type="button" className="mt-0.5 cursor-pointer text-[11px] font-semibold" style={{ color: 'var(--primary)' }} onClick={() => setRevising(k)}>
                            Revise target
                          </button>
                        ) : null}
                      </div>
                      <label className="block text-xs">
                        <span className="mb-1 block" style={{ color: 'var(--text-muted)' }}>Actual ({k.unit})</span>
                        <input type="number" step="any" min={0} className="form-control" value={draft[k.id]?.actual ?? ''}
                          onChange={(e) => setDraft((p) => ({ ...p, [k.id]: { ...p[k.id], actual: e.target.value } }))} />
                      </label>
                      <label className="block text-xs sm:col-span-2">
                        <span className="mb-1 block" style={{ color: 'var(--text-muted)' }}>Remarks (optional)</span>
                        <input className="form-control" value={draft[k.id]?.remarks ?? ''}
                          onChange={(e) => setDraft((p) => ({ ...p, [k.id]: { ...p[k.id], remarks: e.target.value } }))} />
                      </label>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            <Button variant="primary" disabled={busy} onClick={() => void save(true)}>{busy ? 'Saving…' : 'Save & next'}</Button>
            <Button variant="secondary" disabled={busy} onClick={() => void save(false)}>Save</Button>
            <span className="self-center text-xs" style={{ color: 'var(--text-muted)' }}>Leave a box empty to skip it; clear a value to remove it.</span>
          </div>
        </SectionCard>
      ) : (
        <>
          {!data.inCycle && (
            <Alert tone="warning">{MONTHS[mon - 1]} {year} is outside {data.cycle.code} ({data.cycle.startDate.slice(0, 10)} to {data.cycle.endDate.slice(0, 10)}) — values cannot be saved for it.</Alert>
          )}
          <div className="grid gap-3 sm:grid-cols-3">
            {[
              { label: 'Team members with goals', value: String(stats.team) },
              { label: `Fully entered for ${MONTHS[mon - 1]}`, value: `${stats.complete} / ${stats.team}` },
              { label: 'Average month score', value: stats.avg != null ? `${stats.avg}%` : '—' },
            ].map((t) => (
              <div key={t.label} className="rounded-xl border p-3" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}>
                <div className="text-xs" style={{ color: 'var(--text-muted)' }}>{t.label}</div>
                <div className="mt-1 text-xl font-semibold tabular-nums">{t.value}</div>
              </div>
            ))}
          </div>
          <DataTable
            variant="card"
            columns={columns}
            data={rows}
            rowKey={(r) => r.goalSetId}
            onRowClick={open}
            loading={loading}
            emptyMessage="No team members with accepted goals in this cycle yet. Goals must be accepted before monthly actuals can be entered."
            renderRowActions={(r) => (
              <Button variant={r.entered === r.total ? 'secondary' : 'primary'} size="sm" onClick={() => open(r)}>
                {r.entered === 0 ? 'Enter' : 'Edit'}
              </Button>
            )}
          />
        </>
      )}

      <FormModal
        isOpen={revising !== null}
        onClose={() => setRevising(null)}
        title="Revise KPI target"
        fields={[
          {
            name: 'revisedTarget', label: 'Revised target', type: 'number', required: true,
            helpText: revising ? `${revising.code} — ${revising.name}: current target ${revising.target} ${revising.unit}. HR must approve before it applies.` : undefined,
          },
          { name: 'revisionDate', label: 'Revision date', type: 'date', required: true },
          { name: 'reason', label: 'Reason', type: 'textarea', required: true, placeholder: 'Why the target is changing mid-cycle' },
        ]}
        initialValues={{ revisionDate: new Date().toISOString().slice(0, 10) }}
        onSubmit={requestRevision}
        submitLabel="Send for approval"
      />
    </div>
  );
}
