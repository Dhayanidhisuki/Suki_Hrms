/**
 * Employees > Separation > Exit Interview Details — the register of recorded
 * separations (GET /api/employees/separations) plus the form to record one
 * (POST /api/employees/[id]/exit — 1:1 per employee, also flips
 * Employee.status to match the exit type).
 */

'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Button, DataTable, FormModal, PageHeader, SectionCard, Spinner,
  StatusBadge, StatusFilterTabs, statusTone, useToast, type Column, type FieldDef,
} from '@/components/ui';
import { fetchEmployeeRefs, type EmployeeRef } from '@/lib/employee-form-fields';
import { formatDate } from '@/lib/format-date';
import { EMP_ID_LABEL, empId } from '@/lib/employeeId';
import { useStatusTabs } from '@/hooks/useStatusTabs';
import { useTableFilters, monthKey, formatMonthKey, type FilterDef } from '@/hooks/useTableFilters';
import { useEmployeeDirectory } from '@/hooks/useEmployeeDirectory';

interface Separation {
  id: number;
  employee: { id: number; oldEmployeeCode: string | null; firstName: string; lastName: string };
  exitDate: string;
  exitType: string;
  exitReason: string | null;
  interviewDate: string | null;
  interviewedBy: string | null;
  resignationDate: string | null;
  noticePeriodDays: number | null;
  noticeServedDays: number | null;
  clearanceStatus: string;
  rehireEligible: boolean | null;
  gratuityRecord: { id: number; status: string } | null;
}

const EXIT_TYPES = [
  { label: 'Resignation', value: 'resignation' },
  { label: 'Termination', value: 'termination' },
  { label: 'Retirement', value: 'retirement' },
  { label: 'Death', value: 'death' },
  { label: 'Absconding', value: 'absconding' },
  { label: 'Contract Expiry', value: 'contract_expiry' },
  { label: 'Other', value: 'other' },
];

const CLEARANCE_STATUSES = ['PENDING', 'CLEARED'];
const CLEARANCE_TONES = { PENDING: 'warning', CLEARED: 'success' } as const;
const getClearanceStatus = (r: Separation) => r.clearanceStatus;

