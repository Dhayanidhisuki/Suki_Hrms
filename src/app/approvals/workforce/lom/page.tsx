/**
 * LOM (Loss of Minutes) Approval — HR/Admin approves late arrival and
 * early checkout minutes for salary deduction. Only approved LOM minutes
 * are deducted in payroll: by the employee's monthly total (Monthly Total
 * tab, where the hours can be changed) or day by day.
 *
 * Supports bulk select + bulk approve/reject, same pattern as OT Approval.
 *
 * UI pass (2026-09): the three queues are tabs with counts, a KPI strip
 * summarises pending minutes, late/early are shown as tone-coded chips.
 * Endpoints, columns and actions are unchanged.
 */

'use client';

import { usePersistedState } from '@/hooks/usePersistedState';
import { useState, useEffect, useCallback, useMemo } from 'react';
import { ApprovalActions, DataTable, ConfirmDialog, FormModal, PageHeader, StatusBadge, SectionCard, Tabs, Button, Checkbox, KPICard, KPIGrid, useToast, type Column, type FieldDef } from '@/components/ui';
import MasterGroupTabs from '@/components/masters/MasterGroupTabs';
import { formatMonthKey, monthKey, type FilterDef } from '@/hooks/useTableFilters';
import type { EmployeeDirectory } from '@/hooks/useEmployeeDirectory';
import { useApprovalFilters } from '@/components/approvals/useApprovalFilters';
import { useWaitingManagers, WaitingManagerNote } from '@/components/approvals/WaitingManager';
import { empId } from '@/lib/employeeId';
import { RevokeButton } from '@/components/approvals/RevokeButton';
import MonthlyLomSection from './MonthlyLomSection';

interface LomRow {
  id: number;
  date: string;
  lateMinutes: number;
  /** Late-in after the shift grace (from the API). */
  lateAfterGraceMinutes?: number;
  earlyOutMinutes: number;
  /** Minutes punched in before the shift start (from the API). */
  earlyArrivalMinutes?: number;
  /** Part of the early-out the early arrival covers — taken off when approved. */
  earlyInCreditMinutes?: number;
  inTime?: string | null;
  outTime?: string | null;
  lomApprovedMinutes: number | null;
  lomApprovalStatus: string | null;
  employee: { employeeCode: string; oldEmployeeCode?: string | null; firstName: string; lastName: string };
  shiftMaster: { code: string; name: string; graceMinutes: number } | null;
}

type LomStatus = 'pending' | 'approved' | 'rejected' | 'revoked';

const rejectFields: FieldDef[] = [{ name: 'rejectionReason', label: 'Rejection Reason', type: 'textarea', required: true }];

// Department / Designation / Employee Type come from the employee directory;
// Shift and Month come from the row.
const lomOrg = (dir: EmployeeDirectory, r: LomRow) => dir.byCode.get(r.employee.employeeCode);
const LOM_FILTERS: FilterDef<LomRow>[] = [
  { key: 'shift', label: 'Shifts', get: (r) => r.shiftMaster?.code },
  { key: 'month', label: 'Months', get: (r) => monthKey(r.date), format: formatMonthKey, sort: 'desc' },
];

function formatMinutes(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h > 0 ? `${h}h ${String(m).padStart(2, '0')}m` : `${m}m`;
}

