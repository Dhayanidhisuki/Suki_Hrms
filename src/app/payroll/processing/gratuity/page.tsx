/**
 * Gratuity Management — per-employee (not a whole-company batch like Bonus)
 * calculation triggered off an employee's own ExitInterview, then a
 * single-approver workflow (Calculated/Approved/Rejected/Hold) ending in a
 * direct settlement (Mark Paid) rather than an ad-hoc Payroll line — gratuity
 * is a terminal payment, not an ongoing payroll component.
 */

'use client';

import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { Alert, Button, DataTable, ConfirmDialog, OverlayModal, PageHeader, SearchableSelect, SectionCard, StatusBadge, StatusFilterTabs, useToast, type BadgeTone, type Column } from '@/components/ui';
import { useStatusTabs } from '@/hooks/useStatusTabs';
import { useTableFilters, formatMonthKey, monthKey, type FilterDef } from '@/hooks/useTableFilters';
import { useEmployeeDirectory } from '@/hooks/useEmployeeDirectory';
import { orgFilterDefs } from '@/components/payroll/orgFilterDefs';
import DateInput from '@/components/ui/DateInput';

interface GratuityRow {
  id: number;
  employeeId: number;
  employee: {
    oldEmployeeCode: string | null;
    firstName: string;
    lastName: string;
    jobInfos: { department: { name: string } | null; designation: { name: string } | null }[];
  };
  doj: string;
  separationDate: string;
  qualifyingServiceYears: string;
  eligibilityStatus: string;
  eligibilityReason: string | null;
  eligibleSalary: string | null;
  grossGratuity: string | null;
  payableGratuity: string | null;
  status: string;
  holdReason: string | null;
  rejectReason: string | null;
  remarks: string | null;
  paymentDate: string | null;
  paymentReference: string | null;
}

interface SeparationOption {
  id: number;
  employeeId: number;
  employee: { oldEmployeeCode: string | null; firstName: string; lastName: string };
  gratuityRecord: { id: number; status: string } | null;
}

const STATUS_TONES: Record<string, BadgeTone> = {
  NOT_ELIGIBLE: 'neutral',
  CALCULATED: 'warning',
  APPROVED: 'info',
  REJECTED: 'danger',
  HOLD: 'warning',
  PAID: 'success',
};

const GRATUITY_STATUSES = ['CALCULATED', 'APPROVED', 'HOLD', 'PAID', 'REJECTED', 'NOT_ELIGIBLE'];
const getGratuityStatus = (r: GratuityRow) => r.status;
const ELIGIBILITY_LABELS: Record<string, string> = { ELIGIBLE: 'Eligible', NOT_ELIGIBLE_SERVICE: 'Not eligible (service)' };
// Department / Designation come on the row; Employee Type is added from the directory.
const GRATUITY_ROW_FILTERS: FilterDef<GratuityRow>[] = [
  { key: 'department', label: 'Departments', get: (r) => r.employee.jobInfos[0]?.department?.name },
  { key: 'designation', label: 'Designations', get: (r) => r.employee.jobInfos[0]?.designation?.name },
];
const GRATUITY_EXTRA_FILTERS: FilterDef<GratuityRow>[] = [
  { key: 'eligibility', label: 'Eligibility', width: 'w-52', get: (r) => r.eligibilityStatus, format: (v) => ELIGIBILITY_LABELS[v] ?? v },
  { key: 'separationMonth', label: 'Separation Months', width: 'w-52', get: (r) => monthKey(r.separationDate), format: formatMonthKey, sort: 'desc' },
];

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

