/**
 * Employee Self Service — Visitor Pass Approval. Approve or reject visitor
 * requests where the logged-in employee is the person to meet.
 */

'use client';

import { useState, useEffect, useCallback } from 'react';
import { useTableFilters, monthKey, formatMonthKey, type FilterDef } from '@/hooks/useTableFilters';
import { Button, ConfirmDialog, DataTable, FormModal, PageHeader, StatusBadge, Spinner, useToast, type BadgeTone, type Column, type FieldDef } from '@/components/ui';

interface VisitorPass {
  id: number;
  gatePassNo: string;
  visitorName: string;
  mobileNo: string;
  visitorTypeValue: string;
  purposeValue: string;
  visitDate: string;
  validFrom: string;
  validTo: string;
  status: string;
  createdAt: string;
  rejectionReason?: string | null;
}

const STATUS_TONE: Record<string, BadgeTone> = {
  PENDING_APPROVAL: 'warning',
  APPROVED: 'success',
  REJECTED: 'danger',
  COMPLETED: 'neutral',
};

// Rows are visitors (not employees), so org dimensions don't apply — slice by what the pass carries.
const APPROVAL_FILTER_DEFS: FilterDef<VisitorPass>[] = [
  { key: 'type', label: 'Visitor Types', get: (p) => p.visitorTypeValue },
  { key: 'month', label: 'Months', get: (p) => monthKey(p.visitDate), format: formatMonthKey, sort: 'desc' },
];

export default function VisitorApprovalPage() {
  const toast = useToast();
  const [passes, setPasses] = useState<VisitorPass[]>([]);
  const [loading, setLoading] = useState(true);
  const [rejectPass, setRejectPass] = useState<VisitorPass | null>(null);
  const [approving, setApproving] = useState(false);
  const [rejecting, setRejecting] = useState(false);
  const [approvePass, setApprovePass] = useState<VisitorPass | null>(null);
  const f = useTableFilters(passes, APPROVAL_FILTER_DEFS);

  const fetchPasses = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/workforce/my-visitor-approvals');
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error ?? 'Failed to load visitor passes');
      }
      const json = await res.json();
      setPasses(json.data ?? []);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load visitor passes');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    fetchPasses();
  }, [fetchPasses]);

  const handleApprove = async (passId: number) => {
    setApproving(true);
    try {
      const res = await fetch(`/api/visitor/gate-passes/${passId}/approve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error ?? 'Failed to approve');
      }
      fetchPasses();
      toast.success('Visitor pass approved.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to approve');
    } finally {
      setApproving(false);
    }
  };

  const handleReject = async (passId: number, reason: string) => {
    if (!reason.trim()) {
      toast.warning('Please provide a rejection reason');
      return;
    }
    setRejecting(true);
    try {
      const res = await fetch(`/api/visitor/gate-passes/${passId}/reject`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error ?? 'Failed to reject');
      }
      setRejectPass(null);
      fetchPasses();
      toast.success('Visitor pass rejected.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to reject');
    } finally {
      setRejecting(false);
    }
  };

  const columns: Column<VisitorPass>[] = [
    { key: 'gatePassNo', label: 'Pass No.', className: 'font-medium' },
    {
      key: 'visitorName',
      label: 'Visitor Name',
      render: (pass) => (
        <div>
          <div>{pass.visitorName}</div>
          <div className="text-xs" style={{ color: 'var(--text-secondary)' }}>{pass.mobileNo}</div>
        </div>
      ),
    },
    { key: 'visitorTypeValue', label: 'Type' },
    { key: 'purposeValue', label: 'Purpose' },
    { key: 'visitDate', label: 'Visit Date', render: (pass) => new Date(pass.visitDate).toLocaleDateString('en-IN', { timeZone: 'UTC' }) },
    {
      key: 'validTo',
      label: 'Valid From - To',
      render: (pass) => (
        <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>
          {new Date(pass.validFrom).toLocaleDateString('en-IN', { timeZone: 'UTC' })} — {new Date(pass.validTo).toLocaleDateString('en-IN', { timeZone: 'UTC' })}
        </span>
      ),
    },
    {
      key: 'status',
      label: 'Status',
      render: (pass) => <StatusBadge tone={STATUS_TONE[pass.status] ?? 'neutral'}>{pass.status}</StatusBadge>,
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Self Service"
        title="Visitor Pass Approvals"
        description="Approve or reject visitor requests to meet you."
      />

      {loading ? (
        <div className="flex justify-center py-10">
          <Spinner />
        </div>
      ) : (
        <div>
          <div className="mb-3 flex flex-wrap items-center gap-2">{f.controls}</div>
          <DataTable
            variant="card"
            columns={columns}
            data={f.filtered}
            emptyMessage="No pending visitor pass approvals."
            renderRowActions={(pass) => (
              <>
                <Button
                  size="xs"
                  variant="success"
                  onClick={() => setApprovePass(pass)}
                  disabled={approving}
                >
                  Approve
                </Button>
                <Button
                  size="xs"
                  variant="danger"
                  onClick={() => setRejectPass(pass)}
                  disabled={rejecting}
                >
                  Reject
                </Button>
              </>
            )}
          />
        </div>
      )}

      <ConfirmDialog
        isOpen={approvePass !== null}
        title="Approve Visitor Pass"
        message={approvePass ? `Approve visitor pass ${approvePass.gatePassNo} for ${approvePass.visitorName} (visit on ${new Date(approvePass.visitDate).toLocaleDateString('en-IN', { timeZone: 'UTC' })})?` : ''}
        confirmLabel="Approve"
        onConfirm={() => { if (approvePass) handleApprove(approvePass.id); }}
        onClose={() => setApprovePass(null)}
      />
      <FormModal
        isOpen={rejectPass !== null}
        onClose={() => setRejectPass(null)}
        title="Reject Visitor Pass"
        fields={[{ name: 'reason', label: 'Rejection reason (required)', type: 'textarea', required: true }] as FieldDef[]}
        onSubmit={async (values) => {
          const pass = rejectPass;
          setRejectPass(null);
          if (pass) await handleReject(pass.id, String(values.reason ?? ''));
        }}
        submitLabel="Reject"
      />
    </div>
  );
}
