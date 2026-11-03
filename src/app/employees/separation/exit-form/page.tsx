/**
 * Exit Form — records an employee's separation (ExitInterview), the
 * prerequisite Gratuity Phase 1 needed. One per employee (enforced by the
 * API, 409 on a duplicate). Recording a separation also flips the
 * employee's status to resigned/terminated — so the submit is gated by a
 * confirmation that states exactly that.
 */

'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import Link from 'next/link';
import {
  Button,
  Checkbox,
  ConfirmDialog,
  DataTable,
  PageHeader,
  SearchableSelect,
  SectionCard,
  StatusBadge,
  StatusFilterTabs,
  useToast,
  type Column,
} from '@/components/ui';
import { FNF_CLEARANCE_CODES } from '@/lib/fnf/types';
import { displayName } from '@/lib/displayName';
import { empId } from '@/lib/employeeId';
import { useStatusTabs } from '@/hooks/useStatusTabs';
import { useTableFilters, monthKey, formatMonthKey, type FilterDef } from '@/hooks/useTableFilters';
import { useEmployeeDirectory } from '@/hooks/useEmployeeDirectory';
import DateInput from '@/components/ui/DateInput';

interface EmployeeOption {
  id: number;
  employeeCode: string;
  oldEmployeeCode: string | null;
  firstName: string;
  lastName: string;
}

interface SeparationRow {
  id: number;
  employeeId: number;
  employee: { employeeCode?: string; oldEmployeeCode: string | null; firstName: string; lastName: string };
  exitDate: string;
  exitType: string;
  exitReason: string | null;
  clearanceStatus?: string;
  clearanceChecks?: { checkCode: string; status: string }[];
  gratuityRecord: { id: number; status: string } | null;
}

type ExitType = 'resignation' | 'termination' | 'retirement' | 'death' | 'absconding' | 'contract_expiry' | 'other';

const EXIT_TYPE_OPTIONS: { label: string; value: ExitType }[] = [
  { label: 'Resignation', value: 'resignation' },
  { label: 'Termination', value: 'termination' },
  { label: 'Retirement', value: 'retirement' },
  { label: 'Death', value: 'death' },
  { label: 'Absconding', value: 'absconding' },
  { label: 'Contract expiry', value: 'contract_expiry' },
  { label: 'Other', value: 'other' },
];

function todayIso() {
  return new Date().toISOString().slice(0, 10);
}

function FieldLabel({ children, required }: { children: React.ReactNode; required?: boolean }) {
  return (
    <span className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>
      {children}
      {required && (
        <span className="ml-0.5" style={{ color: 'var(--color-danger)' }}>
          *
        </span>
      )}
    </span>
  );
}

/** How many of the four clearances are done — the same rule the API uses to
 * flip clearanceStatus, so the line under the chips can't disagree with it. */
function clearedCount(r: SeparationRow): number {
  if (r.clearanceStatus === 'CLEARED') return FNF_CLEARANCE_CODES.length;
  return FNF_CLEARANCE_CODES.filter((code) => r.clearanceChecks?.some((c) => c.checkCode === code && c.status === 'CLEARED')).length;
}

const CLEARANCE_STATUSES = ['PENDING', 'CLEARED'];
const CLEARANCE_TONES = { PENDING: 'warning', CLEARED: 'success' } as const;
const getClearanceStatus = (r: SeparationRow) => r.clearanceStatus ?? 'PENDING';

