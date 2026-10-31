/**
 * Bonus Management — AC Year batch calculation against a configurable
 * BonusRate, single-approver workflow (Calculated/Approved/Rejected/Hold),
 * then "Apply to Payroll" pushes the approved amount into a target
 * PayrollRun as an ad-hoc earning line (src/lib/bonusApply.ts). No revision
 * cycles, no allocable-surplus variable bonus, no bulk upload in Phase 1.
 */

'use client';

import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { Alert, Button, Checkbox, DataTable, ConfirmDialog, OverlayModal, PageHeader, SearchableSelect, StatusBadge, StatusFilterTabs, useToast, type BadgeTone, type Column } from '@/components/ui';
import { useStatusTabs } from '@/hooks/useStatusTabs';
import { useTableFilters, type FilterDef } from '@/hooks/useTableFilters';
import { useEmployeeDirectory } from '@/hooks/useEmployeeDirectory';
import { orgFilterDefs } from '@/components/payroll/orgFilterDefs';
import { usePersistedState } from '@/hooks/usePersistedState';

interface BonusRow {
  id: number;
  employeeId: number;
  acYear: number;
  employee: {
    oldEmployeeCode: string | null;
    employeeCode?: string;
    firstName: string;
    lastName: string;
    jobInfos: { department: { name: string } | null; designation: { name: string } | null }[];
  };
  doj: string;
  yearsOfService: string;
  currentGross: string;
  currentBasic: string;
  bonusPercent: string | null;
  bonusAmount: string | null;
  bonusType: string | null;
  totalPaid: string | null;
  balanceDue: string | null;
  eligibilityStatus: string;
  eligibilityReason: string | null;
  calculationType: string;
  status: string;
  holdReason: string | null;
  rejectReason: string | null;
  remarks: string | null;
}
interface UnitOption {
  id: number;
  name: string;
}
interface RunOption {
  id: number;
  year: number;
  month: number;
  status: string;
}

const STATUS_TONES: Record<string, BadgeTone> = {
  PENDING: 'neutral',
  NOT_ELIGIBLE: 'neutral',
  CALCULATED: 'warning',
  APPROVED: 'info',
  REJECTED: 'danger',
  HOLD: 'warning',
  PROCESSED: 'success',
};

// Lifecycle order. PENDING is never written by the API, so it only gets a tab if a row ever carries it.
const BONUS_STATUSES = ['CALCULATED', 'APPROVED', 'HOLD', 'REJECTED', 'NOT_ELIGIBLE', 'PROCESSED'];
const getBonusStatus = (r: BonusRow) => r.status;
const ELIGIBILITY_LABELS: Record<string, string> = {
  ELIGIBLE: 'Eligible',
  NOT_ELIGIBLE_WAGE: 'Not eligible (wage ceiling)',
  NOT_ELIGIBLE_SERVICE: 'Not eligible (service)',
  MANUAL_REVIEW: 'Manual review',
};
// Department / Designation come on the row; Employee Type is added from the directory.
const BONUS_ROW_FILTERS: FilterDef<BonusRow>[] = [
  { key: 'department', label: 'Departments', get: (r) => r.employee.jobInfos[0]?.department?.name },
  { key: 'designation', label: 'Designations', get: (r) => r.employee.jobInfos[0]?.designation?.name },
];
const ELIGIBILITY_DEF: FilterDef<BonusRow> = { key: 'eligibility', label: 'Eligibility', width: 'w-56', get: (r) => r.eligibilityStatus, format: (v) => ELIGIBILITY_LABELS[v] ?? v };

const now = new Date();
const defaultAcYear = now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;

