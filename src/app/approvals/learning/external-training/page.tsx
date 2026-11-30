'use client';

/**
 * External Training approval (Approvals → Learning). The same approve / return /
 * reject step as Learning → Other Training → External Training
 * (PATCH /api/external-trainings/[id]); the server decides who may act at each
 * stage of the approval chain. Records are created and paid on that page.
 */

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Alert, Button, ConfirmDialog, DataTable, PageHeader, StatusBadge, StatusPillTabs } from '@/components/ui';
import type { BadgeTone, Column } from '@/components/ui';
import { useWaitingManagers, WaitingManagerNote } from '@/components/approvals/WaitingManager';
import { useEmployeeDirectory } from '@/hooks/useEmployeeDirectory';

interface Row {
  id: number;
  title: string;
  providerName: string | null;
  trainerName: string | null;
  startDate: string | null;
  endDate: string | null;
  poAmount: number | string | null;
  status: string;
  participants?: Array<{ id: number; employeeId: number }>;
}

type Tab = 'WAITING' | 'APPROVED' | 'RETURNED' | 'REJECTED';
type Action = 'APPROVE' | 'RETURN' | 'REJECT';

const IN_TAB: Record<Tab, string[]> = {
  WAITING: ['SUBMITTED', 'UNDER_REVIEW'],
  APPROVED: ['APPROVED', 'IN_PROGRESS', 'COMPLETED'],
  RETURNED: ['RETURNED'],
  REJECTED: ['REJECTED'],
};
const TONE: Record<string, BadgeTone> = {
  SUBMITTED: 'warning', UNDER_REVIEW: 'warning', RETURNED: 'warning',
  APPROVED: 'success', IN_PROGRESS: 'info', COMPLETED: 'success', REJECTED: 'danger',
};
const label = (v: string) => v.charAt(0) + v.slice(1).toLowerCase().replace(/_/g, ' ');

export default function ExternalTrainingApprovalPage() {
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<Tab>('WAITING');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  /** Return / Reject ask for a reason first. */
  const [asking, setAsking] = useState<{ row: Row; action: 'RETURN' | 'REJECT' } | null>(null);
  const [reason, setReason] = useState('');
  const dir = useEmployeeDirectory();
  const waiting = useWaitingManagers('TRAINING_EXTERNAL', rows);

  const load = useCallback(async () => {
    const res = await fetch('/api/external-trainings');
    const body = await res.json().catch(() => ({}));
    if (!res.ok) setError(body.error ?? 'Could not load external training requests');
    else setRows(body.data ?? []);
    setLoading(false);
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void load(); }, [load]);

  const decide = async (row: Row, action: Action, why: string | null = null) => {
    setError(null);
    setNotice(null);
    setBusyId(row.id);
    try {
      const res = await fetch(`/api/external-trainings/${row.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, reason: why }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error ?? 'Could not save');
      setNotice(`${row.title}: ${action === 'APPROVE' ? 'approval recorded' : action === 'RETURN' ? 'returned for changes' : 'rejected'}.`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save');
    } finally {
      setBusyId(null);
    }
  };

  const names = (r: Row) =>
    (r.participants ?? []).map((p) => dir.byId.get(p.employeeId)?.name ?? `#${p.employeeId}`);
  const count = (t: Tab) => rows.filter((r) => IN_TAB[t].includes(r.status)).length;
  const visible = rows.filter((r) => IN_TAB[tab].includes(r.status));

  const columns: Column<Row>[] = [
    {
      key: 'title', label: 'Training',
      render: (r) => (
        <div>
          <div className="font-medium">{r.title}</div>
          <div className="text-xs" style={{ color: 'var(--text-muted)' }}>{[r.providerName, r.trainerName].filter(Boolean).join(' · ') || '—'}</div>
        </div>
      ),
    },
    { key: 'startDate', label: 'Dates', render: (r) => (r.startDate ? `${r.startDate.slice(0, 10)} → ${r.endDate?.slice(0, 10) ?? '—'}` : '—') },
    {
      key: 'participants', label: 'Participants',
      render: (r) => {
        const list = names(r);
        if (!list.length) return '—';
        return <span title={list.join(', ')}>{list.slice(0, 2).join(', ')}{list.length > 2 ? ` +${list.length - 2}` : ''}</span>;
      },
    },
    { key: 'poAmount', label: 'PO amount', render: (r) => (r.poAmount != null ? Number(r.poAmount).toLocaleString('en-IN') : '—') },
    {
      key: 'status', label: 'Status',
      render: (r) => (
        <div>
          <StatusBadge tone={TONE[r.status] ?? 'neutral'} dot>{label(r.status)}</StatusBadge>
          <WaitingManagerNote row={waiting.get(r.id)} />
        </div>
      ),
    },
    {
      key: 'actions', label: '',
      render: (r) =>
        IN_TAB.WAITING.includes(r.status) ? (
          <div className="flex flex-wrap gap-1.5">
            <Button size="xs" variant="success" disabled={busyId === r.id} onClick={() => void decide(r, 'APPROVE')}>Approve</Button>
            <Button size="xs" variant="secondary" disabled={busyId === r.id} onClick={() => { setReason(''); setAsking({ row: r, action: 'RETURN' }); }}>Return</Button>
            <Button size="xs" variant="danger" disabled={busyId === r.id} onClick={() => { setReason(''); setAsking({ row: r, action: 'REJECT' }); }}>Reject</Button>
          </div>
        ) : null,
    },
  ];

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Approvals · Learning"
        title="External Training Approval"
        description={<>Training run by an outside provider, waiting for approval. Add records, costs and certificates on <Link href="/learning/external" className="font-semibold" style={{ color: 'var(--primary)' }}>External Training</Link>.</>}
      />
      {notice && <Alert tone="success" onDismiss={() => setNotice(null)}>{notice}</Alert>}
      {error && <Alert tone="danger" onDismiss={() => setError(null)}>{error}</Alert>}
      <StatusPillTabs
        items={[
          { value: 'WAITING' as const, label: 'Waiting', tone: 'warning', count: count('WAITING') },
          { value: 'APPROVED' as const, label: 'Approved', tone: 'success', count: count('APPROVED') },
          { value: 'RETURNED' as const, label: 'Returned', count: count('RETURNED') },
          { value: 'REJECTED' as const, label: 'Rejected', tone: 'danger', count: count('REJECTED') },
        ]}
        value={tab}
        onChange={setTab}
      />
      <DataTable
        variant="card"
        columns={columns}
        data={visible}
        loading={loading}
        emptyMessage={tab === 'WAITING' ? 'Nothing is waiting for approval.' : 'No requests here yet.'}
      />
      <ConfirmDialog
        title={asking ? `${label(asking.action)} external training` : ''}
        message={
          <span className="block">
            {asking ? `${label(asking.action)} "${asking.row.title}"?` : ''} You can note a reason below (optional).
            <textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={2} placeholder="Reason (optional)" aria-label="Reason" className="form-control mt-2" />
          </span>
        }
        confirmLabel={asking ? label(asking.action) : 'Confirm'}
        isOpen={asking !== null}
        onConfirm={() => { if (asking) void decide(asking.row, asking.action, reason || null); }}
        onClose={() => setAsking(null)}
      />
    </div>
  );
}
