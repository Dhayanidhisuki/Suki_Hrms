/**
 * Employee side of OT <-> Comp-Off conversion. Shows the weekly-off / holiday
 * work days the signed-in employee can ask HR to convert (OT-eligible: OT to
 * comp-off; everyone else: comp-off to OT) and their requests so far.
 * Renders nothing when there is nothing to convert and no request history.
 * Rules live in src/lib/otConversion.ts — HR approves, and no request is
 * possible once payroll for that month is approved.
 */

'use client';

import { useCallback, useEffect, useState } from 'react';
import { Button, DataTable, FormModal, SectionCard, StatusBadge, statusTone, useToast, type Column, type FieldDef } from '@/components/ui';

interface ConvertibleDay {
  id: string; // the date again — DataTable rows carry an id
  date: string;
  direction: 'COMPOFF_TO_OT' | 'OT_TO_COMPOFF';
  currentSettlement: 'OT' | 'COMP_OFF';
  otMinutes: number;
}

interface ConversionRequest {
  id: number;
  workedDate: string;
  direction: 'COMPOFF_TO_OT' | 'OT_TO_COMPOFF';
  reason: string | null;
  status: string;
  rejectionReason: string | null;
}

const DIRECTION_LABEL: Record<string, string> = {
  COMPOFF_TO_OT: 'Comp-off to OT',
  OT_TO_COMPOFF: 'OT to comp-off',
};

const STATUS_LABEL: Record<string, string> = { pending: 'Pending HR', approved: 'Approved', rejected: 'Rejected' };

const fmtDate = (iso: string) => new Date(iso.length === 10 ? `${iso}T00:00:00.000Z` : iso).toLocaleDateString('en-IN', { timeZone: 'UTC' });
const hm = (m: number) => `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`;

const FIELDS: FieldDef[] = [
  { name: 'reason', label: 'Reason (optional)', type: 'textarea', maxLength: 500 },
];

export default function OtConversionPanel() {
  const toast = useToast();
  const [loading, setLoading] = useState(true);
  const [days, setDays] = useState<ConvertibleDay[]>([]);
  const [requests, setRequests] = useState<ConversionRequest[]>([]);
  const [pick, setPick] = useState<ConvertibleDay | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/workforce/ot-conversion-request');
      if (!res.ok) return; // e.g. login without an employee record — the panel simply stays hidden
      const json: { days: Omit<ConvertibleDay, 'id'>[]; requests: ConversionRequest[] } = await res.json();
      setDays((json.days ?? []).map((d) => ({ ...d, id: d.date })));
      setRequests(json.requests ?? []);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const submit = async (values: Record<string, string | number | boolean>) => {
    if (!pick) return;
    const res = await fetch('/api/workforce/ot-conversion-request', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ workedDate: pick.date, reason: values.reason ? String(values.reason) : undefined }),
    });
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? 'Request failed');
    setPick(null);
    toast.success('Conversion request sent to HR');
    void load();
  };

  if (loading || (days.length === 0 && requests.length === 0)) return null;

  const dayColumns: Column<ConvertibleDay>[] = [
    { key: 'date', label: 'Worked On', render: (r) => fmtDate(r.date) },
    { key: 'currentSettlement', label: 'Now Settled As', render: (r) => (r.currentSettlement === 'OT' ? `Overtime (${hm(r.otMinutes)})` : 'Comp-off day') },
    { key: 'direction', label: 'Convert To', render: (r) => (r.direction === 'COMPOFF_TO_OT' ? 'Overtime' : 'Comp-off day') },
    { key: 'action', label: '', render: (r) => <Button size="sm" variant="primary" onClick={() => setPick(r)}>Request conversion</Button> },
  ];

  const requestColumns: Column<ConversionRequest>[] = [
    { key: 'workedDate', label: 'Worked On', render: (r) => fmtDate(r.workedDate) },
    { key: 'direction', label: 'Conversion', render: (r) => DIRECTION_LABEL[r.direction] ?? r.direction },
    { key: 'reason', label: 'Reason', render: (r) => r.reason ?? '—' },
    { key: 'status', label: 'Status', render: (r) => <StatusBadge tone={statusTone(r.status)}>{STATUS_LABEL[r.status] ?? r.status}</StatusBadge> },
    { key: 'rejectionReason', label: 'HR Note', render: (r) => r.rejectionReason ?? '—' },
  ];

  return (
    <SectionCard
      title="Convert worked days"
      description="Ask HR to settle a weekly-off or holiday work day the other way. Possible only until payroll for that month is approved."
    >
      <div className="space-y-4">
        {days.length > 0 && <DataTable variant="card" columns={dayColumns} data={days} emptyMessage="Nothing to convert." />}
        {requests.length > 0 && <DataTable variant="card" columns={requestColumns} data={requests} emptyMessage="No requests yet." />}
      </div>

      <FormModal
        title={pick ? `${pick.direction === 'COMPOFF_TO_OT' ? 'Convert comp-off to OT' : 'Convert OT to comp-off'} — ${fmtDate(pick.date)}` : 'Request conversion'}
        fields={FIELDS}
        initialValues={{ reason: '' }}
        isOpen={!!pick}
        onClose={() => setPick(null)}
        onSubmit={submit}
        submitLabel="Send to HR"
      />
    </SectionCard>
  );
}
