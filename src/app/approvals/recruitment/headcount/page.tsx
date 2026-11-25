/**
 * Headcount Extension approval (docs/RECRUITMENT_AUTO_OPENINGS_PLAN_2026-11-13.md, Chart 4).
 * Requests to raise a sub-department's sanctioned headcount above its vacancy,
 * waiting for the RECRUIT_HEADCOUNT approvers set on Masters > Approval Chain.
 * The final approval raises the sub-department (the department follows) and
 * opens the job opening that asked for it.
 */

'use client';

import { useCallback, useEffect, useState } from 'react';
import { ConfirmDialog, DataTable, FormModal, PageHeader, StatusBadge, StatusFilterTabs, useToast, type Column } from '@/components/ui';
import { useStatusTabs } from '@/hooks/useStatusTabs';
import { useWaitingManagers, WaitingManagerNote } from '@/components/approvals/WaitingManager';

interface ExtensionRow {
  id: number;
  status: string;
  extendBy: number;
  currentHeadcount: number | null;
  reason: string | null;
  rejectReason: string | null;
  jobPostingId: number | null;
  createdAt: string;
  decidedAt: string | null;
  requestedBy: string | null;
  decidedBy: string | null;
  subDepartment: { name: string; code: string; sanctionedHeadcount: number | null; department: { name: string } };
}

const LABEL: Record<string, string> = { pending_manager: 'Pending', pending_hr: 'Pending', approved: 'Approved', rejected: 'Rejected', cancelled: 'Cancelled' };
const STATUSES = ['Pending', 'Approved', 'Rejected'];
const TONES = { Pending: 'warning', Approved: 'success', Rejected: 'danger' } as const;
const statusOf = (r: ExtensionRow) => LABEL[r.status] ?? r.status;

export default function HeadcountExtensionApprovalPage() {
  const toast = useToast();
  const [records, setRecords] = useState<ExtensionRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [approving, setApproving] = useState<ExtensionRow | null>(null);
  const [rejecting, setRejecting] = useState<ExtensionRow | null>(null);
  const tabs = useStatusTabs(records, statusOf, { statuses: STATUSES, tones: TONES, includeUnknown: false, initial: 'Pending' });

  const waiting = useWaitingManagers('RECRUIT_HEADCOUNT', records);

  const [reloadKey, setReloadKey] = useState(0);
  const fetchData = useCallback(async () => setReloadKey((k) => k + 1), []);

  useEffect(() => {
    let alive = true;
    fetch('/api/recruitment/headcount-extensions?status=all')
      .then(async (res) => ({ ok: res.ok, json: await res.json().catch(() => ({})) }))
      .then(({ ok, json }) => {
        if (!alive) return;
        if (!ok) throw new Error(json.error ?? 'Failed to load requests');
        setRecords(json.data ?? []);
      })
      .catch((err) => alive && toast.error(err instanceof Error ? err.message : 'Failed to load requests'))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [reloadKey, toast]);

  const decide = async (row: ExtensionRow, action: 'approve' | 'reject', remarks?: string) => {
    const res = await fetch(`/api/recruitment/headcount-extensions/${row.id}/decide`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, remarks: remarks ?? null }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.error ?? 'Could not save the decision');
    toast.success(
      action === 'reject'
        ? 'Extension rejected — headcount unchanged.'
        : json.status === 'approved'
          ? `Approved — ${row.subDepartment.name} raised by ${row.extendBy}.`
          : 'Approved — sent to the next approver.'
    );
    await fetchData();
  };

  const columns: Column<ExtensionRow>[] = [
    { key: 'subDepartment', label: 'Sub Department', render: (r) => <span className="font-medium">{r.subDepartment.name}</span> },
    { key: 'department', label: 'Department', render: (r) => r.subDepartment.department.name },
    {
      key: 'extendBy',
      label: 'Headcount',
      render: (r) => (
        <span className="tabular-nums">
          {r.currentHeadcount ?? '—'} → <strong>{(r.currentHeadcount ?? 0) + r.extendBy}</strong>{' '}
          <span style={{ color: 'var(--text-muted)' }}>(+{r.extendBy})</span>
        </span>
      ),
    },
    { key: 'reason', label: 'Reason', render: (r) => r.reason || '—' },
    { key: 'requestedBy', label: 'Raised By', render: (r) => r.requestedBy ?? '—' },
    { key: 'createdAt', label: 'Raised On', render: (r) => new Date(r.createdAt).toLocaleDateString() },
    {
      key: 'status',
      label: 'Status',
      render: (r) => (
        <span title={r.rejectReason ?? undefined}>
          <StatusBadge tone={TONES[statusOf(r) as keyof typeof TONES] ?? 'neutral'} dot>{statusOf(r)}</StatusBadge>
          <WaitingManagerNote row={waiting.get(r.id)} />
        </span>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Approvals"
        title="Headcount Extension"
        description="Requests to raise a sub-department's sanctioned headcount above its vacancy. The final approval raises the headcount (the department follows) and opens the job opening."
      />
      <StatusFilterTabs tabs={tabs} className="mb-0" />
      <DataTable
        variant="card"
        columns={columns}
        data={tabs.filtered}
        loading={loading}
        emptyMessage={tabs.value === 'pending' ? 'No headcount extensions are waiting for approval.' : 'No requests.'}
        renderRowActions={(row) =>
          statusOf(row) === 'Pending' ? (
            <>
              <button onClick={() => setApproving(row)} className="mr-3 text-xs font-medium hover:underline" style={{ color: 'var(--color-success)' }}>
                Approve
              </button>
              <button onClick={() => setRejecting(row)} className="text-xs font-medium hover:underline" style={{ color: 'var(--color-danger)' }}>
                Reject
              </button>
            </>
          ) : null
        }
      />

      <ConfirmDialog
        isOpen={approving !== null}
        title="Approve headcount extension"
        message={
          approving
            ? `Raise ${approving.subDepartment.name} from ${approving.currentHeadcount ?? '—'} to ${(approving.currentHeadcount ?? 0) + approving.extendBy}? If you are the last approver, the headcount changes now.`
            : ''
        }
        confirmLabel="Approve"
        tone="success"
        onConfirm={() => {
          const row = approving;
          setApproving(null);
          if (row) decide(row, 'approve').catch((err) => toast.error(err instanceof Error ? err.message : 'Failed'));
        }}
        onClose={() => setApproving(null)}
      />

      <FormModal
        isOpen={rejecting !== null}
        title={rejecting ? `Reject +${rejecting.extendBy} for ${rejecting.subDepartment.name}` : 'Reject'}
        fields={[{ name: 'remarks', label: 'Reason', type: 'textarea', required: true, placeholder: 'Why the extension is not approved' }]}
        submitLabel="Reject"
        onClose={() => setRejecting(null)}
        onSubmit={async (values) => {
          if (!rejecting) return;
          await decide(rejecting, 'reject', String(values.remarks ?? ''));
          setRejecting(null);
        }}
      />
    </div>
  );
}
