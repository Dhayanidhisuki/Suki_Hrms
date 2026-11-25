/**
 * Leave Approval — pending queue with Approve / Reject actions (BRD §11).
 *
 * Rows are selectable so a queue can be cleared in one action: the bulk
 * endpoints dispatch each row by its own stage (manager vs HR) exactly as
 * the single-row routes do, and return per-row results — a frozen month or
 * an overdrawn balance skips that row rather than failing the batch, so the
 * outcome panel below the table is where the real answer is, not the toast.
 */

'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import { DataTable, ConfirmDialog, FormModal, PageHeader, SectionCard, StatusBadge, StatusFilterTabs, Button, Checkbox, useToast, type Column, type FieldDef, type BadgeTone } from '@/components/ui';
import type { BulkLeaveResult } from '@/lib/leave/finalizeApproval';
import { useStatusTabs } from '@/hooks/useStatusTabs';
import { workedOnColumns } from '@/lib/compOffLeave';
import { useTableFilters, formatMonthKey, monthKey, type FilterDef } from '@/hooks/useTableFilters';
import { useEmployeeDirectory } from '@/hooks/useEmployeeDirectory';
import { empId } from '@/lib/employeeId';
import { useWaitingManagers, WaitingManagerNote } from '@/components/approvals/WaitingManager';

/** Both approval stages read as "pending" to the generic status vocabulary, but which one a row is in changes who can act on it — worth its own two-way color split rather than one shared "pending" tone. */
function stageTone(status: string | undefined): BadgeTone {
  return status === 'pending_hr' ? 'info' : 'warning';
}

function bulkResultTone(status: string): BadgeTone {
  if (status === 'ok') return 'success';
  if (status === 'skipped') return 'warning';
  return 'danger';
}

interface LeaveApplicationRow {
  id: number;
  fromDate: string;
  toDate: string;
  numberOfDays: string;
  reason: string | null;
  status?: string;
  employee: { employeeCode?: string; oldEmployeeCode?: string | null; firstName: string; lastName: string };
  leaveMaster: { code: string; name: string };
}

// The queue holds both approval stages; "Pending" (the catch-all tab) is the whole queue.
const STAGE_STATUSES = ['pending_manager', 'pending_hr'];
const STAGE_LABELS = { pending_manager: 'With Manager', pending_hr: 'With HR' };
const STAGE_TONES = { pending_hr: 'default' } as const;
const getStage = (r: LeaveApplicationRow) => r.status;

const rejectFields: FieldDef[] = [{ name: 'rejectionReason', label: 'Rejection Reason', type: 'textarea', required: true }];

