/**
 * Employee Self Service — Leave Encashment. Self-service: employeeId is
 * resolved from the session by /api/workforce/my-leave-encashment.
 *
 * Amounts shown are ESTIMATES computed from the company's encashment config
 * and the employee's last payroll line. Payroll settles the final figure at
 * payout, so the page never presents the estimate as what will be paid.
 */

'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import { useStatusTabs } from '@/hooks/useStatusTabs';
import { useTableFilters, monthKey, formatMonthKey, type FilterDef } from '@/hooks/useTableFilters';
import { Alert, Button, DataTable, KPICard, KPIGrid, OverlayModal, PageHeader, SearchableSelect, StatusBadge, StatusFilterTabs, useToast, type BadgeTone, type Column } from '@/components/ui';

interface EncashRow {
  id: number;
  leaveMasterId: number;
  leaveYear: string;
  daysRequested: number;
  daysApproved: number | null;
  estimatedAmount: number | null;
  finalAmount: number | null;
  status: string;
  remark: string | null;
  requestedAt: string;
}

interface Bucket {
  leaveMasterId: number;
  code: string;
  name: string;
  available: number;
}

interface Eligibility {
  configured: boolean;
  encashable: Bucket[];
  totalAvailableDays: number;
  maxEncashableDays: number | null;
  perDaySalary: number;
  calculationBasis: string | null;
}

const STATUS_TONE: Record<string, BadgeTone> = {
  SUBMITTED: 'warning',
  APPROVED: 'info',
  QUEUED_FOR_PAYROLL: 'info',
  PAID: 'success',
  REJECTED: 'danger',
  CANCELLED: 'neutral',
  LAPSED_ON_EXIT: 'neutral',
  DRAFT: 'neutral',
};
const STATUS_LABEL: Record<string, string> = {
  SUBMITTED: 'Submitted',
  APPROVED: 'Approved',
  QUEUED_FOR_PAYROLL: 'Queued for Payroll',
  PAID: 'Paid',
  REJECTED: 'Rejected',
  CANCELLED: 'Cancelled',
  LAPSED_ON_EXIT: 'Lapsed on Exit',
  DRAFT: 'Draft',
};

// Request lifecycle; DRAFT is never shown to the employee, so it gets no tab.
const ENCASH_STATUSES = ['SUBMITTED', 'APPROVED', 'QUEUED_FOR_PAYROLL', 'PAID', 'REJECTED', 'CANCELLED', 'LAPSED_ON_EXIT'];
const ENCASH_PILL_TONES = { queued_for_payroll: 'default', cancelled: 'neutral', lapsed_on_exit: 'neutral' } as const;
const getEncashStatus = (r: { status: string }) => r.status;

const money = (v: number | null) =>
  v === null ? '—' : v.toLocaleString('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });

export default function EssLeaveEncashmentPage() {
  const [records, setRecords] = useState<EncashRow[]>([]);
  const [eligibility, setEligibility] = useState<Eligibility | null>(null);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const toast = useToast();
  const tabs = useStatusTabs(records, getEncashStatus, { statuses: ENCASH_STATUSES, labels: STATUS_LABEL, tones: ENCASH_PILL_TONES, includeUnknown: false });

  // Leave-type names come from the encashable buckets (the rows only carry the id).
  const filterDefs = useMemo<FilterDef<EncashRow>[]>(() => {
    const nameById = new Map((eligibility?.encashable ?? []).map((b) => [String(b.leaveMasterId), b.name]));
    return [
      { key: 'month', label: 'Months', get: (r) => monthKey(r.requestedAt), format: formatMonthKey, sort: 'desc' },
      { key: 'leaveType', label: 'Leave Types', get: (r) => r.leaveMasterId, format: (v) => nameById.get(v) ?? `Leave #${v}` },
    ];
  }, [eligibility]);
  const f = useTableFilters(tabs.filtered, filterDefs);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/workforce/my-leave-encashment');
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? 'Failed to fetch');
      const json: { data: EncashRow[]; eligibility: Eligibility } = await res.json();
      setRecords(json.data ?? []);
      setEligibility(json.eligibility);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void fetchData();
  }, [fetchData]);

  const handleSubmit = async (form: { leaveMasterId: string; daysRequested: string; remark: string }) => {
    const res = await fetch('/api/workforce/my-leave-encashment', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        leaveMasterId: Number(form.leaveMasterId),
        daysRequested: Number(form.daysRequested),
        remark: form.remark || undefined,
      }),
    });
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? 'Save failed');
    await fetchData();
    toast.success('Leave encashment request submitted successfully.');
  };

  const columns: Column<EncashRow>[] = [
    { key: 'leaveYear', label: 'Leave Year' },
    { key: 'daysRequested', label: 'Days', render: (r) => r.daysRequested.toFixed(1) },
    { key: 'daysApproved', label: 'Approved', render: (r) => (r.daysApproved === null ? '—' : r.daysApproved.toFixed(1)) },
    { key: 'estimatedAmount', label: 'Estimated', render: (r) => money(r.estimatedAmount) },
    { key: 'finalAmount', label: 'Paid', render: (r) => money(r.finalAmount) },
    {
      key: 'status',
      label: 'Status',
      render: (r) => (
        <StatusBadge tone={STATUS_TONE[r.status] ?? 'neutral'} dot>
          {STATUS_LABEL[r.status] ?? r.status}
        </StatusBadge>
      ),
    },
  ];

  const canApply = eligibility?.configured && eligibility.encashable.some((b) => b.available > 0);

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Self Service"
        title="Leave Encashment"
        description="Convert unused leave into payment. HR reviews each request and payroll settles the final amount."
        actions={
          <Button variant="primary" onClick={() => setModalOpen(true)} disabled={!canApply}>
            + Request Encashment
          </Button>
        }
      />

      {!loading && eligibility && !eligibility.configured && (
        <Alert tone="info">
          Leave encashment is not configured for your company yet — contact HR.
        </Alert>
      )}

      {!loading && eligibility?.configured && (
        <KPIGrid columns={4}>
          <KPICard label="Encashable Days" value={eligibility.totalAvailableDays.toFixed(1)} tone="accent" />
          <KPICard label="Annual Limit" value={eligibility.maxEncashableDays ?? '—'} tone="info" />
          <KPICard label="Per Day (est.)" value={money(eligibility.perDaySalary)} tone="success" />
          <KPICard label="Basis" value={eligibility.calculationBasis ?? '—'} tone="info" />
        </KPIGrid>
      )}

      <div>
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <StatusFilterTabs tabs={tabs} className="" />
          {f.controls}
        </div>
        <DataTable
          variant="card"
          columns={columns}
          data={f.filtered}
          loading={loading}
          emptyMessage={tabs.value ? `No ${(STATUS_LABEL[tabs.value.toUpperCase()] ?? tabs.value).toLowerCase()} encashment requests.` : 'No encashment requests yet.'}
        />
      </div>

      {eligibility && (
        <EncashModal
          isOpen={modalOpen}
          onClose={() => setModalOpen(false)}
          onSubmit={handleSubmit}
          eligibility={eligibility}
        />
      )}
    </div>
  );
}

