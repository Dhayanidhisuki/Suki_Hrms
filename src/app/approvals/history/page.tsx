/**
 * Approval History — the HR/admin audit trail of every two-stage employee
 * request across modules, with both stages' actor and timestamp on one row.
 *
 * HR-level and company-wide, backed by /api/workforce/approval-history
 * (workforce.leave.view). An employee's own trail is ESS > My Approval
 * History (/ess/approval-history), a self-service page sharing the same
 * row-building logic via src/lib/approvalHistory.ts.
 */

'use client';

import { usePersistedState } from '@/hooks/usePersistedState';
import { useState, useEffect, useCallback } from 'react';
import { Button, DataTable, PageHeader, PreviewButton, SearchableSelect, StatusBadge, useToast, type BadgeTone, type Column } from '@/components/ui';
import { handleExport, exportBlob } from '@/lib/export-utils';
import type { EmployeeDirectory } from '@/hooks/useEmployeeDirectory';
import { useApprovalFilters } from '@/components/approvals/useApprovalFilters';
import { EMP_ID_LABEL } from '@/lib/employeeId';
import ResetFiltersButton from '@/components/ui/ResetFiltersButton';
import DateInput from '@/components/ui/DateInput';

const MODULES = [
  { value: 'leave', label: 'Leave' },
  { value: 'mispunch', label: 'Mis-Punch' },
  { value: 'permission', label: 'Permission' },
  { value: 'on-duty', label: 'On-Duty' },
  { value: 'wfh', label: 'WFH' },
  { value: 'ot', label: 'Overtime' },
  { value: 'promotion', label: 'Promotion' },
  { value: 'transfer', label: 'Transfer' },
  { value: 'designation-change', label: 'Designation Change' },
  { value: 'document', label: 'Document Verification' },
];

const STATUSES = ['pending_manager', 'pending_hr', 'draft', 'returned', 'approved', 'rejected', 'cancelled', 'revoked'];

const STATUS_TONE: Record<string, BadgeTone> = {
  pending_manager: 'warning',
  pending_hr: 'info',
  draft: 'neutral',
  returned: 'warning',
  approved: 'success',
  rejected: 'danger',
  cancelled: 'neutral',
  revoked: 'danger',
};
const STATUS_LABEL: Record<string, string> = {
  pending_manager: 'Pending Manager',
  pending_hr: 'Pending Approval',
  draft: 'Draft (Not Submitted)',
  returned: 'Returned for Changes',
  approved: 'Approved',
  rejected: 'Rejected',
  cancelled: 'Cancelled',
  revoked: 'Revoked by Admin',
};

interface Row {
  module: string;
  moduleLabel: string;
  id: number;
  employeeCode: string;
  employeeName: string;
  detail: string;
  period: string;
  reason: string | null;
  status: string;
  appliedAt: string;
  managerActionBy: string | null;
  managerActionAt: string | null;
  managerRejectionReason: string | null;
  hrActionBy: string | null;
  hrActionAt: string | null;
  hrRejectionReason: string | null;
}

// Department / Designation / Employee Type come from the employee directory. The module, status and
// date range already refetch from the server, so they are not repeated as dropdowns.
const historyOrg = (dir: EmployeeDirectory, r: Row) => (r.employeeCode ? dir.byCode.get(r.employeeCode) : undefined);

const stamp = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : '—';