function ReasonModal({
  isOpen,
  title,
  label,
  onClose,
  onSubmit,
}: {
  isOpen: boolean;
  title: string;
  label: string;
  onClose: () => void;
  onSubmit: (reason: string) => Promise<void>;
}) {
  const toast = useToast();
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setReason('');
    }
  }, [isOpen]);

  return (
    <OverlayModal
      open={isOpen}
      title={title}
      onClose={onClose}
      size="md"
      footer={
        <div className="flex w-full justify-end gap-2">
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant="danger"
            loading={submitting}
            onClick={async () => {
              if (!reason.trim()) {
                toast.warning(`${label} is required`);
                return;
              }
              setSubmitting(true);
              try {
                await onSubmit(reason.trim());
                onClose();
              } catch (err) {
                toast.error(err instanceof Error ? err.message : 'Failed');
              } finally {
                setSubmitting(false);
              }
            }}
          >
            Confirm
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-1.5 pb-4">
        <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
          {label} <span className="text-red-500">*</span>
        </label>
        <textarea
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          rows={3}
          className="rounded-lg border px-3 py-2 text-sm"
          style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)', borderColor: 'var(--border-main)' }}
        />
      </div>
    </OverlayModal>
  );
}

function PercentModal({
  isOpen,
  title,
  count,
  onClose,
  onSubmit,
}: {
  isOpen: boolean;
  title: string;
  count: number;
  onClose: () => void;
  onSubmit: (percent: number) => Promise<void>;
}) {
  const toast = useToast();
  const [percent, setPercent] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setPercent('');
    }
  }, [isOpen]);

  return (
    <OverlayModal
      open={isOpen}
      title={title}
      subtitle={count > 1 ? `Applies to ${count} selected employees.` : undefined}
      onClose={onClose}
      size="md"
      footer={
        <div className="flex w-full justify-end gap-2">
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant="primary"
            loading={submitting}
            onClick={async () => {
              const value = Number(percent);
              if (!percent || Number.isNaN(value) || value < 8.33) {
                toast.warning('Enter a value of at least 8.33');
                return;
              }
              setSubmitting(true);
              try {
                await onSubmit(value);
                onClose();
              } catch (err) {
                toast.error(err instanceof Error ? err.message : 'Failed');
              } finally {
                setSubmitting(false);
              }
            }}
          >
            Apply
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-1.5 pb-4">
        <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
          Bonus % <span className="text-red-500">*</span>
        </label>
        <input
          type="number"
          step="0.01"
          min={8.33}
          value={percent}
          onChange={(e) => setPercent(e.target.value)}
          className="rounded-lg border px-3 py-2 text-sm"
          style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)', borderColor: 'var(--border-main)' }}
        />
        <span className="text-xs" style={{ color: 'var(--text-muted)' }}>Cannot be below the statutory minimum, 8.33%.</span>
      </div>
    </OverlayModal>
  );
}

function ApplyModal({
  row,
  onClose,
  onApply,
}: {
  row: BonusRow | null;
  onClose: () => void;
  onApply: (payrollRunId: number) => Promise<void>;
}) {
  const toast = useToast();
  const [runs, setRuns] = useState<RunOption[]>([]);
  const [runId, setRunId] = useState<number | ''>('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!row) return;
    setRunId('');
    fetch('/api/payroll/runs')
      .then((r) => r.json())
      .then((json: { data: RunOption[] }) => setRuns((json.data ?? []).filter((r) => r.status === 'DRAFT' || r.status === 'CALCULATED')));
  }, [row]);

  return (
    <OverlayModal
      open={row !== null}
      title="Apply to Payroll"
      onClose={onClose}
      size="md"
      footer={
        <div className="flex w-full justify-end gap-2">
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant="primary"
            loading={submitting}
            disabled={!runId}
            onClick={async () => {
              if (!runId) return;
              setSubmitting(true);
              try {
                await onApply(runId);
                onClose();
              } catch (err) {
                toast.error(err instanceof Error ? err.message : 'Failed');
              } finally {
                setSubmitting(false);
              }
            }}
          >
            Apply
          </Button>
        </div>
      }
    >
      <div className="pb-4">
        {runs.length === 0 ? (
          <p className="text-sm" style={{ color: 'var(--text-muted)' }}>No editable payroll run exists yet — create one on Salary Processing first.</p>
        ) : (
          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
              Target Payroll Run <span className="text-red-500">*</span>
            </label>
            <SearchableSelect
              value={runId}
              options={runs.map((r) => ({ value: r.id, label: `${r.year}-${String(r.month).padStart(2, '0')} (${r.status})` }))}
              onChange={(v) => setRunId(v === '' ? '' : Number(v))}
              placeholder="— Select —"
            />
          </div>
        )}
      </div>
    </OverlayModal>
  );
}

