'use client';

import { useState, useEffect, useCallback, useMemo, useRef, type ReactNode } from 'react';
import {
  Alert,
  Button,
  ConfirmDialog,
  DataTable,
  FormModal,
  KPICard,
  KPIGrid,
  PageHeader,
  PreviewButton,
  SearchableSelect,
  StatusBadge,
  StatusFilterTabs,
  type Column,
  type FieldDef,
} from '@/components/ui';
import { payableStatuses, FNF_STATUS_TONE } from '@/lib/fnf/workflow';
import { useStatusTabs } from '@/hooks/useStatusTabs';
import { useTableFilters, formatMonthKey, monthKey, type FilterDef } from '@/hooks/useTableFilters';
import { useEmployeeDirectory } from '@/hooks/useEmployeeDirectory';
import { orgFilterDefs } from '@/components/payroll/orgFilterDefs';
import FnFOverview from '@/components/fnf/FnFOverview';
import { formatInr } from '@/lib/fnf/presentation';
import { EMP_ID_LABEL } from '@/lib/employeeId';

interface FnFLine {
  id: number;
  kind: 'EARNING' | 'DEDUCTION';
  code: string;
  name: string;
  source: string;
  amount: string | number;
  editable: boolean;
  remark: string | null;
}

interface FnFSettlement {
  id: number;
  employeeId: number;
  lastWorkingDay: string;
  settlementDate: string | null;
  unpaidSalary: string;
  leaveEncashment: string;
  leaveEncashmentDays: number;
  payableDays: number;
  salaryDivisor: number;
  noticeServedDays: number;
  noticeWaivedDays: number;
  noticeShortfallDays: number;
  overrideRemark: string | null;
  rejectionReason: string | null;
  remarks: string | null;
  totalPayable: string;
  totalRecovery: string;
  netPayable: string;
  status: string;
  paymentDate: string | null;
  paymentReference: string | null;
  snapshotJson: string | null;
  employee: {
    oldEmployeeCode: string | null;
    firstName: string;
    lastName: string;
    bankDetail?: { accountNumber?: string | null; bankName?: string | null; ifscCode?: string | null } | null;
    jobInfos?: {
      joinDate: string;
      paymentMode?: string | null;
      esiApplicable?: boolean;
      department?: { name: string } | null;
      designation?: { name: string } | null;
    }[];
  };
  exitInterview: { exitDate: string; exitType: string; clearanceStatus?: string; clearanceChecks?: { checkCode: string; status: string }[] };
  freezeSnapshotId?: number | null;
  lines: FnFLine[];
  employeeCode?: string;
  name?: string;
}

interface EligibleExit {
  id: number;
  employeeId: number;
  exitDate: string;
  lastWorkingDay?: string;
  exitType: string;
  noticePeriodDays?: number | null;
  clearanceStatus?: string;
  fnfId?: number | null;
  eligibility?: { ok: boolean; issues: { code: string; message: string }[] };
  employee: { id: number; oldEmployeeCode: string | null; firstName: string; lastName: string; department?: string; designation?: string };
}

function money(v: string | number | null | undefined) {
  return formatInr(v);
}

// 12 raw statuses are too many for tabs — group them by where the settlement stands.
const FNF_BUCKET_BY_STATUS: Record<string, string> = {
  pending: 'in_progress', reopened: 'in_progress', calculated: 'in_progress', on_hold: 'in_progress',
  pending_manager: 'awaiting_approval', submitted: 'awaiting_approval',
  approved: 'approved', finance_verified: 'approved',
  paid: 'paid', completed: 'paid',
  rejected: 'rejected', cancelled: 'rejected',
};
const FNF_BUCKETS = ['in_progress', 'awaiting_approval', 'approved', 'paid', 'rejected'];
const FNF_BUCKET_LABELS = { in_progress: 'In Progress', awaiting_approval: 'Awaiting Approval', approved: 'Approved', paid: 'Paid / Completed', rejected: 'Rejected / Cancelled' };
const FNF_BUCKET_TONES = { in_progress: 'default', awaiting_approval: 'warning', approved: 'success', paid: 'success', rejected: 'danger' } as const;
// An unmapped status falls through as its own tab rather than disappearing.
const getFnfBucket = (r: FnFSettlement) => FNF_BUCKET_BY_STATUS[r.status] ?? r.status;
// Department / Designation come on the row's job info; Employee Type is added from the directory.
const FNF_ROW_FILTERS: FilterDef<FnFSettlement>[] = [
  { key: 'department', label: 'Departments', get: (r) => r.employee.jobInfos?.[0]?.department?.name },
  { key: 'designation', label: 'Designations', get: (r) => r.employee.jobInfos?.[0]?.designation?.name },
];
const FNF_EXTRA_FILTERS: FilterDef<FnFSettlement>[] = [
  { key: 'exitType', label: 'Exit Types', get: (r) => r.exitInterview?.exitType, format: (v) => v.replace(/_/g, ' ') },
  { key: 'lwdMonth', label: 'LWD Months', get: (r) => monthKey(r.lastWorkingDay), format: formatMonthKey, sort: 'desc' },
];

