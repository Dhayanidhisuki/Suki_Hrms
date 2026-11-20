/**
 * Employees > Lifecycle > Confirmation — the "Pending Confirmations" queue:
 * employees whose probation has ended but haven't been confirmed yet.
 * Admin can Approve (sets Confirmation Date + offers the letter download),
 * Extend (picks a new probation end date), or Reject (marks resigned).
 *
 * The queue is small by nature, so search / filters / date-range /
 * pagination / CSV export all run client-side over the fetched list.
 */

'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import { usePersistedState } from '@/hooks/usePersistedState';
import { usePageSize } from '@/hooks/usePageSize';
import Link from 'next/link';
import {
  Button,
  DataTable,
  FormModal,
  PageHeader,
  SearchableSelect,
  SectionCard,
  useToast,
  PreviewButton,
  type Column,
  type FieldDef,
} from '@/components/ui';
import Icon from '@/components/layout/NavIcons';
import ConfirmationActionDialog, { type ConfirmationTarget } from '@/components/employees/ConfirmationActionDialog';
import { formatDateNumeric, formatMonthYear } from '@/lib/format-date';
import { displayName } from '@/lib/displayName';
import { EMP_ID_LABEL, REFERENCE_ID_LABEL, empId } from '@/lib/employeeId';
import ResetFiltersButton from '@/components/ui/ResetFiltersButton';

interface PendingConfirmation extends ConfirmationTarget {
  employeeType: { name: string } | null;
}

const PAGE_SIZE = 15;

function daysOverdue(probationEndDate: string): number {
  const end = new Date(probationEndDate);
  const today = new Date();
  const diffMs = today.setHours(0, 0, 0, 0) - end.setHours(0, 0, 0, 0);
  return Math.max(0, Math.round(diffMs / (1000 * 60 * 60 * 24)));
}

/** Only future dates make sense for an extended probation end date — the
 * native date picker hides today and everything earlier via `min`. */
function buildExtendFields(): FieldDef[] {
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  const minDate = tomorrow.toISOString().slice(0, 10);
  return [
    { name: 'newProbationEndDate', label: 'New Probation End Date', type: 'date', required: true, min: minDate },
    { name: 'remarks', label: 'Remarks', type: 'textarea', placeholder: 'Reason for extending (optional)' },
  ];
}

