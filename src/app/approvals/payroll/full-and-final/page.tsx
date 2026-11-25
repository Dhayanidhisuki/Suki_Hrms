'use client';

import { Suspense, useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useSearchParams } from 'next/navigation';
import { Alert, ApprovalActions, ConfirmDialog, DataTable, FormModal, PageHeader, SectionCard, StatusBadge, StatusFilterTabs, type Column, type FieldDef } from '@/components/ui';
import { FNF_STATUS_TONE } from '@/lib/fnf/workflow';
import { useStatusTabs } from '@/hooks/useStatusTabs';
import { formatInr } from '@/lib/fnf/presentation';
import { formatMonthKey, monthKey, type FilterDef } from '@/hooks/useTableFilters';
import type { EmployeeDirectory } from '@/hooks/useEmployeeDirectory';
import { useApprovalFilters } from '@/components/approvals/useApprovalFilters';
import { useWaitingManagers, WaitingManagerNote } from '@/components/approvals/WaitingManager';
import { empId, EMP_ID_LABEL } from '@/lib/employeeId';

type Row = {
  id: number;
  status: string;
  netPayable: string | number;
  lastWorkingDay: string;
  employee: { employeeCode: string; oldEmployeeCode: string | null; firstName: string; lastName: string };
};

type Queue = 'manager' | 'hr' | 'finance';
// A row tagged with the approval queue it came from — the queues are disjoint (by status), so one table can hold all three.
type QueueRow = Row & { queue: Queue };

const QUEUES: Queue[] = ['manager', 'hr', 'finance'];
const QUEUE_LABELS = { manager: 'Manager', hr: 'HR', finance: 'Finance' };
const getQueue = (r: QueueRow) => r.queue;

// Department / Designation / Employee Type come from the employee directory;
// Month is the employee's last working day.
const fnfOrg = (dir: EmployeeDirectory, r: QueueRow) => dir.byCode.get(r.employee.employeeCode);
const FNF_FILTERS: FilterDef<QueueRow>[] = [
  { key: 'month', label: 'Months', get: (r) => monthKey(r.lastWorkingDay), format: formatMonthKey, sort: 'desc' },
];