export default function BonusPage() {
  const toast = useToast();
  const [acYear, setAcYear] = useState(defaultAcYear);
  const [search, setSearch] = usePersistedState('search', '');
  const [records, setRecords] = useState<BonusRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [calculating, setCalculating] = useState(false);
  const [confirm, setConfirm] = useState<{ row: BonusRow; action: 'approve' | 'release-hold' } | null>(null);
  const [reasonModal, setReasonModal] = useState<{ row: BonusRow; action: 'reject' | 'hold' } | null>(null);
  const [applyRow, setApplyRow] = useState<BonusRow | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [percentTargetIds, setPercentTargetIds] = useState<number[] | null>(null);

  // One fetch per AC year; the status pills filter locally (a year's bonus rows are one per employee).
  const searched = useMemo(() => {
    if (!search) return records;
    const q = search.toLowerCase();
    return records.filter((r) => `${r.employee.oldEmployeeCode ?? ''} ${r.employee.employeeCode ?? ''}`.toLowerCase().includes(q) || `${r.employee.firstName} ${r.employee.lastName}`.toLowerCase().includes(q));
  }, [records, search]);
  const tabs = useStatusTabs(searched, getBonusStatus, { statuses: BONUS_STATUSES });
  const dir = useEmployeeDirectory();
  const filterDefs = useMemo(
    () => [...BONUS_ROW_FILTERS, ...orgFilterDefs<BonusRow>(dir, (r) => dir.byId.get(r.employeeId), ['employeeType']), ELIGIBILITY_DEF],
    [dir],
  );
  const f = useTableFilters(tabs.filtered, filterDefs);

  // Discards a stale response rather than letting it clobber a later one —
  // React dev-mode's StrictMode double-invoke otherwise fires two real
  // requests on mount. Same fetchSeqRef pattern as Daily Attendance.
  const fetchSeqRef = useRef(0);

  const fetchData = useCallback(async () => {
    const seq = ++fetchSeqRef.current;
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ acYear: String(acYear) });
      const res = await fetch(`/api/bonus/records?${params}`);
      const json = await res.json().catch(() => null);
      if (!res.ok) throw new Error(json?.error ?? 'Failed to fetch');
      if (seq !== fetchSeqRef.current) return;
      setRecords(json.data);
    } catch (err) {
      if (seq !== fetchSeqRef.current) return;
      const message = err instanceof Error ? err.message : 'Unknown error';
      setError(message);
      toast.error(message);
    } finally {
      if (seq === fetchSeqRef.current) setLoading(false);
    }
  }, [acYear, toast]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const callAction = async (id: number, path: string, body?: Record<string, unknown>) => {
    const res = await fetch(`/api/bonus/records/${id}/${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error ?? 'Action failed');
    }
    await fetchData();
  };

  const calculate = async () => {
    setCalculating(true);
    try {
      const res = await fetch('/api/bonus/records', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ acYear }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? 'Calculate failed');
      toast.success(json.message ?? 'Done');
      await fetchData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setCalculating(false);
    }
  };

  const editPercent = async (ids: number[], bonusPercent: number) => {
    const results = await Promise.all(
      ids.map((id) =>
        fetch(`/api/bonus/records/${id}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ bonusPercent }),
        })
      )
    );
    const failed = results.filter((r) => !r.ok);
    if (failed.length > 0) {
      const err = await failed[0].json();
      throw new Error(failed.length === ids.length ? (err.error ?? 'Failed') : `${failed.length} of ${ids.length} failed: ${err.error ?? 'Failed'}`);
    }
    setSelectedIds(new Set());
    await fetchData();
  };

  const selectableIds = f.filtered.filter((r) => r.status === 'CALCULATED').map((r) => r.id);
  const allSelectableChecked = selectableIds.length > 0 && selectableIds.every((id) => selectedIds.has(id));
  // Bulk Set Bonus % acts only on selected rows still visible after search / tab / dropdown filters.
  const visibleSelectedIds = selectableIds.filter((id) => selectedIds.has(id));

  const columns: Column<BonusRow>[] = [
    {
      key: 'select',
      label: '',
      render: (r) =>
        r.status === 'CALCULATED' ? (
          <Checkbox
            checked={selectedIds.has(r.id)}
            onChange={(c) =>
              setSelectedIds((prev) => {
                const next = new Set(prev);
                if (c) next.add(r.id);
                else next.delete(r.id);
                return next;
              })
            }
          />
        ) : null,
    },
    { key: 'employee', label: 'Employee', render: (r) => r.employee.oldEmployeeCode ? `${r.employee.oldEmployeeCode} — ${r.employee.firstName} ${r.employee.lastName}` : `${r.employee.firstName} ${r.employee.lastName}` },
    { key: 'doj', label: 'DOJ', render: (r) => new Date(r.doj).toLocaleDateString() },
    { key: 'department', label: 'Department', render: (r) => r.employee.jobInfos[0]?.department?.name ?? '—' },
    { key: 'designation', label: 'Designation', render: (r) => r.employee.jobInfos[0]?.designation?.name ?? '—' },
    { key: 'yearsOfService', label: 'Yrs of Service' },
    { key: 'currentGross', label: 'Current Gross' },
    { key: 'currentBasic', label: 'Basic' },
    { key: 'calculationType', label: 'Type', render: (r) => (r.calculationType === 'ACTUAL_NET_PAY' ? 'Actual Net Pay' : 'Basic Projection') },
    { key: 'bonusPercent', label: 'Bonus %', render: (r) => r.bonusPercent ?? '—' },
    { key: 'bonusAmount', label: 'Bonus Amount', className: 'font-medium', render: (r) => r.bonusAmount ?? '—' },
    { key: 'bonusType', label: 'Type', render: (r) => r.bonusType ?? 'ANNUAL' },
    { key: 'totalPaid', label: 'Paid', render: (r) => r.totalPaid ?? '0' },
    { key: 'balanceDue', label: 'Balance', render: (r) => r.balanceDue ?? '0' },
    {
      key: 'status',
      label: 'Status',
      render: (r) => (
        <StatusBadge
          tone={STATUS_TONES[r.status] ?? 'neutral'}
          title={
            r.eligibilityReason ?? (r.status === 'HOLD' ? (r.holdReason ?? undefined) : r.status === 'REJECTED' ? (r.rejectReason ?? undefined) : undefined)
          }
        >
          {r.status}
        </StatusBadge>
      ),
    },
    { key: 'remarks', label: 'Remark', render: (r) => r.remarks ?? '—' },
    {
      key: 'actions',
      label: '',
      render: (r) => (
        <div className="flex items-center gap-1 justify-end">
          {r.status === 'CALCULATED' && (
            <>
              <Button size="xs" variant="ghost" style={{ color: 'var(--primary)' }} onClick={() => setPercentTargetIds([r.id])}>
                Edit %
              </Button>
              <Button size="xs" variant="ghost" style={{ color: 'var(--color-success)' }} onClick={() => setConfirm({ row: r, action: 'approve' })}>
                Approve
              </Button>
              <Button size="xs" variant="ghost" style={{ color: 'var(--color-danger)' }} onClick={() => setReasonModal({ row: r, action: 'reject' })}>
                Reject
              </Button>
              <Button size="xs" variant="ghost" style={{ color: 'var(--color-warning)' }} onClick={() => setReasonModal({ row: r, action: 'hold' })}>
                Hold
              </Button>
            </>
          )}
          {r.status === 'HOLD' && (
            <Button size="xs" variant="ghost" style={{ color: 'var(--primary)' }} onClick={() => setConfirm({ row: r, action: 'release-hold' })}>
              Release Hold
            </Button>
          )}
          {r.status === 'APPROVED' && (
            <Button size="xs" variant="success" onClick={() => setApplyRow(r)}>
              Apply to Payroll
            </Button>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Payroll"
        title="Bonus"
        description="Batch-calculate bonus for an AC year, approve records, then apply them to a payroll run."
        actions={
          <>
            <input
              type="number" step="any"
              value={acYear}
              onChange={(e) => setAcYear(Number(e.target.value))}
              className="w-24 rounded-lg border px-3 py-2 text-sm"
              style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)', borderColor: 'var(--border-main)' }}
            />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search employee..."
              className="rounded-lg border px-3 py-2 text-sm"
              style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)', borderColor: 'var(--border-main)' }}
            />
            <Button variant="primary" loading={calculating} onClick={calculate}>
              Calculate
            </Button>
          </>
        }
      />

      {selectableIds.length > 0 && (
        <div className="flex flex-wrap items-center gap-3 rounded-lg border px-3 py-2" style={{ borderColor: 'var(--primary)', backgroundColor: 'var(--primary-light)' }}>
          <Checkbox
            checked={allSelectableChecked}
            onChange={(c) => setSelectedIds(c ? new Set(selectableIds) : new Set())}
            label="Select all calculated"
          />
          <Button
            variant="primary"
            size="sm"
            disabled={visibleSelectedIds.length === 0}
            onClick={() => setPercentTargetIds(visibleSelectedIds)}
          >
            Set Bonus % ({visibleSelectedIds.length} selected)
          </Button>
        </div>
      )}

      {error ? (
        <Alert tone="danger">{error}</Alert>
      ) : (
        <div>
          <StatusFilterTabs tabs={tabs} />
          <DataTable
            variant="card"
            columns={columns}
            data={f.filtered}
            filters={f.controls}
            loading={loading}
            emptyMessage={tabs.value ? `No ${tabs.value.replace(/_/g, ' ')} bonus records.` : 'No bonus records — click Calculate.'}
          />
        </div>
      )}

      <ConfirmDialog
        isOpen={!!confirm}
        title={confirm?.action === 'approve' ? 'Approve Bonus' : 'Release Hold'}
        message={
          confirm?.action === 'approve'
            ? 'This bonus record will be marked approved and ready to apply to payroll.'
            : 'This bonus record will return to Calculated status.'
        }
        confirmLabel={confirm?.action === 'approve' ? 'Approve' : 'Release'}
        onClose={() => setConfirm(null)}
        onConfirm={() => {
          if (!confirm) return;
          callAction(confirm.row.id, confirm.action).catch((e) => toast.error(e.message));
          setConfirm(null);
        }}
      />

      <ReasonModal
        isOpen={!!reasonModal}
        title={reasonModal?.action === 'reject' ? 'Reject Bonus' : 'Hold Bonus'}
        label={reasonModal?.action === 'reject' ? 'Reject Reason' : 'Hold Reason'}
        onClose={() => setReasonModal(null)}
        onSubmit={async (reason) => {
          if (!reasonModal) return;
          const key = reasonModal.action === 'reject' ? 'rejectReason' : 'holdReason';
          await callAction(reasonModal.row.id, reasonModal.action, { [key]: reason });
        }}
      />

      <PercentModal
        isOpen={!!percentTargetIds}
        title={percentTargetIds && percentTargetIds.length > 1 ? 'Set Bonus %' : 'Edit Bonus %'}
        count={percentTargetIds?.length ?? 0}
        onClose={() => setPercentTargetIds(null)}
        onSubmit={async (percent) => {
          if (!percentTargetIds) return;
          await editPercent(percentTargetIds, percent);
        }}
      />

      <ApplyModal
        row={applyRow}
        onClose={() => setApplyRow(null)}
        onApply={async (payrollRunId) => {
          if (!applyRow) return;
          await callAction(applyRow.id, 'apply', { payrollRunId });
        }}
      />
    </div>
  );
}