export default function FnFPage() {
  const [records, setRecords] = useState<FnFSettlement[]>([]);
  const [eligible, setEligible] = useState<EligibleExit[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<FnFSettlement | null>(null);
  const [exitId, setExitId] = useState<number | ''>('');
  const [creating, setCreating] = useState(false);
  const [served, setServed] = useState('0');
  const [waived, setWaived] = useState('0');
  const [editLines, setEditLines] = useState<FnFLine[]>([]);
  // The company's configured approval chain, from the list endpoint. Under
  // HR_FINANCE an approved settlement is NOT yet payable, and offering the
  // button anyway just earns the user a 409 from mark-paid.
  const [approvalStages, setApprovalStages] = useState<string>('HR_FINANCE');
  const [confirm, setConfirm] = useState<{ title: string; message: ReactNode; confirmLabel: string; run: () => Promise<void> } | null>(null);
  const tabs = useStatusTabs(records, getFnfBucket, { statuses: FNF_BUCKETS, labels: FNF_BUCKET_LABELS, tones: FNF_BUCKET_TONES });
  const dir = useEmployeeDirectory();
  const filterDefs = useMemo(
    () => [...FNF_ROW_FILTERS, ...orgFilterDefs<FnFSettlement>(dir, (r) => dir.byId.get(r.employeeId), ['employeeType']), ...FNF_EXTRA_FILTERS],
    [dir],
  );
  const f = useTableFilters(tabs.filtered, filterDefs);
  const [actionModal, setActionModal] = useState<{ title: string; label: string; fieldType: 'text' | 'textarea'; required: boolean; submitLabel: string; run: (value: string) => Promise<void> } | null>(null);

  // Discards a stale response rather than letting it clobber a later one —
  // React dev-mode's StrictMode double-invoke otherwise fires two real
  // requests on mount. Same fetchSeqRef pattern as Daily Attendance.
  const fetchSeqRef = useRef(0);
  const fetchData = useCallback(async () => {
    const seq = ++fetchSeqRef.current;
    setLoading(true);
    try {
      const [listRes, eligRes] = await Promise.all([
        fetch('/api/payroll/fnf'),
        fetch('/api/payroll/fnf/eligible'),
      ]);
      if (!listRes.ok) {
        const j = await listRes.json().catch(() => ({}));
        throw new Error(j.error ?? 'Failed to load settlements');
      }
      const json = await listRes.json();
      const mapped = (json.data ?? []).map((s: FnFSettlement) => ({
        ...s,
        employeeCode: s.employee.oldEmployeeCode ?? '',
        name: `${s.employee.firstName} ${s.employee.lastName}`.trim(),
        lastWorkingDay: s.lastWorkingDay?.slice(0, 10) ?? '',
        lines: s.lines ?? [],
      }));
      if (seq !== fetchSeqRef.current) return;
      setRecords(mapped);
      if (json.approvalStages) setApprovalStages(json.approvalStages);
      if (eligRes.ok) {
        const elig = await eligRes.json();
        if (seq !== fetchSeqRef.current) return;
        setEligible(elig.data ?? []);
      }
      setError(null);
    } catch (err) {
      if (seq !== fetchSeqRef.current) return;
      setError(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      if (seq === fetchSeqRef.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const [openId, setOpenId] = useState<number | undefined>(undefined);

  useEffect(() => {
    const id = Number(new URLSearchParams(window.location.search).get('open'));
    if (Number.isFinite(id) && id > 0) {
      setOpenId(id);
      void refreshSelected(id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const refreshSelected = async (id: number) => {
    const res = await fetch(`/api/payroll/fnf/${id}`);
    if (!res.ok) return;
    const s: FnFSettlement = await res.json();
    s.employeeCode = s.employee.oldEmployeeCode ?? '';
    s.name = `${s.employee.firstName} ${s.employee.lastName}`.trim();
    s.lastWorkingDay = s.lastWorkingDay?.slice(0, 10) ?? '';
    setSelected(s);
    setEditLines(s.lines ?? []);
    setServed(String(s.noticeServedDays ?? 0));
    setWaived(String(s.noticeWaivedDays ?? 0));
    await fetchData();
  };

  const postAction = async (url: string, body?: unknown) => {
    const res = await fetch(url, {
      method: 'POST',
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(j.error ?? 'Action failed');
      return null;
    }
    setError(null);
    return j;
  };

  const handleCreate = async () => {
    const chosen = eligible.find((e) => e.id === exitId);
    if (!chosen) {
      setError('Search and select a separated employee');
      return;
    }
    setCreating(true);
    try {
      const created = await postAction('/api/payroll/fnf', {
        employeeId: chosen.employeeId,
        exitInterviewId: chosen.id,
      });
      if (created) {
        setExitId('');
        await fetchData();
        await refreshSelected(created.id);
      }
    } finally {
      setCreating(false);
    }
  };

  const columns: Column<FnFSettlement>[] = [
    { key: 'employeeCode', label: EMP_ID_LABEL, sortable: true, className: 'font-medium' },
    { key: 'name', label: 'Name', sortable: true },
    { key: 'lastWorkingDay', label: 'LWD', sortable: true },
    { key: 'payableDays', label: 'Days' },
    {
      key: 'netPayable',
      label: 'Net payable',
      render: (r) => money(r.netPayable),
    },
    {
      key: 'status',
      label: 'Status',
      render: (r) => (
        <StatusBadge tone={FNF_STATUS_TONE[r.status] ?? 'neutral'}>{r.status}</StatusBadge>
      ),
    },
  ];

  const kpis = {
    open: records.filter((r) => !['paid', 'completed', 'cancelled'].includes(r.status)).length,
    submitted: records.filter((r) => r.status === 'submitted' || r.status === 'pending_manager').length,
    approved: records.filter((r) => r.status === 'approved' || r.status === 'finance_verified').length,
    paid: records.filter((r) => r.status === 'paid' || r.status === 'completed').length,
  };

  const canEdit = selected && ['pending', 'reopened', 'calculated', 'on_hold'].includes(selected.status);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Payroll"
        title="Full & Final Settlement"
        description="Search a separated employee (code or name). Clearance, then freeze salary as of LWD, submit → approve → finance verify → pay → complete."
      />

      {error && <Alert tone="danger">{error}</Alert>}

      <KPIGrid columns={4}>
        <KPICard label="In progress" value={kpis.open} tone="info" />
        <KPICard label="Submitted" value={kpis.submitted} tone="warning" />
        <KPICard label="Approved" value={kpis.approved} tone="success" />
        <KPICard label="Paid / completed" value={kpis.paid} tone="success" />
      </KPIGrid>

      <div className="rounded-xl border p-4 space-y-3" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}>
        <h2 className="text-sm font-semibold">Open settlement</h2>
        <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
          Only employees with a recorded separation and no existing F&F appear here (search by code or name).
        </p>
        <div className="flex flex-wrap items-end gap-2">
          <div className="min-w-[280px] flex-1">
            <SearchableSelect
              value={exitId}
              options={eligible.filter((e) => !e.fnfId).map((e) => ({
                value: e.id,
                label: `${e.employee.oldEmployeeCode ?? ''} — ${e.employee.firstName} ${e.employee.lastName} (${e.exitType}, LWD ${(e.lastWorkingDay ?? e.exitDate).slice(0, 10)}${e.employee.designation ? `, ${e.employee.designation}` : ''}${e.eligibility && !e.eligibility.ok ? ' — clearance pending' : ''})`,
              }))}
              onChange={(v) => setExitId(v === '' ? '' : Number(v))}
            />
          </div>
          <Button onClick={handleCreate} loading={creating} disabled={!exitId}>
            Create draft
          </Button>
          <a
            href="/api/payroll/fnf/bank-file"
            className="rounded-lg px-3 py-2 text-sm font-medium"
            style={{ color: 'var(--primary)' }}
          >
            Payment file (verified)
          </a>
        </div>
      </div>

      <div>
      <StatusFilterTabs tabs={tabs} />
      <DataTable
        data={f.filtered}
        filters={f.controls}
        columns={columns}
        loading={loading}
        emptyMessage={tabs.value ? `No ${(FNF_BUCKET_LABELS as Record<string, string>)[tabs.value] ?? tabs.value.replace(/_/g, ' ')} settlements.` : 'No F&F settlements yet. Record a separation on Exit Form, then create a draft here.'}
        renderRowActions={(row) => (
          <Button size="xs" variant="ghost" onClick={() => refreshSelected(row.id)}>
            Open
          </Button>
        )}
        highlightKey={openId}
      />
      </div>

      {selected && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4" onClick={() => setSelected(null)}>
          <div
            className="flex w-full max-w-[1100px] max-h-[94vh] flex-col overflow-hidden rounded-xl border"
            style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex-1 overflow-y-auto p-5">
              <FnFOverview
                settlement={selected}
                lines={canEdit ? editLines : selected.lines}
                canEdit={Boolean(canEdit)}
                served={served}
                waived={waived}
                onServedChange={setServed}
                onWaivedChange={setWaived}
                onLineAmountChange={(idx, amount) => {
                  const next = [...editLines];
                  if (!next[idx]) return;
                  next[idx] = { ...next[idx], amount };
                  setEditLines(next);
                }}
              />
              {selected.overrideRemark && (
                <div className="mt-3">
                  <Alert tone="warning">Override: {selected.overrideRemark}</Alert>
                </div>
              )}
              {selected.rejectionReason && (
                <div className="mt-3">
                  <Alert tone="danger">{selected.rejectionReason}</Alert>
                </div>
              )}
            </div>
            <div className="flex flex-wrap justify-end gap-2 border-t px-5 py-3" style={{ borderColor: 'var(--border-main)' }}>
              {canEdit && (
                <>
                  <Button
                    size="sm"
                    onClick={() => {
                      const run = async (remark?: string) => {
                        const payload: Record<string, unknown> = {
                          noticeServedDays: Number(served) || 0,
                          noticeWaivedDays: Number(waived) || 0,
                        };
                        if (remark) payload.clearanceOverrideRemark = remark;
                        const j = await postAction(`/api/payroll/fnf/${selected.id}/calculate`, payload);
                        if (j) await refreshSelected(selected.id);
                      };
                      if (selected.exitInterview.clearanceStatus !== 'CLEARED') {
                        setActionModal({ title: 'Calculate & Freeze — Clearance Override', label: 'Clearance incomplete. Override remark (required)', fieldType: 'textarea', required: true, submitLabel: 'Calculate & Freeze', run });
                      } else {
                        setConfirm({ title: 'Calculate & Freeze', message: `Compute the settlement for ${selected.name ?? 'this employee'} and freeze its lines for approval?`, confirmLabel: 'Calculate', run: async () => run() });
                      }
                    }}
                  >
                    Calculate / freeze
                  </Button>
                  {editLines.some((l) => l.editable) && (
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => setActionModal({
                        title: 'Save Overrides',
                        label: 'Override remark (required)',
                        fieldType: 'textarea',
                        required: true,
                        submitLabel: 'Save Overrides',
                        run: async (remark) => {
                          const res = await fetch(`/api/payroll/fnf/${selected.id}`, {
                            method: 'PATCH',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({
                              remark,
                              lines: editLines.map((l) => ({
                                kind: l.kind,
                                code: l.code,
                                name: l.name,
                                source: l.source,
                                amount: Number(l.amount),
                                editable: l.editable,
                                remark: l.remark,
                              })),
                            }),
                          });
                          const j = await res.json().catch(() => ({}));
                          if (!res.ok) setError(j.error ?? 'Override failed');
                          else await refreshSelected(selected.id);
                        },
                      })}
                    >
                      Save overrides
                    </Button>
                  )}
                </>
              )}
              {selected.status === 'pending_manager' && (
                <Button
                  size="sm"
                  variant="success"
                  onClick={() => setConfirm({
                    title: 'Manager Approve',
                    message: `Manager-approve the settlement for ${selected.name ?? 'this employee'}?`,
                    confirmLabel: 'Approve',
                    run: async () => {
                      const j = await postAction(`/api/payroll/fnf/${selected.id}/manager-approve`);
                      if (j) await refreshSelected(selected.id);
                    },
                  })}
                >
                  Manager approve
                </Button>
              )}
              {selected.status === 'calculated' && (
                <>
                  <Button
                    size="sm"
                    variant="success"
                    onClick={() => setConfirm({
                      title: 'Submit for Approval',
                      message: `Submit ${selected.name ?? 'this employee'}'s settlement for approval?`,
                      confirmLabel: 'Submit',
                      run: async () => {
                        const j = await postAction(`/api/payroll/fnf/${selected.id}/submit`);
                        if (j) await refreshSelected(selected.id);
                      },
                    })}
                  >
                    Submit
                  </Button>
                  <Button
                    size="sm"
                    variant="danger"
                    onClick={() => setActionModal({ title: 'Reject Settlement', label: 'Rejection reason (required)', fieldType: 'textarea', required: true, submitLabel: 'Reject', run: async (rejectionReason) => {
                      const j = await postAction(`/api/payroll/fnf/${selected.id}/reject`, { rejectionReason });
                      if (j) await refreshSelected(selected.id);
                    } })}
                  >
                    Reject
                  </Button>
                </>
              )}
              {selected.status === 'pending_manager' && (
                <Button
                  size="sm"
                  variant="danger"
                  onClick={() => setActionModal({ title: 'Reject Settlement', label: 'Rejection reason (required)', fieldType: 'textarea', required: true, submitLabel: 'Reject', run: async (rejectionReason) => {
                    const j = await postAction(`/api/payroll/fnf/${selected.id}/reject`, { rejectionReason });
                    if (j) await refreshSelected(selected.id);
                  } })}
                >
                  Reject
                </Button>
              )}
              {selected.status === 'submitted' && (
                <>
                  <Button
                    size="sm"
                    variant="success"
                    onClick={() => setConfirm({
                      title: 'Approve Settlement',
                      message: `Approve the settlement for ${selected.name ?? 'this employee'}?`,
                      confirmLabel: 'Approve',
                      run: async () => {
                        const j = await postAction(`/api/payroll/fnf/${selected.id}/approve`);
                        if (j) await refreshSelected(selected.id);
                      },
                    })}
                  >
                    Approve
                  </Button>
                  <Button
                    size="sm"
                    variant="danger"
                    onClick={() => setActionModal({ title: 'Reject Settlement', label: 'Rejection reason (required)', fieldType: 'textarea', required: true, submitLabel: 'Reject', run: async (rejectionReason) => {
                      const j = await postAction(`/api/payroll/fnf/${selected.id}/reject`, { rejectionReason });
                      if (j) await refreshSelected(selected.id);
                    } })}
                  >
                    Reject
                  </Button>
                </>
              )}
              {selected.status === 'approved' && (
                <Button
                  size="sm"
                  variant="success"
                  onClick={() => setConfirm({
                    title: 'Finance Verify',
                    message: `Finance-verify the settlement for ${selected.name ?? 'this employee'}?`,
                    confirmLabel: 'Verify',
                    run: async () => {
                      const j = await postAction(`/api/payroll/fnf/${selected.id}/finance-verify`);
                      if (j) await refreshSelected(selected.id);
                    },
                  })}
                >
                  Finance verify
                </Button>
              )}
              {payableStatuses(approvalStages).has(selected.status) && (
                <Button
                  size="sm"
                  onClick={() => setActionModal({
                    title: 'Mark as Paid',
                    label: `Payment reference (UTR / cheque) — net payable ${money(selected.netPayable)}`,
                    fieldType: 'text',
                    required: false,
                    submitLabel: 'Mark Paid',
                    run: async (ref) => {
                      const j = await postAction(`/api/payroll/fnf/${selected.id}/mark-paid`, {
                        paymentReference: ref || undefined,
                      });
                      if (j) await refreshSelected(selected.id);
                    },
                  })}
                >
                  Mark paid
                </Button>
              )}
              {selected.status === 'paid' && (
                <Button
                  size="sm"
                  variant="success"
                  onClick={() => setConfirm({
                    title: 'Complete Settlement',
                    message: `Mark ${selected.name ?? 'this employee'}'s settlement complete? The record closes out.`,
                    confirmLabel: 'Complete',
                    run: async () => {
                      const j = await postAction(`/api/payroll/fnf/${selected.id}/complete`);
                      if (j) await refreshSelected(selected.id);
                    },
                  })}
                >
                  Complete
                </Button>
              )}
              {['calculated', 'pending_manager', 'submitted'].includes(selected.status) && (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setActionModal({ title: 'Hold Settlement', label: 'Hold reason (required)', fieldType: 'textarea', required: true, submitLabel: 'Hold', run: async (reason) => {
                    const j = await postAction(`/api/payroll/fnf/${selected.id}/hold`, { reason });
                    if (j) await refreshSelected(selected.id);
                  } })}
                >
                  Hold
                </Button>
              )}
              {['approved', 'finance_verified', 'rejected', 'calculated', 'pending_manager', 'submitted', 'on_hold'].includes(selected.status) && (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setActionModal({ title: 'Reopen Settlement', label: 'Reopen remark (required)', fieldType: 'textarea', required: true, submitLabel: 'Reopen', run: async (remark) => {
                    const j = await postAction(`/api/payroll/fnf/${selected.id}/reopen`, { remark });
                    if (j) await refreshSelected(selected.id);
                  } })}
                >
                  Reopen
                </Button>
              )}
              {['pending', 'reopened', 'calculated', 'on_hold'].includes(selected.status) && (
                <Button
                  size="sm"
                  variant="danger"
                  onClick={() => setActionModal({ title: 'Cancel Settlement', label: 'Cancel reason (required)', fieldType: 'textarea', required: true, submitLabel: 'Cancel Settlement', run: async (reason) => {
                    const j = await postAction(`/api/payroll/fnf/${selected.id}/cancel`, { reason });
                    if (j) await refreshSelected(selected.id);
                  } })}
                >
                  Cancel
                </Button>
              )}
              {['calculated', 'submitted', 'pending_manager', 'approved', 'finance_verified', 'paid', 'completed'].includes(selected.status) && (
                <PreviewButton variant="ghost" source={`/api/payroll/fnf/${selected.id}/pdf`} title="F&F Settlement" fileName={`fnf-settlement-${selected.id}.pdf`} />
              )}
              {['calculated', 'submitted', 'pending_manager', 'approved', 'finance_verified', 'paid', 'completed'].includes(selected.status) && (
                <a href={`/api/payroll/fnf/${selected.id}/pdf`} className="rounded-lg px-3 py-1.5 text-xs font-medium" style={{ color: 'var(--primary)' }}>
                  PDF
                </a>
              )}
              <Button size="sm" variant="ghost" onClick={() => setSelected(null)}>
                Close
              </Button>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        isOpen={confirm !== null}
        title={confirm?.title ?? ''}
        message={confirm?.message ?? ''}
        confirmLabel={confirm?.confirmLabel ?? 'Confirm'}
        onConfirm={() => { void confirm?.run(); }}
        onClose={() => setConfirm(null)}
      />
      <FormModal
        isOpen={actionModal !== null}
        onClose={() => setActionModal(null)}
        title={actionModal?.title ?? ''}
        fields={(actionModal ? [{ name: 'value', label: actionModal.label, type: actionModal.fieldType, required: actionModal.required }] : []) as FieldDef[]}
        onSubmit={async (values) => {
          const run = actionModal?.run;
          setActionModal(null);
          if (run) await run(String(values.value ?? '').trim());
        }}
        submitLabel={actionModal?.submitLabel ?? 'Save'}
      />
    </div>
  );
}
