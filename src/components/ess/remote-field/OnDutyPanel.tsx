/**
 * Employee Self Service — On-Duty (OD) Applications. Self-service like
 * Permission Requests: always the logged-in user's own employee record,
 * resolved server-side. Two-stage approval (Reporting Manager → HR).
 */

'use client';

import { useState, useEffect, useCallback } from 'react';
import { useSearchParams } from 'next/navigation';
import { useStatusTabs } from '@/hooks/useStatusTabs';
import { useTableFilters, monthKey, formatMonthKey, type FilterDef } from '@/hooks/useTableFilters';
import { Button, DataTable, FormModal, StatusBadge, StatusFilterTabs, useToast, type BadgeTone, type Column, type FieldDef } from '@/components/ui';
import { LiveOdCard } from './LiveOdCard';
import { liveOdState, liveOdTimeStyle, odHm } from '@/lib/liveOdDisplay';

interface OnDutyRow {
  id: number;
  fromDate: string;
  toDate: string;
  location: string;
  purpose: string;
  customerProject: string | null;
  remarks: string | null;
  status: string;
  managerRejectionReason: string | null;
  rejectionReason: string | null;
  durationType: string | null;
  latitude: number | null;
  longitude: number | null;
  /** Masters > Sites entry; null = Others (any location on the OD days). */
  site?: { id: number; code: string; name: string } | null;
  /** Live OD (durationType 'live'): IST wall-clock OD out / OD in. */
  odOutAt?: string | null;
  odInAt?: string | null;
}

/** Site picker value for "not in the list" — no site, any location on the OD days. */
const OTHERS = 'others';

const DURATION_LABEL: Record<string, string> = {
  full_day: 'Full Day',
  half_day: 'Half Day',
  '3_hours': '3 Hours',
  '4_hours': '4 Hours',
  live: 'Live OD',
};

// Best-effort, one-shot — captured at the moment of submit as a location
// reference for the request, not a check-in/check-out pair. Never blocks
// submission: browsers routinely deny/timeout this (no permission, no GPS
// fix indoors), and On-Duty requests need to go through regardless.
function captureLocation(): Promise<{ latitude: number; longitude: number } | null> {
  return new Promise((resolve) => {
    if (!('geolocation' in navigator)) {
      resolve(null);
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve({ latitude: pos.coords.latitude, longitude: pos.coords.longitude }),
      () => resolve(null),
      { timeout: 8000, maximumAge: 60000 }
    );
  });
}

const STATUS_TONE: Record<string, BadgeTone> = {
  pending_manager: 'warning',
  pending_hr: 'info',
  approved: 'success',
  rejected: 'danger',
  revoked: 'danger',
};

const STATUS_LABEL: Record<string, string> = {
  pending_manager: 'Pending Manager',
  pending_hr: 'Pending HR',
  approved: 'Approved',
  rejected: 'Rejected',
  revoked: 'Revoked by Admin',
};

const ONDUTY_STATUSES = ['pending_manager', 'pending_hr', 'approved', 'rejected', 'revoked'];
const ONDUTY_FILTER_DEFS: FilterDef<OnDutyRow>[] = [
  { key: 'month', label: 'Months', get: (r) => monthKey(r.fromDate), format: formatMonthKey, sort: 'desc' },
  { key: 'duration', label: 'Durations', get: (r) => r.durationType ?? 'full_day', format: (v) => DURATION_LABEL[v] ?? v },
];
const getOnDutyStatus = (r: { status: string }) => r.status;

