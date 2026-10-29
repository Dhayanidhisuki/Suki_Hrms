/**
 * Mispunch Correction — self-service page. Employees apply for punch
 * corrections; managers approve their reports; HR gives final approval.
 */

'use client';

import { Suspense, useState, useEffect, useCallback, useMemo } from 'react';
import { useSearchParams } from 'next/navigation';
import { useStatusTabs } from '@/hooks/useStatusTabs';
import { useTableFilters, formatMonthKey, monthKey, type FilterDef } from '@/hooks/useTableFilters';
import { useEmployeeDirectory } from '@/hooks/useEmployeeDirectory';
import { empId, EMP_ID_LABEL } from '@/lib/employeeId';
import { DataTable, FormModal, PageHeader, SectionCard, StatusBadge, StatusFilterTabs, statusTone, Tabs, Button, useToast, type Column, type FieldDef } from '@/components/ui';

interface FilteredEmployee {
  id: number;
  employeeCode: string;
  oldEmployeeCode?: string | null;
  firstName: string;
  lastName: string;
}

interface MispunchRequest {
  id: number;
  date: string;
  requestedInTime: string | null;
  requestedOutTime: string | null;
  reason: string;
  status: string;
  managerRejectionReason: string | null;
  rejectionReason: string | null;
  employee?: { employeeCode: string; oldEmployeeCode?: string | null; firstName: string; lastName: string };
  [key: string]: unknown;
}

const statusColumn: Column<MispunchRequest> = {
  key: 'status',
  label: 'Status',
  sortable: true,
  render: (r) => <StatusBadge tone={statusTone(r.status)} dot>{r.status}</StatusBadge>,
};

const columns: Column<MispunchRequest>[] = [
  { key: 'date', label: 'Date', sortable: true, render: (r) => new Date(r.date).toLocaleDateString() },
  { key: 'requestedInTime', label: 'In Time' },
  { key: 'requestedOutTime', label: 'Out Time' },
  { key: 'reason', label: 'Reason' },
  statusColumn,
];

const fields: FieldDef[] = [
  { name: 'date', label: 'Date', type: 'date', required: true },
  { name: 'requestedInTime', label: 'Requested In Time (HH:MM)', type: 'text', placeholder: 'e.g. 09:30', helpText: 'Leave blank if only correcting out-time' },
  { name: 'requestedOutTime', label: 'Requested Out Time (HH:MM)', type: 'text', placeholder: 'e.g. 18:00', helpText: 'Leave blank if only correcting in-time' },
  { name: 'reason', label: 'Reason', type: 'textarea', required: true, placeholder: 'Why is this correction needed?' },
];

// Own requests walk the two-stage chain; cancelled is a withdrawal, not a denial.
const MISPUNCH_STATUSES = ['pending_manager', 'pending_hr', 'approved', 'rejected', 'cancelled'];
const MISPUNCH_TONES = { cancelled: 'neutral' } as const;
const getMispunchStatus = (r: MispunchRequest) => r.status;

// In/Out are mapped to 'HH:MM' or '—' when the request leaves that punch alone.
const corrects = (r: MispunchRequest, which: 'in' | 'out') => (which === 'in' ? r.requestedInTime : r.requestedOutTime) !== '—';

const rejectFields: FieldDef[] = [{ name: 'rejectionReason', label: 'Rejection Reason', type: 'textarea', required: true }];

