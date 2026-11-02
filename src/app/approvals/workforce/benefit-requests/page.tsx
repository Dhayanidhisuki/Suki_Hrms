'use client';

/**
 * Benefit Request Approval — HR's queue for the benefit components employees
 * ask for on ESS → My Benefits ("Request a benefit"). Approving a request
 * enrols the employee in that component at once (EmployeeBenefit); rejecting
 * records a remark the employee sees on their request list. Flow
 * BENEFIT_REQUEST, defaults HR then Company Admin.
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { ApprovalActions, ConfirmDialog, DataTable, FormModal, KPICard, KPIGrid, PageHeader, SectionCard, StatusBadge, StatusFilterTabs, useToast, type BadgeTone, type Column, type FieldDef } from '@/components/ui';
import { useStatusTabs } from '@/hooks/useStatusTabs';
import { formatMonthKey, monthKey, type FilterDef } from '@/hooks/useTableFilters';
import type { EmployeeDirectory } from '@/hooks/useEmployeeDirectory';
import { useApprovalFilters } from '@/components/approvals/useApprovalFilters';
import { empId } from '@/lib/employeeId';
import { CheckCircle2, Gift, Hourglass, XCircle } from 'lucide-react';

interface Row {
  id: number;
  employeeId: number;
  employeeCode: string;
  oldEmployeeCode: string | null;
  employeeName: string;
  department: string | null;
  employeeType: string | null;
  benefitRateId: number;
  code: string;
  name: string;
  amount: number;
  calcMode: 'MONTHLY' | 'PER_UNIT' | 'PETROL_KM' | string;
  costPerUnit: number | null;
  unitLabel: string | null;
  rateEmployeeType: string | null;
  reason: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | string;
  requestedAt: string;
  decidedAt: string | null;
  decidedBy: string | null;
  decisionRemarks: string | null;
}

const STATUSES = ['PENDING', 'APPROVED', 'REJECTED'];
const LABELS: Record<string, string> = { PENDING: 'Pending', APPROVED: 'Approved', REJECTED: 'Rejected' };
const TONE: Record<string, BadgeTone> = { PENDING: 'warning', APPROVED: 'success', REJECTED: 'danger' };

const money = (v: number) => v.toLocaleString('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });
const rateLabel = (r: Row) =>
  r.calcMode === 'PER_UNIT' ? `${money(r.costPerUnit ?? 0)} / ${r.unitLabel ?? 'unit'}` : r.calcMode === 'PETROL_KM' ? 'Per KM' : `${money(r.amount)}/mo`;
const when = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—';

// Department / Designation / Employee Type come from the employee directory;
// Department is also on the row so the filter works without it.
const requestOrg = (dir: EmployeeDirectory, r: Row) => dir.byCode.get(r.employeeCode);
const requestDepartment = (r: Row) => r.department;
const EXTRA_FILTERS: FilterDef<Row>[] = [
  { key: 'component', label: 'Components', get: (r) => r.name },
  { key: 'month', label: 'Months', get: (r) => monthKey(r.requestedAt), format: formatMonthKey, sort: 'desc' },
];

const rejectFields: FieldDef[] = [
  { name: 'remarks', label: 'Remarks to the employee', type: 'textarea', required: true, maxLength: 500, placeholder: 'Why is this request being rejected?' },
];

const getStatus = (r: Row) => r.status;

export default function BenefitRequestApprovalPage() {
  const toast = useToast();
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [approveRow, setApproveRow] = useState<Row | null>(null);
  const [rejectRow, setRejectRow] = useState<Row | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/workforce/benefit-requests');
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error ?? 'Failed to load benefit requests');
      setRows(j.data ?? []);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed to load benefit requests');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [load]);

  const tabs = useStatusTabs(rows, getStatus, { statuses: STATUSES, labels: LABELS, initial: 'PENDING' });
  const f = useApprovalFilters(tabs.filtered, requestOrg, EXTRA_FILTERS, requestDepartment);

  const kpi = useMemo(
    () => ({
      pending: rows.filter((r) => r.status === 'PENDING').length,
      approved: rows.filter((r) => r.status === 'APPROVED').length,
      rejected: rows.filter((r) => r.status === 'REJECTED').length,
      employees: new Set(rows.filter((r) => r.status === 'PENDING').map((r) => r.employeeId)).size,
    }),
    [rows],
  );

  const decide = async (row: Row, action: 'APPROVED' | 'REJECTED', remarks?: string) => {
    setBusyId(row.id);
    try {
      const res = await fetch(`/api/workforce/benefit-requests/${row.id}/decision`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, remarks }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error ?? 'Decision failed');
      toast.success(
        action === 'APPROVED'
          ? `${row.employeeName} enrolled in ${row.name}`
          : `${row.employeeName}'s request for ${row.name} rejected`,
      );
      await load();
    } finally {
      setBusyId(null);
    }
  };

  const columns: Column<Row>[] = [
    {
      key: 'employee',
      label: 'Employee',
      render: (r) => (
        <div className="leading-tight">
          <div className="font-medium" style={{ color: 'var(--text-primary)' }}>{r.employeeName}</div>
          <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
            {empId(r)}
            {r.department ? ` · ${r.department}` : ''}
            {r.employeeType ? ` · ${r.employeeType}` : ''}
          </div>
        </div>
      ),
    },
    {
      key: 'name',
      label: 'Component',
      render: (r) => (
        <div className="leading-tight">
          <div className="font-medium" style={{ color: 'var(--text-primary)' }}>{r.name}</div>
          <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
            {r.code} · {rateLabel(r)}
            {r.rateEmployeeType ? ` · for ${r.rateEmployeeType}` : ''}
          </div>
        </div>
      ),
    },
    { key: 'reason', label: 'Reason', className: 'min-w-[18rem]', render: (r) => <span className="line-clamp-2 block w-72 whitespace-normal" title={r.reason}>{r.reason}</span> },
    { key: 'requestedAt', label: 'Requested', render: (r) => <span className="text-xs tabular-nums" style={{ color: 'var(--text-secondary)' }}>{when(r.requestedAt)}</span> },
    {
      key: 'status',
      label: 'Decision',
      className: 'min-w-[14rem]',
      render: (r) =>
        r.status === 'PENDING' ? (
          <StatusBadge tone="warning" dot>Pending</StatusBadge>
        ) : (
          <div className="leading-tight">
            <StatusBadge tone={TONE[r.status] ?? 'neutral'} dot>{LABELS[r.status] ?? r.status}</StatusBadge>
            <p className="mt-1 text-[11px]" style={{ color: 'var(--text-muted)' }}>{r.decidedBy ?? '—'} · {when(r.decidedAt)}</p>
            {r.decisionRemarks && <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>“{r.decisionRemarks}”</p>}
          </div>
        ),
    },
  ];

  const isPendingTab = tabs.value === 'pending';

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Approvals · Workforce"
        title="Benefit Request Approval"
        description="Benefit components employees have asked for from My Benefits. Approving enrols them straight away; rejecting sends your remark back to them."
        actions={<Link href="/workforce/benefits" className="text-xs font-semibold" style={{ color: 'var(--primary)' }}>Open benefits overview →</Link>}
      />

      <KPIGrid columns={4}>
        <KPICard label="Awaiting decision" value={kpi.pending} tone="warning" icon={<Hourglass className="h-5 w-5" />} subtitle={kpi.employees ? `${kpi.employees} employee${kpi.employees === 1 ? '' : 's'}` : 'Nothing in the queue'} />
        <KPICard label="Approved" value={kpi.approved} tone="success" icon={<CheckCircle2 className="h-5 w-5" />} subtitle="Enrolled on approval" />
        <KPICard label="Rejected" value={kpi.rejected} tone="danger" icon={<XCircle className="h-5 w-5" />} subtitle="Remark sent to employee" />
        <KPICard label="All requests" value={rows.length} tone="accent" icon={<Gift className="h-5 w-5" />} subtitle="Across every status" />
      </KPIGrid>

      <SectionCard
        title={isPendingTab ? 'Awaiting your decision' : tabs.value ? `${LABELS[tabs.value.toUpperCase()] ?? tabs.value} requests` : 'All requests'}
        description={isPendingTab ? 'Approve to enrol the employee in the component now, or reject with a remark.' : 'Decided requests, newest first.'}
        count={f.filtered.length || undefined}
        flush
      >
        <div className="flex flex-wrap items-center gap-2 px-4 py-3">
          <StatusFilterTabs tabs={tabs} className="" idPrefix="benefit-requests" />
          {rows.length > 0 && f.controls}
        </div>
        <DataTable
          variant="card"
          columns={columns}
          data={f.filtered}
          loading={loading && rows.length === 0}
          emptyMessage={
            f.activeCount > 0
              ? 'No requests match the filters.'
              : isPendingTab
                ? 'Nothing waiting — when an employee requests a benefit from My Benefits it appears here.'
                : 'No requests here yet.'
          }
          renderRowActions={(row) =>
            row.status === 'PENDING' ? (
              <ApprovalActions
                approveLabel="Approve & enrol"
                disabled={busyId !== null}
                approving={busyId === row.id}
                onApprove={() => setApproveRow(row)}
                onReject={() => setRejectRow(row)}
              />
            ) : null
          }
        />
      </SectionCard>

      <ConfirmDialog
        title="Approve benefit request"
        message={
          approveRow
            ? `Enrol ${approveRow.employeeName} (${empId(approveRow)}) in ${approveRow.name} at ${rateLabel(approveRow)}? The component shows on their My Benefits page immediately and payroll will apply it from the next run.`
            : ''
        }
        confirmLabel="Approve & enrol"
        tone="success"
        isOpen={approveRow !== null}
        onConfirm={() => {
          const row = approveRow;
          setApproveRow(null);
          if (row) void decide(row, 'APPROVED').catch((e) => toast.error(e instanceof Error ? e.message : 'Approve failed'));
        }}
        onClose={() => setApproveRow(null)}
      />

      <FormModal
        title={rejectRow ? `Reject ${rejectRow.employeeName}'s request for ${rejectRow.name}` : 'Reject request'}
        fields={rejectFields}
        initialValues={{}}
        isOpen={rejectRow !== null}
        onClose={() => setRejectRow(null)}
        onSubmit={async (v) => {
          if (!rejectRow) return;
          await decide(rejectRow, 'REJECTED', String(v.remarks ?? '').trim());
          setRejectRow(null);
        }}
        submitLabel="Reject"
      />
    </div>
  );
}