function useLomQueue(status: LomStatus) {
  const [records, setRecords] = useState<LomRow[]>([]);
  const [loading, setLoading] = useState(true);
  const toast = useToast();

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/workforce/attendance/lom?status=${status}`);
      if (res.status === 403) {
        setRecords([]);
        return;
      }
      if (!res.ok) throw new Error((await res.json()).error ?? 'Failed to fetch');
      const json: { data: LomRow[] } = await res.json();
      setRecords(json.data);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setLoading(false);
    }
  }, [status, toast]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  return { records, loading, refetch: fetchData };
}

const MinutesChip = ({ minutes, tone }: { minutes: number; tone: 'warning' | 'danger' }) =>
  minutes > 0 ? (
    <StatusBadge tone={tone}><span className="tabular-nums">{formatMinutes(minutes)}</span></StatusBadge>
  ) : (
    <span className="text-xs" style={{ color: 'var(--text-muted)' }}>—</span>
  );

function LomQueueSection({ status, description, onLoaded }: { status: LomStatus; description: string; onLoaded: (s: LomStatus, rows: LomRow[]) => void }) {
  const { records, loading, refetch } = useLomQueue(status);
  const toast = useToast();
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [bulkApproveOpen, setBulkApproveOpen] = useState(false);
  const [bulkRejectOpen, setBulkRejectOpen] = useState(false);
  const [rejectId, setRejectId] = useState<number | null>(null);
  const f = useApprovalFilters(records, lomOrg, LOM_FILTERS);
  const waiting = useWaitingManagers('LOM', records);

  useEffect(() => {
    if (!loading) onLoaded(status, records);
  }, [records, loading, status, onLoaded]);

  const toggleSelect = (id: number) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  // Selection only counts rows that are still visible after filtering, so a
  // bulk action never touches a row the approver can't see.
  const visibleSelectedIds = f.filtered.filter((r) => selectedIds.has(r.id)).map((r) => r.id);
  const selectedCount = visibleSelectedIds.length;
  const allSelected = f.filtered.length > 0 && selectedCount === f.filtered.length;
  const toggleSelectAll = () => {
    if (allSelected) setSelectedIds(new Set());
    else setSelectedIds(new Set(f.filtered.map((r) => r.id)));
  };

  const handleBulkApprove = async () => {
    const ids = visibleSelectedIds;
    if (ids.length === 0) return;
    setBulkApproveOpen(false);
    try {
      const res = await fetch('/api/workforce/attendance/lom/bulk-approve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids }),
      });
      const json = await res.json();
      if (!res.ok) {
        toast.error(json.error ?? 'Bulk approve failed');
        return;
      }
      toast.success(`Approved ${json.approved} of ${json.total} (${json.skipped} skipped)`);
      setSelectedIds(new Set());
      refetch();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Bulk approve failed');
    }
  };

  const handleBulkReject = async (values: Record<string, string | number | boolean>) => {
    const ids = visibleSelectedIds;
    if (ids.length === 0) return;
    try {
      const res = await fetch('/api/workforce/attendance/lom/bulk-reject', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids, rejectionReason: String(values.rejectionReason) }),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error ?? 'Bulk reject failed');
      }
      toast.success(`Rejected ${json.rejected} of ${json.total} (${json.skipped} skipped)`);
      setSelectedIds(new Set());
      setBulkRejectOpen(false);
      refetch();
    } catch (err) {
      throw err instanceof Error ? err : new Error('Bulk reject failed');
    }
  };

  const columns: Column<LomRow>[] = [
    ...(status === 'pending'
      ? [{
          key: '_select',
          label: '',
          className: 'w-10',
          render: (r: LomRow) => (
            <Checkbox
              checked={selectedIds.has(r.id)}
              onChange={() => toggleSelect(r.id)}
              aria-label={`Select ${empId(r.employee)}`}
            />
          ),
        }]
      : []),
    {
      key: 'employee',
      label: 'Employee',
      render: (r) => (
        <div className="leading-tight">
          <div className="font-medium">{r.employee.firstName} {r.employee.lastName}</div>
          <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>{empId(r.employee)}</div>
          <WaitingManagerNote row={waiting.get(r.id)} />
        </div>
      ),
    },
    {
      key: 'date',
      label: 'Date',
      render: (r) => {
        const d = new Date(r.date);
        return (
          <span className="tabular-nums">
            {d.toLocaleDateString(undefined, { day: '2-digit', month: 'short' })}
            <span className="ml-1.5 text-[11px]" style={{ color: 'var(--text-muted)' }}>{d.toLocaleDateString(undefined, { weekday: 'short' })}</span>
          </span>
        );
      },
    },
    {
      key: 'shiftMaster',
      label: 'Shift',
      render: (r) =>
        r.shiftMaster ? (
          <div className="leading-tight">
            <div className="text-xs font-medium">{r.shiftMaster.code}</div>
            <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>{r.shiftMaster.graceMinutes}m grace</div>
          </div>
        ) : (
          <span style={{ color: 'var(--text-muted)' }}>—</span>
        ),
    },
    { key: 'lateMinutes', label: 'Late', render: (r) => <MinutesChip minutes={r.lateAfterGraceMinutes ?? r.lateMinutes} tone="warning" /> },
    { key: 'earlyOutMinutes', label: 'Early Out', render: (r) => <MinutesChip minutes={r.earlyOutMinutes} tone="danger" /> },
    {
      key: 'earlyInCreditMinutes',
      label: 'Came Early',
      render: (r) =>
        (r.earlyInCreditMinutes ?? 0) > 0 ? (
          <div className="leading-tight" title="Punched in before the shift start — these minutes cover the early-out when approved">
            <StatusBadge tone="success"><span className="tabular-nums">−{formatMinutes(r.earlyInCreditMinutes ?? 0)}</span></StatusBadge>
            <div className="mt-0.5 text-[11px]" style={{ color: 'var(--text-muted)' }}>in {formatMinutes(r.earlyArrivalMinutes ?? 0)} early</div>
          </div>
        ) : (
          <span className="text-xs" style={{ color: 'var(--text-muted)' }}>—</span>
        ),
    },
    {
      key: '_total',
      label: status === 'pending' ? 'To Deduct' : 'Total',
      className: 'text-right',
      render: (r) => {
        // Pending: what approving will deduct. Decided rows keep the raw total; the Approved column has the figure used.
        const credit = status === 'pending' ? r.earlyInCreditMinutes ?? 0 : 0;
        const total = Math.max(0, (r.lateAfterGraceMinutes ?? r.lateMinutes) + r.earlyOutMinutes - credit);
        return total > 0 ? (
          <span className="font-semibold tabular-nums">{formatMinutes(total)}</span>
        ) : (
          <span className="font-semibold tabular-nums" style={{ color: 'var(--color-success)' }}>0m</span>
        );
      },
    },
    ...(status === 'approved'
      ? [{
          key: 'lomApprovedMinutes',
          label: 'Approved (after grace)',
          className: 'text-right',
          render: (r: LomRow) => <span className="font-semibold tabular-nums" style={{ color: 'var(--color-danger)' }}>−{formatMinutes(r.lomApprovedMinutes ?? 0)}</span>,
        }]
      : []),
  ];

  return (
    <SectionCard
      description={description}
      flush
      actions={
        status === 'pending' && records.length > 0 ? (
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex cursor-pointer items-center gap-1.5 text-xs" style={{ color: 'var(--text-muted)' }}>
              <Checkbox checked={allSelected} onChange={toggleSelectAll} />
              Select all
            </label>
            {selectedCount > 0 && (
              <>
                <StatusBadge tone="accent">{selectedCount} selected</StatusBadge>
                <Button variant="success" size="sm" onClick={() => setBulkApproveOpen(true)}>Approve selected</Button>
                <Button variant="danger" size="sm" onClick={() => setBulkRejectOpen(true)}>Reject selected</Button>
              </>
            )}
          </div>
        ) : undefined
      }
    >
      {!loading && records.length > 0 && <div className="flex flex-wrap items-center gap-2 px-4 py-3">{f.controls}</div>}
      <DataTable
        variant="card"
        columns={columns}
        data={f.filtered}
        loading={loading}
        emptyMessage={f.activeCount > 0 ? 'No LOM entries match the filters.' : `No ${status} LOM entries.`}
        renderRowActions={status === 'pending' ? (row) => (
          <ApprovalActions
            onApprove={async () => {
              const res = await fetch(`/api/workforce/attendance/lom/${row.id}/approve`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
              if (!res.ok) { const err = await res.json(); toast.error(err.error ?? 'Approve failed'); return; }
              refetch();
            }}
            onReject={() => setRejectId(row.id)}
          />
        ) : status === 'approved' ? (row) => (
          <RevokeButton
            status={row.lomApprovalStatus ?? ''}
            endpoint={`/api/workforce/attendance/lom/${row.id}/revoke`}
            what="LOM"
            effect="The day's approved LOM is withdrawn and will not be deducted in payroll."
            onDone={refetch}
          />
        ) : undefined}
      />

      <ConfirmDialog
        title={`Bulk Approve ${selectedCount} LOM Entries`}
        message={`Approve ${selectedCount} LOM entries? Approved minutes (late + early-out minus shift grace, less any time they came in early) will be deducted in payroll.`}
        confirmLabel="Approve All"
        tone="success"
        isOpen={bulkApproveOpen}
        onConfirm={handleBulkApprove}
        onClose={() => setBulkApproveOpen(false)}
      />

      <FormModal
        title="Reject LOM Entry"
        fields={rejectFields}
        initialValues={{}}
        isOpen={rejectId !== null}
        onClose={() => setRejectId(null)}
        onSubmit={async (values) => {
          const res = await fetch(`/api/workforce/attendance/lom/${rejectId}/reject`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ rejectionReason: values.rejectionReason }) });
          if (!res.ok) { const err = await res.json(); throw new Error(err.error ?? 'Reject failed'); }
          setRejectId(null);
          refetch();
        }}
        submitLabel="Reject"
      />

      <FormModal
        title={`Bulk Reject ${selectedCount} LOM Entries`}
        fields={rejectFields}
        initialValues={{}}
        isOpen={bulkRejectOpen}
        onClose={() => setBulkRejectOpen(false)}
        onSubmit={handleBulkReject}
        submitLabel="Reject All"
      />
    </SectionCard>
  );
}

const TAB_META: Record<LomStatus, { label: string; description: string }> = {
  pending: { label: 'Pending', description: 'LOM entries awaiting your review. Only approved minutes are deducted in payroll.' },
  approved: { label: 'Approved', description: 'LOM entries that have been approved and will be deducted in payroll.' },
  rejected: { label: 'Rejected', description: 'LOM entries that were rejected — no deduction will apply.' },
  revoked: { label: 'Revoked', description: 'LOM entries that were approved and then revoked by the Admin — no deduction will apply.' },
};

type LomTab = 'monthly' | LomStatus;

export default function LomApprovalPage() {
  const [tab, setTab] = usePersistedState<LomTab>('tab', 'monthly');
  // Approving a month changes the day lists: remount them so they reload.
  const [dayListsKey, setDayListsKey] = useState(0);
  const [rowsByStatus, setRowsByStatus] = useState<Record<LomStatus, LomRow[]>>({ pending: [], approved: [], rejected: [], revoked: [] });
  const onLoaded = useCallback((s: LomStatus, rows: LomRow[]) => {
    setRowsByStatus((prev) => (prev[s] === rows ? prev : { ...prev, [s]: rows }));
  }, []);

  const kpi = useMemo(() => {
    const pending = rowsByStatus.pending;
    const late = pending.reduce((a, r) => a + (r.lateAfterGraceMinutes ?? r.lateMinutes), 0);
    const early = pending.reduce((a, r) => a + r.earlyOutMinutes, 0);
    const approvedMin = rowsByStatus.approved.reduce((a, r) => a + (r.lomApprovedMinutes ?? 0), 0);
    return { pendingCount: pending.length, late, early, approvedMin, approvedCount: rowsByStatus.approved.length };
  }, [rowsByStatus]);

  return (
    <div className="space-y-4">
      <MasterGroupTabs groupLabel="Workforce" moduleLabel="Approval Center" />
      <PageHeader
        eyebrow="Time Office · Approvals"
        title="LOM Approval"
        description="Late arrival (after grace) and early checkout time is deducted from salary only after it is approved here."
      />

      <KPIGrid columns={4}>
        <KPICard label="Pending Entries" value={kpi.pendingCount} tone={kpi.pendingCount > 0 ? 'warning' : 'success'} />
        <KPICard label="Pending Late" value={formatMinutes(kpi.late)} tone="warning" />
        <KPICard label="Pending Early Out" value={formatMinutes(kpi.early)} tone="danger" />
        <KPICard label="Approved for Deduction" value={formatMinutes(kpi.approvedMin)} subtitle={`${kpi.approvedCount} entries`} tone="info" />
      </KPIGrid>

      <Tabs
        tabs={[
          { key: 'monthly' as LomTab, label: 'Monthly Total' },
          ...(['pending', 'approved', 'rejected', 'revoked'] as LomStatus[]).map((s) => ({ key: s as LomTab, label: `${TAB_META[s].label} days`, count: rowsByStatus[s].length })),
        ]}
        active={tab}
        onChange={setTab}
      />

      {tab === 'monthly' && <MonthlyLomSection onChanged={() => setDayListsKey((k) => k + 1)} />}

      {/* All three sections stay mounted so counts remain accurate; only the active one is visible. */}
      {(['pending', 'approved', 'rejected', 'revoked'] as LomStatus[]).map((s) => (
        <div key={`${s}-${dayListsKey}`} hidden={tab !== s}>
          <LomQueueSection status={s} description={TAB_META[s].description} onLoaded={onLoaded} />
        </div>
      ))}
    </div>
  );
}
