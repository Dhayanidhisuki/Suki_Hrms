/**
 * My Approval History (ESS) — the logged-in employee's own consolidated
 * trail across every request type (Leave, Mis-Punch, Permission, On-Duty,
 * WFH, Overtime, Promotion, Transfer, Designation Change), with who
 * actioned each stage and when.
 *
 * Self-service: backed by /api/workforce/my-approval-history, which
 * resolves the employee from the session rather than a query param, so
 * there is no Employee column or employee filter here — see
 * src/app/approvals/history/page.tsx for the HR/company-wide version,
 * which shares its row-building logic via src/lib/approvalHistory.ts.
 */

'use client';

import { usePersistedState } from '@/hooks/usePersistedState';
import { useState, useEffect, useCallback } from 'react';
import { Button, DataTable, PageHeader, PreviewButton, SearchableSelect, StatusBadge, useToast, type BadgeTone, type Column } from '@/components/ui';
import { handleExport, exportBlob } from '@/lib/export-utils';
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

const stamp = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : '—';

export default function MyApprovalHistoryPage() {
  const [rows, setRows] = useState<Row[]>([]);
  const [total, setTotal] = useState(0);
  const [truncated, setTruncated] = useState(false);
  const [loading, setLoading] = useState(true);
  const toast = useToast();

  const [modules, setModules] = usePersistedState<string[]>('modules', []);
  const [status, setStatus] = usePersistedState('status', '');
  const [from, setFrom] = usePersistedState('from', '');
  const [to, setTo] = usePersistedState('to', '');

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      for (const m of modules) qs.append('module', m);
      if (status) qs.set('status', status);
      if (from) qs.set('from', from);
      if (to) qs.set('to', to);
      const res = await fetch(`/api/workforce/my-approval-history?${qs.toString()}`);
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
    rows.map((r) => ({
      Type: r.moduleLabel,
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
        eyebrow="Self Service"
        title="My Approval History"
        description="Every request you've submitted, across modules, with who actioned each stage and when."
        actions={
          <>
            {/* Preview shows the PDF export — the same file the PDF button saves. */}
            <PreviewButton
              source={() => exportBlob({ filename: 'my-approval-history', data: exportRows(), format: 'pdf', title: 'My Approval History' }).then((x) => x.blob)}
              title="My Approval History — export"
              fileName="my-approval-history.pdf"
              variant="primary"
              size="sm"
              disabled={rows.length === 0}
            />
            {(['csv', 'excel', 'pdf'] as const).map((fmt) => (
              <Button
                key={fmt}
                variant="primary"
                size="sm"
                onClick={() => handleExport({ filename: 'my-approval-history', data: exportRows(), format: fmt, title: 'My Approval History' })}
                disabled={rows.length === 0}
              >
                {fmt.toUpperCase()}
              </Button>
            ))}
          </>
        }
      />

      <div className="card p-4">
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
      </div>

      {!loading && (
        <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
          Showing {rows.length} of {total}
          {truncated && ' — narrow the filters to see the rest'}
        </p>
      )}

      {/* Ids are only unique per module — leave #9 and mis-punch #9 are
          different records — so the key has to include the module. */}
      <DataTable
        variant="card"
        columns={columns}
        data={rows}
        loading={loading}
        rowKey={(r) => `${r.module}-${r.id}`}
        emptyMessage="No approval records yet."
      />
    </div>
  );
}