const EMPTY_FORM = { leaveMasterId: '', daysRequested: '', remark: '' };

function EncashModal({
  isOpen,
  onClose,
  onSubmit,
  eligibility,
}: {
  isOpen: boolean;
  onClose: () => void;
  onSubmit: (form: typeof EMPTY_FORM) => Promise<void>;
  eligibility: Eligibility;
}) {
  const [form, setForm] = useState(EMPTY_FORM);
  const [submitting, setSubmitting] = useState(false);
  const toast = useToast();

  useEffect(() => {
    if (isOpen) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setForm(EMPTY_FORM);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const selected = eligibility.encashable.find((b) => String(b.leaveMasterId) === form.leaveMasterId);
  const days = Number(form.daysRequested);
  const estimate = Number.isFinite(days) && days > 0 ? days * eligibility.perDaySalary : 0;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.leaveMasterId || !form.daysRequested) {
      toast.error('Choose a leave type and the number of days.');
      return;
    }
    if (!(days > 0)) {
      toast.error('Days must be greater than zero.');
      return;
    }
    if (selected && days > selected.available) {
      toast.error(`You have only ${selected.available} day(s) of ${selected.name} available.`);
      return;
    }
    setSubmitting(true);
    try {
      await onSubmit(form);
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Submission failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <OverlayModal open={isOpen} onClose={onClose} title="Request Leave Encashment" size="md">
      <form onSubmit={handleSubmit} className="space-y-4 pb-2">
        <div className="flex flex-col gap-1.5">
          <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
            Leave Type <span style={{ color: 'var(--color-danger)' }}>*</span>
          </label>
          <SearchableSelect
            value={form.leaveMasterId}
            options={eligibility.encashable.map((b) => ({
              value: b.leaveMasterId,
              label: `${b.name} — ${b.available.toFixed(1)} day(s) available`,
            }))}
            onChange={(v) => setForm({ ...form, leaveMasterId: String(v) })}
            placeholder="Select…"
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
            Days to Encash <span style={{ color: 'var(--color-danger)' }}>*</span>
          </label>
          <input
            type="number"
            min="0.5"
            step="0.5"
            max={selected?.available ?? undefined}
            value={form.daysRequested}
            onChange={(e) => setForm({ ...form, daysRequested: e.target.value })}
            required
            className="form-control"
          />
          {estimate > 0 && (
            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
              Estimated <strong>{money(estimate)}</strong> at {money(eligibility.perDaySalary)}/day.
              Payroll settles the final amount — this is an estimate only.
            </p>
          )}
        </div>

        <div className="flex flex-col gap-1.5">
          <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>Remark</label>
          <textarea
            value={form.remark}
            onChange={(e) => setForm({ ...form, remark: e.target.value })}
            rows={3}
            className="form-control"
          />
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" loading={submitting}>
            Submit Request
          </Button>
        </div>
      </form>
    </OverlayModal>
  );
}