export default function ApprovalHistoryPage() {
  const [rows, setRows] = useState<Row[]>([]);
  const [total, setTotal] = useState(0);
  const [truncated, setTruncated] = useState(false);
  const [loading, setLoading] = useState(true);
  const toast = useToast();

  const [modules, setModules] = usePersistedState<string[]>('modules', []);
  const [status, setStatus] = usePersistedState('status', '');
  const [from, setFrom] = usePersistedState('from', '');
  const [to, setTo] = usePersistedState('to', '');
  const f = useApprovalFilters(rows, historyOrg);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      for (const m of modules) qs.append('module', m);
      if (status) qs.set('status', status);
      if (from) qs.set('from', from);
      if (to) qs.set('to', to);
      const res = await fetch(`/api/workforce/approval-history?${qs.toString()}`);
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? 'Failed to load');
      const json: { data: Row[]; total: number; truncated: boolean } = await res.json();
      setRows(json.data ?? []);
      setTotal(json.total ?? 0);
      setTruncated(!!json.truncated);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load');
    } finally {
      setLoading(false);
    }
  }, [modules, status, from, to, toast]);

  useEffect(() => {
    void fetchData();
  }, [fetchData]);

  const toggleModule = (m: string) =>
    setModules((prev) => (prev.includes(m) ? prev.filter((x) => x !== m) : [...prev, m]));

  const columns: Column<Row>[] = [
    { key: 'moduleLabel', label: 'Type', render: (r) => r.moduleLabel },
    { key: 'employee', label: 'Employee', render: (r) => r.employeeCode ? `${r.employeeCode} — ${r.employeeName}` : r.employeeName },
    { key: 'period', label: 'Period', render: (r) => r.period },
    { key: 'detail', label: 'Detail', render: (r) => r.detail },
    { key: 'appliedAt', label: 'Applied', render: (r) => stamp(r.appliedAt) },
    {
      key: 'manager',
      label: 'Manager Stage',
      render: (r) =>
        r.managerActionAt ? (
          <div className="text-xs">
            <div style={{ color: 'var(--text-primary)' }}>{r.managerActionBy ?? '—'}</div>
            <div style={{ color: 'var(--text-muted)' }}>{stamp(r.managerActionAt)}</div>
            {r.managerRejectionReason && <div style={{ color: 'var(--color-danger)' }}>{r.managerRejectionReason}</div>}
          </div>
        ) : (
          <span className="text-xs" style={{ color: 'var(--text-muted)' }}>Not actioned</span>
        ),
    },
    {
      key: 'hr',
      label: 'Final Decision',
      render: (r) =>
        r.hrActionAt ? (
          <div className="text-xs">
            <div style={{ color: 'var(--text-primary)' }}>{r.hrActionBy ?? '—'}</div>
            <div style={{ color: 'var(--text-muted)' }}>{stamp(r.hrActionAt)}</div>
            {r.hrRejectionReason && <div style={{ color: 'var(--color-danger)' }}>{r.hrRejectionReason}</div>}
          </div>
        ) : (
          <span className="text-xs" style={{ color: 'var(--text-muted)' }}>Not actioned</span>
        ),
    },
    {
      key: 'status',
      label: 'Status',
      render: (r) => (
        <StatusBadge tone={STATUS_TONE[r.status] ?? 'neutral'}>{STATUS_LABEL[r.status] ?? r.status}</StatusBadge>
      ),
    },
  ];

  const exportRows = () =>
    f.filtered.map((r) => ({
      Type: r.moduleLabel,
      [EMP_ID_LABEL]: r.employeeCode,
      Employee: r.employeeName,
      Period: r.period,
      Detail: r.detail,
      Reason: r.reason ?? '',
      Applied: stamp(r.appliedAt),
      'Manager Actioned By': r.managerActionBy ?? '',
      'Manager Actioned At': stamp(r.managerActionAt),
      'Manager Rejection Reason': r.managerRejectionReason ?? '',
      'HR Actioned By': r.hrActionBy ?? '',
      'HR Actioned At': stamp(r.hrActionAt),
      'HR Rejection Reason': r.hrRejectionReason ?? '',
      Status: STATUS_LABEL[r.status] ?? r.status,
    }));

  const inputStyle = { backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)', borderColor: 'var(--border-main)' };

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Approvals"
        title="Approval History"
        description="Every employee request across modules, with who actioned each stage and when."
        actions={
          <>
            {/* Preview shows the PDF export — the same file the PDF button saves. */}
            <PreviewButton
              source={() => exportBlob({ filename: 'approval-history', data: exportRows(), format: 'pdf', title: 'Approval History' }).then((x) => x.blob)}
              title="Approval History — export"
              fileName="approval-history.pdf"
              variant="primary"
              size="sm"
              disabled={f.filtered.length === 0}
            />
            {(['csv', 'excel', 'pdf'] as const).map((fmt) => (
              <Button
                key={fmt}
                variant="primary"
                size="sm"
                onClick={() => handleExport({ filename: 'approval-history', data: exportRows(), format: fmt, title: 'Approval History' })}
                disabled={f.filtered.length === 0}
              >
                {fmt.toUpperCase()}
              </Button>
            ))}
          </>
        }
      />

      <div className="rounded-lg border p-4" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}>
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <span className="text-xs uppercase" style={{ color: 'var(--text-muted)' }}>Type</span>
          {MODULES.map((m) => {
            const on = modules.includes(m.value);
            return (
              <Button
                key={m.value}
                variant="secondary"
                size="xs"
                onClick={() => toggleModule(m.value)}
                style={{
                  borderRadius: '9999px',
                  borderColor: on ? 'var(--primary)' : 'var(--border-main)',
                  backgroundColor: on ? 'var(--primary-light)' : 'transparent',
                  color: 'var(--text-primary)',
                }}
              >
                {m.label}
              </Button>
            );
          })}
          {modules.length > 0 && (
            <Button variant="ghost" size="xs" onClick={() => setModules([])} style={{ color: 'var(--primary)' }}>
              All types
            </Button>
          )}
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
          <SearchableSelect
            value={status}
            options={STATUSES.map((s) => ({ value: s, label: STATUS_LABEL[s] ?? s }))}
            onChange={(v) => setStatus(String(v))}
            placeholder="All statuses"
          />
          <DateInput value={from} onChange={(e) => setFrom(e.target.value)} className="rounded-lg border px-3 py-2 text-sm" style={inputStyle} />
          <DateInput value={to} onChange={(e) => setTo(e.target.value)} className="rounded-lg border px-3 py-2 text-sm" style={inputStyle} />
          <ResetFiltersButton count={[(modules.length > 0), (status !== ''), (from !== ''), (to !== '')].filter(Boolean).length} onClick={() => { setModules([]); setStatus(''); setFrom(''); setTo(''); }} />
        </div>

        {!loading && rows.length > 0 && <div className="mt-3 flex flex-wrap items-center gap-2">{f.controls}</div>}
      </div>

      {!loading && (
        <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
          Showing {f.filtered.length} of {total}
          {truncated && ' — narrow the type, status or date filters to see the rest'}
        </p>
      )}

      {/* Ids are only unique per module — leave #9 and mis-punch #9 are
          different records — so the key has to include the module. */}
      <DataTable
        variant="card"
        columns={columns}
        data={f.filtered}
        loading={loading}
        rowKey={(r) => `${r.module}-${r.id}`}
        emptyMessage="No approval records match these filters."
      />
    </div>
  );
}