export function OnDutyPanel() {
  const searchParams = useSearchParams();
  const openId = Number(searchParams.get('open')) || undefined;
  const [records, setRecords] = useState<OnDutyRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [formDurationType, setFormDurationType] = useState('full_day');
  // Masters > Sites for the Site picker; "Others" = any location on those dates.
  const [sites, setSites] = useState<{ id: number; code: string; name: string; city: string | null }[]>([]);
  const toast = useToast();

  useEffect(() => {
    fetch('/api/ess/site-visits/sites')
      .then((r) => (r.ok ? r.json() : { data: [] }))
      .then((j: { data?: { id: number; code: string; name: string; city: string | null }[] }) => setSites(j.data ?? []))
      .catch(() => setSites([]));
  }, []);
  const tabs = useStatusTabs(records, getOnDutyStatus, { statuses: ONDUTY_STATUSES, labels: STATUS_LABEL });
  const f = useTableFilters(tabs.filtered, ONDUTY_FILTER_DEFS);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/workforce/on-duty?scope=mine');
      if (!res.ok) throw new Error((await res.json()).error ?? 'Failed to fetch');
      const json: { data: OnDutyRow[] } = await res.json();
      setRecords(json.data);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    fetchData();
  }, [fetchData]);

  const fields: FieldDef[] = [
    { name: 'fromDate', label: 'From Date', type: 'date', required: true },
    { name: 'toDate', label: 'To Date', type: 'date', required: true },
    {
      name: 'durationType',
      label: 'Duration',
      type: 'select',
      required: true,
      defaultValue: 'full_day',
      options: [
        { value: 'full_day', label: 'Full Day' },
        { value: 'half_day', label: 'Half Day' },
        { value: '3_hours', label: '3 Hours' },
        { value: '4_hours', label: '4 Hours' },
      ],
    },
    {
      name: 'siteId',
      label: 'Site',
      type: 'select',
      required: true,
      options: [
        ...sites.map((s) => ({ value: String(s.id), label: s.city ? `${s.name} — ${s.city}` : s.name })),
        { value: OTHERS, label: 'Others (any location)' },
      ],
      helpText: 'On the approved days you can check in at this site as well as your usual location. Pick Others if the place is not in the list — you can then check in from anywhere on those days.',
    },
    {
      name: 'location',
      label: 'Location',
      type: 'text',
      required: true,
      placeholder: 'Where you will be working',
      showIf: (v) => v.siteId === OTHERS,
    },
    { name: 'purpose', label: 'Purpose', type: 'textarea', required: true },
    { name: 'customerProject', label: 'Customer / Project', type: 'text' },
    { name: 'remarks', label: 'Remarks', type: 'textarea' },
  ];

  const handleSubmit = async (values: Record<string, string | number | boolean>) => {
    const others = values.siteId === OTHERS;
    const site = others ? null : sites.find((s) => String(s.id) === String(values.siteId));
    if (!others && !site) throw new Error('Pick a site, or Others.');
    const location = await captureLocation();
    const res = await fetch('/api/workforce/on-duty', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fromDate: values.fromDate,
        toDate: values.toDate,
        durationType: values.durationType || 'full_day',
        siteId: site ? site.id : null,
        // A picked site is the location; Others keeps what the employee typed.
        location: site ? site.name : values.location,
        purpose: values.purpose,
        customerProject: values.customerProject || null,
        remarks: values.remarks || null,
        latitude: location?.latitude ?? null,
        longitude: location?.longitude ?? null,
      }),
    });
    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error ?? 'Save failed');
    }
    fetchData();
    toast.success(
      location
        ? 'On-duty request submitted successfully with your current location.'
        : 'On-duty request submitted successfully. (Location was not available — you can still proceed.)'
    );
  };

  const columns: Column<OnDutyRow>[] = [
    { key: 'fromDate', label: 'From', render: (r) => new Date(r.fromDate).toLocaleDateString('en-IN', { timeZone: 'UTC' }) },
    { key: 'toDate', label: 'To', render: (r) => new Date(r.toDate).toLocaleDateString('en-IN', { timeZone: 'UTC' }) },
    {
      key: 'durationType',
      label: 'Duration',
      render: (r) =>
        r.durationType === 'live' ? (
          <span>
            OD <span style={liveOdTimeStyle(liveOdState(r.status))}>{odHm(r.odOutAt)}</span>
            {' – '}
            <span style={liveOdTimeStyle(liveOdState(r.status))}>{odHm(r.odInAt)}</span>
          </span>
        ) : (
          DURATION_LABEL[r.durationType ?? 'full_day'] ?? 'Full Day'
        ),
    },
    {
      key: 'location',
      label: 'Location',
      render: (r) => (r.site ? r.site.name : <span>{r.location} <span style={{ color: 'var(--text-muted)' }}>(any location)</span></span>),
    },
    { key: 'purpose', label: 'Purpose' },
    { key: 'customerProject', label: 'Customer/Project', render: (r) => r.customerProject ?? '—' },
    {
      key: 'status',
      label: 'Status',
      render: (r) => (
        <StatusBadge tone={STATUS_TONE[r.status] ?? 'neutral'}>
          {STATUS_LABEL[r.status] ?? r.status}
        </StatusBadge>
      ),
    },
    {
      key: 'remarks',
      label: 'Notes',
      render: (r) => r.rejectionReason ?? r.managerRejectionReason ?? r.remarks ?? '—',
    },
  ];

  return (
    <div className="space-y-4">
      <LiveOdCard sites={sites} onChanged={fetchData} />
      <div className="flex justify-end">
        <Button
            variant="primary"
            onClick={() => {
              setFormDurationType('full_day');
              setModalOpen(true);
            }}
          >
            + Apply for On-Duty
          </Button>
      </div>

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
          emptyMessage={tabs.value ? `No ${(STATUS_LABEL[tabs.value] ?? tabs.value).toLowerCase()} On-Duty applications.` : 'No On-Duty applications yet.'}
          highlightKey={openId}
        />
      </div>

      <FormModal
        title="Apply for On-Duty"
        fields={fields}
        initialValues={{}}
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        onSubmit={handleSubmit}
        submitLabel="Submit Application"
        onFieldChange={(name, value) => {
          if (name === 'durationType') setFormDurationType(String(value));
        }}
      >
        {formDurationType !== 'full_day' && (
          <div className="text-xs" style={{ color: 'var(--color-warning)' }}>
            A {DURATION_LABEL[formDurationType] ?? formDurationType} On-Duty should be confirmed with your reporting manager before applying.
          </div>
        )}
      </FormModal>
    </div>
  );
}
