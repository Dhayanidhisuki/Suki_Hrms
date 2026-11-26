/**
 * Comp-Off Cash Approval — employees asking to be paid for a comp-off day
 * instead of taking it (Comp-Off Policy > Employee can: cash / either).
 * Reporting manager first, then HR; HR approval takes the day off the
 * balance and the next payroll pays it. Same usage column and bulk review as
 * the other approval pages.
 */

'use client';

import { Suspense, useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { ApprovalActions, DataTable, FormModal, PageHeader, SectionCard, StatusBadge, statusTone, useToast, type Column, type FieldDef } from '@/components/ui';
import { approveEach, BulkApproveButton, BulkReviewDialog, UsageCell, useBulkSelection, type BulkReviewItem, type QuotaUsage } from '@/components/approvals/QuotaUsage';
import { empId } from '@/lib/employeeId';

interface Row {
  id: number;
  employeeId: number;
  workedDate: string;
  useBy: string;
  days: string | number;
  reason: string | null;
  status: string;
  amount: string | number | null;
  usage: QuotaUsage | null;
  employee: { employeeCode: string; oldEmployeeCode?: string | null; firstName: string; lastName: string } | null;
}

const STATUS_LABEL: Record<string, string> = {
  pending_manager: 'Pending Manager',
  pending_hr: 'Pending HR',
  approved: 'Approved — next payroll',
  paid: 'Paid',
  rejected: 'Rejected',
  cancelled: 'Withdrawn',
  lapsed: 'Lapsed',
};
const rejectFields: FieldDef[] = [{ name: 'reason', label: 'Rejection reason', type: 'textarea', required: true }];
const fmt = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const nameOf = (r: Row) => (r.employee ? `${empId(r.employee)} — ${r.employee.firstName} ${r.employee.lastName}` : `#${r.employeeId}`);

function useQueue(scope: 'manager' | 'hr' | 'actioned') {
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [visible, setVisible] = useState(true);
  const toast = useToast();
  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/workforce/comp-off-cash?scope=${scope}`);
      if (res.status === 403) { setVisible(false); return; }
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? 'Failed to fetch');
      setRows((await res.json()).data ?? []);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setLoading(false);
    }
  }, [scope, toast]);
  useEffect(() => { void Promise.resolve().then(load); }, [load]);
  return { rows, loading, visible };
}

function QueueSection({ title, description, scope, highlightKey }: { title: string; description: string; scope: 'manager' | 'hr'; highlightKey?: number }) {
  const { rows, loading, visible } = useQueue(scope);
  const toast = useToast();
  const [actioned, setActioned] = useState<Record<number, string>>({});
  const [rejectId, setRejectId] = useState<number | null>(null);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const bulk = useBulkSelection(rows, (id) => !!actioned[id]);
  if (!visible) return null;

  const approveOne = async (id: number): Promise<string | null> => {
    const res = await fetch(`/api/workforce/comp-off-cash/${id}/approve`, { method: 'POST' });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) return body.error ?? 'Approve failed';
    setActioned((p) => ({ ...p, [id]: body.status ?? 'approved' }));
    return null;
  };
  const items: BulkReviewItem[] = bulk.selected.map((r) => ({ id: r.id, employee: nameOf(r), detail: `Earned ${fmt(r.workedDate)} · use by ${fmt(r.useBy)}`, usage: r.usage, amount: Number(r.days) }));

  const columns: Column<Row>[] = [
    { key: 'employee', label: 'Employee', render: nameOf },
    { key: 'workedDate', label: 'Earned for', render: (r) => fmt(r.workedDate) },
    { key: 'useBy', label: 'Use by', render: (r) => fmt(r.useBy) },
    { key: 'days', label: 'Days', render: (r) => Number(r.days) },
    { key: 'reason', label: 'Reason', render: (r) => r.reason ?? '—' },
    { key: 'usage', label: 'Earned · used · pending · left', render: (r) => <UsageCell usage={r.usage} /> },
    {
      key: 'outcome',
      label: 'Status',
      render: (r) => actioned[r.id]
        ? <StatusBadge tone={statusTone(actioned[r.id])}>{STATUS_LABEL[actioned[r.id]] ?? actioned[r.id]}</StatusBadge>
        : <span className="text-xs" style={{ color: 'var(--text-muted)' }}>Awaiting your review</span>,
    },
  ];

  return (
    <SectionCard title={title} description={description} count={loading ? undefined : rows.length} flush>
      {!loading && rows.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 px-4 py-3">
          <BulkApproveButton count={bulk.selected.length} onClick={() => setReviewOpen(true)} />
        </div>
      )}
      <DataTable
        variant="card"
        columns={columns}
        data={rows}
        loading={loading}
        emptyMessage="Nothing pending here."
        highlightKey={highlightKey}
        {...bulk.tableProps}
        renderRowActions={(row) => actioned[row.id]
          ? <span className="text-xs" style={{ color: 'var(--text-muted)' }}>Done</span>
          : <ApprovalActions onApprove={async () => { const e = await approveOne(row.id); if (e) toast.error(e); else toast.success(scope === 'manager' ? 'Sent on to HR.' : 'Approved — paid in the next payroll.'); }} onReject={() => setRejectId(row.id)} />}
      />
      <BulkReviewDialog
        open={reviewOpen}
        items={items}
        busy={busy}
        title={scope === 'manager' ? 'Review before approving (goes to HR next)' : 'Review before approving'}
        onClose={() => !busy && setReviewOpen(false)}
        onConfirm={async (ids) => {
          setBusy(true);
          try { await approveEach(ids, approveOne, (id) => { const r = rows.find((x) => x.id === id); return r ? nameOf(r) : `#${id}`; }, toast); }
          finally { setBusy(false); setReviewOpen(false); bulk.clear(); }
        }}
      />
      <FormModal
        title="Reject cash request"
        fields={rejectFields}
        initialValues={{}}
        isOpen={rejectId !== null}
        onClose={() => setRejectId(null)}
        submitLabel="Reject"
        onSubmit={async (values) => {
          const res = await fetch(`/api/workforce/comp-off-cash/${rejectId}/reject`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ reason: values.reason }) });
          if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? 'Reject failed');
          if (rejectId !== null) setActioned((p) => ({ ...p, [rejectId]: 'rejected' }));
        }}
      />
    </SectionCard>
  );
}