export default function ExitFormPage() {
  const toast = useToast();
  const [employees, setEmployees] = useState<EmployeeOption[]>([]);
  const [separations, setSeparations] = useState<SeparationRow[]>([]);
  const tabs = useStatusTabs(separations, getClearanceStatus, { statuses: CLEARANCE_STATUSES, tones: CLEARANCE_TONES });
  const dir = useEmployeeDirectory();
  const filterDefs = useMemo<FilterDef<SeparationRow>[]>(() => {
    const org = (r: SeparationRow) => dir.byId.get(r.employeeId);
    const defs: FilterDef<SeparationRow>[] = [
      { key: 'month', label: 'Months', get: (r) => monthKey(r.exitDate), format: formatMonthKey, sort: 'desc' },
      { key: 'exitType', label: 'Exit Types', get: (r) => r.exitType, format: (v) => EXIT_TYPE_OPTIONS.find((o) => o.value === v)?.label ?? v },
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
  const [loading, setLoading] = useState(true);

  const [employeeId, setEmployeeId] = useState<number | ''>('');
  const [exitDate, setExitDate] = useState(todayIso());
  const [exitType, setExitType] = useState<ExitType>('resignation');
  const [exitReason, setExitReason] = useState('');
  const [resignationDate, setResignationDate] = useState('');
  const [noticePeriodDays, setNoticePeriodDays] = useState('30');
  const [noticeServedDays, setNoticeServedDays] = useState('0');
  const [noticeWaivedDays, setNoticeWaivedDays] = useState('0');
  const [approvedLastWorkingDay, setApprovedLastWorkingDay] = useState(todayIso());
  const [rehireEligible, setRehireEligible] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const [empRes, sepRes] = await Promise.all([
        fetch('/api/employees?limit=500'),
        fetch('/api/employees/separations'),
      ]);
      if (!empRes.ok || !sepRes.ok) throw new Error('Failed to fetch');
      const empJson: { data: EmployeeOption[] } = await empRes.json();
      const sepJson: { data: SeparationRow[] } = await sepRes.json();
      setEmployees(empJson.data ?? []);
      setSeparations(sepJson.data ?? []);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const separatedEmployeeIds = new Set(separations.map((s) => s.employeeId));
  const eligibleEmployees = employees.filter((e) => !separatedEmployeeIds.has(e.id));
  const selectedEmployee = eligibleEmployees.find((e) => e.id === employeeId) ?? null;

  // Gate: the button opens the confirmation; only confirming calls submit().
  const requestSubmit = () => {
    if (!employeeId) {
      toast.warning('Select an employee');
      return;
    }
    setConfirmOpen(true);
  };

  const submit = async () => {
    if (!employeeId) {
      toast.warning('Select an employee');
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch(`/api/employees/${employeeId}/exit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          exitDate,
          exitType,
          exitReason: exitReason || undefined,
          resignationDate: resignationDate || undefined,
          noticePeriodDays: noticePeriodDays ? Number(noticePeriodDays) : undefined,
          noticeServedDays: noticeServedDays ? Number(noticeServedDays) : undefined,
          noticeWaivedDays: noticeWaivedDays ? Number(noticeWaivedDays) : undefined,
          approvedLastWorkingDay: approvedLastWorkingDay || undefined,
          rehireEligible,
        }),
      });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error ?? 'Failed to record separation');
      }
      setEmployeeId('');
      setExitDate(todayIso());
      setExitType('resignation');
      setExitReason('');
      setResignationDate('');
      setNoticePeriodDays('30');
      setNoticeServedDays('0');
      setNoticeWaivedDays('0');
      setApprovedLastWorkingDay(todayIso());
      setRehireEligible(true);
      await fetchData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to record separation');
    } finally {
      setSubmitting(false);
    }
  };

  const exitTypeLabel = EXIT_TYPE_OPTIONS.find((o) => o.value === exitType)?.label ?? exitType;

  const columns: Column<SeparationRow>[] = [
    {
      key: 'employee',
      label: 'Employee',
      render: (r) => (
        <span>
          <span className="font-medium" style={{ color: 'var(--text-primary)' }}>{displayName(r.employee)}</span>
          <span className="ml-1 text-xs" style={{ color: 'var(--text-muted)' }}>({empId(r.employee)})</span>
        </span>
      ),
    },
    { key: 'exitDate', label: 'Exit Date', className: 'whitespace-nowrap', render: (r) => new Date(r.exitDate).toLocaleDateString() },
    { key: 'exitType', label: 'Type', render: (r) => EXIT_TYPE_OPTIONS.find((o) => o.value === r.exitType)?.label ?? r.exitType },
    { key: 'exitReason', label: 'Reason', render: (r) => r.exitReason ?? '—' },
    {
      key: 'clearance',
      label: 'Clearance',
      render: (r) => {
        const done = clearedCount(r);
        const total = FNF_CLEARANCE_CODES.length;
        const all = done === total;
        return (
          <div className="flex flex-col gap-1.5">
            <div className="flex flex-wrap gap-1">
              {FNF_CLEARANCE_CODES.map((code) => {
                const row = r.clearanceChecks?.find((c) => c.checkCode === code);
                const cleared = row?.status === 'CLEARED' || r.clearanceStatus === 'CLEARED';
                return (
                  // Immediate, reversible toggle — clicking again flips it back.
                  <button
                    key={code}
                    type="button"
                    title={cleared ? `${code}: cleared — click to reopen` : `${code}: pending — click to clear`}
                    className="cursor-pointer rounded-full transition hover:opacity-80"
                    onClick={async () => {
                      const res = await fetch(`/api/employees/${r.employeeId}/exit/clearance`, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ checkCode: code, status: cleared ? 'PENDING' : 'CLEARED' }),
                      });
                      if (!res.ok) {
                        const err = await res.json().catch(() => ({}));
                        toast.error(err.error ?? 'Clearance update failed');
                        return;
                      }
                      await fetchData();
                    }}
                  >
                    <StatusBadge tone={cleared ? 'success' : 'warning'} dot>
                      {code}
                    </StatusBadge>
                  </button>
                );
              })}
            </div>
            <span className="text-[11px] font-medium whitespace-nowrap" style={{ color: all ? 'var(--color-success)' : 'var(--text-muted)' }}>
              {all ? 'All clearances complete. Eligible for Full & Final.' : `${done} of ${total} clearances complete`}
            </span>
          </div>
        );
      },
    },
    {
      key: 'gratuity',
      label: 'Gratuity',
      render: (r) => (
        <Link href="/payroll/processing/gratuity" className="text-xs font-semibold hover:underline" style={{ color: 'var(--primary)' }}>
          {r.gratuityRecord ? r.gratuityRecord.status : 'Not calculated'}
        </Link>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Employees · Separation"
        title="Exit Form"
        description="Record an employee's separation. One separation per employee — it marks them as separated and starts exit clearance for Full & Final."
      />

      <SectionCard title="Record a Separation">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <label className="flex flex-col gap-1">
            <FieldLabel required>Employee</FieldLabel>
            <SearchableSelect
              value={employeeId}
              options={eligibleEmployees.map((e) => ({ label: `${empId(e)} — ${displayName(e)}`, value: e.id }))}
              onChange={(v) => setEmployeeId(v === '' ? '' : Number(v))}
            />
          </label>
          <label className="flex flex-col gap-1">
            <FieldLabel required>Exit Date</FieldLabel>
            <DateInput value={exitDate} onChange={(e) => setExitDate(e.target.value)} className="form-control" />
          </label>
          <label className="flex flex-col gap-1">
            <FieldLabel required>Exit Type</FieldLabel>
            <SearchableSelect value={exitType} options={EXIT_TYPE_OPTIONS} onChange={(v) => setExitType((v || 'resignation') as ExitType)} />
          </label>
          <label className="flex flex-col gap-1">
            <FieldLabel>Reason</FieldLabel>
            <input type="text" value={exitReason} onChange={(e) => setExitReason(e.target.value)} className="form-control" />
          </label>
          <label className="flex flex-col gap-1">
            <FieldLabel>Resignation date</FieldLabel>
            <DateInput value={resignationDate} onChange={(e) => setResignationDate(e.target.value)} className="form-control" />
          </label>
          <label className="flex flex-col gap-1">
            <FieldLabel>Notice period (days)</FieldLabel>
            <input type="number" step="any" min={0} value={noticePeriodDays} onChange={(e) => setNoticePeriodDays(e.target.value)} className="form-control" />
          </label>
          <label className="flex flex-col gap-1">
            <FieldLabel>Notice served (days)</FieldLabel>
            <input type="number" step="any" min={0} value={noticeServedDays} onChange={(e) => setNoticeServedDays(e.target.value)} className="form-control" />
          </label>
          <label className="flex flex-col gap-1">
            <FieldLabel>Notice waived (days)</FieldLabel>
            <input type="number" step="any" min={0} value={noticeWaivedDays} onChange={(e) => setNoticeWaivedDays(e.target.value)} className="form-control" />
          </label>
          <label className="flex flex-col gap-1">
            <FieldLabel>Approved last working day</FieldLabel>
            <DateInput value={approvedLastWorkingDay} onChange={(e) => setApprovedLastWorkingDay(e.target.value)} className="form-control" />
          </label>
          <Checkbox
            checked={rehireEligible}
            onChange={setRehireEligible}
            label="Eligible for rehire"
            className="self-end pb-2"
          />
        </div>
        <div className="mt-4 flex justify-end">
          <Button variant="primary" onClick={requestSubmit} loading={submitting}>
            {submitting ? 'Saving...' : 'Record Separation'}
          </Button>
        </div>
      </SectionCard>

      <SectionCard title="Recorded Separations" count={loading ? undefined : separations.length} flush>
        <div className="px-4 pt-3">
          <StatusFilterTabs tabs={tabs} className="mb-0" />
        </div>
        <div className="flex flex-wrap items-center gap-2 px-4 pt-3">{f.controls}</div>
        <DataTable
          variant="card"
          columns={columns}
          data={f.filtered}
          loading={loading}
          emptyMessage={tabs.value ? `No separations with ${tabs.value} clearance.` : 'No separations recorded yet.'}
        />
      </SectionCard>

      <ConfirmDialog
        title="Record this separation?"
        confirmLabel="Record Separation"
        isOpen={confirmOpen}
        onConfirm={submit}
        onClose={() => setConfirmOpen(false)}
        message={
          <span className="block space-y-2">
            <span className="block">
              <strong style={{ color: 'var(--text-primary)' }}>{selectedEmployee ? displayName(selectedEmployee) : '—'}</strong>
              {selectedEmployee ? ` (${empId(selectedEmployee)})` : ''}
            </span>
            <span className="block">
              {exitTypeLabel} · Exit date {exitDate || '—'} · Last working day {approvedLastWorkingDay || '—'}
            </span>
            <span className="block" style={{ color: 'var(--color-danger-text)' }}>
              This marks the employee as separated. A separation can only be recorded once for this employee.
            </span>
          </span>
        }
      />
    </div>
  );
}
