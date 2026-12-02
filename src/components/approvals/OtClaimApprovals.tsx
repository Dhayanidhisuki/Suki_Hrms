/**
 * OT requests employees raised themselves (ESS > OT Request), waiting at a step of
 * Masters > Approval Chain. Any approver may change the hours in the row (up to
 * what was requested) and ✓ approves at once with them (2026-11-29); before the
 * last step the change is a proposal the next approver starts from.
 * The section hides when nothing is waiting for the caller.
 * An Admin also gets "Approved OT Requests (company)" below it, to revoke any approval.
 */

'use client';

import { useCallback, useEffect, useState } from 'react';
import { ApprovalActions, DataTable, FormModal, SectionCard, StatusBadge, statusTone, useToast, type BadgeTone, type Column, type FieldDef } from '@/components/ui';
import { ChangedNote, HoursMinutesBox, hm } from '@/components/approvals/EditCells';
import { RevokeButton, useIsAdmin } from '@/components/approvals/RevokeButton';
import type { RequestEdits } from '@/lib/approvalEdits';
import { empId } from '@/lib/employeeId';

interface Claim {
  id: number;
  date: string;
  requestedMinutes: number;
  reason: string;
  status: string;
  finalStage?: boolean;
  edits?: RequestEdits;
  /** What the Pay box starts from: an earlier approver's change, else the minutes requested. */
  payMinutesNow?: number;
  employee: { employeeCode: string; oldEmployeeCode?: string | null; firstName: string; lastName: string | null };
}

interface Queue {
  data: Claim[];
  noFlow?: boolean;
  waiting?: number;
}

const REJECT_FIELDS: FieldDef[] = [{ name: 'rejectionReason', label: 'Rejection Reason', type: 'textarea', required: true, maxLength: 500 }];

const fmtDate = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { timeZone: 'UTC', day: '2-digit', month: 'short', year: 'numeric' });

/** A queue the caller can't see (403) is simply empty. */
async function loadQueue(scope: 'manager' | 'hr'): Promise<Queue> {
  const res = await fetch(`/api/workforce/ot-request?scope=${scope}`);
  return res.ok ? res.json() : { data: [] };
}

export default function OtClaimApprovals() {
  return (
    <>
      <OtClaimQueue />
      <OtClaimAdminApproved />
    </>
  );
}

const ADMIN_STATUS_LABEL: Record<string, string> = { approved: 'Approved', revoked: 'Revoked' };

/**
 * Admin only: every approved / revoked OT request in the company
 * (`scope=approved`, src/lib/adminApprovedScope.ts), so the Admin can revoke an
 * approval another approver gave. Renders nothing for anyone else.
 */
function OtClaimAdminApproved() {
  const isAdmin = useIsAdmin();
  const [rows, setRows] = useState<Claim[]>([]);
  const [loading, setLoading] = useState(true);
  const [visible, setVisible] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/workforce/ot-request?scope=approved');
      if (!res.ok) {
        setVisible(false);
        return;
      }
      const json: { data: Claim[] } = await res.json();
      setRows(json.data);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (isAdmin) void load();
  }, [isAdmin, load]);

  if (!isAdmin || !visible) return null;

  const columns: Column<Claim>[] = [
    { key: 'employee', label: 'Employee', render: (r) => `${r.employee.firstName} ${r.employee.lastName ?? ''}`.trim() + ` (${empId(r.employee)})` },
    { key: 'date', label: 'Date', render: (r) => fmtDate(r.date) },
    { key: 'requestedMinutes', label: 'Requested', render: (r) => <span className="tabular-nums">{hm(r.requestedMinutes)}</span> },
    { key: 'reason', label: 'Reason', render: (r) => r.reason },
    { key: 'status', label: 'Status', render: (r) => <StatusBadge tone={statusTone(r.status)}>{ADMIN_STATUS_LABEL[r.status] ?? r.status}</StatusBadge> },
  ];

  return (
    <SectionCard
      title="Approved OT Requests (company)"
      description="Every approved or revoked OT request employees raised, newest first. Admin only."
      count={loading ? undefined : rows.length}
      flush
    >
      <DataTable
        variant="card"
        columns={columns}
        data={rows}
        loading={loading}
        rowKey={(r) => r.id}
        emptyMessage="No approved OT requests in the company."
        renderRowActions={(row) => (
          <RevokeButton
            status={row.status}
            endpoint={`/api/workforce/ot-request/${row.id}/revoke`}
            what="OT request"
            onDone={load}
          />
        )}
      />
    </SectionCard>
  );
}

