/**
 * Employee Self Service — Permission Requests (short leave, in hours).
 * Self-service like Mis-Punch Requests: always the logged-in user's own
 * employee record, resolved server-side. Single-stage approval — HR
 * reviews and approves, no Reporting Manager step.
 */

'use client';

import { useState, useEffect, useCallback } from 'react';
import { Button, DataTable, FormModal, KPICard, KPIGrid, PageHeader, StatusBadge, statusTone, useToast, type Column, type FieldDef } from '@/components/ui';

interface PermissionRow {
  id: number;
  date: string;
  fromTime: string;
  toTime: string;
  hours: number;
  reason: string | null;
  status: string;
  exceedsAllowance: boolean;
  excessHours: number;
  rejectionReason: string | null;
}

function formatWallClockTime(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  const hour = d.getUTCHours();
  const minute = d.getUTCMinutes();
  const period = hour >= 12 ? 'PM' : 'AM';
  const hour12 = hour % 12 === 0 ? 12 : hour % 12;
  return `${hour12}:${String(minute).padStart(2, '0')} ${period}`;
}

interface Allowance {
  freeHoursPerMonth: number;
  approvedHours: number;
  pendingHours: number;
  usedHours: number;
  remainingHours: number;
  month: string;
}

const hrs = (n: number) => `${Number(n).toFixed(2).replace(/\.00$/, '')}h`;

export default function PermissionRequestsPage() {
  const [records, setRecords] = useState<PermissionRow[]>([]);
  const [allowance, setAllowance] = useState<Allowance | null>(null);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const toast = useToast();

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/workforce/permission?scope=mine');
      if (!res.ok) throw new Error((await res.json()).error ?? 'Failed to fetch');
      const json: { data: PermissionRow[]; allowance?: Allowance } = await res.json();
      setRecords(json.data);
      setAllowance(json.allowance ?? null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const fields: FieldDef[] = [
    { name: 'date', label: 'Date', type: 'date', required: true },
    { name: 'fromTime', label: 'From', type: 'text', placeholder: 'e.g. 2026-09-05T10:00' },
    { name: 'toTime', label: 'To', type: 'text', placeholder: 'e.g. 2026-09-05T12:00' },
    { name: 'reason', label: 'Reason', type: 'textarea' },
  ];

  const handleSubmit = async (values: Record<string, string | number | boolean>) => {
    const res = await fetch('/api/workforce/permission', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ date: values.date, fromTime: values.fromTime, toTime: values.toTime, reason: values.reason || null }),
    });
    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error ?? 'Save failed');
    }
    fetchData();
  };

  const columns: Column<PermissionRow>[] = [
    { key: 'date', label: 'Date', render: (r) => new Date(r.date).toLocaleDateString() },
    { key: 'from', label: 'From', render: (r) => formatWallClockTime(r.fromTime) },
    { key: 'to', label: 'To', render: (r) => formatWallClockTime(r.toTime) },
    { key: 'hours', label: 'Hours', render: (r) => Number(r.hours).toFixed(2) },
    { key: 'reason', label: 'Reason', render: (r) => r.reason ?? '—' },
    {
      key: 'status',
      label: 'Status',
      render: (r) => <StatusBadge tone={statusTone(r.status)}>{r.status}</StatusBadge>,
    },
    {
      key: 'allowance',
      label: 'Allowance',
      render: (r) => (r.status === 'approved' && r.exceedsAllowance ? `Exceeds by ${Number(r.excessHours).toFixed(2)}h` : r.rejectionReason ?? '—'),
    },
  ];

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Self Service"
        title="Permission Requests"
        description="Short leave during the day, in hours. Use your monthly allowance in any split you like — 30 minutes one day, an hour another. Hours beyond it are flagged for HR, not deducted automatically."
        actions={
          <Button variant="primary" onClick={() => setModalOpen(true)}>
            + Request Permission
          </Button>
        }
      />

      {allowance && (
        <KPIGrid columns={4}>
          <KPICard label="Monthly Allowance" value={hrs(allowance.freeHoursPerMonth)} tone="info" />
          <KPICard label="Approved" value={hrs(allowance.approvedHours)} tone="success" />
          <KPICard label="Awaiting Approval" value={hrs(allowance.pendingHours)} tone="warning" />
          <KPICard
            label="Remaining"
            value={hrs(allowance.remainingHours)}
            tone={allowance.remainingHours > 0 ? 'accent' : 'warning'}
            subtitle={allowance.remainingHours <= 0 ? 'Further requests will be flagged as excess.' : undefined}
          />
        </KPIGrid>
      )}

      <DataTable variant="card" columns={columns} data={records} loading={loading} emptyMessage="No permission requests yet." />

      <FormModal
        title="Request Permission"
        fields={fields}
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        onSubmit={handleSubmit}
        submitLabel="Submit Request"
      />
    </div>
  );
}
