/**
 * Recruitment approval queue — the steps waiting on the signed-in user, for one
 * kind of request (Manpower Requisition, or an interview-result override).
 * Backed by /api/recruitment/approvals, which only returns the active step of
 * each chain that this user may decide.
 */

'use client';

import { useCallback, useEffect, useState } from 'react';
import { ApprovalActions, ConfirmDialog, DataTable, FormModal, PageHeader, useToast, type Column, type FieldDef } from '@/components/ui';

interface QueueItem {
  id: number; // = approvalId; the table keys rows on it
  approvalId: number;
  entityType: string;
  entityId: number;
  level: number;
  of: number;
  dueAt: string | null;
  title: string;
  department: string;
  designation: string;
  summary: string;
  details: string | null;
  requestedBy: string | null;
  requestedAt: string | null;
}

const reasonField = (label: string): FieldDef[] => [{ name: 'remarks', label, type: 'textarea', required: true }];

export default function ApprovalQueue({
  type,
  title,
  description,
  noun,
  emptyMessage,
}: {
  type: 'Requisition' | 'InterviewOverride' | 'Selection';
  title: string;
  description: string;
  noun: string;
  emptyMessage: string;
}) {
  const toast = useToast();
  const [items, setItems] = useState<QueueItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [approveRow, setApproveRow] = useState<QueueItem | null>(null);
  const [rejectRow, setRejectRow] = useState<QueueItem | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/recruitment/approvals?type=${type}`);
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? 'Failed to load approvals');
      const rows: Omit<QueueItem, 'id'>[] = (await res.json()).data ?? [];
      setItems(rows.map((r) => ({ ...r, id: r.approvalId })));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed to load approvals');
    } finally {
      setLoading(false);
    }
  }, [type, toast]);

  useEffect(() => { void load(); }, [load]);

  const decide = async (row: QueueItem, decision: 'Approved' | 'Rejected', remarks: string | null) => {
    const res = await fetch(`/api/recruitment/approvals/${row.approvalId}/decide`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ decision, remarks }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.error ?? 'Could not record the decision');
    toast.success(
      decision === 'Rejected'
        ? `${noun} rejected.`
        : json.state === 'InProgress' ? 'Approved — sent to the next approval level.' : `${noun} approved.`,
    );
    void load();
  };

  const columns: Column<QueueItem>[] = [
    { key: 'title', label: noun, className: 'font-medium' },
    { key: 'department', label: 'Department' },
    { key: 'designation', label: 'Designation' },
    { key: 'summary', label: 'Details' },
    { key: 'details', label: type === 'Requisition' ? 'Justification' : type === 'Selection' ? 'Remarks' : 'Override remarks', render: (r) => r.details || '—' },
    { key: 'level', label: 'Approval Level', render: (r) => `Level ${r.level} of ${r.of}` },
    {
      key: 'dueAt', label: 'Due',
      render: (r) => {
        if (!r.dueAt) return '—';
        const overdue = new Date(r.dueAt).getTime() < Date.now();
        return <span style={{ color: overdue ? 'var(--color-danger-text)' : undefined }}>{new Date(r.dueAt).toLocaleDateString()}{overdue ? ' · overdue' : ''}</span>;
      },
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader eyebrow="Approvals" title={title} description={description} />
      <DataTable
        variant="card"
        columns={columns}
        data={items}
        loading={loading}
        emptyMessage={emptyMessage}
        renderRowActions={(row) => <ApprovalActions onApprove={() => setApproveRow(row)} onReject={() => setRejectRow(row)} />}
      />
      <ConfirmDialog
        title={`Approve ${noun}`}
        message={`Approve ${approveRow?.title ?? ''}?`}
        confirmLabel="Approve"
        isOpen={approveRow !== null}
        onConfirm={async () => {
          if (!approveRow) return;
          try { await decide(approveRow, 'Approved', null); } catch (e) { toast.error(e instanceof Error ? e.message : 'Approve failed'); }
          setApproveRow(null);
        }}
        onClose={() => setApproveRow(null)}
      />
      <FormModal
        title={`Reject ${noun}`}
        fields={reasonField('Reason for rejection')}
        initialValues={{}}
        isOpen={rejectRow !== null}
        onClose={() => setRejectRow(null)}
        onSubmit={async (values) => {
          if (!rejectRow) return;
          await decide(rejectRow, 'Rejected', String(values.remarks));
          setRejectRow(null);
        }}
        submitLabel="Reject"
      />
    </div>
  );
}