function OtClaimQueue() {
  const toast = useToast();
  const [rows, setRows] = useState<Claim[]>([]);
  // Company-wide count of requests held because no approval flow is set.
  const [held, setHeld] = useState(0);
  const [rejectRow, setRejectRow] = useState<Claim | null>(null);
  const [pay, setPay] = useState<Record<number, number>>({});
  const [busyId, setBusyId] = useState<number | null>(null);
  const [done, setDone] = useState<Record<number, { label: string; tone: BadgeTone }>>({});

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
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.error ?? `Could not ${action} (${res.status})`);
    return json as { status?: string; data?: { status?: string } };
  };

  if (rows.length === 0 && held === 0) return null;

  const payOf = (r: Claim) => pay[r.id] ?? r.payMinutesNow ?? r.requestedMinutes;
  const original = (r: Claim) => (r.edits?.payMinutes?.original != null ? Number(r.edits.payMinutes.original) : r.requestedMinutes);

  const approve = async (r: Claim) => {
    setBusyId(r.id);
    try {
      const body = await post(r.id, 'approve', { approvedMinutes: payOf(r) });
      const status = body.status ?? body.data?.status;
      setDone((p) => ({ ...p, [r.id]: status === 'approved' ? { label: 'Approved', tone: 'success' } : { label: 'Sent to next approver', tone: 'info' } }));
      toast.success(`${r.employee.firstName}: ${hm(payOf(r))} ${status === 'approved' ? 'approved' : 'sent on'}.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Approve failed');
    } finally {
      setBusyId(null);
    }
  };

  const columns: Column<Claim>[] = [
    { key: 'employee', label: 'Employee', render: (r) => `${r.employee.firstName} ${r.employee.lastName ?? ''}`.trim() + ` (${empId(r.employee)})` },
    { key: 'date', label: 'Date', render: (r) => fmtDate(r.date) },
    { key: 'requestedMinutes', label: 'Requested', render: (r) => <span className="tabular-nums">{hm(r.requestedMinutes)}</span> },
    {
      key: 'pay',
      label: 'Pay hours — change here',
      render: (r) => {
        if (done[r.id]) return <span className="font-semibold tabular-nums">{hm(payOf(r))}</span>;
        const value = payOf(r);
        const changed = value !== original(r);
        return (
          <div>
            <HoursMinutesBox minutes={value} max={r.requestedMinutes} changed={changed} disabled={busyId === r.id} onChange={(m) => setPay((p) => ({ ...p, [r.id]: m }))} label={`OT pay for ${empId(r.employee)}`} />
            {changed && <ChangedNote was={hm(original(r))} edit={r.edits?.payMinutes} mine={pay[r.id] !== undefined && pay[r.id] !== r.payMinutesNow} />}
          </div>
        );
      },
    },
    { key: 'reason', label: 'Reason', render: (r) => r.reason },
  ];

  return (
    <SectionCard
      title="OT Requests from Employees"
      description="Overtime employees asked to be credited, waiting for you in the approval flow. Change the hours if needed, then ✓."
      count={rows.length || held}
      flush
    >
      <DataTable
        variant="card"
        columns={columns}
        data={rows}
        rowKey={(r) => r.id}
        emptyMessage={held ? `${held} request${held === 1 ? ' is' : 's are'} waiting until an Overtime approval flow is set.` : 'Nothing pending here.'}
        renderRowActions={(row) =>
          done[row.id] ? (
            <StatusBadge tone={done[row.id].tone}>{done[row.id].label}</StatusBadge>
          ) : (
            <ApprovalActions onApprove={() => approve(row)} onReject={() => setRejectRow(row)} approving={busyId === row.id} />
          )
        }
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
          setDone((p) => ({ ...p, [rejectRow.id]: { label: 'Rejected', tone: 'danger' } }));
          toast.success('Request rejected.');
          setRejectRow(null);
        }}
      />
    </SectionCard>
  );
}
