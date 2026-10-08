/**
 * HR queue for OT <-> Comp-Off conversion requests (employee asks, HR decides).
 * Approving rewrites the day's settlement and moves the comp-off balance;
 * the server refuses once payroll for that month is approved.
 * Needs workforce.ot.approve — without it the list call fails and the section hides.
 */

'use client';

import { useCallback, useEffect, useState } from 'react';
import { Button, DataTable, FormModal, SectionCard, useToast, type Column, type FieldDef } from '@/components/ui';

interface Row {
  id: number;
  workedDate: string;
  direction: 'COMPOFF_TO_OT' | 'OT_TO_COMPOFF';
  reason: string | null;
  employee: { employeeCode: string; firstName: string; lastName: string | null };
}

const fmtDate = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { timeZone: 'UTC' });

const REJECT_FIELDS: FieldDef[] = [{ name: 'reason', label: 'Reason (shown to the employee)', type: 'textarea', maxLength: 500 }];

export default function OtConversionApprovals() {
  const toast = useToast();
  const [rows, setRows] = useState<Row[]>([]);
  const [allowed, setAllowed] = useState(true);
  const [loading, setLoading] = useState(true);
  const [rejectId, setRejectId] = useState<number | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/workforce/ot-conversion-request?scope=all&status=pending');
      if (!res.ok) {
        setAllowed(false);
        return;
      }
      const json: { data: Row[] } = await res.json();
      setRows(json.data ?? []);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const approve = async (id: number) => {
    setBusyId(id);
    try {
      const res = await fetch(`/api/workforce/ot-conversion-request/${id}/approve`, { method: 'POST' });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(json.error ?? 'Failed to approve');
        return;
      }
      toast.success('Conversion approved');
      void load();
    } finally {
      setBusyId(null);
    }
  };

  const reject = async (values: Record<string, string | number | boolean>) => {
    if (!rejectId) return;
    const res = await fetch(`/api/workforce/ot-conversion-request/${rejectId}/reject`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason: values.reason ? String(values.reason) : undefined }),
    });
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? 'Failed to reject');
    setRejectId(null);
    toast.success('Conversion rejected');
    void load();
  };

  if (!allowed) return null;

  const columns: Column<Row>[] = [
    { key: 'employee', label: 'Employee', render: (r) => `${r.employee.firstName} ${r.employee.lastName ?? ''}`.trim() + ` (${r.employee.employeeCode})` },
    { key: 'workedDate', label: 'Worked On', render: (r) => fmtDate(r.workedDate) },
    { key: 'direction', label: 'Conversion', render: (r) => (r.direction === 'COMPOFF_TO_OT' ? 'Comp-off to OT' : 'OT to comp-off') },
    { key: 'reason', label: 'Reason', render: (r) => r.reason ?? '—' },
    {
      key: 'actions',
      label: '',
      render: (r) => (
        <div className="flex gap-2">
          <Button size="sm" variant="primary" loading={busyId === r.id} onClick={() => approve(r.id)}>Approve</Button>
          <Button size="sm" variant="secondary" disabled={busyId === r.id} onClick={() => setRejectId(r.id)}>Reject</Button>
        </div>
      ),
    },
  ];

  return (
    <SectionCard
      title="OT / Comp-off conversion requests"
      description="Employees asking to settle a weekly-off or holiday work day as OT or as comp-off. Not possible once payroll for that month is approved."
      count={rows.length}
    >
      <DataTable variant="card" columns={columns} data={rows} rowKey={(r) => r.id} loading={loading} emptyMessage="No pending conversion requests." />
      <FormModal
        title="Reject conversion request"
        fields={REJECT_FIELDS}
        initialValues={{ reason: '' }}
        isOpen={rejectId !== null}
        onClose={() => setRejectId(null)}
        onSubmit={reject}
        submitLabel="Reject"
      />
    </SectionCard>
  );
}