export default function LeaveApprovalPage() {
  const toast = useToast();
  const [records, setRecords] = useState<LeaveApplicationRow[]>([]);
  const [loading, setLoading] = useState(true);
  const waiting = useWaitingManagers('LEAVE', records);
  const tabs = useStatusTabs(records, getStage, { statuses: STAGE_STATUSES, labels: STAGE_LABELS, tones: STAGE_TONES, allLabel: 'Pending' });

  // Leave Type + Month come from the row; Department / Designation / Employee Type from the employee directory
  // (looked up by employee code). Bulk approve/reject only ever acts on what these leave visible.
  const directory = useEmployeeDirectory();
  const filterDefs = useMemo<FilterDef<LeaveApplicationRow>[]>(
    () => [
      { key: 'leaveType', label: 'Leave Types', get: (r) => r.leaveMaster.name },
      ...(directory.byCode.size > 0
        ? ([
            { key: 'department', label: 'Departments', get: (r) => directory.byCode.get(empId(r.employee))?.department },
            { key: 'designation', label: 'Designations', get: (r) => directory.byCode.get(empId(r.employee))?.designation },
            { key: 'employeeType', label: 'Employee Types', get: (r) => directory.byCode.get(empId(r.employee))?.employeeType },
            { key: 'unit', label: 'Units', get: (r) => directory.byCode.get(empId(r.employee))?.unit },
          ] as FilterDef<LeaveApplicationRow>[])
        : []),
      { key: 'month', label: 'Months', get: (r) => monthKey(r.fromDate), format: formatMonthKey, sort: 'desc' },
    ],
    [directory],
  );
  const dropdowns = useTableFilters(tabs.filtered, filterDefs);
  const visible = dropdowns.filtered;
  const [approveId, setApproveId] = useState<number | null>(null);
  const [rejectId, setRejectId] = useState<number | null>(null);

  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [bulkApproveOpen, setBulkApproveOpen] = useState(false);
  const [bulkRejectOpen, setBulkRejectOpen] = useState(false);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkResults, setBulkResults] = useState<BulkLeaveResult[] | null>(null);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/workforce/leave/applications?status=pending');
      if (!res.ok) throw new Error('Failed to fetch');
      const json: { data: LeaveApplicationRow[] } = await res.json();
      setRecords(json.data);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  // Drop selections for rows that are no longer in view — after a bulk
  // action the approved ones disappear, and a stale id would be re-sent. Rows
  // hidden by a stage tab leave the selection too, so a bulk action only ever
  // touches what the user can see.
  useEffect(() => {
    setSelectedIds((prev) => {
      const live = new Set(visible.map((r) => r.id));
      const next = new Set([...prev].filter((id) => live.has(id)));
      return next.size === prev.size ? prev : next;
    });
  }, [visible]);

  const allSelected = visible.length > 0 && selectedIds.size === visible.length;
  const someSelected = selectedIds.size > 0 && !allSelected;

  const toggleAll = () => {
    setSelectedIds(allSelected ? new Set() : new Set(visible.map((r) => r.id)));
  };
  const toggleOne = (id: number) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleApprove = async (id: number) => {
    const res = await fetch(`/api/workforce/leave/applications/${id}/approve`, { method: 'POST' });
    if (!res.ok) {
      const err = await res.json();
      toast.error(err.error ?? 'Approve failed');
      return;
    }
    fetchData();
  };

  const runBulk = async (action: 'approve' | 'reject', rejectionReason?: string) => {
    setBulkBusy(true);
    setBulkResults(null);
    try {
      const res = await fetch(`/api/workforce/leave/applications/bulk-${action}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          action === 'reject'
            ? { ids: [...selectedIds], rejectionReason }
            : { ids: [...selectedIds] }
        ),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? `Bulk ${action} failed`);

      setBulkResults(json.results ?? []);
      const done = action === 'approve' ? json.approved : json.rejected;
      if (json.skipped > 0) {
        toast.error(`${done} of ${json.total} processed — ${json.skipped} skipped, see details below`);
      } else {
        toast.success(`${done} of ${json.total} ${action === 'approve' ? 'approved' : 'rejected'}`);
      }
      setSelectedIds(new Set());
      fetchData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : `Bulk ${action} failed`);
    } finally {
      setBulkBusy(false);
    }
  };

  const columns: Column<LeaveApplicationRow>[] = useMemo(
    () => [
      {
        key: 'select',
        className: 'w-10',
        label: (
          <Checkbox
            checked={allSelected}
            indeterminate={someSelected}
            onChange={toggleAll}
            disabled={visible.length === 0}
            aria-label="Select all"
          />
        ),
        render: (r) => (
          <Checkbox
            checked={selectedIds.has(r.id)}
            onChange={() => toggleOne(r.id)}
            aria-label={`Select ${empId(r.employee)}`}
          />
        ),
      },
      { key: 'employee', label: 'Employee', render: (r) => `${empId(r.employee)} — ${r.employee.firstName} ${r.employee.lastName}` },
      { key: 'leaveMaster', label: 'Leave Type', render: (r) => r.leaveMaster.name },
      ...workedOnColumns(records),
      { key: 'fromDate', label: 'From', render: (r) => new Date(r.fromDate).toLocaleDateString() },
      { key: 'toDate', label: 'To', render: (r) => new Date(r.toDate).toLocaleDateString() },
      { key: 'numberOfDays', label: 'Days', numeric: true, numericValue: (r) => Number(r.numberOfDays) },
      {
        key: 'status',
        label: 'Stage',
        // Both stages share this queue, and who can action which differs:
        // pending_manager needs the employee's reporting manager, pending_hr
        // needs workforce.leave.approve. Showing the stage stops a bulk
        // approve from silently skipping half the selection.
        render: (r) => (
          <div>
            <StatusBadge tone={stageTone(r.status)}>
              {r.status === 'pending_hr' ? 'With HR' : r.status === 'pending_manager' ? 'With Manager' : (r.status ?? '—')}
            </StatusBadge>
            <WaitingManagerNote row={waiting.get(r.id)} />
          </div>
        ),
      },
      { key: 'reason', label: 'Reason', render: (r) => r.reason ?? '—' },
    ],
    // toggleAll/toggleOne are stable enough for this table's size; the
    // checkbox state is what actually needs to re-render.
    [visible, selectedIds, allSelected, someSelected, records, waiting] // eslint-disable-line react-hooks/exhaustive-deps
  );

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Leave"
        title="Leave Approval"
        actions={
          <>
            {selectedIds.size > 0 && (
              <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
                {selectedIds.size} selected
              </span>
            )}
            <Button variant="success" disabled={selectedIds.size === 0 || bulkBusy} loading={bulkBusy} onClick={() => setBulkApproveOpen(true)}>
              {bulkBusy ? 'Working…' : `Approve Selected${selectedIds.size ? ` (${selectedIds.size})` : ''}`}
            </Button>
            <Button variant="danger" disabled={selectedIds.size === 0 || bulkBusy} onClick={() => setBulkRejectOpen(true)}>
              Reject Selected{selectedIds.size ? ` (${selectedIds.size})` : ''}
            </Button>
          </>
        }
      />

      <SectionCard title="Pending Applications" count={loading ? undefined : records.length} flush>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 pt-3">
          <StatusFilterTabs tabs={tabs} />
          <div className="flex flex-wrap items-center gap-2">{dropdowns.controls}</div>
        </div>
        <DataTable
          columns={columns}
          data={visible}
          loading={loading}
          zebra
          emptyMessage={dropdowns.activeCount > 0 ? 'No leave applications match these filters.' : tabs.value ? `No leave applications ${STAGE_LABELS[tabs.value as keyof typeof STAGE_LABELS]?.toLowerCase() ?? tabs.value}.` : 'No pending leave applications.'}
          renderRowActions={(row) => (
            <div className="inline-flex items-center gap-1.5">
              <Button variant="success" size="xs" onClick={() => setApproveId(row.id)}>Approve</Button>
              <Button variant="danger" size="xs" onClick={() => setRejectId(row.id)}>Reject</Button>
            </div>
          )}
        />
      </SectionCard>

      {bulkResults && bulkResults.length > 0 && (
        <SectionCard
          title="Last bulk action"
          actions={<Button variant="ghost" size="xs" onClick={() => setBulkResults(null)}>Dismiss</Button>}
        >
          <div className="overflow-x-auto rounded-lg border" style={{ borderColor: 'var(--border-main)' }}>
            <table className="w-full text-xs">
              <thead>
                <tr style={{ backgroundColor: 'var(--bg-subtle)' }}>
                  {['Employee', 'Stage', 'Result', 'Detail'].map((h) => (
                    <th key={h} className="px-2 py-1.5 text-left font-semibold" style={{ color: 'var(--text-muted)' }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {/* Anything not fully applied first — that's what needs action. */}
                {[...bulkResults]
                  .sort((a, b) => (a.status === b.status ? 0 : a.status === 'ok' ? 1 : -1))
                  .map((r, i) => {
                    const rowBg = i % 2 === 1 ? 'var(--bg-subtle)' : 'transparent';
                    return (
                    <tr key={r.id} style={{ borderTop: '1px solid var(--border-main)', backgroundColor: rowBg }}>
                      <td className="px-2 py-1.5" style={{ color: 'var(--text-primary)' }}>{r.employeeCode ?? r.id}</td>
                      <td className="px-2 py-1.5" style={{ color: 'var(--text-muted)' }}>{r.stage ?? '—'}</td>
                      <td className="px-2 py-1.5">
                        <StatusBadge tone={bulkResultTone(r.status)} size="sm">{r.status}</StatusBadge>
                      </td>
                      <td className="px-2 py-1.5" style={{ color: 'var(--text-muted)' }}>{r.message ?? ''}</td>
                    </tr>
                    );
                  })}
              </tbody>
            </table>
          </div>
        </SectionCard>
      )}

      <ConfirmDialog
        title="Approve Leave"
        message="This will deduct the days from the employee's leave balance and mark those dates as Leave on their attendance. Continue?"
        confirmLabel="Approve"
        isOpen={approveId !== null}
        onConfirm={() => {
          if (approveId) handleApprove(approveId);
          setApproveId(null);
        }}
        onClose={() => setApproveId(null)}
      />

      <ConfirmDialog
        title={`Approve ${selectedIds.size} Leave Application(s)`}
        message={
          `Rows awaiting HR will deduct leave balances and mark those dates as Leave on attendance. ` +
          `Rows awaiting a manager will move to HR instead. Anything you cannot act on, or that fails a ` +
          `balance or frozen-month check, is skipped and listed afterwards. Continue?`
        }
        confirmLabel="Approve Selected"
        isOpen={bulkApproveOpen}
        onConfirm={() => {
          setBulkApproveOpen(false);
          void runBulk('approve');
        }}
        onClose={() => setBulkApproveOpen(false)}
      />

      <FormModal
        title="Reject Leave"
        fields={rejectFields}
        initialValues={{}}
        isOpen={rejectId !== null}
        onClose={() => setRejectId(null)}
        onSubmit={async (values) => {
          const res = await fetch(`/api/workforce/leave/applications/${rejectId}/reject`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ rejectionReason: values.rejectionReason }),
          });
          if (!res.ok) {
            const err = await res.json();
            throw new Error(err.error ?? 'Reject failed');
          }
          fetchData();
        }}
        submitLabel="Reject"
      />

      <FormModal
        title={`Reject ${selectedIds.size} Leave Application(s)`}
        fields={rejectFields}
        initialValues={{}}
        isOpen={bulkRejectOpen}
        onClose={() => setBulkRejectOpen(false)}
        onSubmit={async (values) => {
          setBulkRejectOpen(false);
          await runBulk('reject', String(values.rejectionReason));
        }}
        submitLabel="Reject Selected"
      />
    </div>
  );
}