function HistorySection() {
  const { rows, loading, visible } = useQueue('actioned');
  if (!visible) return null;
  const columns: Column<Row>[] = [
    { key: 'employee', label: 'Employee', render: nameOf },
    { key: 'workedDate', label: 'Earned for', render: (r) => fmt(r.workedDate) },
    { key: 'status', label: 'Status', render: (r) => <StatusBadge tone={statusTone(r.status)}>{STATUS_LABEL[r.status] ?? r.status}</StatusBadge> },
    { key: 'amount', label: 'Amount', render: (r) => (r.amount != null ? `₹${Math.round(Number(r.amount)).toLocaleString('en-IN')}` : '—') },
  ];
  return (
    <SectionCard title="My Approval History" description="Cash requests you have already decided. Read-only." count={loading ? undefined : rows.length} flush>
      <DataTable variant="card" columns={columns} data={rows} loading={loading} emptyMessage="You have not decided any cash requests yet." />
    </SectionCard>
  );
}

function Inner() {
  const openId = Number(useSearchParams().get('open')) || undefined;
  return (
    <div className="space-y-6">
      <PageHeader eyebrow="Approvals" title="Comp-Off Cash Approval" description="Employees asking to be paid for a comp-off day instead of taking it. Reporting Manager first, then HR; approved days are paid in the next payroll." />
      <QueueSection title="Pending My Approval (Reporting Manager)" scope="manager" description="Requests from your direct reports awaiting your review." highlightKey={openId} />
      <QueueSection title="Pending HR Approval" scope="hr" description="Approving here takes the day off the employee's comp-off balance; the next payroll pays it." highlightKey={openId} />
      <HistorySection />
    </div>
  );
}

export default function CompOffCashApprovalPage() {
  return (
    <Suspense fallback={null}>
      <Inner />
    </Suspense>
  );
}