function MarkPaidModal({
  row,
  onClose,
  onSubmit,
}: {
  row: GratuityRow | null;
  onClose: () => void;
  onSubmit: (paymentDate: string, paymentReference: string) => Promise<void>;
}) {
  const toast = useToast();
  const [paymentDate, setPaymentDate] = useState('');
  const [paymentReference, setPaymentReference] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (row) {
      setPaymentDate(new Date().toISOString().slice(0, 10));
      setPaymentReference('');
    }
  }, [row]);

  return (
    <OverlayModal
      open={row !== null}
      title="Mark Paid"
      onClose={onClose}
      size="md"
      footer={
        <div className="flex w-full justify-end gap-2">
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant="primary"
            loading={submitting}
            onClick={async () => {
              if (!paymentDate || !paymentReference.trim()) {
                toast.warning('Both fields are required');
                return;
              }
              setSubmitting(true);
              try {
                await onSubmit(paymentDate, paymentReference.trim());
                onClose();
              } catch (err) {
                toast.error(err instanceof Error ? err.message : 'Failed');
              } finally {
                setSubmitting(false);
              }
            }}
          >
            Mark Paid
          </Button>
        </div>
      }
    >
      <div className="space-y-3 pb-4">
        <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
          Payable Gratuity: <span className="font-medium" style={{ color: 'var(--text-primary)' }}>₹{row?.payableGratuity}</span>
        </p>
        <div className="flex flex-col gap-1.5">
          <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>Payment Date <span className="text-red-500">*</span></label>
          <DateInput
            value={paymentDate}
            onChange={(e) => setPaymentDate(e.target.value)}
            className="rounded-lg border px-3 py-2 text-sm"
            style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)', borderColor: 'var(--border-main)' }}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>Payment Reference <span className="text-red-500">*</span></label>
          <input
            type="text"
            value={paymentReference}
            onChange={(e) => setPaymentReference(e.target.value)}
            placeholder="e.g. UTR / cheque number"
            className="rounded-lg border px-3 py-2 text-sm"
            style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)', borderColor: 'var(--border-main)' }}
          />
        </div>
      </div>
    </OverlayModal>
  );
}

