/**
 * OT requests employees raised themselves (ESS > OT Request), waiting at a step of
 * Masters > Approval Chain. Whoever is last in the flow may approve fewer minutes.
 * The section hides when nothing is waiting for the caller.
 */

'use client';

import { useCallback, useEffect, useState } from 'react';
import { ApprovalActions, ConfirmDialog, DataTable, FormModal, SectionCard, useToast, type Column, type FieldDef } from '@/components/ui';
import { empId } from '@/lib/employeeId';

interface Claim {
  id: number;
  date: string;
  requestedMinutes: number;
  reason: string;
  status: string;
  finalStage?: boolean;
  employee: { employeeCode: string; oldEmployeeCode?: string | null; firstName: string; lastName: string | null };
}

interface Queue {
  data: Claim[];
  noFlow?: boolean;
  waiting?: number;
}

const REJECT_FIELDS: FieldDef[] = [{ name: 'rejectionReason', label: 'Rejection Reason', type: 'textarea', required: true, maxLength: 500 }];

const fmtDate = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { timeZone: 'UTC', day: '2-digit', month: 'short', year: 'numeric' });
const fmtMinutes = (m: number) => `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`;

/** A queue the caller can't see (403) is simply empty. */
async function loadQueue(scope: 'manager' | 'hr'): Promise<Queue> {
  const res = await fetch(`/api/workforce/ot-request?scope=${scope}`);
  return res.ok ? res.json() : { data: [] };
}

export default function OtClaimApprovals() {
  const toast = useToast();
  const [rows, setRows] = useState<Claim[]>([]);
  // Company-wide count of requests held because no approval flow is set.
  const [held, setHeld] = useState(0);
  const [approveRow, setApproveRow] = useState<Claim | null>(null);
  const [rejectRow, setRejectRow] = useState<Claim | null>(null);

  const load = useCallback(async () => {
    const [mine, hr] = await Promise.all([loadQueue('manager'), loadQueue('hr')]);
    // An HR user who is also the manager gets the same request from both queues.
    setRows([...new Map([...mine.data, ...hr.data].map((r) => [r.id, r])).values()]);
    setHeld(hr.noFlow ? hr.waiting ?? 0 : 0);
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const post = async (id: number, action: 'approve' | 'reject', body: Record<string, unknown>) => {
    // Two literal paths so the page-access map (scripts/gen-page-api-writes.mjs) can read them.
    const res = await fetch(action === 'approve' ? `/api/workforce/ot-request/${id}/approve` : `/api/workforce/ot-request/${id}/reject`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? `Could not ${action} (${res.status})`);
    toast.success(action === 'reject' ? 'Request rejected.' : 'Request approved.');
    await load();
  };

  if (rows.length === 0 && held === 0) return null;

  const columns: Column<Claim>[] = [
    { key: 'employee', label: 'Employee', render: (r) => `${r.employee.firstName} ${r.employee.lastName ?? ''}`.trim() + ` (${empId(r.employee)})` },
    { key: 'date', label: 'Date', render: (r) => fmtDate(r.date) },
    { key: 'requestedMinutes', label: 'Requested', render: (r) => fmtMinutes(r.requestedMinutes) },
    { key: 'reason', label: 'Reason', render: (r) => r.reason },
  ];

  return (
    <SectionCard
      title="OT Requests from Employees"
      description="Overtime employees asked to be credited, waiting for you in the approval flow."
      count={rows.length || held}
      flush
    >
      <DataTable
        variant="card"
        columns={columns}
        data={rows}
        rowKey={(r) => r.id}
        emptyMessage={held ? `${held} request${held === 1 ? ' is' : 's are'} waiting until an Overtime approval flow is set.` : 'Nothing pending here.'}
        renderRowActions={(row) => <ApprovalActions onApprove={() => setApproveRow(row)} onReject={() => setRejectRow(row)} />}
      />

      <ConfirmDialog
        isOpen={approveRow !== null && !approveRow.finalStage}
        title="Approve OT request"
        message="This sends the request to the next approver."
        confirmLabel="Approve"
        tone="success"
        onConfirm={() => {
          const row = approveRow;
          setApproveRow(null);
          if (row) post(row.id, 'approve', {}).catch((err) => toast.error(err instanceof Error ? err.message : 'Approve failed'));
        }}
        onClose={() => setApproveRow(null)}
      />
      <FormModal
        isOpen={Boolean(approveRow?.finalStage)}
        title="Approve OT request"
        fields={[{ name: 'approvedMinutes', label: `OT minutes to approve (up to ${approveRow?.requestedMinutes ?? 0})`, type: 'number', required: true }]}
        initialValues={{ approvedMinutes: approveRow?.requestedMinutes ?? 0 }}
        submitLabel="Approve"
        onClose={() => setApproveRow(null)}
        onSubmit={async (values) => {
          if (!approveRow) return;
          const minutes = Number(values.approvedMinutes);
          if (!Number.isInteger(minutes) || minutes < 0 || minutes > approveRow.requestedMinutes) {
            throw new Error(`Enter whole minutes from 0 to ${approveRow.requestedMinutes}.`);
          }
          await post(approveRow.id, 'approve', { approvedMinutes: minutes });
          setApproveRow(null);
        }}
      />
      <FormModal
        isOpen={rejectRow !== null}
        title="Reject OT request"
        fields={REJECT_FIELDS}
        initialValues={{ rejectionReason: '' }}
        submitLabel="Reject"
        onClose={() => setRejectRow(null)}
        onSubmit={async (values) => {
          if (!rejectRow) return;
          await post(rejectRow.id, 'reject', { rejectionReason: String(values.rejectionReason) });
          setRejectRow(null);
        }}
      />
    </SectionCard>
  );
}