export default function ExitInterviewPage() {
  const toast = useToast();
  const [rows, setRows] = useState<Separation[]>([]);
  const tabs = useStatusTabs(rows, getClearanceStatus, { statuses: CLEARANCE_STATUSES, tones: CLEARANCE_TONES });
  const dir = useEmployeeDirectory();
  const filterDefs = useMemo<FilterDef<Separation>[]>(() => {
    const org = (r: Separation) => dir.byId.get(r.employee.id);
    const defs: FilterDef<Separation>[] = [
      { key: 'month', label: 'Months', get: (r) => monthKey(r.exitDate), format: formatMonthKey, sort: 'desc' },
      { key: 'exitType', label: 'Exit Types', get: (r) => r.exitType, format: (v) => EXIT_TYPES.find((o) => o.value === v)?.label ?? v },
    ];
    if (dir.byId.size > 0) {
      defs.push(
        { key: 'department', label: 'Departments', get: (r) => org(r)?.department },
        { key: 'designation', label: 'Designations', get: (r) => org(r)?.designation },
        { key: 'employeeType', label: 'Employee Types', get: (r) => org(r)?.employeeType },
      );
    }
    return defs;
  }, [dir]);
  const f = useTableFilters(tabs.filtered, filterDefs);
  const [employees, setEmployees] = useState<EmployeeRef[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/employees/separations');
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error ?? 'Failed to load separations');
      setRows(j.data ?? []);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load separations');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    void load();
    fetchEmployeeRefs().then(setEmployees);
  }, [load]);

  const separatedEmpIds = useMemo(() => new Set(rows.map((r) => r.employee.id)), [rows]);

  const fields = useMemo<FieldDef[]>(() => [
    {
      name: 'employeeId', label: 'Employee', type: 'select', required: true,
      options: employees.filter((e) => !separatedEmpIds.has(e.id)).map((e) => ({ label: `${e.firstName} ${e.lastName} (${empId(e)})`, value: e.id })),
      helpText: 'Employees with a separation already recorded are excluded — the record is 1:1.',
    },
    { name: 'exitDate', label: 'Exit Date', type: 'date', required: true },
    { name: 'exitType', label: 'Exit Type', type: 'select', required: true, options: EXIT_TYPES },
    { name: 'exitReason', label: 'Exit Reason', type: 'textarea', maxLength: 500 },
    { name: 'resignationDate', label: 'Resignation Date', type: 'date' },
    { name: 'noticePeriodDays', label: 'Notice Period (days)', type: 'number', min: 0 },
    { name: 'noticeServedDays', label: 'Notice Served (days)', type: 'number', min: 0 },
    { name: 'interviewDate', label: 'Interview Date', type: 'date' },
    { name: 'interviewedBy', label: 'Interviewed By', type: 'text', maxLength: 100 },
    { name: 'interviewNotes', label: 'Interview Notes', type: 'textarea', maxLength: 2000 },
    { name: 'rehireEligible', label: 'Eligible for Rehire', type: 'checkbox' },
  ], [employees, separatedEmpIds]);

  async function record(values: Record<string, string | number | boolean>) {
    const employeeId = Number(values.employeeId);
    const body: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(values)) {
      if (k === 'employeeId' || v === '' || v === undefined || v === null) continue;
      body[k] = v;
    }
    const res = await fetch(`/api/employees/${employeeId}/exit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      const j = await res.json().catch(() => ({}));
      throw new Error(j.error ?? 'Failed to record separation');
    }
    toast.success('Separation recorded — the employee status was updated and clearance checks opened.');
    void load();
  }

  const columns = useMemo<Column<Separation>[]>(() => [
    { key: 'employee', label: 'Employee', render: (r) => `${r.employee.firstName} ${r.employee.lastName}`.trim() },
    { key: 'code', label: EMP_ID_LABEL, render: (r) => <span className="font-mono text-xs">{empId(r.employee) || '—'}</span> },
    { key: 'exitDate', label: 'Exit Date', render: (r) => formatDate(r.exitDate) },
    { key: 'exitType', label: 'Type', render: (r) => r.exitType.replace(/_/g, ' ') },
    { key: 'exitReason', label: 'Reason', render: (r) => r.exitReason ?? '—' },
    { key: 'notice', label: 'Notice', render: (r) => (r.noticePeriodDays !== null ? `${r.noticeServedDays ?? 0}/${r.noticePeriodDays}d` : '—') },
    { key: 'interview', label: 'Interview', render: (r) => (r.interviewDate ? `${formatDate(r.interviewDate)}${r.interviewedBy ? ` · ${r.interviewedBy}` : ''}` : '—') },
    { key: 'clearanceStatus', label: 'Clearance', render: (r) => <StatusBadge tone={statusTone(r.clearanceStatus.toLowerCase() === 'cleared' ? 'cleared' : 'pending')}>{r.clearanceStatus}</StatusBadge> },
    { key: 'rehire', label: 'Rehire', render: (r) => (r.rehireEligible ? 'Eligible' : '—') },
    { key: 'gratuity', label: 'Gratuity', render: (r) => (r.gratuityRecord ? r.gratuityRecord.status : '—') },
  ], []);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Employees · Separation"
        title="Exit Interview Details"
        description="Recorded separations — exit type, reason, notice served, interview outcome and clearance state."
      />

      <SectionCard
        title="Separations"
        actions={<Button variant="primary" size="sm" onClick={() => setModalOpen(true)}>+ Record Separation</Button>}
      >
        {loading ? (
          <div className="flex justify-center py-10"><Spinner /></div>
        ) : (
          <>
            <StatusFilterTabs tabs={tabs} />
            <div className="mb-3 flex flex-wrap items-center gap-2">{f.controls}</div>
            <DataTable
              columns={columns}
              data={f.filtered}
              emptyMessage={tabs.value ? `No separations with ${tabs.value} clearance.` : 'No separations recorded yet.'}
            />
          </>
        )}
      </SectionCard>

      <FormModal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        title="Record Separation / Exit Interview"
        fields={fields}
        layout="two-column"
        onSubmit={async (values) => {
          await record(values);
          setModalOpen(false);
        }}
        submitLabel="Record Separation"
      />
    </div>
  );
}
