/**
 * KPI Revisions — BRD §36. A manager asks for a mid-cycle target change from
 * Goal Assignment → View → Revise target; HR approves or rejects it here.
 * Approving applies the revised target to the employee's goal; the revision
 * row stays as the version history (original, revised, date, reason,
 * requested by, approved by). Revisions are blocked once the employee has
 * submitted their self-assessment.
 */

'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert, Button, DataTable, FormModal, PageHeader, StatusBadge, StatusFilterTabs, type Column, useConfirm,
} from '@/components/ui';
import { useStatusTabs } from '@/hooks/useStatusTabs';
import { useEmployeeDirectory } from '@/hooks/useEmployeeDirectory';
import { empId } from '@/lib/employeeId';

interface Revision {
  id: number;
  originalTarget: string;
  revisedTarget: string;
  revisionDate: string;
  reason: string;
  status: 'pending' | 'approved' | 'rejected';
  rejectionReason: string | null;
  createdAt: string;
  approvedAt: string | null;
  goalKpi: {
    kpi: { code: string; name: string };
    goalKra: { goalSet: { employeeId: number } };
  };
}

const TONE = { pending: 'warning', approved: 'success', rejected: 'danger' } as const;
const LABEL = { pending: 'Pending', approved: 'Approved', rejected: 'Rejected' } as const;
const STATUSES = ['pending', 'approved', 'rejected'];
const TAB_LABELS = { pending: 'Pending', approved: 'Approved', rejected: 'Rejected' };
const TAB_TONES = { pending: 'warning', approved: 'success', rejected: 'danger' } as const;

export default function KpiRevisionsPage() {
  const [rows, setRows] = useState<Revision[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState<Revision | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  const { confirm } = useConfirm();
  const dir = useEmployeeDirectory();

  const tabs = useStatusTabs(rows, (r) => r.status, { statuses: STATUSES, labels: TAB_LABELS, tones: TAB_TONES, includeUnknown: false });

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/performance/kpi-revisions');
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? 'Failed to load revisions');
      setRows((await res.json()).data ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setLoading(false);
    }
  }, []);

  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void load(); }, [load]);

  const employeeLabel = useCallback((r: Revision) => {
    const e = dir.byId.get(r.goalKpi.goalKra.goalSet.employeeId);
    return e ? `${empId(e)} — ${e.name}` : `Employee #${r.goalKpi.goalKra.goalSet.employeeId}`;
  }, [dir]);

  const approve = async (r: Revision) => {
    const ok = await confirm({
      title: 'Approve revision',
      message: `Change ${r.goalKpi.kpi.code} target for ${employeeLabel(r)} from ${Number(r.originalTarget)} to ${Number(r.revisedTarget)}?`,
      confirmLabel: 'Approve',
    });
    if (!ok) return;
    setBusyId(r.id);
    setError(null);
    const res = await fetch(`/api/performance/kpi-revisions/${r.id}/approve`, { method: 'POST' });
    setBusyId(null);
    if (!res.ok) {
      setError((await res.json().catch(() => ({}))).error ?? 'Approve failed');
      return;
    }
    setNotice('Revision approved — the new target now applies.');
    await load();
  };

  const reject = async (reason: string) => {
    if (!rejecting) return;
    const res = await fetch(`/api/performance/kpi-revisions/${rejecting.id}/reject`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason }),
    });
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? 'Reject failed');
    setRejecting(null);
    setNotice('Revision rejected — the original target stays.');
    await load();
  };

  const columns: Column<Revision>[] = useMemo(() => [
    { key: 'employee', label: 'Employee', render: (r) => employeeLabel(r) },
    { key: 'kpi', label: 'KPI', render: (r) => `${r.goalKpi.kpi.code} — ${r.goalKpi.kpi.name}` },
    {
      key: 'target',
      label: 'Target change',
      render: (r) => <span className="tabular-nums">{Number(r.originalTarget)} → <strong>{Number(r.revisedTarget)}</strong></span>,
    },
    { key: 'revisionDate', label: 'Effective', render: (r) => r.revisionDate.slice(0, 10) },
    {
      key: 'reason',
      label: 'Reason',
      render: (r) => (
        <div className="max-w-xs text-xs leading-snug">
          <div>{r.reason}</div>
          {r.rejectionReason && <div style={{ color: 'var(--color-danger)' }}>Rejected: {r.rejectionReason}</div>}
        </div>
      ),
    },
    { key: 'status', label: 'Status', render: (r) => <StatusBadge tone={TONE[r.status]} dot>{LABEL[r.status]}</StatusBadge> },
  ], [employeeLabel]);

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Performance"
        title="KPI Revisions"
        description="Approve or reject mid-cycle KPI target changes requested by managers. Every change is kept as version history."
      />
      {notice && <Alert tone="success" onDismiss={() => setNotice(null)}>{notice}</Alert>}
      {error && <Alert tone="danger" onDismiss={() => setError(null)}>{error}</Alert>}
      <StatusFilterTabs tabs={tabs} />
      <DataTable
        variant="card"
        columns={columns}
        data={tabs.filtered}
        loading={loading}
        emptyMessage="No KPI revision requests. Managers request them from Goal Assignment → View → Revise target."
        renderRowActions={(r) => r.status === 'pending' ? (
          <div className="flex gap-1.5">
            <Button variant="primary" size="sm" disabled={busyId === r.id} onClick={() => void approve(r)}>Approve</Button>
            <Button variant="danger" size="sm" disabled={busyId === r.id} onClick={() => setRejecting(r)}>Reject</Button>
          </div>
        ) : null}
      />
      <FormModal
        isOpen={rejecting !== null}
        onClose={() => setRejecting(null)}
        title="Reject revision"
        fields={[{ name: 'reason', label: 'Reason', type: 'textarea', required: true }]}
        onSubmit={async (v) => { await reject(String(v.reason)); }}
        submitLabel="Reject"
      />
    </div>
  );
}