function useQueue(queue: string) {
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/payroll/fnf?queue=${queue}`);
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? 'Failed to load');
      const json = await res.json();
      setRows(json.data ?? []);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load');
    } finally {
      setLoading(false);
    }
  }, [queue]);

  useEffect(() => {
    load();
  }, [load]);

  return { rows, loading, error, load };
}

function FnFApprovalInner() {
  const searchParams = useSearchParams();
  const openId = Number(searchParams.get('open')) || undefined;
  const manager = useQueue('manager');
  const hr = useQueue('hr');
  const finance = useQueue('finance');
  const queueRows = useMemo<QueueRow[]>(
    () => [
      ...manager.rows.map((r) => ({ ...r, queue: 'manager' as const })),
      ...hr.rows.map((r) => ({ ...r, queue: 'hr' as const })),
      ...finance.rows.map((r) => ({ ...r, queue: 'finance' as const })),
    ],
    [manager.rows, hr.rows, finance.rows],
  );
  const tabs = useStatusTabs(queueRows, getQueue, { statuses: QUEUES, labels: QUEUE_LABELS, tones: { manager: 'warning', hr: 'warning', finance: 'warning' } });
  const f = useApprovalFilters(tabs.filtered, fnfOrg, FNF_FILTERS);
  const waiting = useWaitingManagers('FULL_AND_FINAL', queueRows);
  const [banner, setBanner] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<{ title: string; message: ReactNode; confirmLabel: string; run: () => Promise<void> } | null>(null);
  const [rejectRow, setRejectRow] = useState<Row | null>(null);

  const act = async (url: string, body?: unknown) => {
    const res = await fetch(url, {
      method: 'POST',
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) {
      setBanner(j.error ?? 'Action failed');
      return;
    }
    setBanner(null);
    await Promise.all([manager.load(), hr.load(), finance.load()]);
  };

  const columns: Column<QueueRow>[] = [
    { key: 'code', label: EMP_ID_LABEL, render: (r) => empId(r.employee), className: 'font-medium' },
    { key: 'name', label: 'Name', render: (r) => `${r.employee.firstName} ${r.employee.lastName}`.trim() },
    { key: 'lastWorkingDay', label: 'LWD', render: (r) => String(r.lastWorkingDay).slice(0, 10) },
    { key: 'netPayable', label: 'Net', render: (r) => formatInr(r.netPayable) },
    {
      key: 'status',
      label: 'Status',
      render: (r) => (
        <div>
          <StatusBadge tone={FNF_STATUS_TONE[r.status] ?? 'neutral'}>{r.status}</StatusBadge>
          <WaitingManagerNote row={waiting.get(r.id)} />
        </div>
      ),
    },
  ];

  const actions = (row: QueueRow) => {
    const kind = row.queue;
    const name = `${row.employee.firstName} ${row.employee.lastName}`.trim();
    const approveConfig =
      kind === 'manager'
        ? { title: 'Manager Approve', message: `Manager-approve the settlement for ${name}?`, confirmLabel: 'Approve', run: () => act(`/api/payroll/fnf/${row.id}/manager-approve`), label: 'Approve' }
        : kind === 'hr'
          ? { title: 'Approve Settlement', message: `Approve the settlement for ${name}?`, confirmLabel: 'Approve', run: () => act(`/api/payroll/fnf/${row.id}/approve`), label: 'Approve' }
          : { title: 'Finance Verify', message: `Finance-verify the settlement for ${name}?`, confirmLabel: 'Verify', run: () => act(`/api/payroll/fnf/${row.id}/finance-verify`), label: 'Verify' };
    return (
    <div className="flex flex-wrap items-center gap-2">
      <ApprovalActions
        approveLabel={approveConfig.label}
        onApprove={() => setConfirm({ title: approveConfig.title, message: approveConfig.message, confirmLabel: approveConfig.confirmLabel, run: approveConfig.run })}
        onReject={() => setRejectRow(row)}
      />
      <a href={`/payroll/processing/full-and-final?open=${row.id}`} className="px-2 py-1 text-xs font-medium" style={{ color: 'var(--primary)' }}>
        Open
      </a>
    </div>
    );
  };

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Approvals"
        title="Full & Final settlement"
        description="Manager (if configured) → HR → Finance. Open a row to view the KUN statement and PDF."
      />
      {banner && <Alert tone="danger">{banner}</Alert>}
      {[manager.error, hr.error, finance.error].filter(Boolean).map((e, i) => <Alert key={i} tone="danger">{e}</Alert>)}
      <SectionCard title={`Pending approval (${queueRows.length})`}>
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <StatusFilterTabs tabs={tabs} className="" />
          {f.controls}
        </div>
        <DataTable
          data={f.filtered}
          columns={columns}
          loading={manager.loading || hr.loading || finance.loading}
          emptyMessage={f.activeCount > 0 ? 'No settlements match the filters.' : tabs.value === 'manager' ? 'No F&F waiting on reporting manager.' : tabs.value === 'hr' ? 'No F&F submitted to HR.' : tabs.value === 'finance' ? 'No F&F waiting on finance verify.' : 'No F&F waiting on approval.'}
          renderRowActions={actions}
          highlightKey={openId}
        />
      </SectionCard>

      <ConfirmDialog
        isOpen={confirm !== null}
        title={confirm?.title ?? ''}
        message={confirm?.message ?? ''}
        confirmLabel={confirm?.confirmLabel ?? 'Confirm'}
        onConfirm={() => { void confirm?.run(); }}
        onClose={() => setConfirm(null)}
      />
      <FormModal
        isOpen={rejectRow !== null}
        onClose={() => setRejectRow(null)}
        title="Reject Settlement"
        fields={[{ name: 'rejectionReason', label: 'Rejection reason (required)', type: 'textarea', required: true }] as FieldDef[]}
        onSubmit={async (values) => {
          const row = rejectRow;
          setRejectRow(null);
          if (row) await act(`/api/payroll/fnf/${row.id}/reject`, { rejectionReason: values.rejectionReason });
        }}
        submitLabel="Reject"
      />
    </div>
  );
}

export default function FnFApprovalPage() {
  // useSearchParams needs a Suspense boundary for static prerendering.
  return (
    <Suspense fallback={null}>
      <FnFApprovalInner />
    </Suspense>
  );
}