export default function GratuityPage() {
  const toast = useToast();
  const [records, setRecords] = useState<GratuityRow[]>([]);
  const [separations, setSeparations] = useState<SeparationOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [calcEmployeeId, setCalcEmployeeId] = useState<number | ''>('');
  const [calculating, setCalculating] = useState(false);
  const [confirm, setConfirm] = useState<{ row: GratuityRow; action: 'approve' | 'release-hold' } | null>(null);
  const [reasonModal, setReasonModal] = useState<{ row: GratuityRow; action: 'reject' | 'hold' } | null>(null);
  const [payRow, setPayRow] = useState<GratuityRow | null>(null);

  // One fetch; the status pills filter locally (gratuity rows are one per separated employee).
  const tabs = useStatusTabs(records, getGratuityStatus, { statuses: GRATUITY_STATUSES });
  const dir = useEmployeeDirectory();
  const filterDefs = useMemo(
    () => [...GRATUITY_ROW_FILTERS, ...orgFilterDefs<GratuityRow>(dir, (r) => dir.byId.get(r.employeeId), ['employeeType']), ...GRATUITY_EXTRA_FILTERS],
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
      const [recRes, sepRes] = await Promise.all([
        fetch('/api/gratuity/records'),
        fetch('/api/employees/separations'),
      ]);
      const recJson = await recRes.json().catch(() => null);
      if (!recRes.ok) throw new Error(recJson?.error ?? 'Failed to fetch gratuity records');
      const sepJson = await sepRes.json().catch(() => null);
      if (!sepRes.ok) throw new Error(sepJson?.error ?? 'Failed to fetch separations');
      if (seq !== fetchSeqRef.current) return;
      setRecords(recJson.data);
      setSeparations(sepJson.data ?? []);
    } catch (err) {
      if (seq !== fetchSeqRef.current) return;
      const message = err instanceof Error ? err.message : 'Unknown error';
      setError(message);
      toast.error(message);
    } finally {
      if (seq === fetchSeqRef.current) setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const callAction = async (id: number, path: string, body?: Record<string, unknown>) => {
    const res = await fetch(`/api/gratuity/records/${id}/${path}`, {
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
    if (!calcEmployeeId) return;
    setCalculating(true);
    try {
      const res = await fetch('/api/gratuity/records', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ employeeId: calcEmployeeId }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? 'Calculate failed');
      setCalcEmployeeId('');
      await fetchData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setCalculating(false);
    }
  };

  const candidateEmployees = separations.filter((s) => !s.gratuityRecord);

  const columns: Column<GratuityRow>[] = [
    { key: 'employee', label: 'Employee', render: (r) => r.employee.oldEmployeeCode ? `${r.employee.oldEmployeeCode} — ${r.employee.firstName} ${r.employee.lastName}` : `${r.employee.firstName} ${r.employee.lastName}` },
    { key: 'department', label: 'Department', render: (r) => r.employee.jobInfos[0]?.department?.name ?? '—' },
    { key: 'doj', label: 'DOJ', render: (r) => new Date(r.doj).toLocaleDateString() },
    { key: 'separationDate', label: 'Separation Date', render: (r) => new Date(r.separationDate).toLocaleDateString() },
    { key: 'qualifyingServiceYears', label: 'Qualifying Service (Yrs)' },
    { key: 'eligibleSalary', label: 'Eligible Salary', render: (r) => r.eligibleSalary ?? '—' },
    { key: 'grossGratuity', label: 'Gross Gratuity', render: (r) => r.grossGratuity ?? '—' },
    { key: 'payableGratuity', label: 'Payable Gratuity', className: 'font-medium', render: (r) => r.payableGratuity ?? '—' },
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
    {
      key: 'actions',
      label: '',
      render: (r) => (
        <div className="flex items-center gap-1 justify-end">
          {(r.status === 'CALCULATED' || r.status === 'NOT_ELIGIBLE') && (
            <Button size="xs" variant="ghost" style={{ color: 'var(--primary)' }} onClick={() => callAction(r.id, 'recalculate').catch((e) => toast.error(e.message))}>
              Recalculate
            </Button>
          )}
          {r.status === 'CALCULATED' && (
            <>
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
            <Button size="xs" variant="success" onClick={() => setPayRow(r)}>
              Mark Paid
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
        title="Gratuity"
        description="Calculate gratuity for separated employees, approve, then mark the settlement paid."
      />

      <SectionCard title="Calculate Gratuity">
        <div className="flex flex-wrap items-end gap-3">
          <div className="flex min-w-64 flex-col gap-1.5">
            <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>Separated Employee</label>
            <SearchableSelect
              value={calcEmployeeId}
              options={candidateEmployees.map((s) => ({ label: s.employee.oldEmployeeCode ? `${s.employee.oldEmployeeCode} — ${s.employee.firstName} ${s.employee.lastName}` : `${s.employee.firstName} ${s.employee.lastName}`, value: s.employeeId }))}
              onChange={(v) => setCalcEmployeeId(v === '' ? '' : Number(v))}
              placeholder="Select a separated employee"
            />
          </div>
          <Button
            variant="primary"
            loading={calculating}
            disabled={!calcEmployeeId || calculating}
            onClick={calculate}
          >
            Calculate
          </Button>
        </div>
        {candidateEmployees.length === 0 && (
          <p className="mt-3 text-xs" style={{ color: 'var(--text-muted)' }}>No separated employees are waiting on a gratuity calculation.</p>
        )}
      </SectionCard>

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
            emptyMessage={tabs.value ? `No ${tabs.value.replace(/_/g, ' ')} gratuity records.` : 'No gratuity records yet.'}
          />
        </div>
      )}

      <ConfirmDialog
        isOpen={!!confirm}
        title={confirm?.action === 'approve' ? 'Approve Gratuity' : 'Release Hold'}
        message={
          confirm?.action === 'approve'
            ? 'This gratuity record will be marked approved and ready to mark paid.'
            : 'This gratuity record will return to Calculated status.'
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
        title={reasonModal?.action === 'reject' ? 'Reject Gratuity' : 'Hold Gratuity'}
        label={reasonModal?.action === 'reject' ? 'Reject Reason' : 'Hold Reason'}
        onClose={() => setReasonModal(null)}
        onSubmit={async (reason) => {
          if (!reasonModal) return;
          const key = reasonModal.action === 'reject' ? 'rejectReason' : 'holdReason';
          await callAction(reasonModal.row.id, reasonModal.action, { [key]: reason });
        }}
      />

      <MarkPaidModal
        row={payRow}
        onClose={() => setPayRow(null)}
        onSubmit={async (paymentDate, paymentReference) => {
          if (!payRow) return;
          await callAction(payRow.id, 'mark-paid', { paymentDate, paymentReference });
        }}
      />
    </div>
  );
}
