/**
 * Employee Self Service — OT Requests. Self-service: always the logged-in
 * user's own employee record, resolved server-side. Two-stage approval
 * (Reporting Manager → HR), same engine as Mis-Punch/Permission.
 *
 * Distinct from /ess/ot-slip (read-only history of already-decided OT,
 * whichever origin) — this is where an employee actually asks to be
 * credited overtime for a date, rather than only ever having it computed
 * automatically from biometric punches.
 */

'use client';

import { Suspense, useState, useEffect, useCallback } from 'react';
import { useSearchParams } from 'next/navigation';
import OtConversionPanel from '@/components/ess/OtConversionPanel';
import { useStatusTabs } from '@/hooks/useStatusTabs';
import { useTableFilters, monthKey, formatMonthKey, type FilterDef } from '@/hooks/useTableFilters';
import { DataTable, FormModal, Button, PageBreadcrumb, StatusFilterTabs, useToast, type Column, type FieldDef } from '@/components/ui';

interface OTRequestRow {
  id: number;
  date: string;
  requestedMinutes: number;
  reason: string;
  status: string;
  managerRejectionReason: string | null;
  hrRejectionReason: string | null;
}

const STATUS_TONE: Record<string, { bg: string; fg: string }> = {
  pending_manager: { bg: '#fef9c3', fg: '#854d0e' },
  pending_hr: { bg: '#dbeafe', fg: '#1e40af' },
  approved: { bg: '#dcfce7', fg: '#166534' },
  rejected: { bg: '#fee2e2', fg: '#991b1b' },
};
const STATUS_LABEL: Record<string, string> = {
  pending_manager: 'Pending Manager',
  pending_hr: 'Pending HR',
  approved: 'Approved',
  rejected: 'Rejected',
};

const OT_STATUSES = ['pending_manager', 'pending_hr', 'approved', 'rejected'];
const OT_FILTER_DEFS: FilterDef<OTRequestRow>[] = [
  { key: 'month', label: 'Months', get: (r) => monthKey(r.date), format: formatMonthKey, sort: 'desc' },
];
const getOtStatus = (r: { status: string }) => r.status;

const hrs = (minutes: number) => `${(minutes / 60).toFixed(2).replace(/\.00$/, '')}h`;

function OTRequestsInner() {
  const searchParams = useSearchParams();
  const openId = Number(searchParams.get('open')) || undefined;
  const [records, setRecords] = useState<OTRequestRow[]>([]);
  const [overtimeAllowed, setOvertimeAllowed] = useState(true);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const toast = useToast();
  const tabs = useStatusTabs(records, getOtStatus, { statuses: OT_STATUSES, labels: STATUS_LABEL });
  const f = useTableFilters(tabs.filtered, OT_FILTER_DEFS);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/workforce/ot-request?scope=mine');
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? 'Failed to fetch');
      const json: { data: OTRequestRow[]; overtimeAllowed: boolean } = await res.json();
      setRecords(json.data ?? []);
      setOvertimeAllowed(json.overtimeAllowed ?? false);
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

  const fields: FieldDef[] = [
    { name: 'date', label: 'Date', type: 'date', required: true, helpText: 'The date you worked the overtime.' },
    { name: 'hours', label: 'Hours', type: 'number', required: true, min: 0.25, step: '0.25', helpText: 'How many hours of OT you are claiming for that date.' },
    { name: 'reason', label: 'Reason', type: 'textarea', required: true },
  ];

  const handleSubmit = async (values: Record<string, string | number | boolean>) => {
    const res = await fetch('/api/workforce/ot-request', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        date: values.date,
        requestedMinutes: Math.round(Number(values.hours) * 60),
        reason: values.reason,
      }),
    });
    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error ?? 'Save failed');
    }
    fetchData();
    toast.success('OT request submitted.');
  };

  const columns: Column<OTRequestRow>[] = [
    { key: 'date', label: 'Date', render: (r) => new Date(r.date).toLocaleDateString('en-IN', { timeZone: 'UTC' }) },
    { key: 'requestedMinutes', label: 'Requested', render: (r) => hrs(r.requestedMinutes) },
    { key: 'reason', label: 'Reason' },
    {
      key: 'status',
      label: 'Status',
      render: (r) => {
        const tone = STATUS_TONE[r.status] ?? { bg: '#f3f4f6', fg: '#4b5563' };
        return (
          <span className="rounded-full px-2 py-0.5 text-xs font-medium" style={{ backgroundColor: tone.bg, color: tone.fg }}>
            {STATUS_LABEL[r.status] ?? r.status}
          </span>
        );
      },
    },
    {
      key: 'rejectionReason',
      label: 'Rejection Reason',
      render: (r) => r.managerRejectionReason ?? r.hrRejectionReason ?? '—',
    },
  ];

  return (
    <div className="space-y-5">
      <div>
        <PageBreadcrumb items={[{ label: 'Dashboard', href: '/ess/dashboard' }, { label: 'OT Requests' }]} />
        <h1 className="mt-1 text-2xl font-bold tracking-tight" style={{ color: 'var(--text-primary)' }}>OT Requests</h1>
        <p className="mt-0.5 text-sm" style={{ color: 'var(--text-muted)' }}>
          Worked overtime that your punches don&apos;t already show? Claim it here — your Reporting Manager reviews it first, then HR gives final approval.
        </p>
      </div>

      {!loading && !overtimeAllowed && (
        <div
          className="rounded-xl border px-4 py-3 text-sm"
          style={{ borderColor: '#fde68a', backgroundColor: '#fffbeb', color: '#854d0e' }}
        >
          Your job profile is not marked eligible for overtime, so an OT request from you cannot be approved. Contact HR if you believe this is incorrect.
        </div>
      )}

      <div className="card p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-bold" style={{ color: 'var(--text-primary)' }}>My Requests</h2>
          <Button variant="primary" onClick={() => setModalOpen(true)} disabled={!loading && !overtimeAllowed}>Submit Request</Button>
        </div>

        <div className="mb-3 flex flex-wrap items-center gap-2">
          <StatusFilterTabs tabs={tabs} className="" />
          {f.controls}
        </div>
        <DataTable
          variant="card"
          columns={columns}
          data={f.filtered}
          loading={loading}
          emptyMessage={tabs.value ? `No ${(STATUS_LABEL[tabs.value] ?? tabs.value).toLowerCase()} OT requests.` : 'No OT requests yet.'}
          highlightKey={openId}
        />
      </div>

      <OtConversionPanel />

      <FormModal
        title="Request OT"
        fields={fields}
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        onSubmit={handleSubmit}
        submitLabel="Submit Request"
      />
    </div>
  );
}

export default function OTRequestsPage() {
  // useSearchParams needs a Suspense boundary for static prerendering.
  return (
    <Suspense fallback={null}>
      <OTRequestsInner />
    </Suspense>
  );
}