function MispunchInner() {
  const toast = useToast();
  const searchParams = useSearchParams();
  const employeeIdParam = Number(searchParams.get('employeeId')) || null;

  const [records, setRecords] = useState<MispunchRequest[]>([]);
  const [loading, setLoading] = useState(true);
  // Arriving with ?employeeId= (e.g. from Attendance Overview) means someone
  // else's record is the point of the visit — 'mine' would just 403 for an
  // HR/admin login with no employee record of their own, so start on 'hr',
  // the scope most likely to actually resolve the target.
  const [scope, setScope] = useState<'mine' | 'manager' | 'hr'>(employeeIdParam ? 'hr' : 'mine');
  const [viewingEmployeeId, setViewingEmployeeId] = useState<number | null>(employeeIdParam);
  const [filteredEmployee, setFilteredEmployee] = useState<FilteredEmployee | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [rejectId, setRejectId] = useState<number | null>(null);
  const tabs = useStatusTabs(records, getMispunchStatus, { statuses: MISPUNCH_STATUSES, tones: MISPUNCH_TONES });
  // The manager / HR scopes are single-stage queues, so status pills only apply to My Requests.
  const showStatusTabs = scope === 'mine';

  // Month + Correcting come from the row. The manager / HR queues list other people, so Department / Designation /
  // Employee Type (via the directory, by employee code) are offered there; 'My Requests' is all one person.
  const directory = useEmployeeDirectory();
  const filterDefs = useMemo<FilterDef<MispunchRequest>[]>(
    () => [
      { key: 'month', label: 'Months', get: (r) => monthKey(r.date), format: formatMonthKey, sort: 'desc' },
      ...(scope !== 'mine' && directory.byCode.size > 0
        ? ([
            { key: 'department', label: 'Departments', get: (r) => directory.byCode.get(r.employee?.employeeCode ?? '')?.department },
            { key: 'designation', label: 'Designations', get: (r) => directory.byCode.get(r.employee?.employeeCode ?? '')?.designation },
            { key: 'employeeType', label: 'Employee Types', get: (r) => directory.byCode.get(r.employee?.employeeCode ?? '')?.employeeType },
            { key: 'unit', label: 'Units', get: (r) => directory.byCode.get(r.employee?.employeeCode ?? '')?.unit },
          ] as FilterDef<MispunchRequest>[])
        : []),
      {
        key: 'correcting',
        label: 'Corrections',
        options: [
          { value: 'in', label: 'In time only', test: (r) => corrects(r, 'in') && !corrects(r, 'out') },
          { value: 'out', label: 'Out time only', test: (r) => corrects(r, 'out') && !corrects(r, 'in') },
          { value: 'both', label: 'Both punches', test: (r) => corrects(r, 'in') && corrects(r, 'out') },
        ],
      },
    ],
    [scope, directory],
  );
  const dropdowns = useTableFilters(showStatusTabs ? tabs.filtered : records, filterDefs);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const url = viewingEmployeeId
        ? `/api/workforce/mispunch?scope=${scope}&employeeId=${viewingEmployeeId}`
        : `/api/workforce/mispunch?scope=${scope}`;
      const res = await fetch(url);
      const json = await res.json().catch(() => null);
      if (!res.ok) throw new Error(json?.error ?? 'Failed to fetch mispunch requests');
      const mapped = (json.data ?? []).map((r: Record<string, unknown>) => ({
        ...r,
        date: r.date as string,
        requestedInTime: r.requestedInTime ? (r.requestedInTime as string).slice(11, 16) : '—',
        requestedOutTime: r.requestedOutTime ? (r.requestedOutTime as string).slice(11, 16) : '—',
        employeeCode: r.employee ? empId(r.employee as { employeeCode?: string | null; oldEmployeeCode?: string | null }) : '',
        employeeName: r.employee ? `${(r.employee as Record<string, unknown>).firstName} ${(r.employee as Record<string, unknown>).lastName}`.trim() : '',
      })) as MispunchRequest[];
      setRecords(mapped);
      setFilteredEmployee(viewingEmployeeId ? (json.filteredEmployee ?? null) : null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setLoading(false);
    }
  }, [scope, viewingEmployeeId, toast]);

  useEffect(() => { fetchData(); }, [fetchData]);

  const handleSubmit = async (values: Record<string, string | number | boolean>) => {
    const res = await fetch('/api/workforce/mispunch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(values),
    });
    if (res.ok) {
      setModalOpen(false);
      fetchData();
    } else {
      const json = await res.json().catch(() => ({}));
      toast.error(json.error ?? 'Failed to submit');
    }
  };

  const handleApprove = async (id: number) => {
    const res = await fetch(`/api/workforce/mispunch/${id}/approve`, { method: 'POST' });
    if (res.ok) fetchData();
    else toast.error('Failed to approve');
  };

  const handleReject = async (values: Record<string, string | number | boolean>) => {
    if (!rejectId) return;
    const res = await fetch(`/api/workforce/mispunch/${rejectId}/reject`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ rejectionReason: values.rejectionReason }),
    });
    if (!res.ok) {
      const json = await res.json().catch(() => ({}));
      throw new Error(json.error ?? 'Failed to reject');
    }
    setRejectId(null);
    fetchData();
  };

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Requests"
        title="Mispunch Correction"
        description="Apply for punch-time corrections. Managers approve their reports; HR gives final approval."
        actions={scope === 'mine' ? <Button variant="primary" onClick={() => setModalOpen(true)}>New Correction</Button> : undefined}
      />

      <Tabs
        variant="segmented"
        tabs={[
          { key: 'mine', label: 'My Requests' },
          { key: 'manager', label: 'Pending (Manager)' },
          { key: 'hr', label: 'Pending (HR)' },
        ]}
        active={scope}
        onChange={setScope}
      />

      {viewingEmployeeId && (
        <div className="flex items-center gap-2 rounded-lg border px-3 py-2 text-sm" style={{ borderColor: 'var(--color-info)', backgroundColor: 'var(--color-info-bg)' }}>
          {filteredEmployee ? (
            <span style={{ color: 'var(--text-primary)' }}>
              Viewing: <strong>{empId(filteredEmployee)} — {filteredEmployee.firstName} {filteredEmployee.lastName}</strong>
            </span>
          ) : (
            <span style={{ color: 'var(--text-secondary)' }}>
              Not authorized to filter to that employee under the {scope} scope — showing the normal {scope} list instead.
            </span>
          )}
          <Button variant="ghost" size="xs" onClick={() => setViewingEmployeeId(null)}>Clear filter</Button>
        </div>
      )}

      <SectionCard title="Requests" count={loading ? undefined : records.length} flush>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 pt-3">
          {showStatusTabs && <StatusFilterTabs tabs={tabs} />}
          <div className="flex flex-wrap items-center gap-2">{dropdowns.controls}</div>
        </div>
        <DataTable
          variant="card"
          data={dropdowns.filtered}
          loading={loading}
          zebra
          columns={scope === 'mine' ? columns : [
            { key: 'employeeCode', label: EMP_ID_LABEL, sortable: true, className: 'font-medium' },
            { key: 'employeeName', label: 'Name', sortable: true },
            ...columns.slice(0, -1),
            statusColumn,
          ]}
          emptyMessage={dropdowns.activeCount > 0 ? 'No mispunch requests match these filters' : showStatusTabs && tabs.value ? `No ${tabs.value.replace(/_/g, ' ')} mispunch requests` : 'No mispunch requests'}
          renderRowActions={(row) => (
            <div className="flex gap-2">
              {((row.status === 'pending_manager' && scope === 'manager') || (row.status === 'pending_hr' && scope === 'hr')) && (
                <>
                  <Button variant="success" size="xs" onClick={() => handleApprove(row.id)}>Approve</Button>
                  <Button variant="danger" size="xs" onClick={() => setRejectId(row.id)}>Reject</Button>
                </>
              )}
            </div>
          )}
        />
      </SectionCard>

      <FormModal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        title="New Mispunch Correction"
        fields={fields}
        onSubmit={handleSubmit}
      />

      <FormModal
        title="Reject Mispunch Request"
        fields={rejectFields}
        initialValues={{}}
        isOpen={rejectId !== null}
        onClose={() => setRejectId(null)}
        onSubmit={handleReject}
        submitLabel="Reject"
      />
    </div>
  );
}

export default function MispunchPage() {
  // useSearchParams needs a Suspense boundary for static prerendering.
  return (
    <Suspense fallback={null}>
      <MispunchInner />
    </Suspense>
  );
}