/** Month-range picker over probation end dates: "Apr 2026 – Sep 2026". */
function DateRangePicker({
  from,
  to,
  onChange,
}: {
  from: string;
  to: string;
  onChange: (from: string, to: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const label =
    from || to ? `${from ? formatMonthYear(`${from}-01`) : '…'} – ${to ? formatMonthYear(`${to}-01`) : '…'}` : 'All dates';

  return (
    <div className="relative">
      <Button variant="secondary" onClick={() => setOpen((o) => !o)} leftIcon={<Icon name="calendar" size={16} style={{ color: 'var(--primary)' }} />}>
        {label}
      </Button>
      {open && (
        <div
          className="absolute right-0 z-20 mt-2 w-64 space-y-3 rounded-xl border p-3 shadow-lg"
          style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}
        >
          <div className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
            Probation end date between
          </div>
          <label className="block text-xs" style={{ color: 'var(--text-primary)' }}>
            From
            <input type="month" value={from} onChange={(e) => onChange(e.target.value, to)} className="form-control mt-1" />
          </label>
          <label className="block text-xs" style={{ color: 'var(--text-primary)' }}>
            To
            <input type="month" value={to} onChange={(e) => onChange(from, e.target.value)} className="form-control mt-1" />
          </label>
          <div className="flex justify-between">
            <button type="button" onClick={() => onChange('', '')} className="text-xs hover:underline" style={{ color: 'var(--text-muted)' }}>
              Clear
            </button>
            <button type="button" onClick={() => setOpen(false)} className="text-xs font-medium hover:underline" style={{ color: 'var(--primary)' }}>
              Done
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export default function ConfirmationPendingPage() {
  const toast = useToast();
  const [items, setItems] = useState<PendingConfirmation[]>([]);
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = usePersistedState('search', '');
  const [department, setDepartment] = usePersistedState('department', '');
  const [designation, setDesignation] = usePersistedState('designation', '');
  const [employeeType, setEmployeeType] = usePersistedState('employeeType', '');
  const [rangeFrom, setRangeFrom] = usePersistedState('rangeFrom', '');
  const [rangeTo, setRangeTo] = usePersistedState('rangeTo', '');
  const [page, setPage] = useState(1);
  const pager = usePageSize(PAGE_SIZE);

  const [approveTarget, setApproveTarget] = useState<PendingConfirmation | null>(null);
  const [extendTarget, setExtendTarget] = useState<PendingConfirmation | null>(null);
  const [rejectTarget, setRejectTarget] = useState<PendingConfirmation | null>(null);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/employees/confirmation-pending');
      if (!res.ok) throw new Error('Failed to fetch pending confirmations');
      const json = await res.json();
      setItems(json.data);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  // Dropdown options come from the data itself (the queue is small).
  const { departments, designations, employeeTypes } = useMemo(() => {
    const uniq = (pick: (r: PendingConfirmation) => string | undefined) =>
      Array.from(new Set(items.map(pick).filter((v): v is string => Boolean(v)))).sort();
    const toOptions = (names: string[]) => names.map((n) => ({ label: n, value: n }));
    return {
      departments: toOptions(uniq((r) => r.department?.name)),
      designations: toOptions(uniq((r) => r.designation?.name)),
      employeeTypes: toOptions(uniq((r) => r.employeeType?.name)),
    };
  }, [items]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((r) => {
      if (q) {
        const hay = `${r.oldEmployeeCode ?? ''} ${r.employeeCode} ${r.firstName} ${r.lastName}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (department && r.department?.name !== department) return false;
      if (designation && r.designation?.name !== designation) return false;
      if (employeeType && r.employeeType?.name !== employeeType) return false;
      const ym = r.probationEndDate?.slice(0, 7) ?? '';
      if (rangeFrom && ym < rangeFrom) return false;
      if (rangeTo && ym > rangeTo) return false;
      return true;
    });
  }, [items, search, department, designation, employeeType, rangeFrom, rangeTo]);

  // Rows per page is the user's pick (0 = All); paging stays client-side.
  const size = pager.pageSize === 0 ? Math.max(1, filtered.length) : pager.pageSize;
  const totalPages = Math.max(1, Math.ceil(filtered.length / size));
  const safePage = Math.min(page, totalPages);
  const pageRows = filtered.slice((safePage - 1) * size, safePage * size);

  const withReset =
    (set: (v: string) => void) =>
    (v: string | number | '') => {
      set(String(v));
      setPage(1);
    };

  const exportCsvBlob = () => {
    const header = ['S.No', EMP_ID_LABEL, REFERENCE_ID_LABEL, 'Employee Name', 'Department', 'Designation', 'Type', 'Date of Joining', 'Probation End Date', 'Days Overdue'];
    const esc = (v: unknown) => {
      const s = v == null ? '' : String(v);
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const rows = filtered.map((r, i) => [
      i + 1, empId(r), r.employeeCode, `${r.firstName} ${r.lastName}`, r.department?.name ?? '', r.designation?.name ?? '',
      r.employeeType?.name ?? '', formatDateNumeric(r.joinDate, ''), formatDateNumeric(r.probationEndDate, ''), daysOverdue(r.probationEndDate),
    ]);
    const csv = [header, ...rows].map((row) => row.map(esc).join(',')).join('\r\n');
    return new Blob([csv], { type: 'text/csv;charset=utf-8' });
  };
  const exportFileName = `pending-confirmations-${new Date().toISOString().slice(0, 10)}.csv`;

  const handleExport = () => {
    const url = URL.createObjectURL(exportCsvBlob());
    const a = document.createElement('a');
    a.href = url;
    a.download = exportFileName;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 60_000); // Safari cancels the download if revoked at once
  };

  const handleApprove = async ({ remarks }: { remarks: string }) => {
    if (!approveTarget) return;
    const res = await fetch(`/api/employees/${approveTarget.id}/confirmation/approve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ remarks: remarks || undefined }),
    });
    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error ?? 'Approve failed');
    }
    toast.success(`${displayName(approveTarget)} confirmed.`);
    fetchData();
  };

  const handleExtend = async (values: Record<string, string | number | boolean>) => {
    if (!extendTarget) return;
    const res = await fetch(`/api/employees/${extendTarget.id}/confirmation/extend`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(values),
    });
    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error ?? 'Extend failed');
    }
    toast.success(`Probation extended for ${displayName(extendTarget)}.`);
    fetchData();
  };

  const handleReject = async ({ remarks, reason }: { remarks: string; reason?: string }) => {
    if (!rejectTarget) return;
    // The API stores a single remarks string — fold the picked reason into it.
    const combined = [reason, remarks].filter(Boolean).join(' — ');
    const res = await fetch(`/api/employees/${rejectTarget.id}/confirmation/reject`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ remarks: combined || undefined }),
    });
    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error ?? 'Reject failed');
    }
    toast.success(`${displayName(rejectTarget)} marked resigned.`);
    fetchData();
  };

  const columns: Column<PendingConfirmation>[] = [
    { key: 'sno', label: 'S.No', render: (r) => filtered.indexOf(r) + 1 },
    { key: 'oldEmployeeCode', label: EMP_ID_LABEL, className: 'font-medium', render: (r) => empId(r) || '—' },
    {
      key: 'name',
      label: 'Employee Name',
      render: (row) => (
        <Link href={`/employees/${row.id}`} className="font-medium hover:underline" style={{ color: 'var(--primary)' }}>
          {displayName(row)}
        </Link>
      ),
    },
    { key: 'department', label: 'Department', render: (row) => row.department?.name ?? '—' },
    { key: 'designation', label: 'Designation', render: (row) => row.designation?.name ?? '—' },
    { key: 'joinDate', label: 'Date of Joining', render: (row) => formatDateNumeric(row.joinDate) },
    { key: 'probationEndDate', label: 'Probation End Date', render: (row) => formatDateNumeric(row.probationEndDate) },
    {
      key: 'overdue',
      label: 'Days Overdue',
      render: (row) => {
        const days = daysOverdue(row.probationEndDate);
        const color = days > 90 ? 'var(--color-danger)' : days > 0 ? 'var(--color-warning)' : 'var(--text-muted)';
        return (
          <span className="inline-flex items-center gap-1 whitespace-nowrap font-medium" style={{ color }}>
            <Icon name="clock" size={13} />
            {days > 0 ? `${days}d` : 'Due today'}
          </span>
        );
      },
    },
    {
      key: 'actions',
      label: 'Actions',
      render: (row) => (
        <div className="flex gap-2 whitespace-nowrap">
          <Button variant="success" size="xs" onClick={() => setApproveTarget(row)}>
            Approve
          </Button>
          <Button
            variant="secondary"
            size="xs"
            onClick={() => setExtendTarget(row)}
            style={{ backgroundColor: 'var(--color-warning-bg)', color: 'var(--color-warning-text, var(--color-warning))', borderColor: 'color-mix(in srgb, var(--color-warning) 40%, transparent)' }}
          >
            Extend
          </Button>
          <Button variant="danger" size="xs" onClick={() => setRejectTarget(row)}>
            Reject
          </Button>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Employees · Lifecycle"
        title="Pending Confirmations"
        description="Employees whose probation period has ended and are awaiting a confirmation decision."
        actions={
          <>
            <DateRangePicker
              from={rangeFrom}
              to={rangeTo}
              onChange={(f, t) => {
                setRangeFrom(f);
                setRangeTo(t);
                setPage(1);
              }}
            />
            <PreviewButton
              size="md"
              source={filtered.length === 0 ? null : async () => exportCsvBlob()}
              title="Pending confirmations"
              fileName={exportFileName}
            />
            <Button variant="primary" onClick={handleExport} disabled={filtered.length === 0} leftIcon={<Icon name="download" size={16} />}>
              Export
            </Button>
          </>
        }
      />

      <SectionCard title="Awaiting decision" count={loading ? undefined : filtered.length} flush>
        <DataTable
          variant="card"
          columns={columns}
          data={pageRows}
          loading={loading}
          searchValue={search}
          searchPlaceholder="Search by code or name..."
          onSearchChange={withReset(setSearch)}
          filters={
            <>
              <div className="min-w-[160px]">
                <SearchableSelect value={department} options={departments} placeholder="Department" onChange={withReset(setDepartment)} />
              </div>
              <div className="min-w-[160px]">
                <SearchableSelect value={designation} options={designations} placeholder="Designation" onChange={withReset(setDesignation)} />
              </div>
              <div className="min-w-[140px]">
                <SearchableSelect value={employeeType} options={employeeTypes} placeholder="Type" onChange={withReset(setEmployeeType)} />
              </div>
              {(search !== '' || department !== '' || designation !== '' || employeeType !== '' || rangeFrom !== '' || rangeTo !== '') && (
                <ResetFiltersButton count={[(search !== ''), (department !== ''), (designation !== ''), (employeeType !== ''), (rangeFrom !== ''), (rangeTo !== '')].filter(Boolean).length} onClick={() => { setSearch(''); setDepartment(''); setDesignation(''); setEmployeeType(''); setRangeFrom(''); setRangeTo(''); setPage(1); }} />
              )}
            </>
          }
          pagination={{ page: safePage, limit: size, total: filtered.length, totalPages }}
          onPageChange={setPage}
          pageSize={pager.pageSize}
          onPageSizeChange={(n) => {
            pager.setPageSize(n);
            setPage(1);
          }}
          emptyMessage={
            items.length === 0
              ? 'No pending confirmations — everyone with a completed probation has been reviewed.'
              : 'No pending confirmations match the current filters.'
          }
        />
      </SectionCard>

      <ConfirmationActionDialog
        key={`approve-${approveTarget?.id ?? 'none'}`}
        mode="approve"
        target={approveTarget}
        daysOverdue={approveTarget ? daysOverdue(approveTarget.probationEndDate) : 0}
        onClose={() => setApproveTarget(null)}
        onSubmit={handleApprove}
      />

      <FormModal
        title={extendTarget ? `Extend Probation — ${displayName(extendTarget)}` : 'Extend Probation'}
        fields={buildExtendFields()}
        initialValues={{}}
        isOpen={extendTarget !== null}
        onClose={() => setExtendTarget(null)}
        onSubmit={handleExtend}
        submitLabel="Extend"
      />

      <ConfirmationActionDialog
        key={`reject-${rejectTarget?.id ?? 'none'}`}
        mode="reject"
        target={rejectTarget}
        daysOverdue={rejectTarget ? daysOverdue(rejectTarget.probationEndDate) : 0}
        onClose={() => setRejectTarget(null)}
        onSubmit={handleReject}
      />
    </div>
  );
}
