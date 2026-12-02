/**
 * HR queue for OT <-> Comp-Off conversion requests (employee asks, HR decides).
 * Approving rewrites the day's settlement and moves the comp-off balance;
 * the server refuses once payroll for that month is approved.
 * Needs workforce.ot.approve — without it the list call fails and the section hides.
 */

'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { DataTable, FormModal, RowIconButton, SectionCard, StatusFilterTabs, useToast, type Column, type FieldDef } from '@/components/ui';
import { useStatusTabs } from '@/hooks/useStatusTabs';
import { formatMonthKey, monthKey, type FilterDef } from '@/hooks/useTableFilters';
import type { EmployeeDirectory } from '@/hooks/useEmployeeDirectory';
import { useApprovalFilters } from './useApprovalFilters';
import { useWaitingManagers, WaitingManagerNote } from './WaitingManager';
import { empId } from '@/lib/employeeId';
import { RevokeButton } from './RevokeButton';

interface Row {
  id: number;
  status: string;
  workedDate: string;
  direction: 'COMPOFF_TO_OT' | 'OT_TO_COMPOFF';
  reason: string | null;
  employee: { employeeCode: string; oldEmployeeCode?: string | null; firstName: string; lastName: string | null };
}

const fmtDate = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { timeZone: 'UTC' });

const CONVERSION_STATUSES = ['pending', 'approved', 'rejected', 'revoked'];
const getConversionStatus = (r: Row) => r.status;

// Department / Designation / Employee Type come from the employee directory;
// Month (of the worked day) and Conversion direction come from the row.
const conversionOrg = (dir: EmployeeDirectory, r: Row) => dir.byCode.get(r.employee.employeeCode);
const CONVERSION_FILTERS: FilterDef<Row>[] = [
  { key: 'direction', label: 'Conversions', get: (r) => r.direction, format: (v) => (v === 'COMPOFF_TO_OT' ? 'Comp-off to OT' : 'OT to comp-off') },
  { key: 'month', label: 'Months', get: (r) => monthKey(r.workedDate), format: formatMonthKey, sort: 'desc' },
];

const REJECT_FIELDS: FieldDef[] = [{ name: 'reason', label: 'Reason (shown to the employee)', type: 'textarea', maxLength: 500 }];

export default function OtConversionApprovals() {
  const toast = useToast();
  const [rows, setRows] = useState<Row[]>([]);
  const [allowed, setAllowed] = useState(true);
  const [loading, setLoading] = useState(true);
  const [rejectId, setRejectId] = useState<number | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);

  // The list is fetched one status at a time (the API's `status` filter), so
  // only the open tab knows its count — the other pills show no number.
  const tabs = useStatusTabs(rows, getConversionStatus, { statuses: CONVERSION_STATUSES, hideAll: true, initial: 'pending' });
  const status = tabs.value;
  const items = tabs.items.map((i) => (i.value === status ? i : { ...i, count: undefined }));
  const f = useApprovalFilters(tabs.filtered, conversionOrg, CONVERSION_FILTERS);
  const waiting = useWaitingManagers('OT_CONVERSION', rows);

  // A slow response for a tab the user already left must not overwrite the current one.
  const seqRef = useRef(0);

  const load = useCallback(async () => {
    const seq = ++seqRef.current;
    setLoading(true);
    try {
      const res = await fetch(`/api/workforce/ot-conversion-request?scope=all&status=${encodeURIComponent(status)}`);
      if (!res.ok) {
        setAllowed(false);
        return;
      }
      const json: { data: Row[] } = await res.json();
      if (seq === seqRef.current) setRows(json.data ?? []);
    } finally {
      if (seq === seqRef.current) setLoading(false);
    }
  }, [status]);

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
    { key: 'employee', label: 'Employee', render: (r) => `${r.employee.firstName} ${r.employee.lastName ?? ''}`.trim() + ` (${empId(r.employee)})` },
    { key: 'workedDate', label: 'Worked On', render: (r) => fmtDate(r.workedDate) },
    { key: 'direction', label: 'Conversion', render: (r) => (r.direction === 'COMPOFF_TO_OT' ? 'Comp-off to OT' : 'OT to comp-off') },
    { key: 'reason', label: 'Reason', render: (r) => <div>{r.reason ?? '—'}<WaitingManagerNote row={waiting.get(r.id)} /></div> },
    {
      key: 'actions',
      label: '',
      render: (r) => r.status === 'pending' ? (
        <div className="flex gap-1">
          <RowIconButton kind="approve" disabled={busyId === r.id} onClick={() => approve(r.id)} />
          <RowIconButton kind="reject" disabled={busyId === r.id} onClick={() => setRejectId(r.id)} />
        </div>
      ) : (
        <RevokeButton
          status={r.status}
          endpoint={`/api/workforce/ot-conversion-request/${r.id}/revoke`}
          what="conversion"
          effect={
            r.direction === 'OT_TO_COMPOFF'
              ? 'The day goes back to paid OT and the comp-off it credited is taken back (refused if already used).'
              : 'The day goes back to comp-off, the comp-off days are given back, and its OT is no longer paid.'
          }
          onDone={load}
        />
      ),
    },
  ];

  return (
    <SectionCard
      title="OT / Comp-off conversion requests"
      description="Employees asking to settle a weekly-off or holiday work day as OT or as comp-off. Not possible once payroll for that month is approved."
      count={rows.length}
    >
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <StatusFilterTabs tabs={{ ...tabs, items }} className="" />
        {f.controls}
      </div>
      <DataTable variant="card" columns={columns} data={f.filtered} rowKey={(r) => r.id} loading={loading} emptyMessage={f.activeCount > 0 ? 'No conversion requests match the filters.' : `No ${status} conversion requests.`} />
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
